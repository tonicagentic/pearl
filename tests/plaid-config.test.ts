import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  getPlaidEnv,
  getPlaidProducts,
  getPlaidRedirectUri,
} from "../lib/finance/plaid.ts";

const ORIGINAL_ENV = {
  PLAID_ENV: process.env.PLAID_ENV,
  PLAID_PRODUCTS: process.env.PLAID_PRODUCTS,
  PLAID_REDIRECT_URI: process.env.PLAID_REDIRECT_URI,
};

afterEach(() => {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("getPlaidProducts", () => {
  it("defaults to transactions when unset or empty", () => {
    delete process.env.PLAID_PRODUCTS;
    assert.deepEqual(getPlaidProducts(), ["transactions"]);
    process.env.PLAID_PRODUCTS = "   ";
    assert.deepEqual(getPlaidProducts(), ["transactions"]);
  });

  it("parses comma-separated product lists", () => {
    process.env.PLAID_PRODUCTS = "transactions, investments, liabilities";
    assert.deepEqual(getPlaidProducts(), [
      "transactions",
      "investments",
      "liabilities",
    ]);
  });

  it("strips accidental surrounding quotes pasted into env dashboards", () => {
    process.env.PLAID_PRODUCTS = '"transactions"';
    assert.deepEqual(getPlaidProducts(), ["transactions"]);

    process.env.PLAID_PRODUCTS = "'transactions', 'investments'";
    assert.deepEqual(getPlaidProducts(), ["transactions", "investments"]);
  });

  it("accepts accidental JSON array syntax", () => {
    process.env.PLAID_PRODUCTS = '["transactions", "liabilities"]';
    assert.deepEqual(getPlaidProducts(), ["transactions", "liabilities"]);
  });
});

describe("getPlaidEnv / getPlaidRedirectUri", () => {
  it("strips accidental quotes from PLAID_ENV and PLAID_REDIRECT_URI", () => {
    process.env.PLAID_ENV = '"production"';
    assert.equal(getPlaidEnv(), "production");

    process.env.PLAID_REDIRECT_URI = '"https://pearl.diy/plaid-oauth"';
    assert.equal(getPlaidRedirectUri(), "https://pearl.diy/plaid-oauth");
  });
});
