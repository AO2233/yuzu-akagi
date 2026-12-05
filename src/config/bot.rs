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
        }
    }
}
