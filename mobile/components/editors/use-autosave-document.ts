import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";

export type AutosaveContext = {
  /** True only if this save still belongs to the active document & mounted screen. */
  readonly isCurrent: () => boolean;
};

/**
 * Shared debounced autosave controller for mobile document editors.
 *
 * Guarantees:
 * - Generation guard bumped on document key change & unmount (prevents stale setState / cross-doc clobber)
 * - Follow-up flush via `pendingSaveRef` when edits arrive while a save is already in flight
 * - Automatic flush when app backgrounds (`AppState` -> background/inactive)
 * - Clean unmount flush that skips duplicate concurrent writes when a save is already running
 */
export function useAutosaveDocument({
  documentKey,
  debounceMs = 800,
  isDirty,
  onSave,
  onUnmountSave,
}: {
  readonly documentKey: string;
  readonly debounceMs?: number;
  readonly isDirty: () => boolean;
  readonly onSave: (context: AutosaveContext) => Promise<boolean>;
  readonly onUnmountSave?: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef(false);
  const pendingSaveRef = useRef(false);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);

  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const onUnmountSaveRef = useRef(onUnmountSave);
  onUnmountSaveRef.current = onUnmountSave;

  const cancelPending = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const invalidateGeneration = useCallback(() => {
    generationRef.current += 1;
    pendingSaveRef.current = false;
    cancelPending();
  }, [cancelPending]);

  const flushNow = useCallback(async (): Promise<boolean> => {
    cancelPending();
    if (!isDirtyRef.current()) {
      pendingSaveRef.current = false;
      return true;
    }
    if (savingRef.current) {
      pendingSaveRef.current = true;
      return false;
    }

    savingRef.current = true;
    if (mountedRef.current) setSaving(true);
    const generation = ++generationRef.current;
    const isCurrent = () =>
      mountedRef.current && generationRef.current === generation;

    try {
      return await onSaveRef.current({ isCurrent });
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
      if (pendingSaveRef.current && isCurrent()) {
        pendingSaveRef.current = false;
        void Promise.resolve().then(() => {
          if (mountedRef.current && generationRef.current === generation) {
            void flushNow();
          }
        });
      }
    }
  }, [cancelPending]);

  const scheduleSave = useCallback(() => {
    cancelPending();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void flushNow();
    }, debounceMs);
  }, [cancelPending, debounceMs, flushNow]);

  // Flush pending debounced edits before iOS suspends the app.
  useEffect(() => {
    const subscription = AppState.addEventListener(
      "change",
      (status: AppStateStatus) => {
        if (status === "background" || status === "inactive") {
          if (timerRef.current || isDirtyRef.current()) {
            void flushNow();
          }
        }
      },
    );
    return () => subscription.remove();
  }, [flushNow]);

  // Invalidate in-flight saves & flush any unsaved draft when switching documentKey or unmounting.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      cancelPending();
      const shouldFlush = !savingRef.current && isDirtyRef.current();
      generationRef.current += 1;
      pendingSaveRef.current = false;
      if (shouldFlush) {
        if (onUnmountSaveRef.current) {
          onUnmountSaveRef.current();
        } else {
          void onSaveRef.current({ isCurrent: () => false });
        }
      }
    };
  }, [cancelPending, documentKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  return {
    saving,
    scheduleSave,
    flushNow,
    cancelPending,
    invalidateGeneration,
    hasPendingTimer: () => timerRef.current != null,
    savingRef,
  };
}
