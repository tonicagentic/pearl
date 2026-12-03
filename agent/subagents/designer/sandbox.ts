import { defineParentSandbox } from "eve/sandbox";

// Share the root just-bash filesystem. A declared subagent with no sandbox
// file gets eve's default, which is a Vercel Sandbox on Vercel.
export default defineParentSandbox();
