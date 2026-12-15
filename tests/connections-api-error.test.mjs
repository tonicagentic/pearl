import assert from "node:assert/strict";
import test from "node:test";

import { readResponseError } from "../lib/connections/api-error.ts";

test("stale authorize 409 surfaces the provider-specific JSON body", async () => {
  const response = new Response(
    JSON.stringify({
      error: "A Stripe connector has not been configured.",
    }),
    { status: 409, headers: { "content-type": "application/json" } },
  );
  assert.equal(
    await readResponseError(response, "Could not start authorization"),
    "A Stripe connector has not been configured.",
  );
});

test("authorize errors without a JSON body keep the status fallback", async () => {
  const response = new Response("nope", { status: 502 });
  assert.equal(
    await readResponseError(response, "Could not start authorization."),
    "Could not start authorization (502).",
  );
});
