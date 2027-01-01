import { AsyncLocalStorage } from "node:async_hooks";

type Sample = { queries: number; rows: number; estimatedResultBytes: number };
const samples = new AsyncLocalStorage<Sample>();

export async function sampleQueries<T>(run: () => Promise<T>) {
  const sample: Sample = { queries: 0, rows: 0, estimatedResultBytes: 0 };
  const result = await samples.run(sample, run);
  return { result, sample };
}

export function beginQuerySample(): ((value: unknown) => void) | undefined {
  const sample = samples.getStore();
  if (!sample) return;
  sample.queries++;
  return value => {
    if (!value || typeof value !== "object") return;
    const rows = Array.isArray(value) ? value : "rows" in value ? value.rows : undefined;
    if (!Array.isArray(rows)) return;
    sample.rows += rows.length;
    // Sampled JSON size, not actual Postgres wire or HTTP egress.
    for (const row of rows) {
      try { sample.estimatedResultBytes += Buffer.byteLength(JSON.stringify(row)); } catch {}
    }
  };
}
