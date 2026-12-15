import { isWorkMode, normalizeWorkMode, type WorkMode } from "../../../lib/work-mode";

/** Older rows have only a filing key. An explicit Auto must win over it. */
export function chatWorkMode(chat: { workMode?: unknown; builtinSpecialistKey?: string | null }) {
  return normalizeWorkMode(chat.workMode ?? chat.builtinSpecialistKey);
}

/** Owned by one session binding, including while it is retained offscreen. */
export class ChatWorkMode {
  private snapshot: { mode: WorkMode; locked: boolean };
  private readonly listeners = new Set<() => void>();
  private version = 0;
  private preparing = 0;
  private saving?: Promise<void>;

  constructor(mode: WorkMode) {
    this.snapshot = { mode, locked: false };
  }

  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(mode: WorkMode) {
    const locked = Boolean(this.saving || this.preparing);
    if (mode === this.snapshot.mode && locked === this.snapshot.locked) return;
    this.snapshot = { mode, locked };
    for (const listener of this.listeners) listener();
  }

  /** Ignore GETs and list polls that overlapped a local change or send. */
  captureRefresh() {
    const version = this.snapshot.locked ? null : ++this.version;
    return (mode: unknown) => {
      if (version !== this.version || !isWorkMode(mode)) return;
      this.publish(mode);
    };
  }

  async select(mode: WorkMode, save?: () => Promise<void>) {
    const previous = this.snapshot.mode;
    if (mode === previous || this.snapshot.locked) return;
    this.version++;
    this.saving = save?.();
    this.publish(mode);
    if (!this.saving) return;
    try {
      await this.saving;
    } catch (error) {
      this.publish(previous);
      throw error;
    } finally {
      this.saving = undefined;
      this.publish(this.snapshot.mode);
    }
  }

  /** Wait for an explicit PATCH, never issue one as part of a send. */
  async prepare<T extends { chat: { workMode?: WorkMode } } | { allowed: false }>(
    request: (mode: WorkMode) => Promise<T>,
  ) {
    const version = ++this.version;
    this.preparing++;
    this.publish(this.snapshot.mode);
    try {
      if (this.saving) await this.saving;
      const result = await request(this.snapshot.mode);
      const canonical = "chat" in result ? result.chat.workMode : undefined;
      const mode = isWorkMode(canonical) ? canonical : this.snapshot.mode;
      if (version === this.version) this.publish(mode);
      return { result, mode };
    } finally {
      this.preparing--;
      this.publish(this.snapshot.mode);
    }
  }
}
