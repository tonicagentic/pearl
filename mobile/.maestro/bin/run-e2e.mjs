#!/usr/bin/env node
/**
 * Guard production agent URLs, prepare throwaway fixtures, run Maestro, write HTML.
 *
 * Usage:
 *   node mobile/.maestro/bin/run-e2e.mjs              # core tags
 *   node mobile/.maestro/bin/run-e2e.mjs --billing    # billing tags
 *   node mobile/.maestro/bin/run-e2e.mjs --catalog    # all tags
 */
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  writeFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";

const __dirname = dirname(fileURLToPath(import.meta.url));
const maestroRoot = resolve(__dirname, "..");
const mobileRoot = resolve(maestroRoot, "..");
const reportDir = join(mobileRoot, "e2e-report");
const fixturePath = join(maestroRoot, ".fixture.json");

/** Top-level flow folders. Run as separate Maestro invocations so an XCTest
 *  driver crash mid-suite does not zero out every remaining flow. */
const FLOW_GROUPS = [
  "account",
  "home",
  "chat",
  "projects",
  "tasks",
  "goals",
  "automations",
  "library",
  "finances",
  "settings",
  "connections",
  "billing",
];


const PRODUCTION_HOSTS = new Set([
  "pearl.diy",
  "www.pearl.diy",
  "pearl.tonicagentic.com",
]);

function agentUrl() {
  return (
    process.env.E2E_AGENT_URL?.trim() ||
    process.env.EXPO_PUBLIC_AGENT_URL?.trim() ||
    "http://localhost:3000"
  );
}

function assertLocalAgent(url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error(`Invalid agent URL: ${url}`);
  }
  if (PRODUCTION_HOSTS.has(host)) {
    throw new Error(
      `Refusing E2E against production host ${host}. Set EXPO_PUBLIC_AGENT_URL to a local agent.`,
    );
  }
}

function stamp() {
  return Date.now().toString(36);
}

function randomPassword() {
  return `Pearl-${randomBytes(6).toString("hex")}!a1`;
}

async function createUser(baseUrl, email, password, name) {
  const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: baseUrl,
    },
    body: JSON.stringify({ email, password, name }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    // Already exists is fine for re-runs with a unique stamp.
    throw new Error(
      body?.message || body?.error || `sign-up failed (${response.status})`,
    );
  }
  return body;
}

async function requestPasswordReset(baseUrl, email) {
  const response = await fetch(`${baseUrl}/api/auth/request-password-reset`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: baseUrl,
    },
    body: JSON.stringify({
      email,
      redirectTo: `${baseUrl}/reset-password`,
    }),
  });
  // Better Auth returns 200 even when the email is unknown.
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      body?.message || body?.error || `request-password-reset failed (${response.status})`,
    );
  }
}

function tokenFromResetUrl(url) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const fromQuery = parsed.searchParams.get("token")?.trim();
    if (fromQuery) return fromQuery;
    const pathMatch = /\/reset-password\/([^/?#]+)/.exec(parsed.pathname);
    if (pathMatch?.[1]) return decodeURIComponent(pathMatch[1]);
  } catch {
    // ignore
  }
  const queryMatch = /[?&]token=([^&]+)/.exec(url);
  if (queryMatch?.[1]) return decodeURIComponent(queryMatch[1]);
  const pathMatch = /\/reset-password\/([^/?#]+)/.exec(url);
  return pathMatch?.[1] ? decodeURIComponent(pathMatch[1]) : null;
}

async function fetchResetToken(baseUrl, email) {
  const url = new URL("/api/e2e/reset-url", baseUrl);
  url.searchParams.set("email", email);
  const response = await fetch(url);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      body?.error ||
        `Could not read reset URL (${response.status}). Start the local agent with PEARL_E2E_HELPERS=1.`,
    );
  }
  const body = await response.json();
  return {
    ...body,
    token: body.token || tokenFromResetUrl(body.url),
  };
}

