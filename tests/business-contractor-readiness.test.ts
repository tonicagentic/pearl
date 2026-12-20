import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CONTRACTOR_1099_THRESHOLD,
  resolveReadinessStatus,
  taxYearWindow,
} from "@/lib/business/contractor-readiness";

test("taxYearWindow spans one UTC tax year", () => {
  const { start, end } = taxYearWindow(2026);
  assert.equal(start.toISOString(), "2026-01-01T00:00:00.000Z");
  assert.equal(end.toISOString(), "2027-01-01T00:00:00.000Z");
});

test("resolveReadinessStatus applies 1099 rules in order", () => {
  assert.equal(
    resolveReadinessStatus({
      is1099Eligible: false,
      totalPaid: 2_500,
      w9Status: "missing",
      hasTin: false,
    }),
    "not_eligible",
  );
  assert.equal(
    resolveReadinessStatus({
      is1099Eligible: true,
      totalPaid: CONTRACTOR_1099_THRESHOLD - 1,
      w9Status: "verified",
      hasTin: true,
    }),
    "under_threshold",
  );
  assert.equal(
    resolveReadinessStatus({
      is1099Eligible: true,
      totalPaid: CONTRACTOR_1099_THRESHOLD,
      w9Status: "requested",
      hasTin: true,
    }),
    "missing_w9",
  );
  assert.equal(
    resolveReadinessStatus({
      is1099Eligible: true,
      totalPaid: CONTRACTOR_1099_THRESHOLD,
      w9Status: "received",
      hasTin: false,
    }),
    "missing_tin",
  );
  assert.equal(
    resolveReadinessStatus({
      is1099Eligible: true,
      totalPaid: CONTRACTOR_1099_THRESHOLD,
      w9Status: "verified",
      hasTin: true,
    }),
    "ready",
  );
});
