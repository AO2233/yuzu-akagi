//! Analysis engine — Rust port of the mahjong-helper Go `util/` package.
//!
//! Phase 1 (current): tiles, hand input, shanten, per-tile waits.
//! Later phases add Hand13/Hand14 search, agari rate, point expectation,
//! and the risk engine. See `README.md` in this directory for the
//! contributor-facing layout.
//!
//! ## License note
//!
//! Algorithms and numerical tables are facts and are not subject to
//! copyright. The mahjong-helper Go source is consulted for behaviour
//! but not copied verbatim. See `README.md`.

pub mod agari_rate;
pub mod data;
pub mod hand;
pub mod improves;
pub mod result;
pub mod risk;
pub mod runner;
pub mod score;
pub mod search;
pub mod shanten;
pub mod snapshot_adapter;
pub mod tenpai_rate;
pub mod tile;
pub mod waits;

pub use hand::{Counts34, Meld34, Meld34Kind, OpponentInfo, PlayerInfo34};
pub use improves::analyze_13;
pub use result::{
    AnalysisResult, DiscardCandidate, Hand13Result, Hand14Result, HandState, OpponentRisk, WaitInfo,
};
pub use risk::RiskVec;
pub use search::analyze_14;
pub use shanten::{shanten, Shanten};
pub use tile::{Tile34, TILE_COUNT};
pub use waits::{waits, Waits};

/// Top-level dispatch.
///
/// 13-tile state → `Hand13Result` populated, `hand14 = None`.
/// 14-tile state → `Hand14Result` populated, `hand13 = None`.
/// In both cases opponents + mixed risk + best defence discard are filled in.
pub fn analyze(info: &PlayerInfo34) -> AnalysisResult {
    let s = shanten::shanten(info);
    let (state, hand13, hand14) = if info.is_drawing_state() {
        (HandState::Wait13, Some(analyze_13(info)), None)
    } else {
        (HandState::Discard14, None, Some(analyze_14(info)))
    };

    // Opponent risk fan-out.
    let opp_vecs: Vec<risk::OpponentRiskVec> = info
        .opponents
        .iter()
        .map(|op| risk::for_opponent(info, op))
        .collect();
    let mixed = risk::mixed_risk(&opp_vecs);

    let opponents: Vec<OpponentRisk> = opp_vecs
        .iter()
        .zip(info.opponents.iter())
        .map(|(v, src)| OpponentRisk {
            seat: v.seat,
            tenpai_rate: v.tenpai_rate,
            risk: v.risk.to_vec(),
            is_riichi: src.is_riichi,
        })
        .collect();

    let best_attack = hand14
        .as_ref()
        .and_then(|h| h.maintain.first())
        .map(|c| c.discard.clone());
    let best_defence_idx = risk::best_defence(&info.hand, &mixed);
    let best_defence = best_defence_idx.map(|i| Tile34(i).to_mjai().to_string());

    AnalysisResult {
        seat: info.seat,
        turn: info.turn,
        shanten: s,
        state,
        hand13,
        hand14,
        opponents,
        mixed_risk: mixed.to_vec(),
        best_attack_discard: best_attack,
        best_defence_discard: best_defence,
        reading: None,
    }
}

/// Replace the rule-based opponent numbers with Epsilon's reading: each
/// opponent's tenpai rate and per-tile risk become Epsilon's P(tenpai) and
/// P(they can ron this tile) in %, the mixed risk becomes P(anyone can ron
/// it), and the best defence follows. Unlike the table's risk, which is a
/// deal-in index given tenpai, these are plain probabilities. A reading that
/// does not cover every opponent changes nothing.
pub fn apply_reading(
    result: &mut AnalysisResult,
    hand: &Counts34,
    reading: &[native_bot::epsilon::OpponentReading],
) {
    let find = |seat: u8| {
        reading
            .iter()
            .find(|r| r.seat == seat && r.danger.len() == TILE_COUNT)
    };
    // A reading for another table or seat, or a partial one: keep the table.
    if result.opponents.is_empty() || result.opponents.iter().any(|op| find(op.seat).is_none()) {
        return;
    }
    let mut safe = [1.0f64; TILE_COUNT];
    for op in result.opponents.iter_mut() {
        let r = find(op.seat).expect("checked above");
        op.tenpai_rate = 100.0 * r.tenpai as f64;
        op.risk = r.danger.iter().map(|&d| 100.0 * d as f64).collect();
        for (s, &d) in safe.iter_mut().zip(&r.danger) {
            *s *= 1.0 - d as f64;
        }
    }
    let mixed: RiskVec = std::array::from_fn(|i| 100.0 * (1.0 - safe[i]));
    result.mixed_risk = mixed.to_vec();
    result.best_defence_discard =
        risk::best_defence(hand, &mixed).map(|i| Tile34(i).to_mjai().to_string());
    result.reading = Some(reading.to_vec());
}

#[cfg(test)]
mod reading_tests {
    use super::*;
    use native_bot::epsilon::OpponentReading;

    fn reading(seat: u8, tenpai: f32, danger_at: usize, d: f32) -> OpponentReading {
        let mut danger = vec![0.0; TILE_COUNT];
        danger[danger_at] = d;
        OpponentReading {
            seat,
            tenpai,
            shanten: vec![tenpai, 1.0 - tenpai, 0.0, 0.0],
            waits: vec![0.0; TILE_COUNT],
            danger,
            danger_points: vec![3900.0; TILE_COUNT],
        }
    }

    fn base() -> (AnalysisResult, Counts34) {
        let mut info = hand::PlayerInfo34Builder::new()
            .add_many(&["1m", "2m", "3m", "4p", "5p", "6p", "7s", "8s", "9s", "E", "E", "S", "W", "N"])
            .build();
        info.opponents = (1..4u8)
            .map(|seat| OpponentInfo {
                seat,
                jikaze: Tile34(tile::HONOR_E + seat),
                ..Default::default()
            })
            .collect();
        (analyze(&info), info.hand)
    }

    #[test]
    fn reading_replaces_the_table() {
        let (mut r, hand) = base();
        let seats: Vec<u8> = r.opponents.iter().map(|o| o.seat).collect();
        assert_eq!(seats.len(), 3);
        // Everyone can ron N (index 30) a little; the first opponent can ron 1m.
        let reading: Vec<_> = seats
            .iter()
            .enumerate()
            .map(|(k, &s)| {
                let mut x = reading(s, 0.5, 30, 0.1);
                if k == 0 {
                    x.danger[0] = 0.3;
                }
                x
            })
            .collect();
        apply_reading(&mut r, &hand, &reading);
        assert_eq!(r.opponents[0].tenpai_rate, 50.0);
        assert!((r.opponents[0].risk[0] - 30.0).abs() < 1e-4);
        let any_n = 100.0 * (1.0 - 0.9f64.powi(3));
        assert!((r.mixed_risk[30] - any_n).abs() < 1e-3, "{}", r.mixed_risk[30]);
        assert_eq!(r.mixed_risk[9], 0.0);
        assert!(r.reading.is_some());
        // 1m and N are the risky tiles; the safest held tile is anything else.
        let best = r.best_defence_discard.unwrap();
        assert!(best != "1m" && best != "N", "{best}");
    }

    #[test]
    fn partial_reading_keeps_the_table() {
        let (mut r, hand) = base();
        let before = r.mixed_risk.clone();
        let seat = r.opponents[0].seat;
        apply_reading(&mut r, &hand, &[reading(seat, 0.9, 0, 0.5)]);
        assert_eq!(r.mixed_risk, before);
        assert!(r.reading.is_none());
    }
}
