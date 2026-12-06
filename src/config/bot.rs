use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct BotConfig {
    /// Master switch. When `false`, no `BotManager` is spawned and the
    /// MJAI event bus runs without a consumer.
    pub enabled: bool,
    /// Active bot for 4-player (yonma) games. Subdirectory of `dir`.
    ///
    /// Reads the legacy `active` key on first load (see `migrate_legacy_active`)
    /// so existing config files keep working.
    pub active_4p: String,
    /// Active bot for 3-player (sanma) games. Empty string ⇒ no bot
    /// configured for 3p (analysis-only mode in 3p matches).
    pub active_3p: String,
    /// Legacy field, kept for one release for migration purposes. New code
    /// reads `active_4p` / `active_3p`. If the on-disk config has only
    /// `active` set, `active_4p` is populated from it during deserialise.
    #[serde(skip_serializing)]
    pub active: String,
    /// Run `uv sync` automatically before spawning the bot. Disabling
    /// makes startup faster on slow disks but assumes the venv is
    /// already in sync — usually for advanced users.
    pub auto_sync: bool,
    /// Root directory containing one subdir per bot. Resolved with the
    /// same fallback chain as other directory configs (`util::resolve_dir`).
    pub dir: String,
    /// Which model the built-in native bot plays in 4-player games, and in
    /// 3-player games too unless [`Self::native_model_3p`] is set. (The key
    /// predates the per-mode choice; keeping it is what lets older config
    /// files carry over without a migration.) See [`NativeModel`].
    pub native_model: NativeModel,
    /// The built-in bot's model for 3-player games. `None` ⇒ follow
    /// [`Self::native_model`]. Read through [`Self::native_model_for`].
    pub native_model_3p: Option<NativeModel>,
    /// How Epsilon settles close calls (`[bot.style]`). See [`PlayStyle`].
    pub style: StyleConfig,
    /// Where the battle view's opponent tenpai rates and per-tile deal-in
    /// risk come from. See [`RiskSource`].
    pub risk_source: RiskSource,
}

/// Source of the opponent reading the battle view shows (tenpai rate, per
/// tile deal-in risk, and with Epsilon also shanten, waits and deal-in
/// points).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum RiskSource {
    /// Epsilon's reading heads (needs Epsilon installed for the mode; falls
    /// back to the table otherwise). Against the table on the same 300k
    /// positions: tenpai AUC 0.972 vs 0.926, deal-in AUC 0.929 vs 0.885, and
    /// its safest tile is a deal-in tile 0.5% vs 1.4% of the time (4p).
    #[default]
    Epsilon,
    /// The rule-based tables (mahjong-helper port, `analysis::risk`).
    Table,
}

/// The built-in bot's play style on Epsilon. Except `off`, a style re-picks
/// among the moves Epsilon values within `margin` of its best, by expected
/// placement points over the rank head's final-rank chances, on the
/// decisions `scope` allows. Self-play (168k hanchan) found every style
/// losing points outside `scope = "win"`; see `native_bot::epsilon::Style`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum PlayStyle {
    /// Epsilon's own choice, untouched.
    Off,
    /// 默认流: the points Epsilon was trained for (Tenhou houou, +90/+45/0/-135;
    /// 3p +135/0/-135). Only breaks near-ties, e.g. a win the value calls even.
    #[default]
    Default,
    /// 争1流: first place weighs most (+150/+50/-50/-150; 3p +150/0/-100).
    Top,
    /// 避4流: last place hurts most (+60/+30/0/-200; 3p +90/0/-200).
    AvoidLast,
    /// `weights_4p` / `weights_3p` as written.
    Custom,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct StyleConfig {
    pub mode: PlayStyle,
    /// Which decisions the style may touch. Default `win`: the only scope
    /// that does not cost points.
    pub scope: StyleScopeConfig,
    /// Utility units (1.0 = 135 Tenhou pt in 4p): how far below Epsilon's
    /// best a move may be and still be chosen by the style.
    pub margin: f32,
    /// `custom` only: points for 1st..4th.
    pub weights_4p: Vec<f32>,
    /// `custom` only: points for 1st..3rd.
    pub weights_3p: Vec<f32>,
}

/// `[bot.style] scope`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum StyleScopeConfig {
    /// Every decision (measured to lose 0.7–3 pt a game).
    All,
    /// Responses to another seat's discard / kan.
    Respond,
    /// Only when a win is legal.
    #[default]
    Win,
}

impl Default for StyleConfig {
    fn default() -> Self {
        Self {
            mode: PlayStyle::Default,
            scope: StyleScopeConfig::Win,
            margin: 0.05,
            weights_4p: vec![90.0, 45.0, 0.0, -135.0],
            weights_3p: vec![135.0, 0.0, -135.0],
        }
    }
}

