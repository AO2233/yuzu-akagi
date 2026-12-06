//! Built-in, in-process bot runner backed by the pure-Rust `native_bot`
//! crate (a small behavior-cloned CNN run via candle — no Python, no
//! libriichi, no subprocess).
//!
//! Unlike [`crate::bot::runner::SubprocessBot`], this runner keeps a live
//! `native_bot::Engine` in-process: each `react()` feeds the batch through the
//! engine's riichienv-core game state and, at our decision points, runs the net
//! to pick a legal action. Bundled model weights are embedded in the binary, so
//! there is no venv, no `uv sync`, and nothing to install.
//!
//! Two reserved bot names select it: [`NATIVE_4P`] (yonma) and [`NATIVE_3P`]
//! (sanma). `BotManager::spawn_runner` recognises them and constructs this
//! runner directly, bypassing the `bot.py`/registry path.

use crate::bot::runner::BotRunner;
use crate::bot::types::BotResponse;
use crate::config::AppConfig;
use crate::game_state::convert;
use crate::schema::MjaiEvent;
use anyhow::Result;
use async_trait::async_trait;
use native_bot::engine::{BotAction, Decision, DecisionSource, Engine};
use serde_json::Value;
use tracing::warn;

/// Reserved name for the built-in 4-player bot.
pub const NATIVE_4P: &str = "akagi-native";
/// Reserved name for the built-in 3-player (sanma) bot.
pub const NATIVE_3P: &str = "akagi-native3p";

/// Whether `name` selects the built-in native bot (either mode).
pub fn is_native(name: &str) -> bool {
    name == NATIVE_4P || name == NATIVE_3P
}

/// Construct the built-in bot runner for a game of `num_players` seated at
/// `actor_id`, playing the model the config selects for that mode.
pub fn build(actor_id: u8, num_players: u8, config: &AppConfig) -> Result<Box<dyn BotRunner>> {
    let model = config.bot.native_model_for(num_players);
    let mut bot = NativeBot::with_model(actor_id, num_players, model)?;
    bot.engine
        .set_style(config.bot.style.for_players(num_players));
    Ok(Box::new(bot))
}

pub struct NativeBot {
    engine: Engine,
    seat: u8,
    /// Epsilon-Prism was selected, so a CNN answer is a fallback.
    wants_epsilon: bool,
}

impl NativeBot {
    /// Build the in-process bot for a game of `num_players` with our seat at
    /// `actor_id`, loading the bundled default weights for that mode.
    pub fn new(actor_id: u8, num_players: u8) -> Result<Self> {
        Self::with_model(actor_id, num_players, crate::config::NativeModel::Classic)
    }

    /// As [`NativeBot::new`], playing `model` (the original embedded model or
    /// Epsilon-Prism). Fixed for the game: a change in Settings applies from
    /// the next `start_game`.
    pub fn with_model(
        actor_id: u8,
        num_players: u8,
        model: crate::config::NativeModel,
    ) -> Result<Self> {
        let engine =
            native_bot::defaults::policy_engine(num_players, actor_id, model.is_epsilon())?;
        if model.is_epsilon() && !engine.uses_epsilon() {
            warn!("native bot: Epsilon-Prism selected but runtime/epsilon is not installed; using the built-in model");
        }
        Ok(Self {
            engine,
            seat: actor_id,
            wants_epsilon: model.is_epsilon(),
        })
    }
}

