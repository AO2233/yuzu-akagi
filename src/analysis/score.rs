//! Score / point expectation.
//!
//! Wraps `riichienv-core::HandEvaluator::calc` to compute ron-point estimates
//! for a tenpai hand. We probe each wait tile under two conditions:
//!   - dama (no riichi),
//!   - riichi (closed hands only).
//!
//! Dora indicators, red fives (hand and melds) and, in 3p, kita all count;
//! 3p hands go through riichienv's sanma evaluator (1m→9m dora, nukidora).
//! Ura-dora is ignored (no information at decision time), and the winning
//! tile is taken as a plain five: whether it would be red is unknown, so the
//! estimate stays on the low side. Yakuhai-only correctness depends on
//! round/seat winds being passed through.
//!
//! riichienv reads red fives from 136-tile ids: offset 0 of 5m/5p/5s (ids
//! 16/52/88) is red. Every id built here keeps off offset 0 unless the tile
//! really is red.

use riichienv_core::hand_evaluator::HandEvaluator;
use riichienv_core::hand_evaluator_3p::HandEvaluator3P;
use riichienv_core::types::{Conditions, Meld as RiMeld, MeldType as RiMeldType, WinResult, Wind};

use super::hand::{five_suit, Meld34, Meld34Kind, PlayerInfo34};
use super::tile::{Tile34, HONOR_BASE};
use super::waits::Waits;

/// Per-wait point breakdown returned by [`expectation`].
#[derive(Debug, Clone, Default)]
pub struct ScoreEstimate {
    /// Average dama (no riichi) ron point, weighted by remaining-tile count.
    pub dama_point: f64,
    /// Average riichi ron point. Zero if the hand is open.
    pub riichi_point: f64,
    /// Yaku ids encountered across all waits (union, deduplicated).
    pub yaku_ids: Vec<u32>,
    /// Whether at least one wait produces a valid (≥1 han) winning hand.
    pub has_yaku: bool,
}

fn wind_from_tile(tile: Tile34) -> Wind {
    let off = tile.idx().saturating_sub(HONOR_BASE);
    Wind::from(off)
}

/// 136-tile ids for `n` copies of tile-34 `idx`, the first `red` of them red.
/// Plain copies use offsets 1..=3 for fives (never the red id) and 0..=3
/// otherwise.
fn ids_136(idx: u8, n: u8, red: u8) -> Vec<u8> {
    let five = five_suit(idx).is_some();
    let red = if five { red.min(1).min(n) } else { 0 };
    let mut out = Vec::with_capacity(n as usize);
    if red == 1 {
        out.push(idx * 4);
    }
    let plain: &[u8] = if five { &[1, 2, 3, 0] } else { &[0, 1, 2, 3] };
    for &off in plain.iter().take((n - red) as usize) {
        out.push(idx * 4 + off);
    }
    out
}

fn meld_to_riichienv(m: &Meld34) -> RiMeld {
    let mt = match m.kind {
        Meld34Kind::Chi => RiMeldType::Chi,
        Meld34Kind::Pon => RiMeldType::Pon,
        Meld34Kind::Daiminkan => RiMeldType::Daiminkan,
        Meld34Kind::Ankan => RiMeldType::Ankan,
        Meld34Kind::Kakan => RiMeldType::Kakan,
    };
    let tiles_136: Vec<u8> = match m.kind {
        // Distinct tiles; at most one is a five.
        Meld34Kind::Chi => m.tiles.iter().flat_map(|t| ids_136(t.idx(), 1, m.aka_count)).collect(),
        _ => m
            .tiles
            .first()
            .map(|t| ids_136(t.idx(), m.tile_count(), m.aka_count))
            .unwrap_or_default(),
    };
    let opened = !matches!(m.kind, Meld34Kind::Ankan);
    // The claimed tile's id, taken from the meld itself so it agrees on red.
    let called_136 = m
        .called_tile
        .filter(|_| opened)
        .and_then(|c| tiles_136.iter().copied().find(|&id| id / 4 == c.idx()));
    RiMeld::new(
        mt,
        tiles_136,
        opened,
        m.from_who.map(|w| w as i8).unwrap_or(-1),
        called_136,
    )
}

enum Evaluator {
    Four(HandEvaluator),
    Three(HandEvaluator3P),
}

impl Evaluator {
    fn calc(&self, win_tile: u8, dora: Vec<u8>, cond: Conditions) -> WinResult {
        match self {
            Evaluator::Four(e) => e.calc(win_tile, dora, vec![], Some(cond)),
            Evaluator::Three(e) => e.calc(win_tile, dora, vec![], Some(cond)),
        }
    }
}

