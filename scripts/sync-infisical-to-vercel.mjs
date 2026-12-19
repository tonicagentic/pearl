#!/usr/bin/env node

import { spawnSync } from "node:child_process";

const DEFAULT_KEYS = [
  "POSTHOG_PROJECT_API_KEY",
  "POSTHOG_HOST",
  "DIAGNOSTICS_HASH_SALT",
  "BRAINTRUST_API_KEY",
  "BRAINTRUST_TRACE_URL",
  "CRON_SECRET",
];

function parseArgs(argv) {
  const flags = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    if (arg.includes("=")) {
      const [key, value] = arg.slice(2).split("=", 2);
      flags.set(key, value);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      flags.set(key, "true");
      continue;
    }
    flags.set(key, next);
    i += 1;
  }
  return flags;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  if (result.status !== 0) {
    const stderr = result.stderr?.trim();
    throw new Error(
      `${command} ${args.join(" ")} failed with code ${result.status}${stderr ? `: ${stderr}` : ""}`,
    );
  }
  return result.stdout?.trim() ?? "";
}

function main() {
  const flags = parseArgs(process.argv.slice(2));

  if (flags.has("help")) {
    console.log(
      [
        "Usage: node scripts/sync-infisical-to-vercel.mjs [options]",
        "",
        "Options:",
        "  --from-env <name>       Infisical environment (default: prod)",
        "  --to-envs <list>        Comma-separated Vercel envs (default: production)",
        "  --path <path>           Infisical folder path (default: /)",
        "  --keys <list>           Comma-separated secret keys",
        "  --project <name|id>     Optional Vercel project override",
        "  --dry-run               Print actions without writing to Vercel",
      ].join("\n"),
    );
    return;
  }

  const infisicalEnv = flags.get("from-env") ?? "prod";
  const infisicalPath = flags.get("path") ?? "/";
  const targetEnvs = (flags.get("to-envs") ?? "production")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const keys = (flags.get("keys") ?? DEFAULT_KEYS.join(","))
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const dryRun = flags.get("dry-run") === "true";
  const project = flags.get("project");

  if (targetEnvs.length === 0) {
    throw new Error("No target Vercel environments provided.");
  }
  if (keys.length === 0) {
    throw new Error("No secret keys provided.");
  }

  const synced = [];
  const skipped = [];

  for (const key of keys) {
    let value = "";
    try {
      value = run(
        "infisical",
        [
          "secrets",
          "get",
          key,
          `--env=${infisicalEnv}`,
          `--path=${infisicalPath}`,
          "--plain",
          "--silent",
        ],
        { capture: true },
      );
    } catch (_error) {
      skipped.push(key);
      continue;
    }

    if (!value) {
      skipped.push(key);
      continue;
    }

    for (const vercelEnv of targetEnvs) {
      if (dryRun) {
        console.log(`[dry-run] would sync ${key} -> vercel:${vercelEnv}`);
        continue;
      }

      const args = [
        "exec",
        "vercel",
        "env",
        "add",
        key,
        vercelEnv,
        "--value",
        value,
        "--force",
        "--yes",
        "--sensitive",
      ];
      if (project) {
        args.push("--project", project);
      }
      run("pnpm", args);
      console.log(`synced ${key} -> vercel:${vercelEnv}`);
    }
    synced.push(key);
  }

  console.log(
    `done. synced keys: ${synced.length}${synced.length ? ` (${synced.join(", ")})` : ""}`,
  );
  if (skipped.length > 0) {
    console.log(`skipped missing/empty keys: ${skipped.join(", ")}`);
  }
}

main();
