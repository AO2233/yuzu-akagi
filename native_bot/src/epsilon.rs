//! Epsilon-Prism backend: routes the built-in bot's decisions to a resident
//! Java sidecar (`runtime/epsilon/epsilon-bridge.jar`) that runs the
//! Epsilon-Prism v760 (4p) / u3-v413 (3p) policies.
//!
//! The sidecar is a single process shared by every [`crate::engine::Engine`]
//! that opted in. It is started in the background the first time an engine
//! asks for it and kept alive across games, so neither the JVM start nor the
//! libtorch load lands on a turn. Until it reports ready — or whenever it
//! fails — callers get `None` and fall back to the embedded CNN for that
//! decision; nothing here ever blocks a turn for longer than
//! [`DECIDE_TIMEOUT`].
//!
//! Wire format (one JSON object per line, both directions; see the Java
//! `BridgeMain`): `open` / `decide` / `close`, each tagged with a `rid` the
//! sidecar echoes so a reply that arrives after its timeout is recognised and
//! dropped instead of being read as the answer to the next request.

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use riichienv_core::action::{Action, ActionType};
use riichienv_core::parser::mjai_to_tid;
use riichienv_core::replay::MjaiEvent;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::action_codec::{action_index, action_space, rank_by_logits};
use crate::tiles::is_aka;

/// Budget for one decision round trip. Inference on CPU is tens of
/// milliseconds; anything near this is a stuck sidecar, and the turn falls
/// back to the CNN instead of waiting on it.
const DECIDE_TIMEOUT: Duration = Duration::from_millis(2_500);
/// Budget for bookkeeping requests (`open` / `close`).
const CONTROL_TIMEOUT: Duration = Duration::from_millis(1_000);
/// How long the sidecar may take to load both models and report ready. The
/// first start on a machine also downloads libtorch (~240 MB).
const READY_TIMEOUT: Duration = Duration::from_secs(600);
/// After a failed start or a crash, wait this long before trying again.
const RESTART_BACKOFF: Duration = Duration::from_secs(30);

/// Directory names of the shipped weights under the Epsilon runtime dir.
const MODEL_4P: &str = "epsilon-prism-v760";
const MODEL_3P: &str = "epsilon-prism-3p-u3-v413";
const BRIDGE_JAR: &str = "epsilon-bridge.jar";
/// CUDA libtorch for NVIDIA GPUs, with a `libdjl_torch.so` built against it
/// (DJL loads the JNI from the libtorch directory before the jar's own, so the
/// same bridge jar serves both devices).
const LIBTORCH_CUDA: &str = "libtorch-cu130";
const LIBTORCH_CUDA_FLAVOR: &str = "cu130";

/// One legal action as the sidecar ranks it, in mjai terms.
#[derive(Debug, Clone, Deserialize)]
pub struct Candidate {
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub pai: Option<String>,
    #[serde(default)]
    pub tsumogiri: Option<bool>,
    #[serde(default)]
    pub consumed: Option<Vec<String>>,
    /// `hora` only: tsumo (true) or ron (false).
    #[serde(default)]
    pub tsumo: Option<bool>,
    /// Policy probability over the full legal set.
    pub p: f32,
    /// Value estimate (utility units), when the policy reports one.
    #[serde(default)]
    pub v: Option<f32>,
    /// P(finish 1st..last) after this action, when the sidecar has a rank head
    /// (`rank-head-{4,3}p.bin` beside the snapshot).
    #[serde(default)]
    pub rank: Option<Vec<f32>>,
}

/// Epsilon's reading of one opponent, from the network's auxiliary heads (the
/// sidecar's `reading`). Calibrated against the engine's oracle on 300k
/// positions (epsilon `epsilon-research/READING.md`): every bin is within a
/// point or two of the observed rate. Tile arrays are 34 long, in Tile34 order
/// (1m..9m, 1p..9p, 1s..9s, E S W N P F C).
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
pub struct OpponentReading {
    /// Absolute seat.
    pub seat: u8,
    /// P(tenpai).
    pub tenpai: f32,
    /// P(shanten = 0, 1, 2, 3+).
    pub shanten: Vec<f32>,
    /// P(the tile is among their winning tiles | tenpai).
    pub waits: Vec<f32>,
    /// P(they can ron the tile if we discard it now).
    pub danger: Vec<f32>,
    /// Points we would pay on that ron.
    pub danger_points: Vec<f32>,
}

/// The sidecar's answer for one decision: every legal action it saw, in its
/// own legal order, and the index of the one it plays.
#[derive(Debug, Clone)]
pub struct Ranked {
    pub cands: Vec<Candidate>,
    pub greedy: usize,
    /// The game is east-only (as the session was told); the UI's fallback
    /// rates need it to count the hands left.
    pub east_only: bool,
}

struct Sidecar {
    device: Device,
    child: Child,
    stdin: ChildStdin,
    lines: Receiver<String>,
    variants: Vec<String>,
    generation: u64,
}

enum State {
    Idle,
    Starting,
    Ready(Sidecar),
    Failed(Instant),
}

static STATE: Mutex<State> = Mutex::new(State::Idle);
static NEXT_SID: AtomicU64 = AtomicU64::new(1);
static NEXT_RID: AtomicU64 = AtomicU64::new(1);
static GENERATION: AtomicU64 = AtomicU64::new(0);

