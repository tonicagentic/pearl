import { GoogleAccountsPanel } from "./plugin-google-accounts-panel";

export function GmailMailboxSummaryPanel() {
  return <GoogleAccountsPanel connectionId="gmail" pluginLabel="Gmail" />;
}
