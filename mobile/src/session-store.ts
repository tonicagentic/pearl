// Durable session storage: the better-auth bearer credential (and email)
// live in the device Keychain via expo-secure-store, so a signed-in session
// survives app restarts. The bearer is also mirrored into a shared Keychain
// access group so Pearl Money / Pearl Tasks can reuse the same session on
// this device. The in-memory mirror in eve-transport stays the request-time
// source; this module is the disk copy.
//
// Expiry is not tracked locally: a stale credential simply starts failing with
// 401s, and callers report that through sessionInvalid() so the auth provider
// clears both disk and memory state.

import * as SecureStore from "expo-secure-store";
import {
  clearSharedSessionToken,
  readSharedSessionToken,
  writeSharedSessionToken,
} from "./shared-session-keychain";

const COOKIE_KEY = "pearl.session_cookie";
const EMAIL_KEY = "pearl.viewer_email";
const SESSION_KEY = "pearl.session.v2";

const KEYCHAIN_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export type StoredSession = {
  readonly cookie: string;
  readonly email: string;
  readonly userId?: string;
  readonly server?: string;
};

export async function saveSession(
  cookie: string,
  email: string,
  userId: string,
  server: string,
  options?: { readonly shareAcrossApps?: boolean },
) {
  // A new credential must never be paired with an old workspace identity.
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify({cookie, email, userId, server}), KEYCHAIN_OPTIONS);
  await Promise.allSettled([SecureStore.deleteItemAsync(COOKIE_KEY), SecureStore.deleteItemAsync(EMAIL_KEY)]);
  if (options?.shareAcrossApps !== false) {
    await writeSharedSessionToken(cookie);
  }
}

export async function loadSession(): Promise<StoredSession | null> {
  const saved = await SecureStore.getItemAsync(SESSION_KEY);
  if (saved) return JSON.parse(saved) as StoredSession;
  const [cookie, email] = await Promise.all([
    SecureStore.getItemAsync(COOKIE_KEY),
    SecureStore.getItemAsync(EMAIL_KEY),
  ]);

  if (cookie) {
    return { cookie, email: email ?? "" };
  }

  // Adopt a session written by Pearl Money / Pearl Tasks (or a prior Pearl install).
  const shared = await readSharedSessionToken();
  if (!shared) {
    return null;
  }

  await SecureStore.setItemAsync(COOKIE_KEY, shared, KEYCHAIN_OPTIONS);
  return { cookie: shared, email: email ?? "" };
}

export async function clearSession() {
  await Promise.allSettled([
    SecureStore.deleteItemAsync(SESSION_KEY),
    SecureStore.deleteItemAsync(COOKIE_KEY),
    SecureStore.deleteItemAsync(EMAIL_KEY),
    clearSharedSessionToken(),
  ]);
}

// 401 handling: API clients call sessionInvalid() when a request that carried
// the stored cookie is rejected; the auth provider subscribes here and signs
// the user out.
type SessionInvalidListener = () => void;
let invalidListener: SessionInvalidListener | null = null;

export function onSessionInvalid(listener: SessionInvalidListener) {
  invalidListener = listener;
  return () => {
    if (invalidListener === listener) {
      invalidListener = null;
    }
  };
}

export function sessionInvalid() {
  invalidListener?.();
}