/// Files the sidecar needs, resolved once per start.
#[derive(Debug, Clone)]
struct Layout {
    java: PathBuf,
    jar: PathBuf,
    /// libtorch lib dir of the CUDA build (with its JNI), when shipped.
    cuda: Option<PathBuf>,
    model4: Option<PathBuf>,
    model3: Option<PathBuf>,
}

/// Where the sidecar runs inference.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Device {
    Cpu,
    Gpu,
}

impl Device {
    pub fn as_str(self) -> &'static str {
        match self {
            Device::Cpu => "cpu",
            Device::Gpu => "gpu",
        }
    }
}

/// `AKAGI_EPSILON_DEVICE`: `cpu`, `gpu`, or `auto` (default — the GPU when an
/// NVIDIA driver and the CUDA build are present, else the CPU).
fn wanted_device(layout: &Layout) -> Device {
    let setting = std::env::var("AKAGI_EPSILON_DEVICE").unwrap_or_default();
    match setting.trim().to_ascii_lowercase().as_str() {
        "cpu" => Device::Cpu,
        "gpu" | "cuda" | "gpu0" => Device::Gpu,
        _ if layout.cuda.is_some() && nvidia_present() => Device::Gpu,
        _ => Device::Cpu,
    }
}

fn nvidia_present() -> bool {
    if Path::new("/proc/driver/nvidia/version").exists() {
        return true;
    }
    let mut cmd = Command::new("nvidia-smi");
    cmd.arg("-L").stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd.status().is_ok_and(|s| s.success())
}

/// The device the running sidecar uses; `None` while it is not ready.
pub fn device() -> Option<Device> {
    match &*STATE.lock().unwrap_or_else(|e| e.into_inner()) {
        State::Ready(s) => Some(s.device),
        _ => None,
    }
}

/// Where the Epsilon runtime lives: `AKAGI_EPSILON_DIR`, else
/// `<exe dir>/runtime/epsilon` (portable zip layout), else the checkout's
/// `runtime/epsilon` for dev builds (found from `target/<profile>/`, then from
/// the compile-time source path).
fn runtime_dir() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("AKAGI_EPSILON_DIR") {
        return Some(PathBuf::from(dir));
    }
    let exe = std::env::current_exe().ok();
    let exe_dir = exe.as_deref().and_then(Path::parent);
    let exe_adjacent = exe_dir.map(|d| d.join("runtime").join("epsilon"));
    // `<repo>/target/<profile>/akagi`: the checkout the binary was built in.
    // Found from the binary, not the compile-time path below, which a stale
    // artifact from another checkout (a worktree sharing `target/`) can carry.
    let dev_by_exe = exe_dir
        .and_then(Path::parent)
        .and_then(Path::parent)
        .map(|root| root.join("runtime").join("epsilon"));
    let dev = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("runtime")
        .join("epsilon");
    exe_adjacent
        .into_iter()
        .chain(dev_by_exe)
        .chain(std::iter::once(dev))
        .find(|d| d.join(BRIDGE_JAR).is_file())
}

fn layout() -> Option<Layout> {
    let dir = runtime_dir()?;
    let jar = dir.join(BRIDGE_JAR);
    if !jar.is_file() {
        return None;
    }
    let java = std::env::var_os("AKAGI_EPSILON_JAVA")
        .map(PathBuf::from)
        .or_else(|| {
            let bundled =
                dir.join("jre")
                    .join("bin")
                    .join(if cfg!(windows) { "java.exe" } else { "java" });
            bundled.is_file().then_some(bundled)
        })
        .unwrap_or_else(|| PathBuf::from("java"));
    let model = |name: &str| {
        let p = dir.join(name);
        p.join("policy.json").is_file().then_some(p)
    };
    let cuda_lib = dir.join(LIBTORCH_CUDA).join("lib");
    let jni = cuda_lib.join(if cfg!(windows) {
        "djl_torch.dll"
    } else {
        "libdjl_torch.so"
    });
    let cuda = jni.is_file().then_some(cuda_lib);
    Some(Layout {
        java,
        jar,
        cuda,
        model4: model(MODEL_4P),
        model3: model(MODEL_3P),
    })
}

/// Whether Epsilon can serve `num_players` at all on this install (the jar
/// and that mode's weights are present). Says nothing about the sidecar's
/// health.
pub fn installed(num_players: u8) -> bool {
    layout().is_some_and(|l| {
        if num_players == 3 {
            l.model3.is_some()
        } else {
            l.model4.is_some()
        }
    })
}

/// Start the sidecar in the background if it is not running, starting or in
/// its restart backoff. Returns immediately.
pub fn ensure_started() {
    let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
    match &*state {
        State::Ready(_) | State::Starting => return,
        State::Failed(at) if at.elapsed() < RESTART_BACKOFF => return,
        State::Idle | State::Failed(_) => {}
    }
    let Some(layout) = layout() else {
        *state = State::Failed(Instant::now());
        return;
    };
    *state = State::Starting;
    drop(state);
    std::thread::Builder::new()
        .name("epsilon-start".into())
        .spawn(move || {
            // The GPU when wanted; a GPU start that fails (driver, VRAM, …)
            // falls back to the CPU rather than to the built-in model.
            let started = match wanted_device(&layout) {
                Device::Gpu => start(&layout, Device::Gpu).or_else(|e| {
                    tracing::warn!("epsilon: GPU start failed ({e:#}); trying the CPU");
                    start(&layout, Device::Cpu)
                }),
                Device::Cpu => start(&layout, Device::Cpu),
            };
            let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
            *state = match started {
                Ok(sidecar) => {
                    tracing::info!(
                        "epsilon: sidecar ready on {} (variants {:?})",
                        sidecar.device.as_str(),
                        sidecar.variants
                    );
                    State::Ready(sidecar)
                }
                Err(e) => {
                    tracing::warn!("epsilon: sidecar failed to start: {e:#}");
                    State::Failed(Instant::now())
                }
            };
        })
        .ok();
}

