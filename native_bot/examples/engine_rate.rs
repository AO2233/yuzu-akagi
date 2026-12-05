//! Replay a recorded game through the native engine on Epsilon (as Akagi's
//! `NativeBot` does) and report, for each of our draws, whether the decision
//! carried Epsilon's values — split into free and forced moves (every draw
//! after riichi is forced).
//!
//! ```text
//! AKAGI_EPSILON_DIR=…/runtime/epsilon cargo run --release --example engine_rate -- GAME.mjai.jsonl
//! ```

use std::time::{Duration, Instant};

use native_bot::defaults::policy_engine;
use native_bot::epsilon;
use native_bot::mjai_compat::parse_line;
use riichienv_core::replay::MjaiEvent;
use serde_json::Value;

fn main() {
    let path = std::env::args().nth(1).expect("usage: engine_rate GAME.mjai.jsonl");
    let text = std::fs::read_to_string(&path).expect("read the log");
    let first: Value = serde_json::from_str(text.lines().next().expect("empty log")).expect("start_game");
    let players = first["num_players"].as_u64().unwrap_or(4) as u8;
    let seat = first["id"].as_u64().expect("start_game without id") as u8;

    let mut engine = policy_engine(players, seat, true).expect("engine");
    assert!(engine.uses_epsilon(), "Epsilon is not installed");
    let t0 = Instant::now();
    while epsilon::device().is_none() {
        assert!(t0.elapsed() < Duration::from_secs(180), "the sidecar did not start");
        std::thread::sleep(Duration::from_millis(500));
    }

    let (mut free, mut free_rated, mut forced, mut forced_rated) = (0, 0, 0, 0);
    let mut in_riichi = false;
    for line in text.lines() {
        let Some(ev) = parse_line(line, players) else { continue };
        match &ev {
            MjaiEvent::StartKyoku { .. } => in_riichi = false,
            MjaiEvent::ReachAccepted { actor } if *actor as u8 == seat => in_riichi = true,
            _ => {}
        }
        let ours = matches!(&ev, MjaiEvent::Tsumo { actor, .. } if *actor as u8 == seat);
        engine.feed(ev);
        if !ours {
            continue;
        }
        let Ok(Some(d)) = engine.decide() else { continue };
        let rated = d.values.is_some();
        if d.forced {
            forced += 1;
            forced_rated += rated as u32;
            if in_riichi && forced_rated == 1 && rated {
                let v = d.values.unwrap();
                println!("first rated riichi draw: {}", v["cands"][0]);
            }
        } else {
            free += 1;
            free_rated += rated as u32;
        }
    }
    println!("{players}p seat {seat}: free {free_rated}/{free} rated, forced {forced_rated}/{forced} rated");
    assert_eq!(forced_rated, forced, "a forced move went unrated");
}
