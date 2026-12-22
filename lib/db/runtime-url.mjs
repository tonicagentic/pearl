// Keep the provider-managed endpoint and TLS settings, not the migration
// owner's login. Production must never fall back to that login.
export function mainRuntimeUrl(env) {
  const base = env.DATABASE_URL?.trim();
  if (!base) throw new Error("DATABASE_URL is required");
  const password = env.PEARL_MAIN_RUNTIME_PASSWORD;
  if (!password && env.VERCEL_ENV !== "production") return base;
  if (!password) throw new Error("Missing main runtime configuration");
  const url = new URL(base);
  url.username = "pearl_main_runtime";
  url.password = password;
  url.searchParams.delete("user");
  url.searchParams.delete("password");
  return url.toString();
}