fn start(layout: &Layout, device: Device) -> anyhow::Result<Sidecar> {
    let (jar, libtorch, flavor) = match (device, &layout.cuda) {
        (Device::Gpu, Some(lib)) => (layout.jar.clone(), lib.clone(), LIBTORCH_CUDA_FLAVOR),
        (Device::Gpu, None) => anyhow::bail!("the CUDA build is not installed"),
        (Device::Cpu, _) => (
            layout.jar.clone(),
            layout
                .jar
                .parent()
                .map(|d| d.join("libtorch").join("lib"))
                .unwrap_or_default(),
            "cpu",
        ),
    };
    let mut cmd = Command::new(&layout.java);
    cmd.arg("--enable-native-access=ALL-UNNAMED")
        .arg("-jar")
        .arg(&jar)
        .arg("--device")
        .arg(if device == Device::Gpu { "gpu0" } else { "cpu" });
    if let Some(m) = &layout.model4 {
        cmd.arg("--model4").arg(m);
    }
    if let Some(m) = &layout.model3 {
        cmd.arg("--model3").arg(m);
    }
    // Pin the libtorch build to the JNI in the jar: left alone, DJL picks a
    // CUDA flavour whenever it sees an NVIDIA driver.
    cmd.env("PYTORCH_FLAVOR", flavor);
    if let Some(dir) = layout.jar.parent() {
        cmd.current_dir(dir);
    }
    // A shipped libtorch (runtime libraries only) spares the first start its
    // download and works offline.
    if libtorch.is_dir() {
        cmd.env("PYTORCH_LIBRARY_PATH", &libtorch)
            .env("PYTORCH_VERSION", "2.11.0");
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| anyhow::anyhow!("spawn {}: {e}", layout.java.display()))?;
    let stdin = child.stdin.take().expect("piped stdin");
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");

    std::thread::Builder::new()
        .name("epsilon-stderr".into())
        .spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                tracing::debug!(target: "epsilon_bridge", "{line}");
            }
        })
        .ok();
    let (tx, lines) = mpsc::channel();
    std::thread::Builder::new()
        .name("epsilon-stdout".into())
        .spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if tx.send(line).is_err() {
                    break;
                }
            }
        })
        .ok();

    let ready = match lines.recv_timeout(READY_TIMEOUT) {
        Ok(line) => line,
        Err(e) => {
            let _ = child.kill();
            anyhow::bail!("no ready line from the sidecar: {e}");
        }
    };
    let ready: Value = serde_json::from_str(&ready)?;
    if ready.get("ready") != Some(&Value::Bool(true)) {
        let _ = child.kill();
        anyhow::bail!("unexpected first line from the sidecar: {ready}");
    }
    let variants = ready
        .get("variants")
        .and_then(Value::as_array)
        .map(|v| {
            v.iter()
                .filter_map(|s| s.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default();
    Ok(Sidecar {
        device,
        child,
        stdin,
        lines,
        variants,
        generation: GENERATION.fetch_add(1, Ordering::SeqCst) + 1,
    })
}

/// Send one request and wait for its reply. Any transport failure or timeout
/// kills the sidecar (it may be wedged, and its stream can no longer be
/// trusted to line up) and puts it in restart backoff.
fn request(mut body: Value, timeout: Duration) -> Option<(Value, u64)> {
    let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
    let State::Ready(sidecar) = &mut *state else {
        return None;
    };
    let rid = NEXT_RID.fetch_add(1, Ordering::Relaxed);
    body["rid"] = json!(rid);
    let generation = sidecar.generation;
    let mut line = body.to_string();
    line.push('\n');
    let fail = |state: &mut State, why: &str| {
        tracing::warn!("epsilon: sidecar dropped ({why}); falling back to the built-in model");
        if let State::Ready(s) = state {
            let _ = s.child.kill();
        }
        *state = State::Failed(Instant::now());
    };
    if sidecar
        .stdin
        .write_all(line.as_bytes())
        .and_then(|_| sidecar.stdin.flush())
        .is_err()
    {
        fail(&mut state, "write failed");
        return None;
    }
    let deadline = Instant::now() + timeout;
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        let State::Ready(sidecar) = &mut *state else {
            return None;
        };
        match sidecar.lines.recv_timeout(left) {
            Ok(reply) => {
                let Ok(reply) = serde_json::from_str::<Value>(&reply) else {
                    continue;
                };
                if reply.get("rid").and_then(Value::as_u64) == Some(rid) {
                    return Some((reply, generation));
                }
                // A late reply to an earlier, timed-out request: drop it.
            }
            Err(RecvTimeoutError::Timeout) => {
                fail(&mut state, "timed out");
                return None;
            }
            Err(RecvTimeoutError::Disconnected) => {
                fail(&mut state, "process exited");
                return None;
            }
        }
    }
}

/// One seat's game on the sidecar. Events are buffered here and shipped with
/// the next decision, so each turn costs one round trip.
pub struct Session {
    sid: u64,
    num_players: u8,
    seat: u8,
    /// Events since the last successful `decide`, already in the sidecar's
    /// mjai dialect.
    pending: Vec<Value>,
    /// The sidecar generation this session was opened on; `None` until it is
    /// open. A restarted sidecar has lost every session, and a session that
    /// errored is dead on the Java side too: [`Session::fail`] reopens once,
    /// then Epsilon waits for the next hand.
    opened: Option<u64>,
    dead: bool,
    /// A failed session was already reopened once this hand.
    retried: bool,
    /// East-only game (tonpuu): sent on `open` for the rank head.
    east_only: bool,
    /// Every event of the game so far: replayed into a session opened late
    /// (the sidecar became ready mid-game).
    history: Vec<Value>,
    /// Play style applied on top of Epsilon's own choice ([`restyle`]).
    style: Option<Style>,
    /// The reading that came with the last decide / standing reply, until
    /// taken ([`Session::take_reading`]).
    reading: Option<Vec<OpponentReading>>,
}

impl Session {
    pub fn new(num_players: u8, seat: u8) -> Self {
        ensure_started();
        Self {
            sid: NEXT_SID.fetch_add(1, Ordering::Relaxed),
            num_players,
            seat,
            pending: Vec::new(),
            opened: None,
            dead: false,
            retried: false,
            east_only: false,
            history: Vec::new(),
            style: None,
            reading: None,
        }
    }

    /// Play with `style` from the next decision on; `None` plays Epsilon's
    /// own choice.
    pub fn set_style(&mut self, style: Option<Style>) {
        self.style = style;
    }

    /// Set the game's length. A session already open with the other length
    /// is reopened (the hand so far is replayed).
    pub fn set_east_only(&mut self, east_only: bool) {
        if self.east_only == east_only {
            return;
        }
        self.east_only = east_only;
        if self.opened.is_some() {
            let _ = request(json!({"op": "close", "sid": self.sid}), CONTROL_TIMEOUT);
            self.sid = NEXT_SID.fetch_add(1, Ordering::Relaxed);
            self.opened = None;
        }
    }

    /// Start over for a new game, possibly at another seat.
    pub fn reset(&mut self, seat: u8) {
        if self.opened.is_some() {
            let _ = request(json!({"op": "close", "sid": self.sid}), CONTROL_TIMEOUT);
        }
        self.sid = NEXT_SID.fetch_add(1, Ordering::Relaxed);
        self.seat = seat;
        self.pending.clear();
        self.history.clear();
        self.opened = None;
        self.dead = false;
        self.retried = false;
    }

    /// A request failed: drop the session. The next request opens a fresh
    /// one and replays the hand so far, once per hand; failing again (the
    /// hand itself is bad) waits for the next `start_kyoku`.
    fn fail(&mut self) {
        self.dead = true;
        if !self.retried {
            self.retried = true;
            self.revive();
        }
    }

    /// Give up a session that failed or whose sidecar was restarted; a fresh
    /// one opens on the next request with the hand replayed from its
    /// `start_kyoku`.
    fn revive(&mut self) {
        let stale = self
            .opened
            .is_some_and(|g| g != GENERATION.load(Ordering::SeqCst));
        if !self.dead && !stale {
            return;
        }
        self.sid = NEXT_SID.fetch_add(1, Ordering::Relaxed);
        self.pending.clear();
        self.opened = None;
        self.dead = false;
    }

    pub fn seat(&self) -> u8 {
        self.seat
    }

    /// Buffer one event (as the riichienv engine saw it, after the sanma
    /// fixups) for the sidecar.
    pub fn note(&mut self, ev: &MjaiEvent) {
        if let Some(v) = to_wire(ev) {
            if matches!(ev, MjaiEvent::StartKyoku { .. }) {
                // A new hand: nothing before it matters to a late open.
                self.history.clear();
                self.retried = false;
                self.revive();
            }
            self.history.push(v.clone());
            self.pending.push(v);
        }
    }

    /// Ask the sidecar to rank our current decision. `None` means "use the
    /// built-in model for this one": sidecar not ready, gone, or no decision on
    /// its side.
    pub fn decide(&mut self) -> Option<Ranked> {
        if self.dead {
            return None;
        }
        if !self.open() {
            return None;
        }
        let events = std::mem::take(&mut self.pending);
        let reply = request(
            json!({"op": "decide", "sid": self.sid, "events": events}),
            DECIDE_TIMEOUT,
        );
        let Some((reply, generation)) = reply else {
            self.fail();
            return None;
        };
        if Some(generation) != self.opened || reply.get("ok") != Some(&Value::Bool(true)) {
            let error = reply.get("error").cloned().unwrap_or_default();
            tracing::warn!("epsilon: session {} failed: {error}", self.sid);
            self.fail();
            return None;
        }
        self.keep_reading(&reply);
        let cands: Vec<Candidate> =
            serde_json::from_value(reply.get("cands").cloned().unwrap_or(Value::Null)).ok()?;
        if cands.is_empty() {
            return None;
        }
        let greedy = reply
            .get("greedy")
            .and_then(Value::as_u64)
            .map(|g| g as usize)
            .filter(|&g| g < cands.len())
            .unwrap_or(0);
        let mut ranked = Ranked {
            cands,
            greedy,
            east_only: self.east_only,
        };
        if let Some(style) = &self.style {
            let before = ranked.greedy;
            if restyle(&mut ranked, style) {
                let (a, b) = (&ranked.cands[before], &ranked.cands[ranked.greedy]);
                tracing::info!(
                    "epsilon: style {} plays {} {:?} over {} {:?} (v {:?} vs {:?}, rank {:?} vs {:?})",
                    style.name,
                    b.kind,
                    b.pai,
                    a.kind,
                    a.pai,
                    b.v,
                    a.v,
                    b.rank,
                    a.rank
                );
            }
        }
        Some(ranked)
    }

    /// Our final-rank chances right now, when we have no decision of our own:
    /// right after another seat's discard we cannot call (read as a pass), or
    /// right after a hora / ryukyoku (the settled table read by G; `true`).
    /// `None` when there is nothing to read (a decision of ours is pending,
    /// the last event was neither, no rank head) or on failure.
    pub fn standing(&mut self) -> Option<(Vec<f32>, bool)> {
        if self.dead || !self.open() {
            return None;
        }
        let events = std::mem::take(&mut self.pending);
        let Some((reply, generation)) = request(
            json!({"op": "standing", "sid": self.sid, "events": events}),
            DECIDE_TIMEOUT,
        ) else {
            self.fail();
            return None;
        };
        if Some(generation) != self.opened || reply.get("ok") != Some(&Value::Bool(true)) {
            let error = reply.get("error").cloned().unwrap_or_default();
            tracing::warn!("epsilon: session {} failed: {error}", self.sid);
            self.fail();
            return None;
        }
        self.keep_reading(&reply);
        let rank = serde_json::from_value(reply.get("rank")?.clone()).ok()?;
        Some((rank, reply.get("settle") == Some(&Value::Bool(true))))
    }

    /// The opponents' reading from the last decide / standing reply, once;
    /// `None` when that reply had none (no reading in the sidecar's model) or
    /// it was taken already.
    pub fn take_reading(&mut self) -> Option<Vec<OpponentReading>> {
        self.reading.take()
    }

    fn keep_reading(&mut self, reply: &Value) {
        if let Some(r) = reply.get("reading") {
            match serde_json::from_value::<Vec<OpponentReading>>(r.clone()) {
                Ok(r) => self.reading = Some(r),
                Err(e) => tracing::debug!("epsilon: unreadable reading: {e}"),
            }
        }
    }

    /// Open the session on the sidecar if it is ready and this session is not
    /// open yet; a late open replays the current hand so far.
    fn open(&mut self) -> bool {
        if let Some(generation) = self.opened {
            if generation == GENERATION.load(Ordering::SeqCst) {
                return true;
            }
            // The sidecar was restarted and lost this session: open anew.
            self.sid = NEXT_SID.fetch_add(1, Ordering::Relaxed);
            self.opened = None;
        }
        ensure_started();
        let Some((reply, generation)) = request(
            json!({
                "op": "open",
                "sid": self.sid,
                "players": self.num_players,
                "seat": self.seat,
                "east_only": self.east_only,
            }),
            CONTROL_TIMEOUT,
        ) else {
            return false;
        };
        if reply.get("ok") != Some(&Value::Bool(true)) {
            let error = reply.get("error").cloned().unwrap_or_default();
            tracing::warn!(
                "epsilon: cannot open a {}p session: {error}",
                self.num_players
            );
            self.dead = true;
            return false;
        }
        self.opened = Some(generation);
        // Everything of this hand so far goes in with the first decide.
        self.pending = self.history.clone();
        true
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        if self.opened.is_some() && !self.dead {
            let _ = request(json!({"op": "close", "sid": self.sid}), CONTROL_TIMEOUT);
        }
    }
}

/// Epsilon as an observer of a game another bot plays: it sees the same
/// events and rates our decisions (values and, with the rank head, final-rank
/// chances) without choosing anything, so the Game page's rating works
/// whichever bot is at the table. Its sidecar session is separate from any
/// playing session.
pub struct Shadow {
    session: Session,
    num_players: u8,
}

impl Shadow {
    /// `None` when Epsilon is not installed for `num_players`.
    pub fn new(num_players: u8, seat: u8, east_only: bool) -> Option<Self> {
        if !installed(num_players) {
            return None;
        }
        let mut session = Session::new(num_players, seat);
        session.set_east_only(east_only);
        Some(Self {
            session,
            num_players,
        })
    }

    /// One event of the game, as the bridge reported it.
    pub fn note(&mut self, ev: MjaiEvent) {
        let mut ev = ev;
        if self.num_players == 3 {
            crate::mjai_compat::sanitize_3p(&mut ev);
        }
        self.session.note(&ev);
    }

    /// Epsilon's rating of our current decision, in the `meta.values` shape
    /// ([`values_json`]); `None` when it has none (not ready, no decision on
    /// its side, or the session failed).
    pub fn values(&mut self) -> Option<Value> {
        let ranked = self.session.decide()?;
        values_json(&ranked)
    }

    /// Our final-rank chances after another seat's discard we cannot call, or
    /// after a settlement ([`Session::standing`]); `None` when there is
    /// nothing to read.
    pub fn standing(&mut self) -> Option<(Vec<f32>, bool)> {
        self.session.standing()
    }

    /// The opponents' reading from the last [`Shadow::values`] /
    /// [`Shadow::standing`], once ([`Session::take_reading`]).
    pub fn take_reading(&mut self) -> Option<Vec<OpponentReading>> {
        self.session.take_reading()
    }
}

/// A play style: among the candidates Epsilon values within `margin` of its
/// best (utility units; 1.0 = 135 Tenhou pt in 4p), play the one with the
/// highest expected `weights` over the rank head's final-rank chances.
/// Epsilon's own value still decides whenever the gap is wider, so a style
/// only settles close calls and never overrides a clear one.
///
/// Measured (2026-12-06, 168k self-play hanchan, v760 4p, paired by wall):
/// on every decision ([`StyleScope::All`]) any weights *lose* 0.7–3.1 Tenhou
/// pt a game, more the wider the margin, and 争1/避4 weights do not move the
/// 1st / last rates their way: the rank head is a worse judge of close calls
/// than Epsilon's own value. Only [`StyleScope::Win`] is neutral (+0.04 ±
/// 0.08 pt), so it is the default.
#[derive(Debug, Clone, PartialEq)]
pub struct Style {
    /// For the log.
    pub name: String,
    /// Points for finishing 1st..last; one per seat.
    pub weights: Vec<f32>,
    /// How far below Epsilon's best value a candidate may be and still be
    /// picked by the weights.
    pub margin: f32,
    /// Which decisions the style may touch.
    pub scope: StyleScope,
}

/// The decisions a [`Style`] may re-pick.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StyleScope {
    /// Every decision (loses points; for experiments).
    All,
    /// Responses to another seat (a pass is among the candidates).
    Respond,
    /// Decisions where a win (ron / tsumo) is legal.
    Win,
}

