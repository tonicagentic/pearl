import type { WorkpaperLine } from "../types";
import type { FormLineSpec, YearSpinePack } from "./types";

export type ReconcileFailure = {
  form: string;
  lineId: string;
  kind: FormLineSpec["kind"];
  expectedCents: number;
  actualCents: number;
  deltaCents: number;
  instructionRef?: string;
  message: string;
};

export type ReconcileResult = {
  ok: boolean;
  checked: number;
  failures: ReconcileFailure[];
};

function key(form: string, lineId: string) {
  return `${form}::${lineId}`;
}

/** Duplicates in this index invalidate reconciliation below. */
export function indexWorkpapers(
  workpapers: WorkpaperLine[],
): Map<string, number> {
  const map = new Map<string, number>();
  for (const w of workpapers) {
    map.set(key(w.form, w.line), w.amountCents);
  }
  return map;
}

function amount(
  map: Map<string, number>,
  form: string,
  lineId: string,
): number {
  return map.get(key(form, lineId)) ?? 0;
}

function shouldCheck(
  spec: FormLineSpec,
  map: Map<string, number>,
): boolean {
  if (!spec.requiredWhenLine) return true;
  const cents = amount(
    map,
    spec.requiredWhenLine.form,
    spec.requiredWhenLine.lineId,
  );
  return cents !== 0 || map.has(key(spec.requiredWhenLine.form, spec.requiredWhenLine.lineId));
}

/**
 * Check sum / diff / carry spine specs against workpaper amounts.
 * Do not infer missing amounts, including zero, or tolerate cent discrepancies.
 */
export function reconcileWorkpapers(
  workpapers: WorkpaperLine[],
  pack: YearSpinePack,
): ReconcileResult {
  const map = indexWorkpapers(workpapers);
  const failures: ReconcileFailure[] = [];
  let checked = 0;
  const seen = new Set<string>();
  for (const line of workpapers) {
    const id = key(line.form, line.line);
    if (seen.has(id) || !Number.isSafeInteger(line.amountCents)) {
      failures.push({ form: line.form, lineId: line.line, kind: "input", expectedCents: 0,
        actualCents: line.amountCents, deltaCents: 0, message: `Duplicate or invalid amount: ${id}` });
    }
    seen.add(id);
  }

  for (const spec of pack.lines) {
    if (spec.kind !== "sum" && spec.kind !== "diff" && spec.kind !== "carry") {
      continue;
    }
    if (!shouldCheck(spec, map)) continue;

    const actual = amount(map, spec.form, spec.lineId);
    // Only check when the target line was emitted (or any source was).
    const targetPresent = map.has(key(spec.form, spec.lineId));
    const sources = spec.sources ?? [];
    const sourceForm = spec.sourceForm ?? spec.form;
    const anySource = sources.some((s) => map.has(key(sourceForm, s)));
    if (!targetPresent && !anySource) continue;
    if (!targetPresent || !sources.length || sources.some((id) => !map.has(key(sourceForm, id)))) {
      failures.push({ form: spec.form, lineId: spec.lineId, kind: spec.kind, expectedCents: 0,
        actualCents: actual, deltaCents: 0, message: `${spec.form} line ${spec.lineId}: missing target or source` });
      continue;
    }

    let expected = 0;
    if (spec.kind === "sum") {
      expected = sources.reduce(
        (s, id) => s + amount(map, sourceForm, id),
        0,
      );
    } else if (spec.kind === "diff") {
      const a = amount(map, sourceForm, sources[0] ?? "");
      const b = amount(map, sourceForm, sources[1] ?? "");
      expected = a - b;
    } else if (spec.kind === "carry") {
      expected = amount(map, sourceForm, sources[0] ?? "");
    }

    checked += 1;
    const delta = actual - expected;
    if (delta !== 0) {
      failures.push({
        form: spec.form,
        lineId: spec.lineId,
        kind: spec.kind,
        expectedCents: expected,
        actualCents: actual,
        deltaCents: delta,
        instructionRef: spec.instructionRef,
        message: `${spec.form} line ${spec.lineId}: expected ${expected}¢ (${spec.kind}), got ${actual}¢`,
      });
    }
  }

  return { ok: checked > 0 && failures.length === 0, checked, failures };
}
