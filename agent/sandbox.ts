import { defineSandbox } from "eve/sandbox";

import { ChatSandbox } from "./lib/chat-sandbox";

// In-process filesystem for drafts, notes, and inbound attachments. This does
// not start a Vercel Sandbox. Templates and sessions live under /tmp so
// production can open the sandbox; each step checkpoints files to private Blob.
// Inline Code opens an isolated repo VM lazily in lib/coder/workspace.
//
// The selector can run before chat binding and isn't run again on resume.
// Never capture prewarm auth here. File tools use the active turn's identity
// to hydrate individual missing paths (lib/sandbox-workspace.ts).
export const environment = ChatSandbox.environment();

export default defineSandbox(() => environment.open());