#[async_trait]
impl BotRunner for NativeBot {
    async fn react(&mut self, events: &[MjaiEvent]) -> Result<BotResponse> {
        for ev in events {
            // Keep our seat current if a start_game tags a (possibly new) seat.
            if let MjaiEvent::StartGame { id: Some(seat), .. } = ev {
                self.seat = *seat;
                self.engine.set_seat(*seat);
            }
            if let Some(ri) = convert::to_riichienv(ev)? {
                self.engine.feed(ri);
            }
            // The game's length, for Epsilon's rank head (default hanchan).
            if let MjaiEvent::StartGame { game_meta, .. } = ev {
                let east_only = game_meta.as_ref().and_then(|m| m.east_only());
                self.engine.set_east_only(east_only.unwrap_or(false));
            }
        }

        // These events close or postpone a decision; they do not open one.
        // BotManager normally buffers them, but guard direct BotRunner users as
        // well because riichienv may retain the preceding legal-action set.
        let waits_for_rinshan = matches!(
            events.last(),
            Some(
                MjaiEvent::Daiminkan { actor, .. }
                    | MjaiEvent::Ankan { actor, .. }
                    | MjaiEvent::Kakan { actor, .. }
            ) if *actor == self.seat
        );
        if matches!(events.last(), Some(MjaiEvent::ReachAccepted { .. })) || waits_for_rinshan {
            return Ok(BotResponse {
                action: MjaiEvent::None,
                meta: None,
            });
        }

        // Nothing to decide ⇒ reply `none` and leave whatever card is on
        // screen alone.
        let local = match self.engine.decide()? {
            Some(d) if is_decision_point(&d.candidates) => d,
            _ => {
                return Ok(BotResponse {
                    action: MjaiEvent::None,
                    meta: None,
                })
            }
        };
        let (action, meta) = local_reply(&local, self.seat, self.wants_epsilon);
        Ok(BotResponse { action, meta })
    }

    async fn reset(&mut self) -> Result<()> {
        self.engine.reset();
        Ok(())
    }
}

/// Did the bot actually choose anything here?
///
/// This is the precondition for touching the HUD card: it must change when the
/// bot made a choice, and *only* then. A real decision has something to choose
/// between — our own turn (a discard, riichi, kan, tsumo…), or a call window
/// where a pon / chi / kan / ron sits next to the pass.
///
/// Two things are not decisions. An empty legal set, obviously. And a legal set
/// of exactly `[Pass]`: the engine offers `Pass` unconditionally in its response
/// phase, so a seat standing in someone *else's* call window still gets one
/// handed back. Rendering that as "Pass 100%" would replace real advice with a
/// choice the bot never had.
///
/// The bare-`[Pass]` case is not reachable in live play today — the bridge feeds
/// opponents' hands as `?`, so the engine can only ever see *our* claims, and it
/// only opens a response window when a claim exists, which means the pass always
/// arrives next to the call it was weighed against. But that is a fact about
/// what the engine currently knows, not about what the card promises. Encode the
/// promise.
fn is_decision_point(candidates: &[(BotAction, f32)]) -> bool {
    !matches!(candidates, [] | [(BotAction::Pass, _)])
}

/// The `meta.engine` label for a decision: `epsilon`, `forced`, `cnn` (the
/// classic model was selected), or `cnn-fallback` (Epsilon-Prism was selected
/// but is not installed or could not answer this step).
fn engine_label(source: DecisionSource, wants_epsilon: bool) -> &'static str {
    match source {
        DecisionSource::Cnn if wants_epsilon => "cnn-fallback",
        s => s.as_str(),
    }
}

/// Build the reply pair (mjai action + HUD card) from the model's decision.
fn local_reply(local: &Decision, seat: u8, wants_epsilon: bool) -> (MjaiEvent, Option<Value>) {
    let mut meta = build_show_meta(&local.candidates);
    // Epsilon's per-action values ride along for the Game page's expected
    // rank points and per-move loss.
    if let Some(values) = &local.values {
        let m = meta.get_or_insert_with(|| Value::Object(Default::default()));
        if let Some(obj) = m.as_object_mut() {
            obj.insert("values".into(), values.clone());
        }
    }
    // Which policy answered this step, for the log (see `BotReaction::engine`).
    let m = meta.get_or_insert_with(|| Value::Object(Default::default()));
    if let Some(obj) = m.as_object_mut() {
        obj.insert(
            "engine".into(),
            engine_label(local.source, wants_epsilon).into(),
        );
    }
    (bot_action_to_mjai(local.action.clone(), seat), meta)
}

