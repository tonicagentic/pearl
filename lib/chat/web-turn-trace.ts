// Local diagnostics only. Do not put IDs, prompts, event payloads or URLs into
// a PerformanceEntry. One active composer per document; ignore stale writers.
const enabled = process.env.NEXT_PUBLIC_STREAM_TRACE === "1";
let active: { writer: object; start: number; seen: Set<string> } | undefined;

export function beginWebTurn(writer: object) {
  if (!enabled) return;
  active = { writer, start: performance.now(), seen: new Set() };
}

type Stage = "feedback" | "prepared" | "accepted" | "model" | "tool" | "delta" | "word";

export function markWebTurn(stage: Stage, writer?: object) {
  const trace = active;
  if (!trace || (writer && writer !== trace.writer) || trace.seen.has(stage)) return;
  if (stage === "word" && !trace.seen.has("delta")) return;
  trace.seen.add(stage);
  const publish = () => {
    if (active !== trace) return;
    const name = `pearl:${stage}`;
    performance.clearMeasures(name);
    performance.measure(name, { start: trace.start, end: performance.now() });
  };
  // A React commit isn't a paint. Sample after the browser has had a frame
  // to show it. This measures an upper bound and never delays rendering.
  if (stage === "feedback" || stage === "word") {
    requestAnimationFrame(() => requestAnimationFrame(publish));
  } else publish();
}