impl StyleScope {
    fn covers(self, r: &Ranked) -> bool {
        match self {
            StyleScope::All => true,
            StyleScope::Respond => r.cands.iter().any(|c| c.kind == "none"),
            StyleScope::Win => r.cands.iter().any(|c| c.kind == "hora"),
        }
    }
}

/// Re-pick `r.greedy` by `style` ([`Style`]). Candidates without values or
/// rank chances (no rank head) leave Epsilon's choice as it is. Returns
/// whether the choice changed.
pub fn restyle(r: &mut Ranked, style: &Style) -> bool {
    if !style.scope.covers(r) {
        return false;
    }
    let Some(best_v) = r.cands.get(r.greedy).and_then(|c| c.v) else {
        return false;
    };
    let expect = |c: &Candidate| -> Option<f32> {
        let rank = c.rank.as_ref()?;
        (rank.len() == style.weights.len())
            .then(|| rank.iter().zip(&style.weights).map(|(p, w)| p * w).sum())
    };
    let Some(mut top) = expect(&r.cands[r.greedy]) else {
        return false;
    };
    let mut pick = r.greedy;
    for (i, c) in r.cands.iter().enumerate() {
        let (Some(v), Some(e)) = (c.v, expect(c)) else {
            continue;
        };
        if v >= best_v - style.margin && e > top {
            top = e;
            pick = i;
        }
    }
    let changed = pick != r.greedy;
    r.greedy = pick;
    changed
}

