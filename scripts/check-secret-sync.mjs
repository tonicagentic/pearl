#!/usr/bin/env node

import { spawnSync } from "node:child_process";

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

function run(command, args) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed with code ${result.status}: ${result.stderr.trim()}`,
    );
  }
  return result.stdout.trim();
}

function asList(value, fallback = "") {
  return (value ?? fallback)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function shouldIgnoreKey(key, exactIgnores, prefixIgnores) {
  if (exactIgnores.has(key)) return true;
  return prefixIgnores.some((prefix) => key.startsWith(prefix));
}

function printList(title, items) {
  console.log(`${title}: ${items.length}`);
  for (const item of items) {
    console.log(`  - ${item}`);
  }
}

function main() {
  const flags = parseArgs(process.argv.slice(2));
  if (flags.has("help")) {
    console.log(
      [
        "Usage: node scripts/check-secret-sync.mjs [options]",
        "",
        "Options:",
        "  --vercel-env <name>          Vercel env target (default: production)",
        "  --infisical-env <name>       Infisical env (default: prod)",
        "  --path <path>                Infisical path (default: /)",
        "  --project <name|id>          Optional Vercel project override",
        "  --ignore <k1,k2,...>         Exact key names to ignore",
        "  --ignore-prefix <p1,p2,...>  Key prefixes to ignore",
        "  --fail-on-drift              Exit non-zero when drift is found",
      ].join("\n"),
    );
    return;
  }

  const vercelEnv = flags.get("vercel-env") ?? "production";
  const infisicalEnv = flags.get("infisical-env") ?? "prod";
  const infisicalPath = flags.get("path") ?? "/";
  const project = flags.get("project");
  const failOnDrift = flags.get("fail-on-drift") === "true";

  const exactIgnores = new Set(asList(flags.get("ignore")));
  const prefixIgnores = asList(flags.get("ignore-prefix"));

  const vercelArgs = ["exec", "vercel", "env", "ls", vercelEnv, "--json"];
  if (project) {
    vercelArgs.push("--project", project);
  }
  const vercelRaw = run("pnpm", vercelArgs);
  const vercelJson = JSON.parse(vercelRaw);
  const vercelKeys = new Set(
    (vercelJson.envs ?? [])
      .map((row) => row.key)
      .filter((key) => typeof key === "string")
      .filter((key) => !shouldIgnoreKey(key, exactIgnores, prefixIgnores)),
  );

  const infRaw = run("infisical", [
    "secrets",
    `--env=${infisicalEnv}`,
    `--path=${infisicalPath}`,
    "--output=json",
    "--silent",
  ]);
  const infJson = JSON.parse(infRaw);
  const infisicalKeys = new Set(
    (Array.isArray(infJson) ? infJson : [])
      .map((row) => row.secretKey)
      .filter((key) => typeof key === "string")
      .filter((key) => !shouldIgnoreKey(key, exactIgnores, prefixIgnores)),
  );

  const missingInInfisical = [...vercelKeys]
    .filter((key) => !infisicalKeys.has(key))
    .sort();
  const missingInVercel = [...infisicalKeys]
    .filter((key) => !vercelKeys.has(key))
    .sort();

  console.log(`Compared Vercel(${vercelEnv}) <-> Infisical(${infisicalEnv}:${infisicalPath})`);
  console.log(`Vercel keys: ${vercelKeys.size}`);
  console.log(`Infisical keys: ${infisicalKeys.size}`);
  if (exactIgnores.size > 0 || prefixIgnores.length > 0) {
    console.log(
      `Ignore filters: exact=${exactIgnores.size} prefixes=${prefixIgnores.length}`,
    );
  }
  printList("Missing in Infisical", missingInInfisical);
  printList("Missing in Vercel", missingInVercel);

  const hasDrift = missingInInfisical.length > 0 || missingInVercel.length > 0;
  if (failOnDrift && hasDrift) {
    process.exit(1);
  }
}

main();
