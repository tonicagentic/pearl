const transportMessages = [
  /failed to fetch|fetch failed|load failed|networkerror|network (?:request failed|error|unavailable|connection|is unreachable)/i,
  /internet connection appears to be offline|socket (?:hang up|closed|error)|premature close/i,
  /(?:stream|connection) (?:was )?(?:lost|reset|closed|interrupted|dropped|disconnected|idle|terminated|kept disconnecting)/i,
  /failed to open message stream|timed out|^(?:network|timeout|interrupted|disconnected|terminated|offline)$/i,
  /^Failed to load the chat \((?:408|425|500|502|503|504)\)/i,
];

// The web and Expo clients can be different copies of eve. Use the wire
// codes (and the names eve gives errors from settled turns), not instanceof.
export function isTransportError(error: unknown): boolean {
  const fields = error && typeof error === "object"
    ? error as Record<string, unknown> : {};
  const code = String(fields.code ?? "");
  const name = String(fields.name ?? "");
  const message = String(fields.message ?? (typeof error === "string" ? error : ""));
  if (code === "session_not_ready") return true;
  const applicationError = /^(?:model_|turn_|tool_|billing_|payment_|session_|auth_|unpaid|(?:trial_)?cap_reached|guest_limit_reached)/i;
  if (applicationError.test(name) || applicationError.test(code)) {
    return false;
  }
  const status = fields.status ?? fields.statusCode;
  if (typeof status === "number") {
    return [0, 408, 425, 500, 502, 503, 504].includes(status);
  }
  if (/^(?:ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EPIPE|ENETUNREACH|ENETDOWN|UND_ERR_(?:SOCKET|.*TIMEOUT))$/.test(code)) return true;
  if (name === "NetworkError" || name === "TimeoutError") return true;
  return transportMessages.some((pattern) => pattern.test(message));
}

export function isPendingSubmission(error: unknown): boolean {
  return error instanceof Error && /pending submissions/i.test(error.message);
}

type ReconnectOptions = {
  resume: () => Promise<void>;
  eligible: () => boolean;
  onSuccess?: () => void;
  onTerminal?: (error: unknown) => void;
};

/** One catch-up per handle. Only a successful read authorizes marking it read. */
export function createReconnectController(options: ReconnectOptions) {
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let flight: Promise<boolean> | undefined;
  let settle: ((success: boolean) => void) | undefined;
  let delay = 250;

  function finish(success: boolean) {
    const resolve = settle;
    flight = undefined;
    settle = undefined;
    delay = 250;
    resolve?.(success);
  }

  async function attempt() {
    if (disposed || !options.eligible()) return finish(false);
    try {
      await options.resume();
    } catch (error) {
      if (disposed || !options.eligible()) return finish(false);
      if (!isPendingSubmission(error) && !isTransportError(error)) {
        finish(false);
        options.onTerminal?.(error);
        return;
      }
      // Pending submissions must finish before resume; they aren't evidence
      // that the read succeeded, nor permission to cancel or repost a send.
      timer = setTimeout(attempt, Math.round(delay * (0.75 + Math.random() / 4)));
      delay = Math.min(10_000, delay * 2);
      return;
    }
    if (disposed || !options.eligible()) return finish(false);
    finish(true);
    options.onSuccess?.();
  }

  return {
    request(): Promise<boolean> {
      if (disposed) return Promise.resolve(false);
      if (flight) return flight;
      // Publish the flight before calling resume: eve can call onError
      // synchronously, including during the first attach.
      const result = new Promise<boolean>((resolve) => { settle = resolve; });
      flight = result;
      void attempt();
      return result;
    },
    dispose(): void {
      disposed = true;
      clearTimeout(timer);
      finish(false);
    },
  };
}
