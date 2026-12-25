import { strict as assert } from "node:assert";
import { test } from "node:test";
import { NextRequest } from "next/server.js";
import { GET as start } from "../app/api/auth/desktop-start/route.ts";
import { GET as callback } from "../app/api/auth/desktop-callback/route.ts";
import { POST as exchange } from "../app/api/auth/desktop-exchange/route.ts";
import { desktopCallback, desktopScheme, handoffChallenge, handoffSecret, isHandoffSecret } from "../lib/auth/desktop-handoff.ts";

test("desktop handoff uses matching S256 encoding and a fixed callback allowlist", () => {
  const verifier = handoffSecret();
  assert.ok(isHandoffSecret(verifier));
  assert.equal(handoffChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  assert.equal(desktopScheme("https://elsewhere.test"), null);
  assert.equal(desktopCallback("pearl-dev", { code: verifier }), `pearl-dev://auth/callback?code=${verifier}`);
});

test("invalid desktop auth requests fail before contacting a provider or the database", async () => {
  const verifier = handoffSecret();
  const challenge = handoffChallenge(verifier);
  const startURL = `https://pearl.diy/api/auth/desktop-start?provider=github&scheme=pearl&challenge=${challenge}`;
  assert.equal((await start(new Request(startURL))).status, 400);
  const callbackURL = `https://pearl.diy/api/auth/desktop-callback?scheme=pearl-dev&challenge=${challenge}&nonce=${handoffSecret()}`;
  const result = await callback(new NextRequest(callbackURL));
  assert.equal(result.status, 400);
  assert.equal(result.headers.get("location"), null);

  const invalid = await exchange(new Request("https://pearl.diy/api/auth/desktop-exchange", {
    method: "POST",
    body: JSON.stringify({ scheme: "pearl-dev", code: verifier, verifier: "invalid" }),
  }));
  assert.equal(invalid.status, 400);
  assert.equal(invalid.headers.get("cache-control"), "no-store");
});

test("a development server explains a mismatched OAuth origin without redirecting", async (t) => {
  const saved = new Map([
    ["NODE_ENV", process.env.NODE_ENV],
    ["BETTER_AUTH_URL", process.env.BETTER_AUTH_URL],
  ]);
  t.after(() => {
    for (const [key, value] of saved) {
      if (value === undefined) Reflect.deleteProperty(process.env, key);
      else Reflect.set(process.env, key, value);
    }
  });
  Reflect.set(process.env, "NODE_ENV", "development");
  Reflect.set(process.env, "BETTER_AUTH_URL", "https://pearl.diy");
  const challenge = handoffChallenge(handoffSecret());
  const request = new Request(`http://localhost:3000/api/auth/desktop-start?provider=google&scheme=pearl-dev&challenge=${challenge}`);
  const result = await start(request);
  assert.equal(result.status, 400);
  assert.equal(result.headers.get("location"), null);
  assert.match(await result.text(), /BETTER_AUTH_URL must match/);

  Reflect.set(process.env, "NODE_ENV", "production");
  assert.equal(await (await start(request)).text(), "Invalid Pearl desktop sign-in request.");
});

test("OAuth failure returns to the initiating variant and clears its browser cookie", async () => {
  const challenge = handoffChallenge(handoffSecret());
  const nonce = handoffSecret();
  const url = `https://pearl.diy/api/auth/desktop-callback?scheme=pearl-dev&challenge=${challenge}&nonce=${nonce}&failed=1`;
  const response = await callback(new NextRequest(url, {
    headers: { cookie: `pearl_desktop_oauth=${nonce}.${challenge}.pearl-dev` },
  }));
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "pearl-dev://auth/callback?error=sign_in_failed");
  assert.match(response.headers.get("set-cookie") ?? "", /Max-Age=0/);
});