async function exhaustTrial(baseUrl, email) {
  const response = await fetch(`${baseUrl}/api/e2e/exhaust-trial`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, clear: true }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      body?.error ||
        `Could not exhaust trial (${response.status}). Start the local agent with PEARL_E2E_HELPERS=1.`,
    );
  }
  return response.json();
}

async function prepareFixtures(baseUrl, { requireExhaustTrial = false } = {}) {
  const id = stamp();
  const primary = {
    email: `e2e.${id}@pearl.local`,
    password: randomPassword(),
    name: `E2E ${id}`,
  };
  const secondary = {
    email: `e2e.b.${id}@pearl.local`,
    password: randomPassword(),
    name: `E2E B ${id}`,
  };
  const billingGate = {
    email: `e2e.gate.${id}@pearl.local`,
    password: randomPassword(),
    name: `E2E Gate ${id}`,
  };
  // Reserved for the UI sign-up flow only — not created via API.
  const signup = {
    email: `e2e.signup.${id}@pearl.local`,
    password: randomPassword(),
    name: `E2E Signup ${id}`,
  };
  // Reserved for delete-account (UI sign-up then delete).
  const doomed = {
    email: `e2e.delete.${id}@pearl.local`,
    password: randomPassword(),
    name: `E2E Delete ${id}`,
  };

  await createUser(baseUrl, primary.email, primary.password, primary.name);
  await createUser(baseUrl, secondary.email, secondary.password, secondary.name);
  await createUser(
    baseUrl,
    billingGate.email,
    billingGate.password,
    billingGate.name,
  );

  let resetToken = null;
  try {
    await requestPasswordReset(baseUrl, secondary.email);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await new Promise((r) => setTimeout(r, 200));
      try {
        const capture = await fetchResetToken(baseUrl, secondary.email);
        resetToken = capture.token;
        if (resetToken) break;
      } catch {
        // keep polling
      }
    }
  } catch (error) {
    console.warn(`[e2e] reset-token fixture skipped: ${error.message}`);
  }

  try {
    await exhaustTrial(baseUrl, billingGate.email);
    console.log(`[e2e] exhaust-trial ok for ${billingGate.email}`);
  } catch (error) {
    if (requireExhaustTrial) {
      throw new Error(
        `Billing preflight failed: exhaust-trial helper unavailable (${error.message}). Start the local agent with PEARL_E2E_HELPERS=1.`,
      );
    }
    console.warn(`[e2e] trial-exhaust fixture skipped: ${error.message}`);
  }

  const fixture = {
    agentUrl: baseUrl,
    primary,
    secondary,
    billingGate,
    signup,
    doomed,
    reset: {
      email: secondary.email,
      token: resetToken,
      newPassword: randomPassword(),
    },
    labels: {
      project: `E2E Project ${id}`,
      task: `E2E Task ${id}`,
      goal: `E2E Goal ${id}`,
      automation: `E2E Automation ${id}`,
      note: `E2E Note ${id}`,
      memory: `E2E remembers ${id}`,
      skill: `E2E Skill ${id}`,
      entity: `E2E Entity ${id}`,
      group: `E2E Group ${id}`,
      category: `E2E Category ${id}`,
    },
  };

  writeFileSync(fixturePath, JSON.stringify(fixture, null, 2), "utf8");
  return fixture;
}

function maestroAvailable() {
  const which = spawnSync("which", ["maestro"], { encoding: "utf8" });
  return which.status === 0;
}

/** Drop prior Maestro run artifacts so long suites do not fill the disk. */
function pruneMaestroArtifacts() {
  const testsDir = join(homedir(), ".maestro", "tests");
  if (!existsSync(testsDir)) return;
  let removed = 0;
  for (const name of readdirSync(testsDir)) {
    try {
      rmSync(join(testsDir, name), { recursive: true, force: true });
      removed += 1;
    } catch {
      // ignore locked / in-use dirs
    }
  }
  console.log(`[e2e] pruned ~/.maestro/tests (${removed} entries)`);
}

