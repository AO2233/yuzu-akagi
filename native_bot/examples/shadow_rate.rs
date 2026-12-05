//! Rate a recorded game with Epsilon as an observer ([`Shadow`]), the way the
//! bot manager does when another bot plays: every event goes in, and at each
//! of our draws Epsilon's best option and its final-rank chances come out.
//!
//! ```text
//! AKAGI_EPSILON_DIR=…/runtime/epsilon cargo run --release --example shadow_rate -- GAME.mjai.jsonl [east_only]
//! ```

use std::time::{Duration, Instant};

use native_bot::epsilon::{self, Shadow};
use native_bot::mjai_compat::parse_line;
use riichienv_core::replay::MjaiEvent;
use serde_json::Value;

fn main() {
    let mut args = std::env::args().skip(1);
    let path = args.next().expect("usage: shadow_rate GAME.mjai.jsonl [east_only]");
    let east_only = args.next().as_deref() == Some("east_only");
    let text = std::fs::read_to_string(&path).expect("read the log");
    let first: Value = serde_json::from_str(text.lines().next().expect("empty log")).expect("start_game");
    let players = first["num_players"].as_u64().unwrap_or(4) as u8;
    let seat = first["id"].as_u64().expect("start_game without id") as u8;

    let mut shadow = Shadow::new(players, seat, east_only).expect("Epsilon is not installed");
    let t0 = Instant::now();
    while epsilon::device().is_none() {
        assert!(t0.elapsed() < Duration::from_secs(180), "the sidecar did not start");
        std::thread::sleep(Duration::from_millis(500));
    }
    println!("{players}p, seat {seat}, sidecar ready in {:.1}s", t0.elapsed().as_secs_f64());

    let (mut rated, mut asked, mut slowest) = (0, 0, Duration::ZERO);
    let (mut stood, mut others, mut slowest_standing) = (0, 0, Duration::ZERO);
    let mut round = String::new();
    for line in text.lines() {
        let Some(ev) = parse_line(line, players) else { continue };
        if let MjaiEvent::StartKyoku { bakaze, kyoku, scores, .. } = &ev {
            round = format!("{bakaze:?}{kyoku} {scores:?}");
        }
        let ours = matches!(&ev, MjaiEvent::Tsumo { actor, .. } if *actor as u8 == seat);
        let their_discard = matches!(&ev, MjaiEvent::Dahai { actor, .. } if *actor as u8 != seat)
            || matches!(&ev, MjaiEvent::Hora { .. } | MjaiEvent::Ryukyoku { .. });
        shadow.note(ev);
        if their_discard {
            // As the bot manager does: our standing after another seat's
            // discard (None when we could call it: that is a decision).
            others += 1;
            let t = Instant::now();
            let s = shadow.standing();
            slowest_standing = slowest_standing.max(t.elapsed());
            if let Some((rank, settle)) = s {
                stood += 1;
                if settle {
                    println!("{round:40} settled: {rank:?}");
                } else if stood % 40 == 1 {
                    println!("{round:40} standing after a discard: {rank:?}");
                }
            }
        }
        if !ours {
            continue;
        }
        asked += 1;
        let t = Instant::now();
        let values = shadow.values();
        slowest = slowest.max(t.elapsed());
        let Some(values) = values else { continue };
        rated += 1;
        let cands = values["cands"].as_array().cloned().unwrap_or_default();
        let best = cands
            .iter()
            .max_by(|a, b| a["v"].as_f64().partial_cmp(&b["v"].as_f64()).unwrap())
            .cloned()
            .unwrap_or(Value::Null);
        if rated % 8 == 1 {
            println!(
                "{round:40} best {:>5} {:<4} rank {}",
                best["type"].as_str().unwrap_or("?"),
                best["pai"].as_str().unwrap_or(""),
                best["rank"]
            );
        }
    }
    println!("rated {rated} of {asked} draws; slowest answer {slowest:?}");
    println!("standings after {stood} of {others} discards of the others; slowest {slowest_standing:?}");
    assert!(rated > 0, "no decision was rated");
}
