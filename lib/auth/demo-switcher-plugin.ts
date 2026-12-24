import { randomUUID } from "node:crypto";
import { createAuthEndpoint, sessionMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";

import {
  DEMO_ACCOUNT_FIXTURES,
  DEMO_ACCOUNT_LIST,
  isDemoAccountId,
} from "@/lib/demo/account-fixtures";
import { demoAccountSwitcherEnabled } from "@/lib/demo/integration-fixtures";

import {
  DEMO_RETURN_TOKEN_PREFIX,
  DEMO_SWITCH_DURATION_MS,
  demoReturnRecordSchema,
  isVerifiedDemoOperator,
} from "./demo-switcher";

const switchBodySchema = z.object({ profileId: z.string().min(1) });
const returnBodySchema = z.object({ returnToken: z.string().min(1) });

export function demoSwitcherPlugin() {
  return {
    id: "pearl-demo-switcher",
    endpoints: {
      listDemoProfiles: createAuthEndpoint(
        "/demo-profiles",
        { method: "GET", use: [sessionMiddleware] },
        async (context) => {
          if (!demoAccountSwitcherEnabled()) {
            throw context.error("NOT_FOUND", {
              message: "Demo profiles are unavailable.",
            });
          }
          const operator = context.context.session.user;
          if (
            !isVerifiedDemoOperator({
              email: operator.email,
              emailVerified: operator.emailVerified,
              isAnonymous: (
                operator as { readonly isAnonymous?: boolean }
              ).isAnonymous,
            })
          ) {
            throw context.error("FORBIDDEN", {
              message: "A verified tonicagentic.com account is required.",
            });
          }

          const profiles = [];
          const { demoAccountIsSeeded } = await import(
            "@/lib/demo/seed-account"
          );
          for (const fixture of DEMO_ACCOUNT_LIST) {
            const record = await context.context.internalAdapter.findUserByEmail(
              fixture.identity.email.toLowerCase(),
            );
            if (
              record?.user &&
              (await demoAccountIsSeeded(record.user.id, fixture))
            ) {
              profiles.push({
                id: fixture.id,
                displayName: fixture.identity.displayName,
                role: fixture.identity.role,
                primaryResidence: fixture.identity.primaryResidence,
                tier: fixture.tier,
              });
            }
          }
          return context.json({ profiles });
        },
      ),
      switchDemoProfile: createAuthEndpoint(
        "/demo-profiles/switch",
        {
          method: "POST",
          body: switchBodySchema,
          use: [sessionMiddleware],
        },
        async (context) => {
          if (!demoAccountSwitcherEnabled()) {
            throw context.error("NOT_FOUND", {
              message: "Demo profiles are unavailable.",
            });
          }
          const operator = context.context.session.user;
          if (
            !isVerifiedDemoOperator({
              email: operator.email,
              emailVerified: operator.emailVerified,
              isAnonymous: (
                operator as { readonly isAnonymous?: boolean }
              ).isAnonymous,
            })
          ) {
            console.warn("[demo-switch] denied operator", {
              userId: operator.id,
              verified: operator.emailVerified,
            });
            throw context.error("FORBIDDEN", {
              message: "A verified tonicagentic.com account is required.",
            });
          }
          if (!isDemoAccountId(context.body.profileId)) {
            throw context.error("BAD_REQUEST", {
              message: "Unknown demo profile.",
            });
          }

          const fixture = DEMO_ACCOUNT_FIXTURES[context.body.profileId];
          const { demoAccountIsSeeded } = await import(
            "@/lib/demo/seed-account"
          );
          const targetRecord =
            await context.context.internalAdapter.findUserByEmail(
              fixture.identity.email.toLowerCase(),
            );
          if (
            !targetRecord?.user ||
            !(await demoAccountIsSeeded(targetRecord.user.id, fixture))
          ) {
            throw context.error("NOT_FOUND", {
              message: "That demo profile has not been seeded.",
            });
          }

          const source = context.context.session;
          const expiresAt = new Date(Date.now() + DEMO_SWITCH_DURATION_MS);
          const targetSession =
            await context.context.internalAdapter.createSession(
              targetRecord.user.id,
              true,
              { expiresAt },
            );
          if (!targetSession) {
            throw context.error("INTERNAL_SERVER_ERROR", {
              message: "Could not create the demo session.",
            });
          }

          const returnToken = randomUUID();
          await context.context.internalAdapter.createVerificationValue({
            identifier: `${DEMO_RETURN_TOKEN_PREFIX}${returnToken}`,
            value: JSON.stringify({
              sourceSessionToken: source.session.token,
              sourceSessionId: source.session.id,
              sourceUserId: source.user.id,
              targetSessionToken: targetSession.token,
              targetSessionId: targetSession.id,
              targetUserId: targetRecord.user.id,
            }),
            expiresAt,
          });
          await setSessionCookie(
            context,
            { session: targetSession, user: targetRecord.user },
            true,
          );
          console.info("[demo-switch] switched", {
            sourceUserId: source.user.id,
            targetUserId: targetRecord.user.id,
            profileId: fixture.id,
          });
          return context.json({
            profile: {
              id: fixture.id,
              displayName: fixture.identity.displayName,
              role: fixture.identity.role,
              primaryResidence: fixture.identity.primaryResidence,
              tier: fixture.tier,
            },
            user: {
              id: targetRecord.user.id,
              name: targetRecord.user.name,
              email: targetRecord.user.email,
              image: targetRecord.user.image ?? null,
            },
            sessionToken: targetSession.token,
            returnToken,
            expiresAt: expiresAt.toISOString(),
          });
        },
      ),
      returnFromDemoProfile: createAuthEndpoint(
        "/demo-profiles/return",
        {
          method: "POST",
          body: returnBodySchema,
          use: [sessionMiddleware],
        },
        async (context) => {
          if (!demoAccountSwitcherEnabled()) {
            throw context.error("NOT_FOUND", {
              message: "Demo profiles are unavailable.",
            });
          }
          const consumed =
            await context.context.internalAdapter.consumeVerificationValue(
              `${DEMO_RETURN_TOKEN_PREFIX}${context.body.returnToken}`,
            );
          if (!consumed || consumed.expiresAt < new Date()) {
            throw context.error("UNAUTHORIZED", {
              message: "The demo return session is invalid or expired.",
            });
          }

          let stored: unknown = null;
          try {
            stored = JSON.parse(consumed.value);
          } catch {
            // Invalid records are rejected below without exposing parse details.
          }
          const parsed = demoReturnRecordSchema.safeParse(stored);
          const current = context.context.session;
          if (
            !parsed.success ||
            parsed.data.targetSessionToken !== current.session.token ||
            parsed.data.targetSessionId !== current.session.id ||
            parsed.data.targetUserId !== current.user.id
          ) {
            console.warn("[demo-switch] denied return", {
              currentUserId: current.user.id,
            });
            throw context.error("FORBIDDEN", {
              message: "This return token does not belong to this demo session.",
            });
          }

          const original =
            await context.context.internalAdapter.findSession(
              parsed.data.sourceSessionToken,
            );
          if (
            !original ||
            original.session.id !== parsed.data.sourceSessionId ||
            original.user.id !== parsed.data.sourceUserId ||
            !isVerifiedDemoOperator({
              email: original.user.email,
              emailVerified: original.user.emailVerified,
              isAnonymous: (
                original.user as { readonly isAnonymous?: boolean }
              ).isAnonymous,
            })
          ) {
            throw context.error("UNAUTHORIZED", {
              message: "The original session is no longer available.",
            });
          }

          await context.context.internalAdapter.deleteSession(
            current.session.token,
          );
          await setSessionCookie(context, original, true);
          console.info("[demo-switch] returned", {
            sourceUserId: original.user.id,
            targetUserId: current.user.id,
          });
          return context.json({
            sessionToken: original.session.token,
            user: {
              id: original.user.id,
              name: original.user.name,
              email: original.user.email,
              image: original.user.image ?? null,
            },
          });
        },
      ),
    },
  };
}
