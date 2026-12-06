//! Research: the UI's rule-based risk (mahjong-helper port) on positions dumped by epsilon's
//! `DangerCalibMain` (`OUT.bin.jsonl`, one public state per line, observer = seat 0).
//!
//! Output, one line per input line: for each opponent (relative seat 1..), its tenpai rate (%) and the
//! 34 risk values, then the 34 mixed values; all space-separated.
//!
//! `cargo run --release --example risk_dump < OUT.bin.jsonl > OUT.risk`

use std::io::{BufRead, BufWriter, Write};

use akagi::analysis::hand::{five_suit, Meld34, Meld34Kind, OpponentInfo, PlayerInfo34};
use akagi::analysis::risk;
use akagi::analysis::tile::{Tile34, HONOR_E, TILE_COUNT};
use serde_json::Value;

fn ints(v: &Value) -> Vec<i64> {
    v.as_array().unwrap().iter().map(|x| x.as_i64().unwrap()).collect()
}

fn tiles(v: &Value) -> Vec<Tile34> {
    ints(v).into_iter().map(|t| Tile34(t as u8)).collect()
}

fn meld(m: &Value, np: u8, owner: u8) -> Meld34 {
    let base = m["base"].as_i64().unwrap() as u8;
    let called = m["called"].as_i64().unwrap() as u8;
    let from = m["from"].as_i64().unwrap();
    let (kind, tiles) = match m["k"].as_str().unwrap() {
        "CHI" => (Meld34Kind::Chi, vec![Tile34(base), Tile34(base + 1), Tile34(base + 2)]),
        "PON" => (Meld34Kind::Pon, vec![Tile34(base)]),
        "DAIMINKAN" => (Meld34Kind::Daiminkan, vec![Tile34(base)]),
        "ANKAN" => (Meld34Kind::Ankan, vec![Tile34(base)]),
        "KAKAN" => (Meld34Kind::Kakan, vec![Tile34(base)]),
        other => panic!("meld kind {other}"),
    };
    let _ = (np, owner);
    Meld34 {
        kind,
        tiles,
        called_tile: (from >= 0).then_some(Tile34(called)),
        from_who: (from >= 0).then_some(from as u8),
        aka_count: m["red"].as_i64().unwrap() as u8,
    }
}

fn wind(seat: u8, dealer: u8, np: u8) -> Tile34 {
    Tile34(HONOR_E + (seat + np - dealer) % np)
}

fn main() {
    let stdin = std::io::stdin();
    let mut out = BufWriter::new(std::io::stdout());
    for line in stdin.lock().lines() {
        let line = line.unwrap();
        let s: Value = serde_json::from_str(&line).unwrap();
        let np = s["np"].as_i64().unwrap() as u8;
        let dealer = s["dealer"].as_i64().unwrap() as u8;
        let mut hand = [0u8; TILE_COUNT];
        for (i, c) in ints(&s["hand"]).into_iter().enumerate() {
            hand[i] = c as u8;
        }
        let aka = ints(&s["aka"]);
        let hand_aka = [aka[0] as u8, aka[1] as u8, aka[2] as u8];
        let players = s["players"].as_array().unwrap();
        let melds_of = |p: usize| -> Vec<Meld34> {
            players[p]["m"].as_array().unwrap().iter().map(|m| meld(m, np, p as u8)).collect()
        };
        let own_melds = melds_of(0);
        let opponents: Vec<OpponentInfo> = (1..np as usize)
            .map(|p| {
                let pl = &players[p];
                let r = pl["r"].as_i64().unwrap();
                OpponentInfo {
                    seat: p as u8,
                    discards: tiles(&pl["d"]),
                    tedashi: ints(&pl["t"]).into_iter().map(|x| x == 1).collect(),
                    melds: melds_of(p),
                    is_riichi: r >= 0,
                    riichi_turn: (r >= 0).then_some(r as u8),
                    // as the UI does (snapshot_adapter): no ippatsu, no called_from
                    can_ippatsu: false,
                    jikaze: wind(p as u8, dealer, np),
                    called_from: vec![],
                    meld_discards_at: ints(&pl["ma"]).into_iter().map(|x| x as usize).collect(),
                }
            })
            .collect();
        let own_discards = tiles(&players[0]["d"]);
        let _ = five_suit;
        let info = PlayerInfo34 {
            num_players: np,
            seat: 0,
            hand,
            melds: own_melds.clone(),
            aka_count: hand_aka.iter().sum::<u8>() + own_melds.iter().map(|m| m.aka_count).sum::<u8>(),
            hand_aka,
            kita_count: s["kita"].as_i64().unwrap() as u8,
            dora_indicators: tiles(&s["dora"]),
            bakaze: Tile34(s["bakaze"].as_i64().unwrap() as u8),
            jikaze: wind(0, dealer, np),
            turn: own_discards.len() as u8,
            opponents: opponents.clone(),
            left_tiles: None,
            own_discards,
        };
        let vecs: Vec<_> = info.opponents.iter().map(|op| risk::for_opponent(&info, op)).collect();
        let mixed = risk::mixed_risk(&vecs);
        let mut fields: Vec<String> = Vec::with_capacity(np as usize * 35 + 34);
        for v in &vecs {
            fields.push(format!("{:.4}", v.tenpai_rate));
            fields.extend(v.risk.iter().map(|x| format!("{:.5}", x)));
        }
        fields.extend(mixed.iter().map(|x| format!("{:.5}", x)));
        writeln!(out, "{}", fields.join(" ")).unwrap();
    }
}
