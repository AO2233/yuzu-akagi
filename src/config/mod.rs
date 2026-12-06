mod autoplay;
mod bot;
mod capture;
mod general;
mod logging;
mod merge;
mod network;
mod platform;
mod proxy;
mod range;

pub use autoplay::{
    AutoplayConfig, ClickMode, DelayDistribution, DelayMode, DelayModelConfig,
    MajsoulAutoplayConfig, MouseProfile, MoveRate,
};
pub use bot::{BotConfig, NativeModel, PlayStyle, RiskSource, StyleConfig};
pub use capture::{CaptureConfig, CaptureMode, ChromiumConfig, HttpCaptureConfig};
pub use general::GeneralConfig;
pub use logging::LoggingConfig;
pub use merge::merge_into;
pub use network::{GithubMirrorMode, NetworkConfig};
pub use platform::{Platform, PlatformConfig};
pub use proxy::ProxyConfig;
pub use range::MsRange;

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct AppConfig {
    pub general: GeneralConfig,
    pub logging: LoggingConfig,
    pub platform: PlatformConfig,
    pub proxy: ProxyConfig,
    pub bot: BotConfig,
    pub capture: CaptureConfig,
    pub autoplay: AutoplayConfig,
    pub network: NetworkConfig,
}

enum ResolvedPath {
    Existing(PathBuf),
    Missing(PathBuf),
}

fn resolve_config_path(cli_path: Option<&Path>) -> ResolvedPath {
    resolve_config_path_inner(
        cli_path,
        crate::util::user_config_root(),
        crate::util::is_appimage(),
    )
}

fn resolve_config_path_inner(
    cli_path: Option<&Path>,
    user_cfg_root: Option<PathBuf>,
    appimage: bool,
) -> ResolvedPath {
    if let Some(p) = cli_path {
        if p.exists() {
            return ResolvedPath::Existing(p.to_path_buf());
        }
        return ResolvedPath::Missing(p.to_path_buf());
    }

    // Existing-file search: prefer user config dir, then exe-dir, then cwd.
    if let Some(user_cfg) = &user_cfg_root {
        let candidate = user_cfg.join("config.toml");
        if candidate.exists() {
            return ResolvedPath::Existing(candidate);
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            let candidate = exe_dir.join("configs").join("config.toml");
            if candidate.exists() {
                return ResolvedPath::Existing(candidate);
            }
        }
    }

    let cwd_candidate = PathBuf::from("configs.toml");
    if cwd_candidate.exists() {
        return ResolvedPath::Existing(cwd_candidate);
    }

    // No existing config. Choose a writable target. Under AppImage (or
    // whenever exe dir is read-only), write to the user config dir.
    if appimage {
        if let Some(user_cfg) = user_cfg_root {
            return ResolvedPath::Missing(user_cfg.join("config.toml"));
        }
    }

    let target = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|d| d.join("configs").join("config.toml")))
        .unwrap_or(cwd_candidate);
    ResolvedPath::Missing(target)
}

fn write_default_config(path: &Path) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    let mut defaults = AppConfig::default();
    apply_first_run_defaults(&mut defaults);
    let body = toml::to_string_pretty(&defaults).map_err(std::io::Error::other)?;
    std::fs::write(path, body)
}