impl StyleConfig {
    /// The style for a game of `num_players`; `None` for `off`, or custom
    /// weights of the wrong length.
    pub fn for_players(&self, num_players: u8) -> Option<native_bot::epsilon::Style> {
        let three = num_players == 3;
        let (name, weights): (&str, Vec<f32>) = match self.mode {
            PlayStyle::Off => return None,
            PlayStyle::Default if three => ("default", vec![135.0, 0.0, -135.0]),
            PlayStyle::Default => ("default", vec![90.0, 45.0, 0.0, -135.0]),
            PlayStyle::Top if three => ("top", vec![150.0, 0.0, -100.0]),
            PlayStyle::Top => ("top", vec![150.0, 50.0, -50.0, -150.0]),
            PlayStyle::AvoidLast if three => ("avoid_last", vec![90.0, 0.0, -200.0]),
            PlayStyle::AvoidLast => ("avoid_last", vec![60.0, 30.0, 0.0, -200.0]),
            PlayStyle::Custom if three => ("custom", self.weights_3p.clone()),
            PlayStyle::Custom => ("custom", self.weights_4p.clone()),
        };
        if weights.len() != usize::from(num_players) || !self.margin.is_finite() {
            tracing::warn!("bot.style: {name} needs {num_players} weights and a finite margin; playing Epsilon's own choice");
            return None;
        }
        Some(native_bot::epsilon::Style {
            name: name.to_string(),
            weights,
            margin: self.margin.max(0.0),
            scope: match self.scope {
                StyleScopeConfig::All => native_bot::epsilon::StyleScope::All,
                StyleScopeConfig::Respond => native_bot::epsilon::StyleScope::Respond,
                StyleScopeConfig::Win => native_bot::epsilon::StyleScope::Win,
            },
        })
    }
}

/// The policy behind the built-in native bot (`akagi-native` / `akagi-native3p`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum NativeModel {
    /// The embedded behaviour-cloned CNN (the original default bot).
    Classic,
    /// Epsilon-Prism (v760 4p / u3-v413 3p) through its resident sidecar, with
    /// the embedded CNN standing in whenever it can't answer. Falls back to
    /// [`NativeModel::Classic`] entirely when `runtime/epsilon` is missing.
    #[default]
    Epsilon,
}

impl NativeModel {
    pub fn is_epsilon(self) -> bool {
        self == NativeModel::Epsilon
    }
}

impl BotConfig {
    /// Pick the active bot name for the given player count. 3 ⇒ `active_3p`,
    /// anything else ⇒ `active_4p`.
    pub fn active_for(&self, num_players: u8) -> &str {
        if num_players == 3 {
            &self.active_3p
        } else {
            &self.active_4p
        }
    }

    /// The built-in bot's model for a game of `num_players`.
    pub fn native_model_for(&self, num_players: u8) -> NativeModel {
        if num_players == 3 {
            self.native_model_3p.unwrap_or(self.native_model)
        } else {
            self.native_model
        }
    }

    /// Set the built-in bot's model for one mode only. Setting 4p first pins
    /// 3p to its current value, since an unset 3p follows `native_model`.
    pub fn set_native_model_for(&mut self, num_players: u8, model: NativeModel) {
        if num_players == 3 {
            self.native_model_3p = Some(model);
        } else {
            self.native_model_3p = Some(self.native_model_for(3));
            self.native_model = model;
        }
    }

    /// Migrate the legacy `active` field into `active_4p` if the user's
    /// config file predates the per-mode split.
    pub fn migrate_legacy_active(&mut self) {
        if !self.active.is_empty() && self.active_4p.is_empty() {
            self.active_4p = std::mem::take(&mut self.active);
        } else {
            // Drop any legacy value we read; future writes won't include it.
            self.active.clear();
        }
    }
}

impl Default for BotConfig {
    fn default() -> Self {
        Self {
            // Enabled by default: the built-in native bots (below) are always
            // available and need no install, so a fresh install shows bot
            // recommendations out of the box.
            enabled: true,
            // Built-in, pure-Rust default bots (no Python / libriichi). See
            // `crate::bot::native`. They are always available and need no
            // install, so they make sensible out-of-the-box defaults.
            active_4p: crate::bot::native::NATIVE_4P.to_string(),
            active_3p: crate::bot::native::NATIVE_3P.to_string(),
            active: String::new(),
            auto_sync: true,
            dir: "mjai_bot".to_string(),
            native_model: NativeModel::default(),
            native_model_3p: None,
            style: StyleConfig::default(),
            risk_source: RiskSource::default(),
        }
    }
}
