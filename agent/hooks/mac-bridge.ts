import { call } from "eve/events";
import { defineHook } from "eve/hooks";
import { macModel, macScreenshotModel } from "@/agent/lib/mac-access";
import { workProfile } from "@/agent/lib/work-mode";
import { macBridgeEnabled } from "@/lib/mac-bridge/contract";
import { cancelMacOperations } from "@/lib/mac-bridge/store";

export default defineHook({
  events: {
    "model.started"(event) {
      if (!macBridgeEnabled() || !workProfile.get()?.macGrant) return;
      macModel.update(() => event.data.modelId);
    },
    "call.settled"(event, ctx) {
      if (!macBridgeEnabled() || !workProfile.get()?.macGrant) return;
      const output = call(ctx.view, event.data.callId)?.output as { screenshot?: unknown } | undefined;
      const model = macModel.get();
      if (model && typeof output?.screenshot === "string") macScreenshotModel.update(() => model);
    },
    async "turn.settled"(event, ctx) {
      const profile = macBridgeEnabled() ? workProfile.get() : null;
      if (!profile?.macGrant || !profile.userId || profile.turnId !== event.data.turnId) return;
      try {
        await cancelMacOperations(profile.userId, { sessionId: ctx.session.id, turnId: event.data.turnId });
      } catch (error) {
        console.error("[mac-bridge] turn cleanup failed", error instanceof Error ? error.message : error);
      }
    },
  },
});
