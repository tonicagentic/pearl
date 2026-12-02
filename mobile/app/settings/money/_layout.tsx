import { Redirect, Slot } from "expo-router";

import { FINANCES_ENABLED } from "@/src/feature-flags";

/**
 * Money settings subtree. When Finances is gated off for App Store, deep
 * links bounce back to Settings instead of opening Plaid / books screens.
 */
export default function MoneySettingsLayout() {
  if (!FINANCES_ENABLED) {
    return <Redirect href="/settings" />;
  }
  return <Slot />;
}