/// What [`rank`] gives the engine: the top candidates with their
/// probabilities, the full logit row, and the riichi discard (tile kind) when
/// riichi is among them.
pub type Ranking = (Vec<(Action, f32)>, Vec<f32>, Option<u8>);

/// Every candidate with its value, for the HUD: `{"greedy": i, "cands":
/// [{type, pai?, consumed?, tsumo?, v}]}` in the sidecar's order. Values are
/// in the policy's utility (expected end-of-hand rank points: 2/3, 1/3, 0,
/// -1 for 1st..4th in 4p). `None` when the policy reports no values.
pub fn values_json(r: &Ranked) -> Option<Value> {
    if r.cands.iter().all(|c| c.v.is_none()) {
        return None;
    }
    let cands: Vec<Value> = r
        .cands
        .iter()
        .map(|c| {
            let mut o = serde_json::Map::new();
            o.insert("type".into(), json!(c.kind));
            if let Some(p) = &c.pai {
                o.insert("pai".into(), json!(p));
            }
            if let Some(cs) = &c.consumed {
                o.insert("consumed".into(), json!(cs));
            }
            if let Some(t) = c.tsumo {
                o.insert("tsumo".into(), json!(t));
            }
            o.insert("p".into(), json!(c.p));
            o.insert("v".into(), json!(c.v));
            if let Some(r) = &c.rank {
                o.insert("rank".into(), json!(r));
            }
            Value::Object(o)
        })
        .collect();
    Some(json!({ "greedy": r.greedy, "cands": cands, "east_only": r.east_only }))
}

