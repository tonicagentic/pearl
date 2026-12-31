import { randomUUID } from "node:crypto";
import type { Sandbox } from "@vercel/sandbox";
import { sql } from "drizzle-orm";
import { ProjectCodeError } from "@/lib/coder/project-code-model";
import { validateShellCommand } from "@/lib/coder/workspace-files";
import { scrubSecrets } from "@/lib/workbench/approvals";
import { db } from "./client.ts";

type Checkout = { sandbox: Sandbox; dir: string; root: { id: string } };
type Run = {
  id: string; command: string; status: string; output: string; exit_code: number | null;
  command_id: string | null; session_id: string; expired: boolean;
};
const columns = sql`id, command, status, output, exit_code, command_id, session_id,
  created_at < now() - interval '6 minutes' as expired`;
const publicRun = (run: Run) => ({
  id: run.id, command: run.command, status: run.status, output: run.output,
  ...(run.exit_code == null ? {} : { exitCode: run.exit_code }),
});

// Only used after projectCodeWorkspace has rechecked owner, all grants and
// billing. Never accept an SDK command or session identifier from the client.
export async function startCodeRun(chatId: string, checkout: Checkout, command: string) {
  try {
    validateShellCommand(command);
  } catch {
    throw new ProjectCodeError("Use the approved GitHub tools for remote operations.", 400);
  }
  const session = checkout.sandbox.currentSession();
  const id = randomUUID();
  const rootId = checkout.root.id;
  const { rows } = await db.execute(sql`
    insert into code_run(id,chat_id,root_id,session_id,command,status)
    values (${id},${chatId},${rootId},${session.sessionId},${scrubSecrets(command)},'running')
    on conflict do nothing returning id
  `);
  if (!rows.length) throw new ProjectCodeError("A command is already active. Refresh Runs before starting another.", 409);
  let handle;
  try {
    handle = await session.runCommand({
      cmd: "bash", args: ["-c", command], cwd: checkout.dir,
      env: { GIT_TERMINAL_PROMPT: "0" }, detached: true, timeoutMs: 300_000,
    });
    const bound = await db.execute(sql`
      update code_run set command_id = ${handle.cmdId} where id = ${id} and status = 'running' returning id
    `);
    if (!bound.rows.length) throw new ProjectCodeError("The run is no longer active.", 409);
  } catch (error) {
    await handle?.kill("SIGKILL").catch(() => {});
    await db.execute(sql`update code_run set status = 'failed' where id = ${id} and status = 'running'`);
    throw error;
  }
  await db.execute(sql`
    delete from code_run where id in (
      select id from code_run where chat_id = ${chatId} and root_id = ${rootId}
        and status <> 'running' order by created_at desc offset 19
    )
  `);
  return id;
}

async function refreshRun(run: Run, checkout: Checkout, cancel: boolean) {
  if (run.status !== "running") return run;
  const session = checkout.sandbox.currentSession();
  let status = run.status;
  let output = run.output;
  let exitCode = run.exit_code;
  if (run.session_id !== session.sessionId || (!run.command_id && run.expired)) {
    // Do not relaunch processes lost on stop, expiry, or worker failure.
    status = "interrupted";
  } else if (!run.command_id) {
    if (cancel) throw new ProjectCodeError("Command is starting. Retry cancellation.", 409);
    return run;
  } else {
    const handle = await session.getCommand(run.command_id);
    exitCode = handle.exitCode;
    if (exitCode != null) status = exitCode === 0 ? "succeeded" : "failed";
    else if (cancel || run.expired) {
      await handle.kill("SIGKILL");
      status = cancel ? "cancelled" : "timed_out";
    }
    // Read a bounded prefix of the SDK's replayable stream. A short poll
    // deadline keeps an idle process from holding the request until exit.
    const signal = AbortSignal.timeout(status === "running" ? 600 : 5_000);
    let text = "";
    try {
      for await (const chunk of handle.logs({ signal })) {
        text += chunk.data.slice(0, 32_001 - text.length);
        if (text.length >= 32_001) break;
      }
    } catch (error) {
      if (!signal.aborted && status === "running") throw error;
    }
    const latest = scrubSecrets(text.slice(0, 32_000).replaceAll("\0", "")) +
      (text.length > 32_000 ? "\n[output truncated]" : "");
    if (latest.length >= output.length) output = latest;
  }
  const updated = await db.execute<Run>(sql`
    update code_run set status = ${status}, exit_code = ${exitCode},
      output = case when length(output) > length(${output}::text) then output else ${output} end
    where id = ${run.id} and status = 'running' returning ${columns}
  `);
  if (updated.rows[0]) return updated.rows[0];
  const latest = await db.execute<Run>(sql`select ${columns} from code_run where id = ${run.id}`);
  if (!latest.rows[0]) throw new ProjectCodeError("Run not found.", 404);
  return latest.rows[0];
}

export async function codeRuns(chatId: string, checkout: Checkout, runId?: string, cancel = false) {
  const { rows } = await db.execute<Run>(sql`
    select ${columns} from code_run where chat_id = ${chatId} and root_id = ${checkout.root.id}
    ${runId ? sql`and id = ${runId}` : sql``}
    order by created_at desc limit 20
  `);
  if (runId && !rows.length) throw new ProjectCodeError("Run not found.", 404);
  return Promise.all(rows.map(async row => publicRun(await refreshRun(row, checkout, cancel))));
}
