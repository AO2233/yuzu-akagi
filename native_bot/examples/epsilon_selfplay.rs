//! Reconciliation harness for the Epsilon-Prism backend.
//!
//! Plays whole hanchan on riichienv with seat 0 on `Engine::with_epsilon()` and
//! the other seats on the embedded CNN. Every seat sees only its own censored
//! mjai stream (`mjai_log_per_player`), fed through `Engine::feed` exactly as
//! Akagi's `NativeBot` does, and its chosen `BotAction` is mapped back onto
//! riichienv's legal set to step the game. Reports, for seat 0, how many
//! decisions Epsilon answered vs. handed to the CNN, any move that did not map
//! onto the legal set, and per-decision latency.
//!
//! ```text
//! cargo run --release --example epsilon_selfplay -- [players=4] [games=4] [seed=1]
//! ```
//! Needs `runtime/epsilon/` (bridge jar + weights) next to the workspace.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use native_bot::engine::{BotAction, Engine};
use riichienv_core::action::{Action, ActionType};
use riichienv_core::parser::tid_to_mjai;
use riichienv_core::replay::MjaiEvent;
use riichienv_core::rule::GameRule;
use riichienv_core::state::GameState;
use riichienv_core::state_3p::GameState3P;

/// One table, 4p or 3p, behind the handful of calls the harness needs.
enum Table {
    Four(Box<GameState>),
    Three(Box<GameState3P>),
}

impl Table {
    fn done(&self) -> bool {
        match self {
            Table::Four(s) => s.is_done,
            Table::Three(s) => s.is_done,
        }
    }
    fn log(&self, seat: usize) -> &[String] {
        match self {
            Table::Four(s) => &s.mjai_log_per_player[seat],
            Table::Three(s) => &s.mjai_log_per_player[seat],
        }
    }
    fn legal(&mut self, seat: u8) -> Vec<Action> {
        match self {
            Table::Four(s) => s.get_observation(seat).legal_actions_method(),
            Table::Three(s) => s
                .get_observation(seat)
                .legal_actions_method()
                .into_iter()
                .map(|a| a.0)
                .collect(),
        }
    }
    fn step(&mut self, actions: &HashMap<u8, Action>) {
        match self {
            Table::Four(s) => s.step(actions),
            Table::Three(s) => s.step(actions),
        }
    }
    fn scores(&self) -> Vec<i32> {
        match self {
            Table::Four(s) => s.players.iter().map(|p| p.score).collect(),
            Table::Three(s) => s.players.iter().map(|p| p.score).collect(),
        }
    }
}

/// The legal action a bot's `BotAction` stands for.
fn to_legal(a: &BotAction, legal: &[Action]) -> Option<Action> {
    let mjai = |t: &u8| tid_to_mjai(*t);
    let same_set = |x: &[u8], y: &[String]| {
        let mut x: Vec<String> = x.iter().map(mjai).collect();
        let mut y = y.to_vec();
        x.sort();
        y.sort();
        x == y
    };
    let find = |f: &dyn Fn(&Action) -> bool| legal.iter().find(|l| f(l)).cloned();
    match a {
        BotAction::Dahai { pai, .. } => find(&|l| {
            l.action_type == ActionType::Discard && l.tile.as_ref().map(mjai).as_deref() == Some(pai)
        }),
        BotAction::Reach { .. } => find(&|l| l.action_type == ActionType::Riichi),
        BotAction::Pon { consumed, .. } => {
            find(&|l| l.action_type == ActionType::Pon && same_set(&l.consume_tiles, consumed))
        }
        BotAction::Chi { consumed, .. } => {
            find(&|l| l.action_type == ActionType::Chi && same_set(&l.consume_tiles, consumed))
        }
        BotAction::Daiminkan { .. } => find(&|l| l.action_type == ActionType::Daiminkan),
        BotAction::Ankan { consumed } => {
            find(&|l| l.action_type == ActionType::Ankan && same_set(&l.consume_tiles, consumed))
                .or_else(|| find(&|l| l.action_type == ActionType::Ankan))
        }
        BotAction::Kakan { pai, .. } => find(&|l| {
            l.action_type == ActionType::Kakan
                && l.tile.as_ref().map(mjai).map(|m| m.trim_end_matches('r').to_string())
                    == Some(pai.trim_end_matches('r').to_string())
        })
        .or_else(|| find(&|l| l.action_type == ActionType::Kakan)),
        BotAction::Hora { .. } => find(&|l| {
            matches!(l.action_type, ActionType::Tsumo | ActionType::Ron)
        }),
        BotAction::Kyushu => find(&|l| l.action_type == ActionType::KyushuKyuhai),
        BotAction::Kita => find(&|l| l.action_type == ActionType::Kita),
        BotAction::Pass => find(&|l| l.action_type == ActionType::Pass),
    }
}

fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt().with_writer(std::io::stderr).init();
    let args: Vec<u64> = std::env::args()
        .skip(1)
        .filter_map(|a| a.parse().ok())
        .collect();
    let players = args.first().copied().unwrap_or(4) as u8;
    let games = args.get(1).copied().unwrap_or(4);
    let seed0 = args.get(2).copied().unwrap_or(1);

    // Let the sidecar come up before the first game (as Akagi does at its
    // first start_game, it starts in the background; here we just wait).
    let probe = native_bot::defaults::policy_engine(players, 0, true)?;
    anyhow::ensure!(probe.uses_epsilon(), "runtime/epsilon is not installed");
    drop(probe);
    let waited = Instant::now();
    while native_bot::epsilon::device().is_none() && waited.elapsed() < Duration::from_secs(180) {
        std::thread::sleep(Duration::from_millis(200));
    }
    println!(
        "sidecar device={:?} after {:.1}s",
        native_bot::epsilon::device(),
        waited.elapsed().as_secs_f64()
    );

    let mut total_answered = 0;
    let mut total_fallback = 0;
    let mut unmapped = 0;
    let mut decisions = 0u32;
    let mut latency = Duration::ZERO;
    let mut worst = Duration::ZERO;
    let mut placements = vec![0u32; players as usize];
    let mut point_diff = 0f64;

    for g in 0..games {
        let rule = GameRule::default_tenhou();
        let mut table = if players == 3 {
            Table::Three(Box::new(GameState3P::new(2, false, Some(seed0 + g), 0, rule)))
        } else {
            Table::Four(Box::new(GameState::new(2, false, Some(seed0 + g), 0, rule)))
        };
        // Epsilon rotates through the seats so the starting dealer is not
        // always the same side.
        let eps_seat = (g % players as u64) as u8;
        let mut bots: Vec<Engine> = (0..players)
            .map(|s| {
                if s == eps_seat {
                    native_bot::defaults::policy_engine(players, s, true)
                } else {
                    native_bot::defaults::engine(players, s)
                }
            })
            .collect::<anyhow::Result<_>>()?;
        let mut cursor = vec![0usize; players as usize];
        let mut steps = 0;
        while !table.done() && steps < 20_000 {
            steps += 1;
            let mut actions = HashMap::new();
            for seat in 0..players {
                let legal = table.legal(seat);
                // Feed this seat's new events, as Akagi does each batch.
                let log = table.log(seat as usize).to_vec();
                for line in &log[cursor[seat as usize]..] {
                    if let Ok(ev) = serde_json::from_str::<MjaiEvent>(line) {
                        bots[seat as usize].feed(ev);
                    }
                }
                cursor[seat as usize] = log.len();
                if legal.is_empty() {
                    continue;
                }
                let t = Instant::now();
                let decision = bots[seat as usize].decide()?;
                let took = t.elapsed();
                let chosen = decision
                    .as_ref()
                    .and_then(|d| to_legal(&d.action, &legal));
                if seat == eps_seat && decision.is_some() && legal.len() > 1 {
                    decisions += 1;
                    latency += took;
                    worst = worst.max(took);
                }
                let action = match chosen {
                    Some(a) => a,
                    None => {
                        if seat == eps_seat {
                            unmapped += 1;
                            eprintln!(
                                "game {g}: seat 0 move {:?} not in legal set {:?}",
                                decision.map(|d| d.action),
                                legal
                            );
                        }
                        legal
                            .iter()
                            .find(|a| a.action_type == ActionType::Pass)
                            .cloned()
                            .unwrap_or_else(|| legal[0].clone())
                    }
                };
                actions.insert(seat, action);
            }
            table.step(&actions);
        }
        let stats = bots[eps_seat as usize].epsilon_stats();
        total_answered += stats.answered;
        total_fallback += stats.fell_back;
        let scores = table.scores();
        let me = scores[eps_seat as usize];
        // Ties go to the earlier seat, as on Tenhou.
        let rank = scores
            .iter()
            .enumerate()
            .filter(|&(i, &s)| s > me || (s == me && i < eps_seat as usize))
            .count();
        placements[rank] += 1;
        let others = (scores.iter().sum::<i32>() - me) as f64 / (players as f64 - 1.0);
        point_diff += me as f64 - others;
        println!(
            "game {g}: eps_seat={eps_seat} rank={} done={} steps={steps} scores={scores:?} epsilon answered={} fallback={}",
            rank + 1,
            table.done(),
            stats.answered,
            stats.fell_back
        );
    }
    println!(
        "TOTAL {players}p games={games}: seat0 decisions={decisions} epsilon answered={total_answered} \
         fallback={total_fallback} unmapped={unmapped} placements(epsilon)={placements:?} \
         point_diff_vs_cnn_avg={:.0} mean={:.1}ms worst={:.1}ms",
        point_diff / games as f64,
        latency.as_secs_f64() * 1000.0 / decisions.max(1) as f64,
        worst.as_secs_f64() * 1000.0
    );
    Ok(())
}
