import { useCallback, useEffect, useRef, useState } from "react";

export const AI_TRACE_SHARING_PATH = "/api/diagnostics-settings";
export const AI_TRACE_SHARING_LABEL = "Share AI traces";
export const AI_TRACE_SHARING_DISCLOSURE =
  "When on, Pearl sends model inputs, outputs, and usage to PostHog. Inputs and outputs may include chat text, context, or tool results. This is off by default. Turning it off stops sharing future traces.";

type RequestPreference = (
  signal: AbortSignal,
  shareAiTraces?: boolean,
) => Promise<unknown>;

type State = {
  readonly value: boolean | null;
  readonly pending: "load" | "save" | null;
  readonly error: string | null;
};

/** Mount separately for each account so no preference survives an account switch. */
export function useAiTraceSharing(request: RequestPreference, canRequest: boolean) {
  const [state, setState] = useState<State>({
    value: null,
    pending: "load",
    error: null,
  });
  const active = useRef<AbortController | null>(null);

  const run = useCallback(async (next?: boolean) => {
    if (!canRequest || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setState((previous) => ({
      ...previous,
      pending: next === undefined ? "load" : "save",
      error: null,
    }));

    try {
      const data = await request(controller.signal, next);
      if (
        !data || typeof data !== "object" || !("shareAiTraces" in data) ||
        typeof data.shareAiTraces !== "boolean" ||
        (next !== undefined && data.shareAiTraces !== next)
      ) {
        throw new Error("Unconfirmed trace sharing preference.");
      }
      if (!controller.signal.aborted) {
        setState({ value: data.shareAiTraces, pending: null, error: null });
      }
    } catch {
      if (!controller.signal.aborted) {
        setState((previous) => ({
          ...previous,
          pending: null,
          error: next === undefined
            ? "Couldn’t load AI trace sharing."
            : "Couldn’t confirm the change. Reload the setting to check its current state.",
        }));
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, [canRequest, request]);

  useEffect(() => {
    void run();
  }, [run]);

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  const disabled = !canRequest || state.value === null || state.pending !== null || state.error !== null;

  return {
    value: state.value ?? false,
    disabled,
    error: state.error,
    status: !canRequest
      ? "Reconnect to manage sharing."
      : state.pending === "load"
        ? "Loading…"
        : state.pending === "save"
          ? "Saving…"
          : undefined,
    reload: () => void run(),
    save: (next: boolean) => {
      if (!disabled && next !== state.value) void run(next);
    },
  };
}