function fixtureEnvArgs() {
  if (!existsSync(fixturePath)) return [];
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
  const envPairs = {
    E2E_EMAIL: fixture.primary.email,
    E2E_PASSWORD: fixture.primary.password,
    E2E_NAME: fixture.primary.name,
    E2E_EMAIL_B: fixture.secondary.email,
    E2E_PASSWORD_B: fixture.secondary.password,
    E2E_GATE_EMAIL: fixture.billingGate.email,
    E2E_GATE_PASSWORD: fixture.billingGate.password,
    E2E_SIGNUP_EMAIL: fixture.signup.email,
    E2E_SIGNUP_PASSWORD: fixture.signup.password,
    E2E_SIGNUP_NAME: fixture.signup.name,
    E2E_DELETE_EMAIL: fixture.doomed.email,
    E2E_DELETE_PASSWORD: fixture.doomed.password,
    E2E_RESET_EMAIL: fixture.reset.email,
    E2E_RESET_TOKEN: fixture.reset.token ?? "",
    E2E_RESET_NEW_PASSWORD: fixture.reset.newPassword,
    E2E_PROJECT: fixture.labels.project,
    E2E_TASK: fixture.labels.task,
    E2E_GOAL: fixture.labels.goal,
    E2E_AUTOMATION: fixture.labels.automation,
    E2E_NOTE: fixture.labels.note,
    E2E_MEMORY: fixture.labels.memory,
    E2E_SKILL: fixture.labels.skill,
    E2E_ENTITY: fixture.labels.entity,
    E2E_GROUP: fixture.labels.group,
    E2E_CATEGORY: fixture.labels.category,
    E2E_AGENT_URL: fixture.agentUrl,
  };
  const args = [];
  for (const [key, value] of Object.entries(envPairs)) {
    args.push("-e", `${key}=${value}`);
  }
  return args;
}

function flowGroupDirs() {
  return FLOW_GROUPS.map((name) => join(maestroRoot, name)).filter((dir) => {
    try {
      return statSync(dir).isDirectory();
    } catch {
      return false;
    }
  });
}

function resolveJavaHome() {
  if (process.env.JAVA_HOME && existsSync(join(process.env.JAVA_HOME, "bin", "java"))) {
    return process.env.JAVA_HOME;
  }
  const candidates = [
    "/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home",
    "/opt/homebrew/opt/openjdk@27/libexec/openjdk.jdk/Contents/Home",
    "/opt/homebrew/opt/openjdk",
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, "bin", "java"))) return candidate;
  }
  const probed = spawnSync("/usr/libexec/java_home", [], { encoding: "utf8" });
  const home = probed.stdout?.trim();
  if (home && existsSync(join(home, "bin", "java"))) return home;
  return null;
}

function runMaestroOnce({ includeTags, excludeTags, reportPath, target }) {
  const args = [
    "test",
    "--format",
    "HTML",
    "--output",
    reportPath,
    // Avoid --test-output-dir: per-flow screenshots fill the disk on long suites.
    "-e",
    `E2E_FIXTURE_PATH=${fixturePath}`,
    ...fixtureEnvArgs(),
  ];

  if (includeTags) {
    args.push("--include-tags", includeTags);
  }
  if (excludeTags) {
    args.push("--exclude-tags", excludeTags);
  }

  args.push(target);

  const javaHome = resolveJavaHome();
  const env = { ...process.env };
  if (javaHome) {
    env.JAVA_HOME = javaHome;
    env.PATH = `${join(javaHome, "bin")}:${env.PATH ?? ""}`;
  }

  console.log(`[e2e] maestro ${args.join(" ")}`);
  const result = spawnSync("maestro", args, {
    stdio: "inherit",
    cwd: mobileRoot,
    env,
  });
  return result.status ?? 1;
}

