//! Test hooks for driving the UI without a game client.
//!
//! - `YUZU_REPLAY=<game.mjai.jsonl>`: feed a recorded game into the live
//!   pipeline (bot, rating, UI) as if captured, one event every
//!   `YUZU_REPLAY_MS` (default 120) after `YUZU_REPLAY_DELAY_S` (8).
//! - `YUZU_INJECT=<fifo>` (debug builds only): read one JSON message per line
//!   and put it on the real buses, so every page reacts as in a live session.
//!   `scripts/manual-test.sh` writes these. Messages:
//!   `{"mjai": <MjaiEvent>}`, `{"notify": <Notification>}`,
//!   `{"capture": <CaptureStatus>}`, `{"bot": <BotStatus>}`,
//!   `{"replay": {"path": "...", "ms": 60}}`.

use std::path::PathBuf;
use std::time::Duration;

use tracing::{error, info, warn};
use serde::Deserialize;
use tokio::io::{AsyncBufReadExt, BufReader};

use crate::event_bus::{BotStatusBus, CaptureStatusBus, MjaiBus, NotifyBus};
use crate::schema::{self, BotStatus, CaptureStatus, Notification};

/// The buses an injected message can land on.
#[derive(Clone)]
pub struct Buses {
    pub mjai: MjaiBus,
    pub notify: NotifyBus,
    pub capture: CaptureStatusBus,
    pub bot: BotStatusBus,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Message {
    Mjai(schema::MjaiEvent),
    Notify(Notification),
    Capture(CaptureStatus),
    Bot(BotStatus),
    Replay { path: PathBuf, ms: Option<u64> },
}

fn env_u64(k: &str, d: u64) -> u64 {
    std::env::var(k).ok().and_then(|v| v.parse().ok()).unwrap_or(d)
}

/// Start whichever hooks the environment asks for.
pub fn spawn(buses: Buses) {
    if let Ok(path) = std::env::var("YUZU_REPLAY") {
        let mjai = buses.mjai.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_secs(env_u64("YUZU_REPLAY_DELAY_S", 8))).await;
            replay(path.into(), env_u64("YUZU_REPLAY_MS", 120), mjai).await;
        });
    }
    if cfg!(debug_assertions) {
        if let Ok(fifo) = std::env::var("YUZU_INJECT") {
            tauri::async_runtime::spawn(inject(fifo.into(), buses));
        }
    }
}

async fn replay(path: PathBuf, ms: u64, bus: MjaiBus) {
    let text = match tokio::fs::read_to_string(&path).await {
        Ok(t) => t,
        Err(e) => return error!("replay {}: {e}", path.display()),
    };
    info!("replaying {}", path.display());
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        match serde_json::from_str::<schema::MjaiEvent>(line) {
            Ok(ev) => {
                let _ = bus.send(ev);
            }
            Err(e) => warn!("replay: skip {line}: {e}"),
        }
        tokio::time::sleep(Duration::from_millis(ms)).await;
    }
    info!("replay done");
}

/// Read the FIFO forever: each writer's lines, then wait for the next writer.
async fn inject(fifo: PathBuf, buses: Buses) {
    info!("inject: reading {}", fifo.display());
    loop {
        let file = match tokio::fs::File::open(&fifo).await {
            Ok(f) => f,
            Err(e) => return error!("inject {}: {e}", fifo.display()),
        };
        let mut lines = BufReader::new(file).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if line.trim().is_empty() {
                continue;
            }
            match serde_json::from_str::<Message>(&line) {
                Ok(m) => dispatch(m, &buses),
                Err(e) => warn!("inject: skip {line}: {e}"),
            }
        }
    }
}

fn dispatch(m: Message, buses: &Buses) {
    match m {
        Message::Mjai(ev) => drop(buses.mjai.send(ev)),
        Message::Notify(n) => drop(buses.notify.send(n)),
        Message::Capture(s) => drop(buses.capture.send(s)),
        Message::Bot(s) => drop(buses.bot.send(s)),
        Message::Replay { path, ms } => {
            let mjai = buses.mjai.clone();
            tauri::async_runtime::spawn(replay(path, ms.unwrap_or(120), mjai));
        }
    }
}
