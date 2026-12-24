import { z } from "zod";

export const DEMO_OPERATOR_DOMAIN = "tonicagentic.com";
export const DEMO_RETURN_TOKEN_PREFIX = "demo-return:";
export const DEMO_SWITCH_DURATION_MS = 60 * 60 * 1_000;

export function isVerifiedDemoOperator(user: {
  readonly email: string;
  readonly emailVerified: boolean;
  readonly isAnonymous?: boolean | null;
}): boolean {
  const email = user.email.trim().toLowerCase();
  return (
    user.emailVerified === true &&
    user.isAnonymous !== true &&
    email.endsWith(`@${DEMO_OPERATOR_DOMAIN}`) &&
    email.slice(0, -DEMO_OPERATOR_DOMAIN.length - 1).length > 0
  );
}

export const demoReturnRecordSchema = z.object({
  sourceSessionToken: z.string().min(1),
  sourceSessionId: z.string().min(1),
  sourceUserId: z.string().min(1),
  targetSessionToken: z.string().min(1),
  targetSessionId: z.string().min(1),
  targetUserId: z.string().min(1),
});

export type DemoReturnRecord = z.infer<typeof demoReturnRecordSchema>;
