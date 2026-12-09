/**
 * Product surface flags for App Store–ready builds.
 * Flip these when a hub is finished enough to show again.
 */

/** Home More cards, drawer, and Settings → Money. */
export const FINANCES_ENABLED = true;

/** Settings → Agent → Models. Route stays for later. */
export const MODELS_ENABLED = false;

/** Settings → Agent → Capabilities. Route stays for later. */
export const CAPABILITIES_ENABLED = false;

/** Settings → Make → Coder hub. Chat coder tools stay; settings entry hidden. */
export const CODER_SETTINGS_ENABLED = false;

/**
 * Settings → Email, Plugins → Email/Gmail, Answers → Gmail source.
 * Connect routes stay for later.
 */
export const GMAIL_ENABLED = true;
