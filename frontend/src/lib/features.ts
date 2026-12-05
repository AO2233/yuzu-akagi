// UI feature switches for this build.

/**
 * The cloud review feature (Review page, History review actions). Hidden in
 * this build: review submits games to the cloud server, and cloud features are
 * not surfaced. The code stays in place; flip this to bring it back.
 */
export const REVIEW_ENABLED = false

/**
 * Cloud inference for the built-in bot (MJOT). Hidden in this build; the
 * backend also forces `bot.api.enabled` off (`CLOUD_INFERENCE_ENABLED` in
 * `src/config/bot.rs`). Also gates developer mode, which only unlocks the
 * cloud server URL.
 */
export const CLOUD_ENABLED = false

/**
 * Self-update from upstream releases. Off in this build: an upstream release
 * would replace it with one that lacks Epsilon-Prism, and the backend's
 * `check_for_update` always answers "up to date" (`SELF_UPDATE_ENABLED` in
 * `src/ipc/commands.rs`). Hides the update notifier, the sidebar's update dot
 * and the Settings updates card.
 */
export const SELF_UPDATE_ENABLED = false
