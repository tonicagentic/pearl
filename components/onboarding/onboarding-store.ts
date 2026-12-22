"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

import type {
  OnboardingPatch,
  OnboardingState,
} from "@/lib/onboarding/catalog";

type Snapshot = {
  readonly state: OnboardingState | null;
  readonly loading: boolean;
  readonly error: string | null;
};

const EMPTY: Snapshot = { state: null, loading: false, error: null };
const snapshots = new Map<string, Snapshot>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

function emit(accountId: string, next: Snapshot) {
  snapshots.set(accountId, next);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function load(accountId: string, force = false) {
  const current = snapshots.get(accountId) ?? EMPTY;
  const pending = inflight.get(accountId);
  if (!force && (current.state || pending)) return pending;
  if (pending) return pending;

  emit(accountId, { ...current, loading: true, error: null });
  const request = (async () => {
    try {
      const response = await fetch("/api/onboarding", {
        credentials: "include",
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error("Could not load setup.");
      }
      const data = (await response.json()) as {
        onboarding: OnboardingState;
      };
      emit(accountId, {
        state: data.onboarding,
        loading: false,
        error: null,
      });
    } catch (cause) {
      emit(accountId, {
        ...(snapshots.get(accountId) ?? EMPTY),
        loading: false,
        error: cause instanceof Error ? cause.message : "Could not load setup.",
      });
    } finally {
      inflight.delete(accountId);
    }
  })();
  inflight.set(accountId, request);
  return request;
}

async function save(
  accountId: string,
  patch: OnboardingPatch,
) {
  emit(accountId, {
    ...(snapshots.get(accountId) ?? EMPTY),
    loading: true,
    error: null,
  });
  try {
    const response = await fetch("/api/onboarding", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      credentials: "include",
      body: JSON.stringify(patch),
    });
    const data = (await response.json().catch(() => null)) as {
      onboarding?: OnboardingState;
      error?: string;
    } | null;
    if (!response.ok || !data?.onboarding) {
      throw new Error(data?.error || "Could not save setup.");
    }
    emit(accountId, {
      state: data.onboarding,
      loading: false,
      error: null,
    });
    return true;
  } catch (cause) {
    emit(accountId, {
      ...(snapshots.get(accountId) ?? EMPTY),
      loading: false,
      error: cause instanceof Error ? cause.message : "Could not save setup.",
    });
    return false;
  }
}

export function useWebOnboarding(accountId: string | null | undefined) {
  const current = useSyncExternalStore(
    subscribe,
    () => (accountId ? snapshots.get(accountId) ?? EMPTY : EMPTY),
    () => EMPTY,
  );
  useEffect(() => {
    if (accountId) void load(accountId);
  }, [accountId]);

  return {
    ...current,
    refresh: useCallback(
      () => (accountId ? load(accountId, true) : Promise.resolve()),
      [accountId],
    ),
    save: useCallback(
      (patch: OnboardingPatch) =>
        accountId ? save(accountId, patch) : Promise.resolve(false),
      [accountId],
    ),
  };
}
