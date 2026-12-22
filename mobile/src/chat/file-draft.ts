import { currentStore, getLocal, listLocal, putLocal, removeLocal, transaction } from "../offline/store";
import { resolveFileId, type FileTarget } from "./file-chat";

// Native drafts live in the encrypted account database. Web has no SQLite
// workspace, so keep its unsent text in memory for the lifetime of the page.
const memory = new Map<string, string>();

export function openFileDraft({ kind, fileId }: FileTarget, viewerId: string | null) {
  const account = currentStore();
  const prefix = `file-chat:draft:${kind}:`;
  const id = resolveFileId(fileId);
  let key = prefix + id;
  if (!account) {
    const scoped = JSON.stringify([viewerId, key]);
    return {
      text: viewerId ? memory.get(scoped) ?? "" : "",
      write(text: string) {
        if (!viewerId) return;
        if (text) memory.set(scoped, text);
        else memory.delete(scoped);
      },
    };
  }

  // Creation may have synced while the editor was closed. Recover the
  // temporary key even when the editor now opens directly by server id.
  let text = getLocal<string>(key);
  if (text === undefined && !id.startsWith("temp:")) {
    const prior = listLocal<string>(prefix + "temp:").find(
      (row) => resolveFileId(row.key.slice(prefix.length)) === id,
    );
    if (prior) {
      key = prior.key;
      text = prior.value;
    }
  }
  return {
    text: text ?? "",
    write(value: string) {
      if (account !== currentStore()) return;
      const next = prefix + resolveFileId(fileId);
      transaction(() => {
        if (key !== next) removeLocal(key);
        if (value) putLocal(next, value);
        else removeLocal(next);
      });
      key = next;
    },
  };
}