/// Prepend `lead` to `rest`, forming a meld's tile list (called tile first).
fn with_lead(lead: &str, rest: &[String]) -> Vec<String> {
    std::iter::once(lead.to_string())
        .chain(rest.iter().cloned())
        .collect()
}

/// Card title for a decision the embedded local model served. The two title
/// forms (this and [`api_show_title`]) let the HUD say, per decision, which
/// inference path actually produced the move — the API silently falls back to
/// the local model, so the source can flip mid-game.
const SHOW_TITLE_LOCAL: &str = "Yuzu · Local";

/// Row label for declining a call. Both inference paths use it, so the card
/// reads the same whichever one answered. "None" — the mjai wire word — is
/// accurate and useless: on a call window what the player wants to read is
/// "Pass 87%" against "Pon 13%", not "None 87%".
const PASS_LABEL: &str = "Pass";

/// The mjai event type a `show.items` row stands for, where its label names
/// exactly one. `Kan` does not (it is a daiminkan on one path and any kan on
/// the API's coarse candidate list), so it carries none. Read by
/// `autoplay::delay::probs::candidates` to tell a runner-up discard from a
/// button; the HUD ignores it.
fn show_type(label: &str) -> Option<&'static str> {
    Some(match label {
        "Discard" => "dahai",
        "Riichi" => "reach",
        "Pon" => "pon",
        "Chi" => "chi",
        "Ankan" => "ankan",
        "Kakan" => "kakan",
        "Hora" => "hora",
        "Ryukyoku" => "ryukyoku",
        "Kita" => "kita",
        PASS_LABEL => "none",
        _ => return None,
    })
}

/// Build one `show.items` entry: a label, its mjai `type` where the label
/// names one, optional tiles, optional probability (rendered as a
/// whole-percent string).
fn make_show_item(label: &str, pais: &[String], prob: Option<f64>) -> Value {
    use serde_json::json;
    let mut item = serde_json::Map::new();
    item.insert("label".into(), json!(label));
    if let Some(kind) = show_type(label) {
        item.insert("type".into(), json!(kind));
    }
    if pais.iter().any(|p| !p.is_empty()) {
        item.insert("pais".into(), json!(pais));
    }
    if let Some(p) = prob {
        item.insert("value".into(), json!(format!("{:.0}%", p * 100.0)));
        // Raw probability for machine consumers (`autoplay::delay::probs`);
        // the formatted `value` above only has integer-percent resolution.
        item.insert("prob".into(), json!(p));
    }
    Value::Object(item)
}

/// Wrap `items` in the `{ "show": { title, items } }` envelope, or `None` when
/// there is nothing to show. The title names the inference source (see
/// [`SHOW_TITLE_LOCAL`] / [`api_show_title`]); the frontend renders it as the
/// Bot Show tile's header.
fn wrap_show(items: Vec<Value>, title: &str) -> Option<Value> {
    use serde_json::json;
    if items.is_empty() {
        return None;
    }
    Some(json!({ "show": { "title": title, "items": items } }))
}

fn take_n<const N: usize>(v: Vec<String>) -> [String; N] {
    let mut it = v.into_iter();
    std::array::from_fn(|_| it.next().unwrap_or_default())
}

