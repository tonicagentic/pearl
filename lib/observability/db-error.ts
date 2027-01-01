import { reportAppError } from "@/lib/observability/report-error";
import { beginQuerySample } from "@/lib/observability/query-sample";

type PgLikeError = {
  readonly code?: unknown;
  readonly constraint?: unknown;
  readonly table?: unknown;
  readonly schema?: unknown;
  readonly routine?: unknown;
  readonly cause?: unknown;
};

function asPgError(error: unknown): PgLikeError | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as PgLikeError;
  if (typeof candidate.code === "string") return candidate;
  if (candidate.cause) return asPgError(candidate.cause);
  return candidate;
}

async function currentRoute(): Promise<string | undefined> {
  try {
    const { headers } = await import("next/headers");
    const requestHeaders = await headers();
    return (
      requestHeaders.get("x-invoke-path") ??
      requestHeaders.get("next-url") ??
      requestHeaders.get("x-matched-path") ??
      undefined
    );
  } catch {
    return undefined;
  }
}

/** Report SQLSTATE / constraint / route. Never includes bound values or row data. */
export function reportDatabaseError(
  error: unknown,
  source: "main" | "finance",
): void {
  const pg = asPgError(error);
  void currentRoute().then((route) => {
    reportAppError(error, {
      source: `db/${source}`,
      path: route,
      extra: {
        sqlstate: typeof pg?.code === "string" ? pg.code : undefined,
        constraint: typeof pg?.constraint === "string" ? pg.constraint : undefined,
        table: typeof pg?.table === "string" ? pg.table : undefined,
        schema: typeof pg?.schema === "string" ? pg.schema : undefined,
        routine: typeof pg?.routine === "string" ? pg.routine : undefined,
      },
    });
  });
}

export async function withQueryTimeout<T>(
  run: () => Promise<T>,
  timeoutMs: number,
  source: "main" | "finance",
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${source} query timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } catch (error) {
    reportDatabaseError(error, source);
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function wrapAsyncQuery<TArgs extends unknown[], TResult>(
  query: (...args: TArgs) => Promise<TResult>,
  source: "main" | "finance",
  timeoutMs?: number,
): (...args: TArgs) => Promise<TResult> {
  return async (...args: TArgs) => {
    const record = beginQuerySample();
    const run = async () => {
      const result = await query(...args);
      record?.(result);
      return result;
    };
    if (timeoutMs) return withQueryTimeout(run, timeoutMs, source);
    try {
      return await run();
    } catch (error) {
      reportDatabaseError(error, source);
      throw error;
    }
  };
}
