import { defineSandbox } from "eve/sandbox";
import { JustBashSandbox } from "eve/sandbox/just-bash";

// In-process filesystem for drafts and notes. This does not start a Vercel
// Sandbox. Inline Code opens an isolated repo VM lazily in lib/coder/workspace.
//
// The selector can run before chat binding and isn't run again on resume.
// Never capture prewarm auth here. File tools use the active turn's identity
// to hydrate individual missing paths (lib/sandbox-workspace.ts).
export const environment = JustBashSandbox.environment();

export default defineSandbox(() => environment.open());
