import { defineSandbox } from "eve/sandbox";
import { JustBashSandbox } from "eve/sandbox/just-bash";

// Own sandbox so this subagent can keep managed skills. Sharing the parent
// sandbox is disallowed when the child declares skill files.
export const environment = JustBashSandbox.environment();

export default defineSandbox(async () => environment.open());