/// Build the HUD "Bot Show" recommendation card (`meta.show`) from the ranked
/// candidates, so the built-in bot surfaces its **top-N** suggestions (each with
/// its policy probability) like other bots.
///
/// Every candidate becomes a row, the pass included. Declining a call *is* the
/// decision on a call window, and its probability is the most interesting number
/// on screen at that moment — "Pass 87% / Pon 13%" is the answer to "should I
/// have ponned?". Suppressing it left the previous turn's discard advice sitting
/// there, reading as live advice for a decision that was already over.
///
/// Callers must have established a decision point first ([`is_decision_point`]);
/// a lone pass is not one, and must not reach here.
fn build_show_meta(candidates: &[(BotAction, f32)]) -> Option<serde_json::Value> {
    let items: Vec<Value> = candidates
        .iter()
        .map(|(a, p)| {
            let (label, pais) = label_pais_bot_action(a);
            make_show_item(label, &pais, Some(*p as f64))
        })
        .collect();
    wrap_show(items, SHOW_TITLE_LOCAL)
}

/// Label + tiles for one bot action.
fn label_pais_bot_action(a: &BotAction) -> (&'static str, Vec<String>) {
    match a {
        BotAction::Dahai { pai, .. } => ("Discard", vec![pai.clone()]),
        BotAction::Reach { pai } => (
            "Riichi",
            if pai.is_empty() {
                vec![]
            } else {
                vec![pai.clone()]
            },
        ),
        BotAction::Pon { pai, consumed, .. } => ("Pon", with_lead(pai, consumed)),
        BotAction::Chi { pai, consumed, .. } => ("Chi", with_lead(pai, consumed)),
        BotAction::Daiminkan { pai, consumed, .. } => ("Kan", with_lead(pai, consumed)),
        BotAction::Ankan { consumed } => ("Ankan", consumed.clone()),
        BotAction::Kakan { pai, consumed } => ("Kakan", with_lead(pai, consumed)),
        BotAction::Hora { .. } => ("Hora", vec![]),
        BotAction::Kyushu => ("Ryukyoku", vec![]),
        BotAction::Kita => ("Kita", vec!["N".into()]),
        // No tiles: the row is about *declining* the discard on the table, and
        // drawing that tile here would read as a recommendation to play it.
        BotAction::Pass => (PASS_LABEL, vec![]),
    }
}

