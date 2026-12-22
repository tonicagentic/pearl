import { useAui, useAuiState } from "@assistant-ui/react-native";
import { openURL } from "expo-linking";
import { router, usePathname } from "expo-router";
import { useContext, useEffect, useRef, useState } from "react";
import { AppState, Platform, View } from "react-native";
import { validatedHttpsUrl } from "@/components/settings/plugins/plugin-helpers";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { ChatActionContext } from "@/src/chat/paid-action";
import { authorizeConnection } from "@/src/connections-client";
import {
  authorizeGoogleAccount,
  GOOGLE_WORKSPACE_CONNECTION_IDS,
} from "@/src/google-accounts-client";
import {
  connectionPromptsForParts,
  type QuickConnectionPrompt,
} from "../../../../lib/chat/connection-prompt";
import { useComposerOwnsHitl } from "./composer-owns-hitl";

export function ConnectionCards() {
  const parts = useAuiState((s) =>
    s.message.isLast && s.message.status?.type === "complete" &&
    !s.thread.isDisabled && !s.thread.isRunning && !s.thread.isLoading
      ? s.message.parts : null,
  );
  return parts && connectionPromptsForParts(parts).map((prompt) => (
    <ConnectionCard key={prompt.provider} prompt={prompt} />
  ));
}

const settings = {
  apple_calendar: "/settings/calendar",
  apple_contacts: "/settings/contacts",
  apple_reminders: "/settings/reminders",
  finances: "/finances",
} as const;

function ConnectionCard({ prompt }: { prompt: QuickConnectionPrompt }) {
  const aui = useAui();
  const path = usePathname();
  const gate = useContext(ChatActionContext);
  const waiting = useComposerOwnsHitl();
  const [opening, setOpening] = useState(false);
  const [code, setCode] = useState<string>();
  const [error, setError] = useState(false);
  const lastPress = useRef(0);
  const waitingForReturn = useRef(false);
  const pendingResumePrompt = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS === "web") return undefined;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active" || !waitingForReturn.current) return;
      waitingForReturn.current = false;
      const resumePrompt = pendingResumePrompt.current;
      pendingResumePrompt.current = null;
      if (
        !resumePrompt ||
        gate?.getBlock() ||
        aui.thread.getState().isRunning
      ) {
        return;
      }
      aui.thread.append(resumePrompt);
    });
    return () => subscription.remove();
  }, [aui, gate]);

  async function connect() {
    const { provider } = prompt;
    if (opening || gate?.getBlock() === "offline") return;
    if (provider === "finances" || provider === "apple_calendar" ||
        provider === "apple_contacts" || provider === "apple_reminders") {
      router.push(settings[provider]);
      return;
    }
    setOpening(true);
    setError(false);
    setCode(undefined);
    waitingForReturn.current = true;
    pendingResumePrompt.current = prompt.resumePrompt;
    try {
      const result = GOOGLE_WORKSPACE_CONNECTION_IDS.has(provider)
        ? await authorizeGoogleAccount(undefined, path)
        : await authorizeConnection(provider, path);
      const url = validatedHttpsUrl(result.url);
      if (!url) throw new Error();
      setCode(result.userCode);
      await openURL(url);
    } catch {
      waitingForReturn.current = false;
      pendingResumePrompt.current = null;
      setCode(undefined);
      setError(true);
    } finally {
      setOpening(false);
    }
  }

  function resume() {
    if (opening || waiting || gate?.getBlock() || aui.thread.getState().isRunning) return;
    const now = Date.now();
    if (now - lastPress.current < 600) return;
    lastPress.current = now;
    aui.thread.append(prompt.resumePrompt);
  }

  return (
    <View className="gap-2 rounded-2xl border border-border p-3">
      <Text variant="secondary" tone="muted">
        Connect {prompt.label} to continue this request.
      </Text>
      {code ? <Text selectable>Sign-in code: {code}</Text> : null}
      <View className="flex-row flex-wrap gap-2">
        <Button
          label={prompt.provider === "finances" ? "Open Finances" : `Connect ${prompt.label}`}
          size="sm"
          loading={opening}
          disabled={gate?.block === "offline"}
          onPress={connect}
        />
        <Button
          label="I’ve connected, continue"
          size="sm"
          variant="secondary"
          disabled={opening || waiting || Boolean(gate?.block)}
          onPress={resume}
        />
      </View>
      {error ? (
        <Text accessibilityRole="alert" variant="secondary" tone="destructive">
          Couldn’t open {prompt.label}. Try again or use Settings.
        </Text>
      ) : null}
    </View>
  );
}