function runMaestro({ includeTags, excludeTags, reportName }) {
  mkdirSync(reportDir, { recursive: true });
  const groups = flowGroupDirs();
  if (groups.length === 0) {
    return runMaestroOnce({
      includeTags,
      excludeTags,
      reportPath: join(reportDir, reportName),
      target: maestroRoot,
    });
  }

  let worst = 0;
  const parts = [];
  for (const group of groups) {
    const name = group.split("/").pop();
    // Skip billing folder unless billing/catalog asked for those tags.
    if (
      name === "billing" &&
      includeTags &&
      !includeTags.split(",").includes("billing") &&
      includeTags !== "billing"
    ) {
      continue;
    }
    if (name === "billing" && includeTags === "core") {
      continue;
    }
    const partName = reportName.replace(/\.html$/i, `-${name}.html`);
    const reportPath = join(reportDir, partName);
    console.log(`[e2e] group ${name}`);
    const status = runMaestroOnce({
      includeTags,
      excludeTags,
      reportPath,
      target: group,
    });
    parts.push({ name, reportPath, status });
    if (status !== 0) worst = status;
  }

  // Index page pointing at per-group HTML reports.
  const indexPath = join(reportDir, reportName);
  const rows = parts
    .map((part) => {
      const rel = part.reportPath.split("/").pop();
      const mark = part.status === 0 ? "ok" : "failed";
      return `<li><a href="${rel}">${part.name}</a> — ${mark}</li>`;
    })
    .join("\n");
  writeFileSync(
    indexPath,
    `<!doctype html><meta charset="utf-8" /><title>Pearl E2E</title>
<h1>Pearl mobile E2E</h1>
<p>Grouped runs (fresh Maestro/XCTest driver per folder).</p>
<ul>${rows}</ul>
`,
    "utf8",
  );
  return worst;
}

async function preflight(baseUrl) {
  const checks = [
    ["agent", `${baseUrl}/api/auth/ok`, async (url) => {
      const res = await fetch(url).catch(() => null);
      // Better Auth may 404 this path; any TCP response from the host is enough.
      if (res) return true;
      const root = await fetch(baseUrl).catch(() => null);
      return Boolean(root);
    }],
    ["metro", "http://127.0.0.1:8081/status", async (url) => {
      const res = await fetch(url).catch(() => null);
      if (!res?.ok) return false;
      const text = await res.text();
      return text.includes("running");
    }],
  ];
  for (const [name, url, fn] of checks) {
    const ok = await fn(url);
    if (!ok) {
      throw new Error(
        `Preflight failed: ${name} not reachable (${url}). Start the local agent (PEARL_E2E_HELPERS=1) and Metro (expo start --dev-client) before E2E.`,
      );
    }
    console.log(`[e2e] preflight ${name} ok`);
  }
}

function parseOnlyFlows() {
  const idx = process.argv.indexOf("--only");
  if (idx < 0) return null;
  const value = process.argv[idx + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(
      "Usage: run-e2e.mjs --only account/change-password.yaml,account/forgot-password.yaml",
    );
  }
  return value.split(",").map((part) => part.trim()).filter(Boolean);
}

function billingOnly(onlyFlows) {
  if (!onlyFlows?.length) return false;
  return onlyFlows.every((rel) => rel.startsWith("billing/"));
}

