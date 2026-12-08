"use server";

import { revalidatePath } from "next/cache";

import { ensureUserForPrincipal } from "@/lib/db/issues";
import {
  createNote,
  deleteNote,
  getNote,
  updateNote,
} from "@/lib/db/project-notes";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

async function requireViewer() {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup);
  if (!viewer || setup.storageMode !== "database") {
    throw new Error("Sign in with durable storage to manage notes.");
  }
  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });
  return viewer;
}

function revalidateNotes(
  projectId?: string | null,
  goalId?: string | null,
) {
  if (projectId) revalidatePath(`/projects/${projectId}`);
  if (goalId) revalidatePath(`/goals/${goalId}`);
}

export async function createNoteAction(input: {
  readonly title: string;
  readonly markdown?: string;
  readonly projectId?: string | null;
  readonly goalId?: string | null;
}) {
  const viewer = await requireViewer();
  const note = await createNote(viewer.id, input);
  revalidateNotes(note.projectId, note.goalId);
  return note;
}

export async function updateNoteAction(
  noteId: string,
  input: {
    readonly title?: string;
    readonly markdown?: string;
  },
) {
  const viewer = await requireViewer();
  const existing = await getNote(viewer.id, noteId);
  if (!existing) throw new Error("Unknown note.");
  const note = await updateNote(viewer.id, noteId, input);
  if (!note) throw new Error("Unknown note.");
  revalidateNotes(note.projectId, note.goalId);
  return note;
}

export async function deleteNoteAction(noteId: string) {
  const viewer = await requireViewer();
  const existing = await getNote(viewer.id, noteId);
  if (!existing) throw new Error("Unknown note.");
  await deleteNote(viewer.id, noteId);
  revalidateNotes(existing.projectId, existing.goalId);
  return { ok: true as const };
}
