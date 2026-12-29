import { z } from "zod";

export const MAC_GRANT_MARKER = "eveMacGrant";
export const MAC_DEVICE_HEADER = "x-pearl-mac-device";
export const MAC_SECRET_HEADER = "x-pearl-mac-secret";
export const MAC_RESULT_MAX_BYTES = 256 * 1024;
export const MAC_IMAGE_MAX_BASE64 = 1_400_000;

export function macBridgeEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.PEARL_MAC_BRIDGE === "1";
}

export const macPath = z.string().min(1).max(1024)
  .refine(path => !/[\u0000-\u001f\u007f]/.test(path) && !path.split("/").includes(".."),
    "Use a path inside the home folder without .. segments.");

export const macDeviceSecret = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const macGrantInput = z.strictObject({
  deviceId: z.uuid(),
  deviceSecret: macDeviceSecret,
  workingFolder: macPath.default("~"),
  /** Answering an open question keeps the turn's existing grant. */
  resume: z.boolean().optional(),
  /** A queued send keeps the running turn's grant from the same Mac. */
  queued: z.boolean().optional(),
});
export type MacGrantInput = z.infer<typeof macGrantInput>;

export const macRegisterInput = z.strictObject({ name: z.string().trim().min(1).max(80) });

export const macResultInput = z.strictObject({
  result: z.record(z.string(), z.unknown()),
  image: z.string().max(MAC_IMAGE_MAX_BASE64).regex(/^[A-Za-z0-9+/]+={0,2}$/).optional(),
});

export const macCancelInput = z.strictObject({
  chatId: z.string().min(1).max(256).optional(),
  operationId: z.uuid().optional(),
  revoke: z.boolean().optional(),
});

export type MacGrant = {
  id: string;
  chatId: string;
  deviceId: string;
  workingFolder: string;
};

/** Families known to accept image input. Anything else gets the accessibility tree. */
export function modelSeesImages(modelId: string | null | undefined): boolean {
  if (!modelId) return false;
  const id = modelId.toLowerCase().split("/").at(-1) ?? "";
  return /^(gpt-|claude-|gemini-|grok-)/.test(id);
}