/** Booted simulator UDID, or null. */
function bootedSimulatorUdid() {
  const result = spawnSync(
    "xcrun",
    ["simctl", "list", "devices", "booted", "-j"],
    { encoding: "utf8" },
  );
  if (result.status !== 0) return null;
  try {
    const json = JSON.parse(result.stdout || "{}");
    for (const devices of Object.values(json.devices || {})) {
      for (const device of devices) {
        if (device?.state === "Booted" && device?.udid) return device.udid;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Scheme StoreKitConfigurationFileReference only applies when Xcode runs the
 * app. simctl/Maestro launchApp skips it → “SKU not found”. Ask Xcode to Run
 * Pearl so the local StoreKit catalog is active before billing flows.
 */
function resolveSchemeStoreKitPath() {
  const schemePath = join(
    mobileRoot,
    "ios",
    "Pearl.xcodeproj",
    "xcshareddata",
    "xcschemes",
    "Pearl.xcscheme",
  );
  if (!existsSync(schemePath)) return null;
  const xml = readFileSync(schemePath, "utf8");
  const match = xml.match(
    /StoreKitConfigurationFileReference[^>]*identifier\s*=\s*"([^"]+)"/,
  );
  if (!match) return null;
  return resolve(dirname(schemePath), match[1]);
}

async function launchPearlWithStoreKitFromXcode() {
  const workspace = join(mobileRoot, "ios", "Pearl.xcworkspace");
  if (!existsSync(workspace)) {
    console.warn(
      `[e2e] missing ${workspace}; open Xcode and Run Pearl with StoreKit.storekit attached before billing.`,
    );
    return;
  }
  const storekitPath = resolveSchemeStoreKitPath();
  if (!storekitPath || !existsSync(storekitPath)) {
    console.warn(
      `[e2e] Pearl.xcscheme StoreKit path missing (${storekitPath ?? "unset"}). Fix StoreKitConfigurationFileReference before billing.`,
    );
    return;
  }
  console.log(`[e2e] StoreKit config → ${storekitPath}`);

  const udid = bootedSimulatorUdid();
  const destination = udid
    ? `platform=iOS Simulator,id=${udid}`
    : "platform=iOS Simulator,name=iPhone 17 Pro";

  // Prefer an already-running app (manual Xcode Run with StoreKit attached).
  // Do not terminate it — that drops the StoreKit Testing session. When SKUs
  // are missing, mobile falls back to /api/e2e/apple-iap (PEARL_E2E_HELPERS=1).
  const already = spawnSync("pgrep", ["-f", "Pearl.app/Pearl"], {
    encoding: "utf8",
  });
  if (already.status === 0 && (already.stdout || "").trim()) {
    console.log(
      "[e2e] Pearl already running — leaving process up for StoreKit / E2E IAP fallback.",
    );
    return;
  }

  console.log(
    `[e2e] Pearl not running; attempting brief Xcode debug (${destination})…`,
  );

  // Scheme StoreKit options only apply when Xcode launches the process.
  // Correct dictionary form: `debug <workspace document> scheme …`
  const script = `
set workspacePOSIX to ${JSON.stringify(workspace)}
tell application "Xcode"
  activate
  open workspacePOSIX
  delay 2
  set wd to first workspace document whose path is workspacePOSIX
  set r to debug wd scheme "Pearl" run destination specifier ${JSON.stringify(destination)}
  delay 8
  return "debug:" & (status of r as string)
end tell
`;
  const osa = spawnSync("osascript", ["-e", script], {
    encoding: "utf8",
    timeout: 45_000,
  });
  if (osa.status !== 0) {
    console.warn(
      `[e2e] Xcode StoreKit launch skipped (${(osa.stderr || osa.stdout || String(osa.status)).trim()}). Billing will use /api/e2e/apple-iap when StoreKit SKUs are missing.`,
    );
    return;
  }
  console.log(`[e2e] Xcode launch: ${(osa.stdout || "").trim() || "ok"}`);
  await new Promise((r) => setTimeout(r, 5_000));
  console.log(
    "[e2e] Xcode launch attempted — Maestro uses stopApp:false; SKU misses fall back to E2E IAP helpers.",
  );
}

async function main() {
  const onlyFlows = parseOnlyFlows();
  const mode = process.argv.includes("--billing")
    ? "billing"
    : process.argv.includes("--catalog")
      ? "catalog"
      : onlyFlows
        ? "only"
        : "core";

  const baseUrl = agentUrl().replace(/\/$/, "");
  assertLocalAgent(baseUrl);
  console.log(`[e2e] agent ${baseUrl}`);

  if (!maestroAvailable()) {
    console.error(
      "[e2e] Maestro CLI not found. Install from https://maestro.mobile.dev then re-run.",
    );
    process.exit(1);
  }

  await preflight(baseUrl);
  pruneMaestroArtifacts();
  await prepareFixtures(baseUrl, {
    requireExhaustTrial: mode === "billing" || mode === "catalog",
  });

  if (mode === "billing" || mode === "catalog" || billingOnly(onlyFlows)) {
    console.log(
      "[e2e] StoreKit: scheme StoreKitConfigurationFileReference only loads via Xcode Run (not Maestro/simctl). Keeping Pearl up; SKU misses use /api/e2e/apple-iap.",
    );
    await launchPearlWithStoreKitFromXcode();
    process.env.PEARL_E2E_STOREKIT_LIVE = "1";
  }

  let status;
  if (onlyFlows) {
    mkdirSync(reportDir, { recursive: true });
    status = 0;
    for (const rel of onlyFlows) {
      const target = join(maestroRoot, rel);
      if (!existsSync(target)) {
        throw new Error(`Flow not found: ${rel} (${target})`);
      }
      const safe = rel.replace(/[^\w.-]+/g, "-");
      const reportPath = join(reportDir, `only-${safe}.html`);
      console.log(`[e2e] only ${rel}`);
      const code = runMaestroOnce({
        reportPath,
        target,
      });
      if (code !== 0) status = code;
    }
  } else if (mode === "billing") {
    // Billing flows share one Apple account + in-app UI — run each YAML
    // sequentially so parallel Maestro shards do not race Upgrade vs Manage.
    mkdirSync(reportDir, { recursive: true });
    const billingDir = join(maestroRoot, "billing");
    const files = readdirSync(billingDir)
      .filter((name) => name.endsWith(".yaml"))
      .sort();
    status = 0;
    const parts = [];
    for (const file of files) {
      const target = join(billingDir, file);
      const reportPath = join(
        reportDir,
        `billing-${file.replace(/\.yaml$/i, "")}.html`,
      );
      console.log(`[e2e] billing ${file}`);
      const code = runMaestroOnce({ reportPath, target });
      parts.push({ name: file, reportPath, status: code });
      if (code !== 0) status = code;
    }
    writeFileSync(
      join(reportDir, "billing.html"),
      `<!doctype html><meta charset="utf-8" /><title>Pearl billing E2E</title>
<h1>Pearl billing E2E</h1>
<p>Sequential per-flow runs (shared StoreKit / E2E IAP account).</p>
<ul>
${parts
  .map((part) => {
    const rel = part.reportPath.split("/").pop();
    const mark = part.status === 0 ? "ok" : "failed";
    return `<li><a href="${rel}">${part.name}</a> — ${mark}</li>`;
  })
  .join("\n")}
</ul>
`,
      "utf8",
    );
  } else if (mode === "catalog") {
    status = runMaestro({
      reportName: "catalog.html",
    });
  } else {
    status = runMaestro({
      includeTags: "core",
      reportName: "index.html",
    });
  }

  if (status !== 0 && (mode === "billing" || mode === "catalog")) {
    console.warn(
      "[e2e] Billing/IAP failed. If the app showed “In-app purchases are unavailable”, attach StoreKit.storekit to the run scheme and rebuild the dev client.",
    );
  }

  console.log(`[e2e] report → ${join(reportDir, mode === "billing" ? "billing.html" : mode === "catalog" ? "catalog.html" : mode === "only" ? "only-*.html" : "index.html")}`);
  process.exit(status);
}

const isDirectRun =
  process.argv[1] != null &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((error) => {
    console.error(`[e2e] ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
