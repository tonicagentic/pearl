import { Switch } from "react-native";

import { Section } from "@/components/ui/section";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";
import {
  AI_TRACE_SHARING_DISCLOSURE,
  AI_TRACE_SHARING_LABEL,
  AI_TRACE_SHARING_PATH,
  useAiTraceSharing,
} from "@/lib/diagnostics/use-ai-trace-sharing";
import { useAuth } from "@/src/auth";
import { authedJson } from "@/src/http";
import { useNetworkStatus } from "@/src/network-status";

function requestPreference(signal: AbortSignal, shareAiTraces?: boolean) {
  return authedJson<unknown>(AI_TRACE_SHARING_PATH, {
    cache: "no-store",
    signal,
    ...(shareAiTraces === undefined ? {} : {
      method: "POST",
      json: { shareAiTraces },
    }),
  });
}

export function AiTraceSharingSection() {
  const { signedIn, viewerId, isAnonymous } = useAuth();
  const accountId = signedIn && !isAnonymous ? viewerId : null;
  return <AccountSetting key={accountId ?? "unavailable"} available={accountId !== null} />;
}

function AccountSetting({ available }: { readonly available: boolean }) {
  const { offline } = useNetworkStatus();
  const sharing = useAiTraceSharing(requestPreference, available && !offline);
  const retry = Boolean(sharing.error) && !offline;

  return (
    <Section
      title="Privacy"
      footer={(
        <>
          <Text variant="secondary" tone="muted">{AI_TRACE_SHARING_DISCLOSURE}</Text>
          {sharing.error && (
            <Text accessibilityRole="alert" variant="secondary" tone="destructive" className="pt-1">
              {sharing.error}
            </Text>
          )}
        </>
      )}
    >
      <SettingsRow
        label={AI_TRACE_SHARING_LABEL}
        detail={available ? sharing.status : "Sign in to manage sharing."}
        showSeparator={retry}
        trailing={(
          <Switch
            accessibilityLabel={AI_TRACE_SHARING_LABEL}
            accessibilityHint={AI_TRACE_SHARING_DISCLOSURE}
            accessibilityState={{ disabled: sharing.disabled }}
            value={sharing.value}
            disabled={sharing.disabled}
            onValueChange={sharing.save}
          />
        )}
      />
      {retry ? <SettingsRow label="Reload setting" onPress={sharing.reload} /> : null}
    </Section>
  );
}