/// Map a schema-agnostic [`BotAction`] to Akagi's `MjaiEvent` reply.
fn bot_action_to_mjai(a: BotAction, actor: u8) -> MjaiEvent {
    match a {
        BotAction::Dahai { pai, tsumogiri } => MjaiEvent::Dahai {
            actor,
            pai,
            tsumogiri,
        },
        BotAction::Reach { pai } => MjaiEvent::Reach {
            actor,
            pai: Some(pai),
        },
        BotAction::Pon {
            target,
            pai,
            consumed,
        } => MjaiEvent::Pon {
            actor,
            target,
            pai,
            consumed: take_n(consumed),
        },
        BotAction::Chi {
            target,
            pai,
            consumed,
        } => MjaiEvent::Chi {
            actor,
            target,
            pai,
            consumed: take_n(consumed),
        },
        BotAction::Daiminkan {
            target,
            pai,
            consumed,
        } => MjaiEvent::Daiminkan {
            actor,
            target,
            pai,
            consumed: take_n(consumed),
        },
        BotAction::Ankan { consumed } => MjaiEvent::Ankan {
            actor,
            consumed: take_n(consumed),
        },
        BotAction::Kakan { pai, consumed } => MjaiEvent::Kakan {
            actor,
            pai,
            consumed: take_n(consumed),
        },
        BotAction::Hora { target } => MjaiEvent::Hora {
            actor,
            target,
            deltas: None,
            ura_markers: None,
        },
        BotAction::Kyushu => MjaiEvent::Ryukyoku { deltas: None },
        BotAction::Kita => MjaiEvent::Kita {
            actor,
            pai: Some("N".into()),
        },
        BotAction::Pass => MjaiEvent::None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bot() -> NativeBot {
        NativeBot::new(0, 4).unwrap()
    }

    /// The opening batch up to our first draw, as the manager would deliver it.
    fn opening() -> Vec<MjaiEvent> {
        vec![
            start_game_4p(0),
            start_kyoku_4p(),
            MjaiEvent::Tsumo {
                actor: 0,
                pai: "5p".into(),
            },
        ]
    }

    fn start_game_4p(seat: u8) -> MjaiEvent {
        MjaiEvent::StartGame {
            names: vec!["a".into(), "b".into(), "c".into(), "d".into()],
            kyoku_first: None,
            aka_flag: None,
            id: Some(seat),
            num_players: 4,
            game_meta: None,
        }
    }

    /// A deliberately shapeless hand (~4 shanten): on our draw the model has
    /// only plain discards to choose from, never riichi. Tests that assert "the
    /// local model played" would otherwise have to accept a `reach` too, which
    /// hides whichever path actually produced the move.
    fn start_kyoku_4p() -> MjaiEvent {
        let hand: Vec<String> = [
            "1m", "1m", "3m", "5m", "7m", "9m", "2p", "4p", "6p", "8p", "1s", "3s", "5s",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        MjaiEvent::StartKyoku {
            bakaze: "E".into(),
            dora_marker: "2m".into(),
            kyoku: 1,
            honba: 0,
            kyotaku: 0,
            oya: 0,
            scores: vec![25000, 25000, 25000, 25000],
            tehais: vec![hand.clone(), hand.clone(), hand.clone(), hand],
            num_players: 4,
            catch_up: 0,
        }
    }

    /// A `start_kyoku` shaped like the ones the bridge actually emits: our hand
    /// is known, the opponents' are `?`. It matters. Handing the engine four
    /// concrete hands (as `start_kyoku_4p` does, for convenience) lets it see
    /// claims it can never see in a real game, so a test built on that is
    /// testing a game we never get to play.
    fn start_kyoku_4p_hidden(our_hand: [&str; 13]) -> MjaiEvent {
        // The bridge's placeholder for a tile we cannot see (mjai's `?`).
        let hidden = vec!["?".to_string(); 13];
        MjaiEvent::StartKyoku {
            bakaze: "E".into(),
            dora_marker: "2m".into(),
            kyoku: 1,
            honba: 0,
            kyotaku: 0,
            oya: 0,
            scores: vec![25000; 4],
            tehais: vec![
                our_hand.iter().map(|s| s.to_string()).collect(),
                hidden.clone(),
                hidden.clone(),
                hidden,
            ],
            num_players: 4,
            catch_up: 0,
        }
    }

    fn seat1_discards(pai: &str) -> [MjaiEvent; 2] {
        [
            MjaiEvent::Tsumo {
                actor: 1,
                pai: pai.into(),
            },
            MjaiEvent::Dahai {
                actor: 1,
                pai: pai.into(),
                tsumogiri: true,
            },
        ]
    }

    /// Regression (#190), end to end. We hold two 9s, seat 1 discards a 9s: a pon
    /// window. Whatever the model picks, the card must show the pass ranked
    /// against the pon — that comparison *is* the decision. Before this fix the
    /// bot emitted no card at all when it declined, so the tile kept displaying
    /// the previous turn's discard advice as if it were live.
    #[tokio::test]
    async fn a_declined_call_still_produces_a_card_ranking_the_pass() {
        let mut bot = bot();
        let mut events = vec![
            start_game_4p(0),
            start_kyoku_4p_hidden([
                "9s", "9s", "1m", "2m", "3m", "4m", "5m", "6m", "7m", "8m", "9m", "1p", "2p",
            ]),
        ];
        events.extend(seat1_discards("9s"));

        let resp = bot.react(&events).await.unwrap();

        let meta = resp
            .meta
            .as_ref()
            .expect("a pon window is a decision — it must refresh the card");
        let items = meta["show"]["items"].as_array().unwrap();
        let labels: Vec<&str> = items
            .iter()
            .map(|i| i["label"].as_str().unwrap_or_default())
            .collect();
        assert!(
            labels.contains(&"Pass"),
            "the pass must be a ranked row, got {labels:?}"
        );
        assert!(
            labels.contains(&"Pon"),
            "…alongside the call it is weighed against, got {labels:?}"
        );
        assert!(
            items.iter().all(|i| i["value"].is_string()),
            "every row carries the probability the player is here to read"
        );
    }

    /// The other half of the contract: an opponent discard we cannot call is not
    /// a decision, so the card must be left exactly as it was.
    #[tokio::test]
    async fn an_uncallable_opponent_discard_leaves_the_card_alone() {
        let mut bot = bot();
        let mut events = vec![
            start_game_4p(0),
            // No 9s in hand, and seat 1 is our shimocha so a chi is impossible.
            start_kyoku_4p_hidden([
                "1m", "3m", "5m", "7m", "9m", "2p", "4p", "6p", "8p", "1s", "3s", "5s", "7s",
            ]),
        ];
        events.extend(seat1_discards("9s"));

        let resp = bot.react(&events).await.unwrap();

        assert!(matches!(resp.action, MjaiEvent::None));
        assert!(
            resp.meta.is_none(),
            "nothing was decided, so nothing should replace the card on screen"
        );
    }

    #[tokio::test]
    async fn native_bot_returns_legal_discard_on_own_tsumo() {
        let mut bot = bot();
        // Feed the opening up to our first draw in one batch (as the manager would).
        let resp = bot.react(&opening()).await.unwrap();
        // On our own tsumo we must act — a discard (or riichi/kan/hora), never None.
        assert!(
            !matches!(resp.action, MjaiEvent::None),
            "bot must act on its own tsumo, got None"
        );
        match resp.action {
            MjaiEvent::Dahai { actor, .. } | MjaiEvent::Reach { actor, .. } => {
                assert_eq!(actor, 0)
            }
            MjaiEvent::Ankan { .. } | MjaiEvent::Kakan { .. } | MjaiEvent::Hora { .. } => {}
            other => panic!("unexpected reply on own turn: {other:?}"),
        }
    }

    #[tokio::test]
    async fn native_bot_passes_when_not_its_turn() {
        let mut bot = bot();
        // Opponent (seat 1) draws and discards; we (seat 0) usually can't act.
        let resp = bot
            .react(&[
                start_game_4p(0),
                start_kyoku_4p(),
                MjaiEvent::Tsumo {
                    actor: 1,
                    pai: "9s".into(),
                },
                MjaiEvent::Dahai {
                    actor: 1,
                    pai: "9s".into(),
                    tsumogiri: true,
                },
            ])
            .await
            .unwrap();
        // Either None (nothing to do) or a legal call — must not be one of our
        // own-turn-only actions.
        assert!(
            !matches!(
                resp.action,
                MjaiEvent::Dahai { .. } | MjaiEvent::Reach { .. }
            ),
            "must not discard on someone else's turn: {:?}",
            resp.action
        );
    }

    // ---------- circuit breaker ----------

    // ---------- live reconfiguration mid-game ----------

    // ---------- API-backed native bot: request shaping ----------

    /// Every reply names the policy that answered it, for the log.
    #[test]
    fn reply_meta_names_the_engine() {
        for (source, wants_epsilon, name) in [
            (DecisionSource::Epsilon, true, "epsilon"),
            (DecisionSource::Cnn, false, "cnn"),
            (DecisionSource::Cnn, true, "cnn-fallback"),
            (DecisionSource::Forced, true, "forced"),
            (DecisionSource::Forced, false, "forced"),
        ] {
            let d = Decision {
                action: BotAction::Pass,
                candidates: vec![(BotAction::Pass, 1.0)],
                logits: vec![],
                forced: source == DecisionSource::Forced,
                values: None,
                source,
            };
            let (_, meta) = local_reply(&d, 0, wants_epsilon);
            assert_eq!(meta.unwrap()["engine"], name);
        }
    }

    #[test]
    fn local_show_meta_lists_top_candidates_with_probs() {
        let cands = vec![
            (
                BotAction::Dahai {
                    pai: "1m".into(),
                    tsumogiri: false,
                },
                0.6f32,
            ),
            (BotAction::Reach { pai: "2p".into() }, 0.3f32),
            (
                BotAction::Dahai {
                    pai: "9s".into(),
                    tsumogiri: true,
                },
                0.1f32,
            ),
        ];
        let meta = build_show_meta(&cands).unwrap();
        assert_eq!(
            meta["show"]["title"], SHOW_TITLE_LOCAL,
            "a local decision must be titled as such"
        );
        let items = meta["show"]["items"].as_array().unwrap();
        assert_eq!(items.len(), 3, "should surface all three candidates");
        assert_eq!(items[0]["label"], "Discard");
        assert_eq!(items[0]["pais"][0], "1m");
        assert_eq!(items[0]["value"], "60%");
        assert_eq!(items[1]["label"], "Riichi");
        assert_eq!(items[1]["pais"][0], "2p");
        assert_eq!(items[1]["value"], "30%");
        assert_eq!(items[2]["pais"][0], "9s");
        assert_eq!(items[2]["value"], "10%");
    }

    /// Regression (#190): declining a call used to produce no card at all, so
    /// the tile kept showing the previous turn's discard advice — live-looking
    /// advice for a decision that was already over. The pass is the decision
    /// here, and its probability against the call it turned down is the whole
    /// point of the card.
    #[test]
    fn local_show_meta_ranks_the_pass_against_the_call_it_declined() {
        let cands = vec![
            (BotAction::Pass, 0.9f32),
            (
                BotAction::Pon {
                    target: 0,
                    pai: "1m".into(),
                    consumed: vec!["1m".into(), "1m".into()],
                },
                0.1f32,
            ),
        ];

        let meta = build_show_meta(&cands).expect("a declined call still has a card to show");
        let items = meta["show"]["items"].as_array().unwrap();
        assert_eq!(items.len(), 2, "both the pass and the pon it beat");
        assert_eq!(items[0]["label"], "Pass");
        assert_eq!(items[0]["type"], "none");
        assert_eq!(items[0]["value"], "90%");
        assert!(
            items[0].get("pais").is_none(),
            "the pass row must draw no tile — it would read as a discard suggestion"
        );
        assert_eq!(items[1]["label"], "Pon");
        assert_eq!(items[1]["value"], "10%");
    }

    /// The other half of #190: a lone pass is *not* a decision. `WaitResponse`
    /// opens for every seat as soon as any seat can claim, and the engine always
    /// offers `Pass` there — so a seat with nothing to claim gets `[Pass]` back.
    /// Showing "Pass 100%" for that would replace the card on every opponent
    /// discard someone *else* could call.
    #[test]
    fn a_lone_pass_is_not_a_decision_point() {
        assert!(
            !is_decision_point(&[]),
            "no legal action at all is not a decision"
        );
        assert!(
            !is_decision_point(&[(BotAction::Pass, 1.0)]),
            "someone else's call window is not our decision"
        );
    }

    #[test]
    fn a_choice_is_a_decision_point() {
        let call_window = [
            (BotAction::Pass, 0.9f32),
            (
                BotAction::Pon {
                    target: 0,
                    pai: "1m".into(),
                    consumed: vec!["1m".into(), "1m".into()],
                },
                0.1f32,
            ),
        ];
        assert!(
            is_decision_point(&call_window),
            "pass vs pon is exactly the decision the card exists to explain"
        );

        // Our own turn: no pass on offer, and even a single forced discard is a
        // decision the player wants to see.
        let forced_discard = [(
            BotAction::Dahai {
                pai: "1m".into(),
                tsumogiri: true,
            },
            1.0f32,
        )];
        assert!(is_decision_point(&forced_discard));
    }
}
