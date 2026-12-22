import { useState } from "react";
import { Pressable, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";

import { BirthdayPicker } from "@/components/settings/birthday-picker";
import { SettingsEditSheet } from "@/components/settings/settings-edit-sheet";
import { useProfileEditor } from "@/components/settings/use-profile-editor";
import { useSavedQuotes } from "@/components/settings/use-saved-quotes";
import {
  SettingsButton,
  SettingsFormText,
  SettingsSection,
} from "@/components/ui/settings-form";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  formatMeasurements,
  parseMeasurements,
  type MeasurementParts,
} from "@/src/profile-physical";
import { memories } from "@/src/offline/settings";
import {
  DOMAIN_LIST_STALE_MS,
  queryKeys,
} from "@/src/query-client";

type ProfileEditor = ReturnType<typeof useProfileEditor>;
type ProfileSheet = "birthday" | "sizes" | null;

export function AccountPersonalProfile({
  editor,
}: {
  readonly editor: ProfileEditor;
}) {
  const { query, saving, savedHint, beginEdit, save, loadError, error } = editor;
  const memoriesQuery = useQuery({
    queryKey: queryKeys.memories,
    queryFn: memories.read,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const quotesQuery = useSavedQuotes();
  const [sheet, setSheet] = useState<ProfileSheet>(null);
  const [birthdate, setBirthdate] = useState("");
  const [sizes, setSizes] = useState<MeasurementParts | null>(null);

  const profile = query.data;
  const storedSizes = parseMeasurements(profile?.measurements);

  const openBirthday = () => {
    if (profile === undefined) return;
    setBirthdate(profile?.birthdate ?? "1990-01-01");
    setSheet("birthday");
  };

  const openSizes = () => {
    if (profile === undefined) return;
    setSizes(storedSizes);
    setSheet("sizes");
  };

  const setSizeField = <K extends keyof MeasurementParts>(
    key: K,
    value: MeasurementParts[K],
  ) => {
    if (!sizes) return;
    beginEdit();
    setSizes({ ...sizes, [key]: value });
  };

  const saveBirthday = () => {
    if (saving) return;
    void save({ birthdate: birthdate.trim() || null }, () => {
      setSheet(null);
    });
  };

  const clearBirthday = () => {
    if (saving) return;
    void save({ birthdate: null }, () => {
      setBirthdate("");
      setSheet(null);
    });
  };

  const saveSizes = () => {
    if (!sizes || saving) return;
    void save({ measurements: formatMeasurements(sizes) || null }, () => {
      setSizes(null);
      setSheet(null);
    });
  };

  const profileReady = profile !== undefined;
  const status = loadError ? "Unavailable" : profileReady ? undefined : "Loading…";
  const savedDetail = (count: number | undefined, unavailable: boolean) => {
    if (count === undefined) return unavailable ? "Unavailable" : "Loading…";
    return count === 0 ? "None saved" : `${count} saved`;
  };

  return (
    <>
      <SettingsSection
        title="Personal details"
        footer="Pearl uses personal details when relevant. Saved quotes are separate from memory."
      >
        <SettingsRow
          label="Birthday"
          detail={status ?? formatBirthdate(profile?.birthdate)}
          onPress={profileReady ? openBirthday : undefined}
          showSeparator
        />
        <SettingsRow
          label="Preferences"
          detail={savedDetail(memoriesQuery.data?.entries.length, memoriesQuery.isError)}
          onPress={() => router.push("/settings/memory")}
          showSeparator
        />
        <SettingsRow
          label="Quotes"
          detail={savedDetail(quotesQuery.data?.length, quotesQuery.isError || quotesQuery.isPaused)}
          onPress={() => router.push("/settings/quotes")}
          showSeparator
        />
        <SettingsRow
          label="Clothing sizes"
          detail={status ?? sizeSummary(storedSizes)}
          onPress={profileReady ? openSizes : undefined}
        />
      </SettingsSection>

      {error ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
      ) : savedHint ? (
        <SettingsFormText tone="secondary">{savedHint}</SettingsFormText>
      ) : null}

      <SettingsEditSheet
        open={sheet === "birthday"}
        onClose={() => setSheet(null)}
        title="Birthday"
        footer={
          <View className="gap-2">
            <SettingsButton
              disabled={saving}
              label={saving ? "Saving…" : "Save birthday"}
              onPress={saveBirthday}
            />
            {profile?.birthdate ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear birthday"
                className="items-center py-2 active:opacity-70"
                disabled={saving}
                onPress={clearBirthday}
              >
                <Text variant="secondary" tone="muted" weight="medium">
                  Clear birthday
                </Text>
              </Pressable>
            ) : null}
          </View>
        }
      >
        <BirthdayPicker
          value={birthdate}
          onChange={(value) => {
            beginEdit();
            setBirthdate(value);
          }}
        />
      </SettingsEditSheet>

      <SettingsEditSheet
        open={sheet === "sizes"}
        onClose={() => setSheet(null)}
        title="Clothing sizes"
        footer={
          <SettingsButton
            disabled={saving || !sizes}
            label={saving ? "Saving…" : "Save sizes"}
            onPress={saveSizes}
          />
        }
      >
        {sizes ? (
          <View className="gap-3">
            <View className="flex-row gap-3">
              <SizeField
                label="Shirt"
                placeholder="M"
                value={sizes.shirt}
                onChange={(value) => setSizeField("shirt", value)}
              />
              <SizeField
                label="Pants"
                placeholder="32×32"
                value={sizes.pants}
                onChange={(value) => setSizeField("pants", value)}
              />
            </View>
            <View className="flex-row gap-3">
              <SizeField
                label="Dress"
                placeholder="6"
                value={sizes.dress}
                onChange={(value) => setSizeField("dress", value)}
              />
              <SizeField
                label="Jacket"
                placeholder="M"
                value={sizes.jacket}
                onChange={(value) => setSizeField("jacket", value)}
              />
            </View>
            <View className="flex-row gap-3">
              <SizeField
                label="Shoes"
                placeholder="10 US"
                value={sizes.shoe}
                onChange={(value) => setSizeField("shoe", value)}
              />
              <SizeField
                label="Other"
                placeholder="Hat, ring…"
                value={sizes.notes}
                onChange={(value) => setSizeField("notes", value)}
              />
            </View>
            <Text variant="caption" tone="muted" className="px-1">
              Add only the sizes you want Pearl to remember.
            </Text>
          </View>
        ) : null}
      </SettingsEditSheet>
    </>
  );
}

function formatBirthdate(value: string | null | undefined): string {
  if (!value) return "Not set";
  const parsed = new Date(`${value}T00:00:00`);
  if (!Number.isFinite(parsed.getTime())) return value;
  return parsed.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function sizeSummary(parts: MeasurementParts): string {
  const primary = [
    parts.shirt ? `Shirt ${parts.shirt}` : "",
    parts.pants ? `Pants ${parts.pants}` : "",
    parts.shoe ? `Shoe ${parts.shoe}` : "",
  ].filter(Boolean);
  if (primary.length) return primary.slice(0, 2).join(" · ");

  const hasSizes = Object.values(parts).some((value) => value.trim());
  return hasSizes ? "Sizes saved" : "Not set";
}

function SizeField({
  label,
  placeholder,
  value,
  onChange,
}: {
  readonly label: string;
  readonly placeholder: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  return (
    <TextField
      label={label}
      value={value}
      placeholder={placeholder}
      onChangeText={onChange}
      autoCapitalize={label === "Other" ? "sentences" : "characters"}
      autoCorrect={false}
      size="compact"
      containerClassName="min-w-0 flex-1"
    />
  );
}
