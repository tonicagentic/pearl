import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";

import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";
import {
  listDemoProfiles,
  type DemoProfileSummary,
} from "@/src/demo-profile-switch";

export function DemoProfilesScreen() {
  const { switchToDemoProfile } = useAuth();
  const [query, setQuery] = useState("");
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const profilesQuery = useQuery({
    queryKey: ["demo-profiles"],
    queryFn: listDemoProfiles,
    staleTime: 30_000,
  });
  const profiles = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = profilesQuery.data ?? [];
    if (!needle) return rows;
    return rows.filter((profile) =>
      [
        profile.displayName,
        profile.role,
        profile.primaryResidence,
        profile.tier,
      ].some((value) => value.toLowerCase().includes(needle)),
    );
  }, [profilesQuery.data, query]);

  const selectProfile = (profile: DemoProfileSummary) => {
    if (switchingId) return;
    setSwitchingId(profile.id);
    void switchToDemoProfile(profile.id)
      .then(() => router.replace("/"))
      .catch((cause) => {
        setSwitchingId(null);
        Alert.alert(
          "Couldn't switch profiles",
          cause instanceof Error ? cause.message : "Try again.",
        );
      });
  };

  return (
    <SheetScaffold>
      <View className="gap-4">
        <View className="gap-1 px-1">
          <Text variant="title">Demo profiles</Text>
          <Text variant="secondary" tone="muted">
            Switch into one of Pearl’s seeded accounts. You can return from the
            banner at any time.
          </Text>
        </View>
        <TextInput
          accessibilityLabel="Search demo profiles"
          autoCapitalize="none"
          className="h-11 rounded-xl border border-border bg-card px-4 text-foreground"
          onChangeText={setQuery}
          placeholder="Search name, role, or city"
          placeholderTextColor="#8A8A8A"
          value={query}
        />
        {profilesQuery.isLoading ? (
          <View className="items-center py-10">
            <ActivityIndicator />
          </View>
        ) : null}
        {profilesQuery.isError ? (
          <View className="rounded-xl border border-border bg-card p-4">
            <Text tone="destructive">
              {profilesQuery.error instanceof Error
                ? profilesQuery.error.message
                : "Demo profiles are unavailable."}
            </Text>
          </View>
        ) : null}
        {profiles.length > 0 ? (
          <View className="overflow-hidden rounded-xl border border-border bg-card">
            {profiles.map((profile, index) => (
              <Pressable
                accessibilityRole="button"
                className={`flex-row items-center gap-3 px-4 py-3 ${
                  index < profiles.length - 1 ? "border-b border-border" : ""
                }`}
                disabled={switchingId !== null}
                key={profile.id}
                onPress={() => selectProfile(profile)}
              >
                <View className="min-w-0 flex-1">
                  <Text variant="label" weight="medium" numberOfLines={1}>
                    {profile.displayName}
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {profile.role} · {profile.primaryResidence}
                  </Text>
                </View>
                {switchingId === profile.id ? (
                  <ActivityIndicator size="small" />
                ) : (
                  <Text variant="caption" tone="muted">
                    {profile.tier}
                  </Text>
                )}
              </Pressable>
            ))}
          </View>
        ) : null}
        {!profilesQuery.isLoading &&
        !profilesQuery.isError &&
        profiles.length === 0 ? (
          <Text variant="secondary" tone="muted" className="px-1">
            No profiles match.
          </Text>
        ) : null}
      </View>
    </SheetScaffold>
  );
}
