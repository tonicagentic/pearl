/**
 * Chat-scoped pending composer attachments. Survives adapter/input remounts
 * within the same chat; cleared only on remove, successful send, or new chat.
 */

import { useSyncExternalStore } from "react";

export type PendingAttachmentStatus = "uploading" | "ready" | "failed";

export type PendingAttachmentDraft = {
  readonly name: string;
  readonly contentType: string;
  readonly type: "image" | "document";
  readonly content: (
    | { type: "image"; image: string }
    | { type: "text"; text: string }
    | { type: "file"; data: string; mimeType: string; filename?: string }
  )[];
  /**
   * Local file URI from the picker / camera / paste cache. Used to open the
   * platform file viewer before send. Composer content often only holds a
   * remote URL or extracted text, so this must be kept beside the draft.
   */
  readonly previewUri?: string;
  /**
   * Optimistic-upload lifecycle. Drafts appear in the composer instantly with
   * their local preview; `uploading` blocks send, `failed` offers a retry on
   * the thumbnail. Undefined reads as `ready` (drafts written before this
   * field existed).
   */
  readonly status?: PendingAttachmentStatus;
};

const byChat = new Map<string, PendingAttachmentDraft[]>();
const listeners = new Set<() => void>();
const EMPTY_DRAFTS: readonly PendingAttachmentDraft[] = [];

function notifyPendingAttachments(): void {
  listeners.forEach((listener) => listener());
}

export function subscribePendingAttachments(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reactive read of one chat's drafts (composer thumbnail status overlays). */
export function usePendingAttachments(
  chatKey: string,
): readonly PendingAttachmentDraft[] {
  return useSyncExternalStore(
    subscribePendingAttachments,
    () => getPendingAttachments(chatKey),
    () => getPendingAttachments(chatKey),
  );
}

/** Stable key for the untitled draft chat. */
export const PENDING_ATTACHMENTS_DRAFT_KEY = "draft";

export function chatAttachmentKey(chatId: string | null | undefined): string {
  return chatId ?? PENDING_ATTACHMENTS_DRAFT_KEY;
}

export function getPendingAttachments(
  chatKey: string,
): readonly PendingAttachmentDraft[] {
  return byChat.get(chatKey) ?? EMPTY_DRAFTS;
}

export function setPendingAttachments(
  chatKey: string,
  attachments: readonly PendingAttachmentDraft[],
): void {
  if (attachments.length === 0) {
    if (byChat.delete(chatKey)) notifyPendingAttachments();
    return;
  }
  byChat.set(chatKey, [...attachments]);
  notifyPendingAttachments();
}

export function clearPendingAttachments(chatKey: string): void {
  if (byChat.delete(chatKey)) notifyPendingAttachments();
}

export function appendPendingAttachment(
  chatKey: string,
  attachment: PendingAttachmentDraft,
): void {
  const current = byChat.get(chatKey) ?? [];
  byChat.set(chatKey, [...current, attachment]);
  notifyPendingAttachments();
}

export function removePendingAttachment(
  chatKey: string,
  name: string,
  contentType: string,
): void {
  const current = byChat.get(chatKey) ?? [];
  const next = current.filter(
    (item) => !(item.name === name && item.contentType === contentType),
  );
  setPendingAttachments(chatKey, next);
}

export function findPendingAttachment(
  chatKey: string,
  name: string,
  contentType?: string,
): PendingAttachmentDraft | undefined {
  const current = byChat.get(chatKey) ?? [];
  const exact = current.find(
    (item) =>
      item.name === name &&
      (contentType === undefined || item.contentType === contentType),
  );
  if (exact) return exact;
  // Content type can change when an upload resolves; the name still matches.
  const sameName = current.filter((item) => item.name === name);
  return sameName.length === 1 ? sameName[0] : undefined;
}

export function updatePendingAttachment(
  chatKey: string,
  name: string,
  contentType: string,
  patch: Partial<PendingAttachmentDraft>,
): void {
  const current = byChat.get(chatKey) ?? [];
  let matched = false;
  const next = current.map((item) => {
    if (matched) return item;
    if (item.name !== name) return item;
    if (item.contentType !== contentType) {
      const sameName = current.filter((entry) => entry.name === name);
      if (sameName.length !== 1) return item;
    }
    matched = true;
    return { ...item, ...patch };
  });
  if (matched) setPendingAttachments(chatKey, next);
}

/**
 * When the composer remounts and sync rewrites drafts from attachment
 * content, keep any previewUri / upload status stored for the same chip.
 */
export function mergePreviewUris(
  previous: readonly PendingAttachmentDraft[],
  next: readonly PendingAttachmentDraft[],
): PendingAttachmentDraft[] {
  return next.map((draft) => {
    const match =
      previous.find(
        (item) =>
          item.name === draft.name &&
          item.contentType === draft.contentType &&
          (Boolean(item.previewUri) || item.status !== undefined),
      ) ??
      (() => {
        const sameName = previous.filter((item) => item.name === draft.name);
        return sameName.length === 1 ? sameName[0] : undefined;
      })();
    if (!match) return draft;
    return {
      ...draft,
      previewUri: draft.previewUri ?? match.previewUri,
      status: draft.status ?? match.status,
    };
  });
}