/// Load and parse the config. Returns the parsed `AppConfig` and the
/// path it was loaded from (so callers can persist updates back to the
/// same file via `commands::update_config`).
///
/// On any failure path the in-memory default is returned, but the path
/// returned is the one we *would* have written to — keeping `update_config`
/// from silently writing to an unexpected location.
pub fn load_config(cli_path: Option<&Path>) -> (AppConfig, PathBuf) {
    let path = match resolve_config_path(cli_path) {
        ResolvedPath::Existing(p) => p,
        ResolvedPath::Missing(target) => {
            eprintln!(
                "No config file found, writing defaults to: {}",
                target.display()
            );
            match write_default_config(&target) {
                Ok(()) => target,
                Err(e) => {
                    // Read-only fs (AppImage on hosts that don't set $APPIMAGE,
                    // or system installs in /usr): retry under user config dir.
                    if let Some(user_cfg) = crate::util::user_config_root() {
                        let fallback = user_cfg.join("config.toml");
                        if fallback != target {
                            eprintln!(
                                "Write to {} failed: {e}. Retrying at {}",
                                target.display(),
                                fallback.display()
                            );
                            match write_default_config(&fallback) {
                                Ok(()) => fallback,
                                Err(e2) => {
                                    eprintln!(
                                        "Failed to write default config: {e2}, using in-memory defaults"
                                    );
                                    return (AppConfig::default(), fallback);
                                }
                            }
                        } else {
                            eprintln!(
                                "Failed to write default config: {e}, using in-memory defaults"
                            );
                            return (AppConfig::default(), target);
                        }
                    } else {
                        eprintln!("Failed to write default config: {e}, using in-memory defaults");
                        return (AppConfig::default(), target);
                    }
                }
            }
        }
    };

    eprintln!("Loading config from: {}", path.display());

    let mut cfg = match std::fs::read_to_string(&path) {
        Ok(content) => match toml::from_str::<AppConfig>(&content) {
            Ok(config) => config,
            Err(e) => {
                eprintln!("Failed to parse config: {e}, using defaults");
                AppConfig::default()
            }
        },
        Err(e) => {
            eprintln!("Failed to read config: {e}, using defaults");
            AppConfig::default()
        }
    };
    // Migrate legacy `[bot] active = "..."` into `active_4p` once.
    cfg.bot.migrate_legacy_active();
    // Pre-existing configs (created before the first-run wizard landed)
    // shouldn't be hijacked into the wizard. Detect by presence of any
    // non-default field that the user must have written deliberately.
    apply_first_run_defaults(&mut cfg);
    (cfg, path)
}