fn build_evaluator(info: &PlayerInfo34) -> Evaluator {
    let mut tiles_136: Vec<u8> = Vec::new();
    for (idx, &count) in info.hand.iter().enumerate() {
        let idx = idx as u8;
        let red = five_suit(idx).map(|s| info.hand_aka[s]).unwrap_or(0);
        tiles_136.extend(ids_136(idx, count, red));
    }
    let melds: Vec<RiMeld> = info.melds.iter().map(meld_to_riichienv).collect();
    if info.num_players == 3 {
        Evaluator::Three(HandEvaluator3P::new(tiles_136, melds))
    } else {
        Evaluator::Four(HandEvaluator::new(tiles_136, melds))
    }
}

/// Compute the point expectation across the wait set.
pub fn expectation(info: &PlayerInfo34, waits: &Waits, allow_riichi: bool) -> ScoreEstimate {
    if waits.is_empty() {
        return ScoreEstimate::default();
    }
    let dora_indicators_136: Vec<u8> = info.dora_indicators.iter().map(|t| t.idx() * 4).collect();
    let evaluator = build_evaluator(info);

    let is_open = info
        .melds
        .iter()
        .any(|m| !matches!(m.kind, Meld34Kind::Ankan));
    let round_wind = wind_from_tile(info.bakaze);
    let player_wind = wind_from_tile(info.jikaze);
    let sanma = info.num_players == 3;
    let base = Conditions {
        kita_count: if sanma { info.kita_count } else { 0 },
        is_sanma: sanma,
        num_players: if sanma { 3 } else { 4 },
        ..Conditions::default()
    };

    let mut sum_dama = 0.0f64;
    let mut sum_riichi = 0.0f64;
    let mut total_w = 0u32;
    let mut yaku_set: std::collections::BTreeSet<u32> = Default::default();
    let mut has_yaku = false;

    for (tile, left) in waits.iter() {
        if left == 0 {
            continue;
        }
        // A plain copy of the winning tile (see the module note on red).
        let win_tile_136 = ids_136(tile, 1, 0)[0];

        let cond_dama = Conditions {
            round_wind,
            player_wind,
            tsumo: false,
            ..base.clone()
        };
        let res_dama = evaluator.calc(win_tile_136, dora_indicators_136.clone(), cond_dama);

        let dama_pt = if res_dama.is_win {
            res_dama.ron_agari as f64
        } else {
            0.0
        };

        let mut riichi_pt = 0.0f64;
        if !is_open && allow_riichi {
            let cond_riichi = Conditions {
                round_wind,
                player_wind,
                tsumo: false,
                riichi: true,
                ..base.clone()
            };
            let res_riichi = evaluator.calc(win_tile_136, dora_indicators_136.clone(), cond_riichi);
            if res_riichi.is_win {
                riichi_pt = res_riichi.ron_agari as f64;
                for y in &res_riichi.yaku {
                    yaku_set.insert(*y);
                }
                has_yaku = true;
            }
        }

        if res_dama.is_win {
            for y in &res_dama.yaku {
                yaku_set.insert(*y);
            }
            has_yaku = true;
        }

        let w = left as u32;
        sum_dama += dama_pt * w as f64;
        sum_riichi += riichi_pt * w as f64;
        total_w += w;
    }

    if total_w == 0 {
        return ScoreEstimate::default();
    }

    ScoreEstimate {
        dama_point: sum_dama / total_w as f64,
        riichi_point: sum_riichi / total_w as f64,
        yaku_ids: yaku_set.into_iter().collect(),
        has_yaku,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analysis::hand::PlayerInfo34Builder;
    use crate::analysis::tile::Tile34;
    use crate::analysis::waits::Waits;

    #[test]
    fn riichi_strictly_increases_over_dama_for_closed_hand() {
        // Pinfu shape — both dama and riichi should produce positive ron points,
        // and riichi should pay strictly more (extra han from the riichi yaku).
        // Using 1m1m pair (yakuless) + ryanmen wait on 5p/8p.
        let info = PlayerInfo34Builder::new()
            .add_many(&[
                "1m", "1m", "2m", "3m", "4m", "2p", "3p", "4p", "6p", "7p", "2s", "3s", "4s",
            ])
            .build();
        let mut waits = Waits::new();
        waits.insert(Tile34::from_mjai("5p").unwrap().idx(), 4);
        waits.insert(Tile34::from_mjai("8p").unwrap().idx(), 4);
        let est = expectation(&info, &waits, true);
        assert!(est.dama_point > 0.0, "dama_point={}", est.dama_point);
        assert!(
            est.riichi_point > est.dama_point,
            "riichi {} should beat dama {}",
            est.riichi_point,
            est.dama_point
        );
    }

    #[test]
    fn empty_waits_zero() {
        let info = PlayerInfo34Builder::new().build();
        let waits = Waits::new();
        let est = expectation(&info, &waits, true);
        assert_eq!(est.dama_point, 0.0);
        assert_eq!(est.riichi_point, 0.0);
    }

    fn waits_on(tile: &str) -> Waits {
        let mut w = Waits::new();
        w.insert(Tile34::from_mjai(tile).unwrap().idx(), 4);
        w
    }

    // 234m 234p 67p 234s 99s: closed ryanmen on 5p/8p.
    const RYANMEN_58P: [&str; 13] = ["2m", "3m", "4m", "2p", "3p", "4p", "6p", "7p", "2s", "3s", "4s", "9s", "9s"];

    #[test]
    fn winning_on_a_five_is_not_a_red_five() {
        let info = PlayerInfo34Builder::new().add_many(&RYANMEN_58P).build();
        let on5 = expectation(&info, &waits_on("5p"), true);
        let on8 = expectation(&info, &waits_on("8p"), true);
        assert!(on5.riichi_point > 0.0);
        assert_eq!(on5.riichi_point, on8.riichi_point, "5p wait must not gain an aka han");
    }

    #[test]
    fn red_five_in_hand_counts_once() {
        let mut tiles = RYANMEN_58P;
        tiles[0] = "5mr"; // 5m 3m 4m → still a run
        let plain = PlayerInfo34Builder::new().add_many(&["5m", "3m", "4m", "2p", "3p", "4p", "6p", "7p", "2s", "3s", "4s", "9s", "9s"]).build();
        let red = PlayerInfo34Builder::new().add_many(&tiles).build();
        let p = expectation(&plain, &waits_on("8p"), true).riichi_point;
        let r = expectation(&red, &waits_on("8p"), true).riichi_point;
        assert!(r > p, "red {r} vs plain {p}");
    }

    fn pon_5p(aka: u8) -> Meld34 {
        let t = Tile34::from_mjai("5p").unwrap();
        Meld34 { kind: Meld34Kind::Pon, tiles: vec![t], called_tile: Some(t), from_who: Some(2), aka_count: aka }
    }

    #[test]
    fn plain_five_pon_carries_no_red() {
        // Haku pair + pon of 5p; tanki on haku would be yakuless, so wait on a
        // haku shanpon: 11s + PP → yakuhai when it lands on P.
        let hand = ["2m", "3m", "4m", "6s", "7s", "8s", "1s", "1s", "P", "P"];
        let plain = PlayerInfo34Builder::new().add_many(&hand).meld(pon_5p(0)).build();
        let red = PlayerInfo34Builder::new().add_many(&hand).meld(pon_5p(1)).build();
        let p = expectation(&plain, &waits_on("P"), false).dama_point;
        let r = expectation(&red, &waits_on("P"), false).dama_point;
        assert!(p > 0.0);
        assert!(r > p, "a red five in the pon adds a han: red {r} vs plain {p}");
    }

    // 3p-legal closed hand: 99m 123p 456p 789p 23s, waiting 1s/4s.
    const SANMA: [&str; 13] = ["9m", "9m", "1p", "2p", "3p", "4p", "5p", "6p", "7p", "8p", "9p", "2s", "3s"];

    fn sanma(dora: &str, kita: u8) -> f64 {
        let mut info = PlayerInfo34Builder::new().add_many(&SANMA).build();
        info.num_players = 3;
        info.kita_count = kita;
        info.dora_indicators = vec![Tile34::from_mjai(dora).unwrap()];
        expectation(&info, &waits_on("4s"), true).riichi_point
    }

    #[test]
    fn sanma_1m_indicator_points_at_9m() {
        // Indicator 1m → dora 9m (we hold two); indicator E → S (none held).
        assert!(sanma("1m", 0) > sanma("E", 0), "{} vs {}", sanma("1m", 0), sanma("E", 0));
    }

    #[test]
    fn sanma_kita_counts_as_dora() {
        assert!(sanma("E", 2) > sanma("E", 0), "{} vs {}", sanma("E", 2), sanma("E", 0));
    }
}