/// The riichi discard Epsilon would declare with: the played reach if that is
/// its choice, else its likeliest reach.
pub fn best_reach_pai(r: &Ranked) -> Option<String> {
    let chosen = &r.cands[r.greedy];
    if chosen.kind == "reach" {
        return chosen.pai.clone();
    }
    r.cands
        .iter()
        .filter(|c| c.kind == "reach")
        .max_by(|a, b| a.p.total_cmp(&b.p))
        .and_then(|c| c.pai.clone())
}

fn kind_of(pai: &str) -> Option<u8> {
    mjai_to_tid(pai).map(|t| t / 4)
}

fn kinds(tiles: impl IntoIterator<Item = u8>) -> Vec<u8> {
    let mut k: Vec<u8> = tiles.into_iter().map(|t| t / 4).collect();
    k.sort_unstable();
    k
}

/// The riichienv legal action an Epsilon candidate stands for, as an index
/// into `legal`. Exact red-five matches win over plain ones.
fn match_legal(c: &Candidate, legal: &[Action]) -> Option<usize> {
    let by = |ty: ActionType| legal.iter().position(|a| a.action_type == ty);
    let red = |pai: &str| pai.ends_with('r');
    match c.kind.as_str() {
        "dahai" => {
            let pai = c.pai.as_deref()?;
            let kind = kind_of(pai)?;
            let same: Vec<usize> = (0..legal.len())
                .filter(|&i| {
                    legal[i].action_type == ActionType::Discard
                        && legal[i].tile.is_some_and(|t| t / 4 == kind)
                })
                .collect();
            same.iter()
                .copied()
                .find(|&i| legal[i].tile.is_some_and(|t| is_aka(t) == red(pai)))
                .or_else(|| same.first().copied())
        }
        "reach" => by(ActionType::Riichi),
        "chi" | "pon" => {
            let ty = if c.kind == "chi" {
                ActionType::Chi
            } else {
                ActionType::Pon
            };
            let consumed = c.consumed.as_ref()?;
            let want = kinds(consumed.iter().filter_map(|p| mjai_to_tid(p)));
            let reds = consumed.iter().filter(|p| red(p)).count();
            let same: Vec<usize> = (0..legal.len())
                .filter(|&i| {
                    legal[i].action_type == ty
                        && kinds(legal[i].consume_tiles.iter().copied()) == want
                })
                .collect();
            same.iter()
                .copied()
                .find(|&i| {
                    legal[i]
                        .consume_tiles
                        .iter()
                        .filter(|&&t| is_aka(t))
                        .count()
                        == reds
                })
                .or_else(|| same.first().copied())
        }
        "daiminkan" => by(ActionType::Daiminkan),
        "ankan" => {
            let kind = kind_of(c.consumed.as_ref()?.first()?)?;
            legal.iter().position(|a| {
                a.action_type == ActionType::Ankan
                    && a.tile
                        .or_else(|| a.consume_tiles.first().copied())
                        .is_some_and(|t| t / 4 == kind)
            })
        }
        "kakan" => {
            let kind = kind_of(c.pai.as_deref()?)?;
            legal.iter().position(|a| {
                a.action_type == ActionType::Kakan
                    && a.tile
                        .or_else(|| a.consume_tiles.first().copied())
                        .is_some_and(|t| t / 4 == kind)
            })
        }
        "hora" => by(if c.tsumo == Some(true) {
            ActionType::Tsumo
        } else {
            ActionType::Ron
        }),
        "none" => by(ActionType::Pass),
        "ryukyoku" => by(ActionType::KyushuKyuhai),
        "kita" => by(ActionType::Kita),
        _ => None,
    }
}

