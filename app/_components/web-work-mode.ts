import { WORK_MODE_MARKER } from "@/lib/agent-mode-context";
import type { PrepareChatResult } from "@/lib/chat/persistence-client";
import { normalizeWorkMode, type WorkMode } from "@/lib/work-mode";

export function initialWorkMode(chat: {
  workMode?: WorkMode;
  builtinSpecialistKey: string | null;
} | null): WorkMode {
  // Only older chat details lack a mode. Explicit Auto overrides the origin.
  return normalizeWorkMode(chat?.workMode ?? chat?.builtinSpecialistKey);
}

export type WorkModeView = { mode: WorkMode; busy: boolean };

export function workModeContext(
  mode: WorkMode,
  customAgent: string | null,
  remoteAgent: string | null,
): Record<string, string> {
  return customAgent || remoteAgent ? {} : { [WORK_MODE_MARKER]: mode };
}

/** One per mounted chat. Never let an older prepare race a newer picker PATCH. */
export function createWebWorkMode(initial: WorkMode, publish: (view: WorkModeView) => void) {
  let mode = initial;
  let saving: Promise<void> | undefined;
  let preparing = 0;
  let latest = 0;
  const notify = () => publish({ mode, busy: !!saving || preparing > 0 });

  return {
    get mode() { return mode; },
    async select(next: WorkMode, save?: (next: WorkMode) => Promise<WorkMode>) {
      if (saving || preparing || next === mode) return;
      if (!save) {
        mode = next;
        notify();
        return;
      }
      saving = save(next).then((saved) => { mode = saved; });
      publish({ mode: next, busy: true });
      try {
        await saving;
      } finally {
        saving = undefined;
        notify();
      }
    },
    async prepare(send: () => Promise<PrepareChatResult>) {
      const sequence = ++latest;
      preparing++;
      if (!saving) notify();
      try {
        // A send immediately after a click must see the committed choice.
        if (saving) await saving;
        const result = await send();
        if (result.allowed && sequence === latest) {
          mode = result.chat.workMode;
        }
        return result;
      } finally {
        preparing--;
        notify();
      }
    },
  };
}