/// There is no setup wizard: a config that was never set up gets the
/// first-run choices directly. The built-in browser capture is picked where the
/// platform has a web client (it needs no certificate), and the config is
/// marked set up. A config that was already set up is left alone.
fn apply_first_run_defaults(cfg: &mut AppConfig) {
    if cfg.general.first_run_completed {
        return;
    }
    let has_web_client = matches!(cfg.platform.kind, Platform::Majsoul | Platform::Tenhou);
    if has_web_client && cfg.capture.mode == CaptureMode::Mitm {
        cfg.capture.mode = CaptureMode::Chromium;
    }
    cfg.general.first_run_completed = true;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_run_picks_the_browser_capture_where_there_is_a_web_client() {
        let mut fresh = AppConfig::default();
        apply_first_run_defaults(&mut fresh);
        assert_eq!(fresh.capture.mode, CaptureMode::Chromium);
        assert!(fresh.general.first_run_completed);

        let mut native = AppConfig::default();
        native.platform.kind = Platform::RiichiCity;
        apply_first_run_defaults(&mut native);
        assert_eq!(native.capture.mode, CaptureMode::Mitm);

        // A config that was set up keeps its choice.
        let mut set_up = AppConfig::default();
        set_up.general.first_run_completed = true;
        apply_first_run_defaults(&mut set_up);
        assert_eq!(set_up.capture.mode, CaptureMode::Mitm);
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let mut d = std::env::temp_dir();
        let pid = std::process::id();
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        d.push(format!("akagi-cfg-{tag}-{pid}-{nanos}"));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn writes_defaults_when_cli_path_missing() {
        let dir = temp_dir("cli-missing");
        let target = dir.join("nested").join("config.toml");
        assert!(!target.exists());

        let (cfg, path) = load_config(Some(&target));

        assert!(target.exists(), "default config file should be created");
        assert_eq!(path, target);
        let body = std::fs::read_to_string(&target).unwrap();
        let round_trip: AppConfig = toml::from_str(&body).unwrap();
        assert_eq!(
            round_trip.general.first_run_completed,
            cfg.general.first_run_completed
        );

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn play_style_reads_and_defaults() {
        let none: AppConfig = toml::from_str("[bot]\n").unwrap();
        assert_eq!(none.bot.style.mode, PlayStyle::Default);
        let def = none.bot.style.for_players(4).unwrap();
        assert_eq!(def.scope, native_bot::epsilon::StyleScope::Win);
        assert_eq!(def.margin, 0.05);
        assert_eq!(
            none.bot.style.for_players(4).unwrap().weights,
            vec![90.0, 45.0, 0.0, -135.0]
        );
        let top: AppConfig = toml::from_str("[bot.style]\nmode = \"top\"\n").unwrap();
        assert_eq!(
            top.bot.style.for_players(3).unwrap().weights,
            vec![150.0, 0.0, -100.0]
        );
        let off: AppConfig = toml::from_str("[bot.style]\nmode = \"off\"\n").unwrap();
        assert!(off.bot.style.for_players(4).is_none());
        let bad: AppConfig =
            toml::from_str("[bot.style]\nmode = \"custom\"\nweights_4p = [1, 0]\n").unwrap();
        assert!(bad.bot.style.for_players(4).is_none());
    }

    /// An older file has only `native_model`: both modes follow it. Setting
    /// one mode leaves the other where it was, and survives a round-trip.
    #[test]
    fn native_model_is_chosen_per_mode() {
        let legacy: AppConfig = toml::from_str("[bot]\nnative_model = \"classic\"\n").unwrap();
        assert_eq!(legacy.bot.native_model_for(4), NativeModel::Classic);
        assert_eq!(legacy.bot.native_model_for(3), NativeModel::Classic);

        let mut bot = legacy.bot.clone();
        bot.set_native_model_for(4, NativeModel::Epsilon);
        assert_eq!(bot.native_model_for(4), NativeModel::Epsilon);
        assert_eq!(bot.native_model_for(3), NativeModel::Classic);
        bot.set_native_model_for(3, NativeModel::Epsilon);
        bot.set_native_model_for(4, NativeModel::Classic);
        assert_eq!(bot.native_model_for(4), NativeModel::Classic);
        assert_eq!(bot.native_model_for(3), NativeModel::Epsilon);

        let mut cfg = AppConfig::default();
        cfg.bot = bot;
        let back: AppConfig = toml::from_str(&toml::to_string_pretty(&cfg).unwrap()).unwrap();
        assert_eq!(back.bot.native_model_for(4), NativeModel::Classic);
        assert_eq!(back.bot.native_model_for(3), NativeModel::Epsilon);
    }

    /// Configs from builds with cloud inference carry a `[bot.api]` table;
    /// it is ignored now, and the rest of `[bot]` still loads.
    #[test]
    fn an_old_bot_api_section_is_ignored() {
        let old = "[bot]\nenabled = true\nactive_4p = \"akagi-native\"\n\n[bot.api]\nenabled = true\nkey = \"x\"\n";
        let cfg: AppConfig = toml::from_str(old).unwrap();
        assert!(cfg.bot.enabled);
        assert_eq!(cfg.bot.active_4p, "akagi-native");
    }

    #[test]
    fn reuses_existing_cli_path() {
        let dir = temp_dir("cli-existing");
        let target = dir.join("config.toml");
        std::fs::write(&target, "[general]\nfirst_run_completed = true\n").unwrap();

        let (cfg, path) = load_config(Some(&target));
        assert!(cfg.general.first_run_completed);
        assert_eq!(path, target);

        std::fs::remove_dir_all(&dir).ok();
    }

    /// Regression: under AppImage the exe dir is read-only squashfs. The
    /// missing-config target must point at the user config dir instead of
    /// `<exe_dir>/configs/config.toml`, otherwise the default-write fails
    /// with `Read-only file system (os error 30)`.
    #[test]
    fn appimage_routes_missing_target_to_user_config_dir() {
        let user_cfg = temp_dir("appimage-user-cfg");
        let resolved = resolve_config_path_inner(None, Some(user_cfg.clone()), true);
        match resolved {
            ResolvedPath::Missing(p) => {
                assert_eq!(p, user_cfg.join("config.toml"));
            }
            ResolvedPath::Existing(p) => panic!("expected Missing, got Existing({})", p.display()),
        }
        std::fs::remove_dir_all(&user_cfg).ok();
    }

    #[test]
    fn non_appimage_does_not_route_to_user_config_dir() {
        let user_cfg = temp_dir("non-appimage-user-cfg");
        let resolved = resolve_config_path_inner(None, Some(user_cfg.clone()), false);
        match resolved {
            ResolvedPath::Missing(p) => {
                assert!(
                    !p.starts_with(&user_cfg),
                    "non-appimage should not route to user cfg dir, got {}",
                    p.display()
                );
            }
            ResolvedPath::Existing(p) => panic!("expected Missing, got Existing({})", p.display()),
        }
        std::fs::remove_dir_all(&user_cfg).ok();
    }
}
