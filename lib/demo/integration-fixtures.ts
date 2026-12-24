import { eq } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { user } from "@/lib/db/schema";

import {
  DEMO_ACCOUNT_FIXTURES,
  demoAccountByEmail,
  isDemoAccountId,
  type DemoAccountFixture,
  type DemoAccountId,
} from "./account-fixtures";

export const DEMO_FIXTURE_TOKEN_PREFIX = "pearl-demo-fixture:";

export function demoFixturesEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (env.PEARL_DEMO_FIXTURES !== "1") return false;
  const production =
    env.VERCEL_ENV === "production" ||
    (!env.VERCEL_ENV && env.NODE_ENV === "production");
  if (
    production &&
    env.PEARL_DEMO_FIXTURES_ALLOW_PRODUCTION !== "1"
  ) {
    return false;
  }
  return true;
}

export function demoAccountSwitcherEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (env.PEARL_DEMO_ACCOUNT_SWITCHER === "1") return true;
  return demoFixturesEnabled(env);
}

export function demoFixtureToken(id: DemoAccountId): string {
  return `${DEMO_FIXTURE_TOKEN_PREFIX}${id}`;
}

export function fixtureFromDemoToken(
  token: string,
): DemoAccountFixture | null {
  if (!token.startsWith(DEMO_FIXTURE_TOKEN_PREFIX)) return null;
  const id = token.slice(DEMO_FIXTURE_TOKEN_PREFIX.length);
  return isDemoAccountId(id) ? DEMO_ACCOUNT_FIXTURES[id] : null;
}

export async function demoFixtureForUser(
  userId: string,
): Promise<DemoAccountFixture | null> {
  if (!demoFixturesEnabled()) return null;
  const [row] = await db
    .select({ email: user.email })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  return row ? demoAccountByEmail(row.email) : null;
}

const connectionMap = {
  gmail: "gmail",
  calendar: "google-calendar",
  drive: "google-drive",
  docs: "google-drive",
  slides: "google-drive",
  sheets: "google-drive",
  github: "github",
  notion: "notion",
  sentry: "sentry",
  stripe: "stripe",
  posthog: "posthog",
  brex: "brex",
  resend: "resend",
} as const;

export function demoIntegrationForConnection(
  fixture: DemoAccountFixture,
  connectionId: string,
) {
  const fixtureId =
    connectionMap[connectionId as keyof typeof connectionMap] ?? connectionId;
  return fixture.integrations.find((integration) => integration.id === fixtureId);
}
