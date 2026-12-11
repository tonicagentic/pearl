import { Stack, useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";

import { AuthToChatMorph } from "@/components/auth/auth-to-chat-morph";
import { ChatScreen } from "@/components/chat/chat-screen";
import { useAuth } from "@/src/auth";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseEntryFrom, parseSingleParam } from "@/src/route-params";

/** Nested chat thread — pushed on the home stack (agents / History / projects). */
export default function ChatRoute() {
  const { authHandOff, completeAuthHandOff } = useAuth();
  const params = useLocalSearchParams<{
    settle?: string;
    guestEntry?: string;
    returnProject?: string;
    from?: string;
    mode?: string;
  }>();
  const settleFromHome = params.settle === "1" || params.guestEntry === "1";
  const returnProjectRaw = parseSingleParam(params.returnProject);
  const returnProjectId =
    returnProjectRaw && returnProjectRaw.trim()
      ? returnProjectRaw.trim()
      : null;
  const returnEntryFrom = parseEntryFrom(params.from);
  const modeParam = parseSingleParam(params.mode);
  const lane = modeParam === "quick" ? "quick" : "durable";

  return (
    <RequireSignedIn>
      <View style={styles.fill}>
        <Stack.Screen
          options={{
            animation: settleFromHome || authHandOff ? "none" : undefined,
          }}
        />
        <ChatScreen
          chromeRevealed={!authHandOff}
          lane={lane}
          returnProjectId={returnProjectId}
          returnEntryFrom={returnEntryFrom}
        />
        {authHandOff ? (
          <AuthToChatMorph
            from={authHandOff.from}
            onComplete={completeAuthHandOff}
          />
        ) : null}
      </View>
    </RequireSignedIn>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
