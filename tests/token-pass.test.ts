import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  tokenPassCapacityKind,
  tokenPassCapacityMessage,
} from "../lib/billing/token-pass.ts";

describe("Token Pass capacity errors", () => {
  it("recognizes the five-hour window without treating unrelated 429s as capacity", () => {
    const error = {
      status: 429,
      type: "rate_limit_exceeded",
      message:
        "Your Vercel Token Pass 5-hour limit is used up. Reset at 22:00 UTC.",
    };
    assert.equal(tokenPassCapacityKind(error), "window");
    assert.match(tokenPassCapacityMessage(error) ?? "", /shared free-model window/i);
    assert.equal(
      tokenPassCapacityKind({
        status: 429,
        message: "Provider rate limit exceeded.",
      }),
      null,
    );
  });

  it("recognizes monthly exhaustion and inactive-pass errors through causes", () => {
    assert.equal(
      tokenPassCapacityKind(
        new Error("Gateway failed", {
          cause: {
            message:
              "Your Vercel Token Pass credits are used up until your next billing cycle.",
          },
        }),
      ),
      "monthly",
    );
    assert.equal(
      tokenPassCapacityKind(
        "This API key requires an active Vercel Token Pass.",
      ),
      "inactive",
    );
  });
});
