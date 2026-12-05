//! Open-hand tenpai-rate estimate.
//!
//! Source: the mahjong-helper Go `tenpai_rate.go`. Closed (dama) hands
//! are approximated by the turn count; open hands look up
//! `data::tenpai::rate(melds, turn, tedashi)`.

use super::data::tenpai;
use super::hand::{Meld34, Meld34Kind};

/// Estimate tenpai rate (0..100) for an opponent.
///
/// `melds` — opponent's open + concealed melds.
/// `discard_count` — how many tiles they've discarded so far.
/// `meld_discards_at` — discard index at each chi/pon/daiminkan (the discard
/// made with the call), in order; empty when the timing is unknown.
/// `tedashi` — per-discard hand-cut flags (false = tsumogiri).
pub fn estimate(
    melds: &[Meld34],
    discard_count: usize,
    meld_discards_at: &[usize],
    tedashi: &[bool],
) -> f64 {
    let opened: Vec<&Meld34> = melds
        .iter()
        .filter(|m| !matches!(m.kind, Meld34Kind::Ankan))
        .collect();
    let is_open = !opened.is_empty();
    if !is_open {
        // Damaten heuristic — closer to "turn count" early on.
        return discard_count as f64;
    }
    if opened.len() >= 4 {
        return 100.0;
    }
    tenpai::rate(opened.len(), discard_count, tedashi_after_last_call(meld_discards_at, tedashi))
}

/// Hand-cut discards after the last call, not counting the discard made with
/// the call itself (always a hand cut). Unknown timing counts none: the
/// table's lowest row for that turn, rather than every hand cut of the hand.
pub fn tedashi_after_last_call(meld_discards_at: &[usize], tedashi: &[bool]) -> usize {
    match meld_discards_at.last() {
        Some(&at) => tedashi.iter().skip(at + 1).filter(|&&b| b).count(),
        None => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analysis::hand::Meld34Kind;
    use crate::analysis::tile::Tile34;

    fn pon(tile: &str) -> Meld34 {
        Meld34 {
            kind: Meld34Kind::Pon,
            tiles: vec![Tile34::from_mjai(tile).unwrap()],
            called_tile: Some(Tile34::from_mjai(tile).unwrap()),
            from_who: Some(2),
            aka_count: 0,
        }
    }

    #[test]
    fn tedashi_counts_only_after_the_last_call() {
        // Hand cuts before the second call and the call's own discard don't count.
        let flags = [true, true, true, false, true, true, false, true];
        assert_eq!(tedashi_after_last_call(&[1, 4], &flags), 2);
        assert_eq!(tedashi_after_last_call(&[], &flags), 0);
    }

    #[test]
    fn dama_returns_turn_count() {
        let r = estimate(&[], 7, &[], &[]);
        assert_eq!(r, 7.0);
    }

    #[test]
    fn one_meld_turn_5_tedashi_2() {
        let r = estimate(&[pon("E")], 5, &[1], &[true, true, true, true, false]);
        assert!((r - 19.88).abs() < 1e-6);
    }

    #[test]
    fn ankan_only_counts_as_dama() {
        // Ankan does not make the hand "naki" for tenpai-rate purposes —
        // riichi-after-ankan stays a dama heuristic.
        let ankan = Meld34 {
            kind: Meld34Kind::Ankan,
            tiles: vec![Tile34::from_mjai("E").unwrap()],
            called_tile: None,
            from_who: None,
            aka_count: 0,
        };
        let r = estimate(&[ankan], 7, &[], &[]);
        assert_eq!(r, 7.0);
    }

    #[test]
    fn four_open_melds_means_definitely_tenpai() {
        let r = estimate(&[pon("E"), pon("S"), pon("W"), pon("N")], 5, &[], &[]);
        assert_eq!(r, 100.0);
    }
}