/// Rank riichienv's legal set by Epsilon's policy, in the CNN path's shape:
/// `(top-N ranking, logits over the mode's action space, riichi discard)`.
///
/// Each legal action scores the best probability among the Epsilon
/// candidates that map onto it (Epsilon splits what riichienv merges: red vs
/// plain fives, one riichi per declaring tile), and the probabilities are
/// renormalised over the legal set exactly as `rank_by_logits` does for the
/// CNN. The move Epsilon actually plays goes first even when a merged row
/// outscores it, so `candidates[0]` is always Epsilon's choice — with its
/// exact red-five variant.
///
/// `None` (caller falls back to the CNN) when nothing Epsilon offered is legal
/// for riichienv: the two engines disagree about the position.
pub fn rank(legal: &[Action], r: &Ranked, num_players: u8, top_n: usize) -> Option<Ranking> {
    let mut logits = vec![f32::NEG_INFINITY; action_space(num_players)];
    let mut mapped_any = false;
    let mut greedy_legal = None;
    for (ci, c) in r.cands.iter().enumerate() {
        let Some(li) = match_legal(c, legal) else {
            tracing::debug!("epsilon: candidate {c:?} has no riichienv legal action");
            continue;
        };
        let Some(idx) = action_index(&legal[li], num_players) else {
            continue;
        };
        mapped_any = true;
        let l = c.p.max(f32::MIN_POSITIVE).ln();
        if l > logits[idx] {
            logits[idx] = l;
        }
        if ci == r.greedy {
            greedy_legal = Some(li);
        }
    }
    if !mapped_any {
        tracing::warn!(
            "epsilon: no candidate maps onto riichienv's legal set; using the built-in model"
        );
        return None;
    }
    let mut ranked = rank_by_logits(legal, &logits, num_players, usize::MAX);
    match greedy_legal {
        Some(gi) => {
            let g = &legal[gi];
            let gidx = action_index(g, num_players);
            if let Some(pos) = ranked
                .iter()
                .position(|(a, _)| action_index(a, num_players) == gidx)
            {
                let (_, p) = ranked.remove(pos);
                ranked.insert(0, (g.clone(), p));
            }
        }
        None => tracing::warn!(
            "epsilon: its move {:?} is not legal for riichienv; playing its best legal one",
            r.cands[r.greedy]
        ),
    }
    ranked.truncate(top_n);
    let reach_pai = match ranked.first() {
        Some((a, _)) if a.action_type == ActionType::Riichi => {
            best_reach_pai(r).and_then(|p| mjai_to_tid(&p))
        }
        _ => None,
    };
    Some((ranked, logits, reach_pai))
}

