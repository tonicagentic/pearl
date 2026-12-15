import { authedJson, authedVoid } from "./http";
import { cached, mergePending, type QuerySource } from "./offline/workspace-read";

export type NoteSummaryDto = {
  readonly id: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly goalId: string | null;
  readonly title: string;
  /** Present on fresh API payloads; may be missing from older cache entries. */
  readonly preview?: string | null;
  readonly updatedAt: string;
};

export type NoteDto = {
  readonly id: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly goalId: string | null;
  readonly title: string;
  readonly markdown: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export async function fetchAllNotes(source?: QuerySource): Promise<readonly NoteSummaryDto[]> {
  const data = await authedJson<{ notes: NoteSummaryDto[] }>("/api/notes", { signal: source?.signal });
  return mergePending("note", data.notes, cached(source, ["notes"]));
}

export async function fetchNote(noteId: string, signal?: AbortSignal): Promise<NoteDto> {
  const data = await authedJson<{ note: NoteDto }>(
    `/api/notes/${encodeURIComponent(noteId)}`,
    { signal },
  );
  if (typeof data.note?.markdown !== "string") throw new Error("Document body unavailable.");
  return data.note;
}

export async function createNoteRequest(input: {
  readonly title?: string;
  readonly markdown?: string;
  readonly projectId?: string | null;
  readonly goalId?: string | null;
} = {}, headers?: Record<string, string>): Promise<NoteDto> {
  const data = await authedJson<{ note: NoteDto }>("/api/notes", {
    method: "POST",
    headers,
    json: input,
  });
  return data.note;
}

export async function updateNoteRequest(
  noteId: string,
  input: {
    readonly title?: string;
    readonly markdown?: string;
    readonly projectId?: string | null;
    readonly goalId?: string | null;
  },
  headers?: Record<string,string>,
): Promise<NoteDto> {
  const data = await authedJson<{ note: NoteDto }>(
    `/api/notes/${encodeURIComponent(noteId)}`,
    { method: "PATCH", json: input, headers },
  );
  return data.note;
}

export async function deleteNoteRequest(noteId: string, headers?: Record<string,string>): Promise<void> {
  await authedVoid(`/api/notes/${encodeURIComponent(noteId)}`, {
    method: "DELETE",
    headers,
  });
}