/// riichienv's mjai, re-spelled for the sidecar (which reads mjai as
/// Mahjong Soul / RiichiLab write it). Events the sidecar does not read are
/// dropped.
fn to_wire(ev: &MjaiEvent) -> Option<Value> {
    let mut v = serde_json::to_value(ev).ok()?;
    let obj = v.as_object_mut()?;
    match ev {
        // The settlements only carry what the bridge needs to read the next
        // hand's table (G): the winner and the point changes.
        MjaiEvent::Hora {
            actor,
            delta: Some(d),
            ..
        } => return Some(json!({"type": "hora", "actor": actor, "deltas": d})),
        MjaiEvent::Ryukyoku { delta: Some(d), .. } => {
            return Some(json!({"type": "ryukyoku", "deltas": d}))
        }
        MjaiEvent::StartGame { .. }
        | MjaiEvent::EndGame
        | MjaiEvent::EndKyoku
        | MjaiEvent::Hora { .. }
        | MjaiEvent::Ryukyoku { .. }
        | MjaiEvent::Other => return None,
        MjaiEvent::StartKyoku { kyoutaku, .. } => {
            obj.remove("kyoutaku");
            obj.insert("kyotaku".into(), json!(kyoutaku));
        }
        MjaiEvent::Kan { .. } => {
            obj.insert("type".into(), json!("daiminkan"));
        }
        MjaiEvent::Kita { .. } => {
            obj.insert("pai".into(), json!("N"));
        }
        _ => {}
    }
    Some(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ev(line: &str) -> MjaiEvent {
        serde_json::from_str(line).unwrap()
    }

    #[test]
    fn wire_keeps_settlement_deltas() {
        let h = to_wire(&ev(r#"{"type":"hora","actor":2,"target":0,"deltas":[-2300,0,2300,0]}"#)).unwrap();
        assert_eq!(h, json!({"type": "hora", "actor": 2, "deltas": [-2300, 0, 2300, 0]}));
        let r = to_wire(&ev(r#"{"type":"ryukyoku","deltas":[-1000,-1000,3000,-1000]}"#)).unwrap();
        assert_eq!(r, json!({"type": "ryukyoku", "deltas": [-1000, -1000, 3000, -1000]}));
        assert!(to_wire(&ev(r#"{"type":"ryukyoku"}"#)).is_none());
    }

    #[test]
    fn wire_respells_riichienv_mjai() {
        let sk = to_wire(&ev(r#"{"type":"start_kyoku","bakaze":"E","kyoku":1,"honba":0,"kyotaku":2,"oya":0,"scores":[1,2,3,4],"dora_marker":"1m","tehais":[[],[],[],[]]}"#)).unwrap();
        assert_eq!(sk["kyotaku"], 2);
        assert!(sk.get("kyoutaku").is_none());
        let kan = to_wire(&ev(
            r#"{"type":"daiminkan","actor":1,"target":0,"pai":"5m","consumed":["5m","5m","5mr"]}"#,
        ))
        .unwrap();
        assert_eq!(kan["type"], "daiminkan");
        let kita = to_wire(&ev(r#"{"type":"kita","actor":2}"#)).unwrap();
        assert_eq!(kita["pai"], "N");
        assert!(to_wire(&ev(r#"{"type":"end_kyoku"}"#)).is_none());
    }

    fn style(weights: &[f32], margin: f32) -> Style {
        Style {
            name: "t".into(),
            weights: weights.to_vec(),
            margin,
            scope: StyleScope::All,
        }
    }

    /// 2026-12-06 S3 (dealer, 1st by 17k): Epsilon passed a 2900 ron by a
    /// value gap of 0.001 while its rank head had the ron ahead on every place.
    fn passed_ron() -> Ranked {
        let cands = serde_json::from_value(json!([
            {"type": "hora", "tsumo": false, "p": 0.374, "v": -0.00103,
             "rank": [0.98199, 0.017803, 0.00018346, 0.000026986]},
            {"type": "none", "p": 0.626, "v": 0.0,
             "rank": [0.94895, 0.04978, 0.0011298, 0.00014269]},
        ]))
        .unwrap();
        Ranked {
            cands,
            greedy: 1,
            east_only: false,
        }
    }

    #[test]
    fn a_style_takes_the_near_tie_ron() {
        for w in [
            [90.0, 45.0, 0.0, -135.0],
            [150.0, 50.0, -50.0, -150.0],
            [60.0, 30.0, 0.0, -200.0],
        ] {
            let mut r = passed_ron();
            assert!(restyle(&mut r, &style(&w, 0.02)));
            assert_eq!(r.cands[r.greedy].kind, "hora");
        }
    }

    #[test]
    fn a_style_leaves_clear_calls_alone() {
        let mut r = passed_ron();
        assert!(!restyle(&mut r, &style(&[90.0, 45.0, 0.0, -135.0], 0.0005)));
        assert_eq!(r.greedy, 1);
    }

    #[test]
    fn a_win_scope_skips_other_decisions() {
        let win = |m| Style {
            scope: StyleScope::Win,
            ..style(&[90.0, 45.0, 0.0, -135.0], m)
        };
        let mut r = passed_ron();
        assert!(restyle(&mut r, &win(0.05)));
        let mut r = passed_ron();
        r.cands[0].kind = "pon".into();
        assert!(!restyle(&mut r, &win(0.05)), "no win among the candidates");
    }

    #[test]
    fn a_style_needs_the_rank_head() {
        let mut r = passed_ron();
        for c in &mut r.cands {
            c.rank = None;
        }
        assert!(!restyle(&mut r, &style(&[90.0, 45.0, 0.0, -135.0], 1.0)));
        assert_eq!(r.greedy, 1);
        let mut r = passed_ron();
        assert!(
            !restyle(&mut r, &style(&[1.0, 0.0, -1.0], 1.0)),
            "3 weights for 4 seats"
        );
    }
}
