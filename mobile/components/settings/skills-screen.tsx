import { useCallback, useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRightIcon,
  SearchIcon,
  SparklesIcon,
  Trash2Icon,
} from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import { useSettingsModalChromeOptional } from "@/components/settings/settings-modal-chrome";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { queryErrorMessage, queryKeys } from "@/src/query-client";
import { skills as skillResource } from "@/src/offline/settings";
import { createTempId } from "@/src/offline-mutation-queue";
import { useNetworkStatus } from "@/src/network-status";
import {
  installPublishedSkillRequest,
  previewPublishedSkillRequest,
  searchPublishedSkillsRequest,
  type RegistrySearchHit,
  type RegistrySkillPackage,
  type SkillDto,
  type SkillFormInput,
  type SkillsPayload,
} from "@/src/skills-client";

const MAX_DESCRIPTION = 300;

function slugFromTitle(title: string): string {
  const base = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  if (!base) return "skill";
  return /^[0-9]/.test(base) ? `s-${base}` : base;
}

/**
 * Mobile skills manager: clean single-row list with inline enable toggles,
 * pageSheet create/edit modal, and skills.sh browse + preview sheet.
 */
export function SkillsScreen() {
  const chrome = useSettingsModalChromeOptional();
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const query = useQuery({
    queryKey: queryKeys.skills,
    queryFn: skillResource.read,
  });
  const skills: readonly SkillDto[] | null = query.data?.skills ?? null;

  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [editor, setEditor] = useState<
    | { kind: "closed" }
    | { kind: "create" }
    | { kind: "edit"; skill: SkillDto }
  >({ kind: "closed" });

  const error =
    actionError ??
    (query.error
      ? queryErrorMessage(query.error, "Failed to load skills.")
      : null);

  const openCreate = useCallback(() => {
    setError(null);
    setEditor({ kind: "create" });
  }, []);

  useFocusEffect(
    useCallback(() => {
      chrome?.setHeaderAction({
        icon: "plus",
        accessibilityLabel: "New skill",
        onPress: openCreate,
      });
      return () => {
        chrome?.setHeaderAction(null);
      };
    }, [chrome, openCreate]),
  );

  const onRefresh = useCallback(async () => {
    if (offline) return;
    setRefreshing(true);
    setError(null);
    try {
      await query.refetch();
    } finally {
      setRefreshing(false);
    }
  }, [offline, query]);

  const updateLocal = (
    update: (list: readonly SkillDto[]) => readonly SkillDto[],
  ) => {
    queryClient.setQueryData<SkillsPayload>(queryKeys.skills, (current) => ({
      ...current,
      skills: [...update(current?.skills ?? [])],
    }));
  };

  const upsertLocal = (row: SkillDto) => {
    updateLocal((list) => [
      ...list.filter((skill) => skill.id !== row.id),
      row,
    ]);
  };

  const sorted = useMemo(
    () =>
      [...(skills ?? [])].sort((a, b) => a.title.localeCompare(b.title)),
    [skills],
  );

  const toggleEnabled = async (skill: SkillDto, nextEnabled: boolean) => {
    setTogglingId(skill.id);
    setError(null);
    try {
      await skillResource.write(queryClient, { op: "toggle", id: skill.id, enabled: nextEnabled });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not update skill.",
      );
    } finally {
      setTogglingId(null);
    }
  };

  const confirmDelete = (skill: SkillDto) => {
    const run = async () => {
      setBusy(true);
      setError(null);
      try {
        await skillResource.write(queryClient, { op: "delete", id: skill.id });
        if (editor.kind === "edit" && editor.skill.id === skill.id) {
          setEditor({ kind: "closed" });
        }
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not delete skill.",
        );
      } finally {
        setBusy(false);
      }
    };

    if (Platform.OS === "web") {
      if (
        typeof window !== "undefined" &&
        window.confirm(`Delete “${skill.title}”? Pearl will stop loading it.`)
      ) {
        void run();
      }
      return;
    }

    Alert.alert(
      `Delete “${skill.title}”?`,
      "Pearl will stop loading it on the next message.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => void run() },
      ],
    );
  };

  const saveEditor = async (input: SkillFormInput) => {
    setBusy(true);
    setError(null);
    try {
      await skillResource.write(queryClient, {
        op: "save", id: editor.kind === "edit" ? editor.skill.id : createTempId(), body: input,
      });
      setEditor({ kind: "closed" });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save skill.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SheetScaffold
        refreshing={refreshing}
        onRefresh={() => void onRefresh()}
      >
        {error ? (
          <View className="rounded-2xl bg-destructive/10 px-4 py-3">
            <Text variant="secondary" className="text-destructive">
              {error}
            </Text>
          </View>
        ) : null}

        {skills === null && offline ? (
          <Text variant="secondary" tone="muted">No skills saved on this device yet. Tap + to create one.</Text>
        ) : skills === null ? (
          <LoadingCenter />
        ) : sorted.length === 0 ? (
          <SettingsCard>
            <View className="items-center gap-3 px-5 py-7">
              <View className="size-11 items-center justify-center rounded-2xl bg-muted">
                <Icon as={SparklesIcon} className="size-5 text-foreground" />
              </View>
              <View className="items-center gap-1">
                <Text variant="label" weight="semibold">
                  No custom skills yet
                </Text>
                <Text
                  variant="secondary"
                  tone="muted"
                  className="text-center leading-5"
                >
                  Save reusable instructions Pearl loads automatically when
                  relevant, or install from skills.sh below.
                </Text>
              </View>
              <View className="pt-1">
                <Button
                  variant="primary"
                  size="sm"
                  label="New skill"
                  onPress={openCreate}
                />
              </View>
            </View>
          </SettingsCard>
        ) : (
          <View className="gap-2">
            <Section title="Your skills">
              {sorted.map((skill, idx) => (
                <SkillListRow
                  key={skill.id}
                  skill={skill}
                  disabled={busy || togglingId === skill.id}
                  showSeparator={idx < sorted.length - 1}
                  onPress={() => {
                    setError(null);
                    setEditor({ kind: "edit", skill });
                  }}
                  onToggle={(next) => void toggleEnabled(skill, next)}
                />
              ))}
            </Section>
            <Text variant="caption" tone="muted" className="px-2 leading-4">
              Pearl reads each skill’s description to decide when to load its
              instructions. Changes apply after sync.
            </Text>
          </View>
        )}

        {!offline && <PublishedSkillsSection
          busy={busy}
          onBusy={setBusy}
          onError={setError}
          onInstalled={upsertLocal}
        />}
      </SheetScaffold>

      <SkillEditorModal
        busy={busy}
        editor={editor}
        onCancel={() => setEditor({ kind: "closed" })}
        onDelete={confirmDelete}
        onSave={(input) => void saveEditor(input)}
      />
    </>
  );
}

function SkillListRow({
  skill,
  disabled,
  showSeparator,
  onPress,
  onToggle,
}: {
  readonly skill: SkillDto;
  readonly disabled: boolean;
  readonly showSeparator: boolean;
  readonly onPress: () => void;
  readonly onToggle: (next: boolean) => void;
}) {
  return (
    <View>
      <View className="flex-row items-center gap-3 px-4 py-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Edit ${skill.title}`}
          onPress={onPress}
          className="min-w-0 flex-1 gap-0.5 active:opacity-70"
        >
          <View className="flex-row items-center gap-1.5">
            <Text
              variant="body"
              weight="medium"
              numberOfLines={1}
              className={`shrink text-[15px] leading-[20px] ${
                skill.enabled ? "" : "opacity-50"
              }`}
            >
              {skill.title}
            </Text>
            {skill.source === "registry" ? (
              <View className="rounded-full bg-muted px-2 py-0.5">
                <Text variant="caption" tone="muted" className="text-[11px]">
                  skills.sh
                </Text>
              </View>
            ) : null}
          </View>
          <Text
            variant="caption"
            tone="muted"
            numberOfLines={2}
            className={`leading-[17px] ${skill.enabled ? "" : "opacity-50"}`}
          >
            {skill.description?.trim() || "No routing hint yet"}
          </Text>
        </Pressable>

        <Switch
          accessibilityLabel={`Enable ${skill.title}`}
          value={skill.enabled}
          disabled={disabled}
          onValueChange={onToggle}
        />
      </View>
      {showSeparator ? (
        <View
          className="ml-4 bg-border"
          style={{ height: StyleSheet.hairlineWidth }}
        />
      ) : null}
    </View>
  );
}

function SkillEditorModal({
  editor,
  busy,
  onCancel,
  onDelete,
  onSave,
}: {
  readonly editor:
    | { kind: "closed" }
    | { kind: "create" }
    | { kind: "edit"; skill: SkillDto };
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onDelete: (skill: SkillDto) => void;
  readonly onSave: (input: SkillFormInput) => void;
}) {
  const open = editor.kind !== "closed";
  const skill = editor.kind === "edit" ? editor.skill : null;
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  return (
    <Modal
      animationType="slide"
      presentationStyle="pageSheet"
      visible={open}
      onRequestClose={onCancel}
    >
      <View style={{ flex: 1, backgroundColor }}>
        {open ? (
          <SkillEditorForm
            key={skill?.id ?? "new"}
            busy={busy}
            onCancel={onCancel}
            onDelete={skill ? () => onDelete(skill) : undefined}
            onSave={onSave}
            skill={skill}
          />
        ) : null}
      </View>
    </Modal>
  );
}

function SkillEditorForm({
  skill,
  busy,
  onCancel,
  onDelete,
  onSave,
}: {
  readonly skill: SkillDto | null;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onDelete?: () => void;
  readonly onSave: (input: SkillFormInput) => void;
}) {
  const [title, setTitle] = useState(skill?.title ?? "");
  const [slug, setSlug] = useState(skill?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(skill));
  const [description, setDescription] = useState(skill?.description ?? "");
  const [markdown, setMarkdown] = useState(skill?.markdown ?? "");
  const [enabled, setEnabled] = useState(skill?.enabled ?? true);

  const canSave = !busy && title.trim().length > 0 && markdown.trim().length > 0;
  const extraFiles = Object.keys(skill?.files ?? {}).sort();

  const submit = () => {
    if (!canSave) return;
    onSave({
      title: title.trim(),
      slug: (slug.trim() || slugFromTitle(title)).trim(),
      description: description.trim().slice(0, MAX_DESCRIPTION),
      markdown,
      enabled,
    });
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {/* Clean native sheet header */}
      <View className="flex-row items-center justify-between border-b border-border/60 px-4 py-3.5">
        <Pressable
          accessibilityRole="button"
          onPress={onCancel}
          hitSlop={8}
          disabled={busy}
          className="min-w-[60px] active:opacity-60"
        >
          <Text variant="body" tone="muted">
            Cancel
          </Text>
        </Pressable>

        <Text variant="label" weight="semibold" className="text-[16px]">
          {skill ? "Edit skill" : "New skill"}
        </Text>

        <Pressable
          accessibilityRole="button"
          onPress={submit}
          hitSlop={8}
          disabled={!canSave}
          className="min-w-[60px] items-end active:opacity-60"
        >
          <Text
            variant="body"
            weight="semibold"
            className={canSave ? "text-foreground" : "opacity-35"}
          >
            {busy ? "Saving…" : "Save"}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: 20,
          gap: 20,
          paddingBottom: 48,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View className="gap-1.5">
          <Text variant="secondary" weight="medium" tone="muted" className="px-1">
            Title
          </Text>
          <TextField
            value={title}
            onChangeText={(next) => {
              setTitle(next);
              if (!slugTouched) setSlug(slugFromTitle(next));
            }}
            placeholder="e.g. Weekly brief"
            autoFocus={!skill}
          />
        </View>

        <View className="gap-1.5">
          <View className="flex-row items-baseline justify-between px-1">
            <Text variant="secondary" weight="medium" tone="muted">
              When to use
            </Text>
            <Text variant="caption" tone="muted">
              {description.length}/{MAX_DESCRIPTION}
            </Text>
          </View>
          <TextField
            value={description}
            onChangeText={(next) =>
              setDescription(next.slice(0, MAX_DESCRIPTION))
            }
            multiline
            placeholder="Short hint so Pearl knows when to activate this skill."
            style={{ minHeight: 76, textAlignVertical: "top", paddingTop: 12 }}
          />
        </View>

        <View className="gap-1.5">
          <Text variant="secondary" weight="medium" tone="muted" className="px-1">
            Instructions
          </Text>
          <TextField
            value={markdown}
            onChangeText={setMarkdown}
            multiline
            placeholder="Step-by-step workflow or rules Pearl follows when this skill is active."
            style={{ minHeight: 160, textAlignVertical: "top", paddingTop: 12 }}
          />
        </View>

        <SettingsCard>
          <View className="flex-row items-center justify-between px-4 py-3">
            <View className="min-w-0 flex-1 pr-3">
              <Text variant="body" className="text-[15px]">
                Enabled
              </Text>
              <Text variant="caption" tone="muted">
                Allow Pearl to load this skill automatically
              </Text>
            </View>
            <Switch value={enabled} onValueChange={setEnabled} />
          </View>
        </SettingsCard>

        <View className="gap-1.5">
          <Text variant="secondary" weight="medium" tone="muted" className="px-1">
            Slug
          </Text>
          <TextField
            value={slug}
            onChangeText={(next) => {
              setSlugTouched(true);
              setSlug(next);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="weekly-brief"
          />
        </View>

        {skill?.source === "registry" && extraFiles.length > 0 ? (
          <Text variant="caption" tone="muted" className="px-1 leading-4">
            {`Bundled files (${extraFiles.length}): ${extraFiles.join(", ")}`}
          </Text>
        ) : null}

        {onDelete ? (
          <SettingsCard>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete skill"
              disabled={busy}
              onPress={onDelete}
              className="flex-row items-center justify-center gap-2 px-4 py-3.5 active:bg-muted/80"
            >
              <Icon as={Trash2Icon} className="size-4 text-destructive" />
              <Text variant="body" weight="medium" className="text-destructive">
                Delete skill
              </Text>
            </Pressable>
          </SettingsCard>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function PublishedSkillsSection({
  busy,
  onBusy,
  onError,
  onInstalled,
}: {
  readonly busy: boolean;
  readonly onBusy: (value: boolean) => void;
  readonly onError: (message: string | null) => void;
  readonly onInstalled: (row: SkillDto) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly RegistrySearchHit[] | null>(
    null,
  );
  const [searching, setSearching] = useState(false);
  const [preview, setPreview] = useState<RegistrySkillPackage | null>(null);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const runSearch = async () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    onError(null);
    setSearching(true);
    try {
      const result = await searchPublishedSkillsRequest(trimmed);
      setResults(result.items);
    } catch (cause) {
      onError(
        cause instanceof Error ? cause.message : "Could not search skills.sh.",
      );
    } finally {
      setSearching(false);
    }
  };

  const openPreview = (item: RegistrySearchHit) => {
    onError(null);
    setPreviewing(item.name);
    void previewPublishedSkillRequest(item.name)
      .then((pkg) => setPreview(pkg))
      .catch((cause: unknown) => {
        onError(
          cause instanceof Error ? cause.message : "Could not preview skill.",
        );
      })
      .finally(() => setPreviewing(null));
  };

  const installPreview = () => {
    if (!preview) return;
    onError(null);
    onBusy(true);
    void installPublishedSkillRequest(preview.registryName)
      .then((row) => {
        onInstalled(row);
        setPreview(null);
      })
      .catch((cause: unknown) => {
        onError(
          cause instanceof Error ? cause.message : "Could not install skill.",
        );
      })
      .finally(() => onBusy(false));
  };

  return (
    <>
      <View className="gap-2">
        <Section title="Browse skills.sh">
          <View className="flex-row items-center gap-2 p-3">
            <View className="min-w-0 flex-1">
              <TextField
                value={query}
                onChangeText={setQuery}
                placeholder="Search published skills…"
                returnKeyType="search"
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={() => void runSearch()}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search skills.sh"
              disabled={searching || busy || !query.trim()}
              onPress={() => void runSearch()}
              className={`size-10 items-center justify-center rounded-xl bg-foreground active:opacity-80 ${
                searching || busy || !query.trim() ? "opacity-40" : ""
              }`}
            >
              <Icon as={SearchIcon} className="size-4 text-background" />
            </Pressable>
          </View>

          {results !== null ? (
            results.length === 0 ? (
              <View className="border-t border-border/60 px-4 py-4">
                <Text variant="secondary" tone="muted">
                  No skills matched “{query.trim()}”.
                </Text>
              </View>
            ) : (
              results.map((item) => (
                <View key={item.name}>
                  <View
                    className="ml-4 bg-border"
                    style={{ height: StyleSheet.hairlineWidth }}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Preview ${item.title}`}
                    disabled={busy || previewing === item.name}
                    onPress={() => openPreview(item)}
                    className="flex-row items-center gap-3 px-4 py-3 active:bg-muted/80"
                  >
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text
                        variant="body"
                        weight="medium"
                        numberOfLines={1}
                        className="text-[15px] leading-[20px]"
                      >
                        {item.title}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={2}>
                        {item.description || item.name}
                      </Text>
                    </View>
                    <View className="shrink-0 flex-row items-center gap-1">
                      <Text variant="caption" tone="muted">
                        {previewing === item.name ? "Loading…" : "Preview"}
                      </Text>
                      <Icon
                        as={ChevronRightIcon}
                        className="text-muted-foreground/50 size-4"
                      />
                    </View>
                  </Pressable>
                </View>
              ))
            )
          ) : null}
        </Section>
        <Text variant="caption" tone="muted" className="px-2 leading-4">
          Search community and Vercel agent skills from skills.sh, preview, and
          install a copy to your account.
        </Text>
      </View>

      <Modal
        animationType="slide"
        presentationStyle="pageSheet"
        visible={preview !== null}
        onRequestClose={() => setPreview(null)}
      >
        <View style={{ flex: 1, backgroundColor }}>
          {preview ? (
            <>
              <View className="flex-row items-center justify-between border-b border-border/60 px-4 py-3.5">
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setPreview(null)}
                  hitSlop={8}
                  disabled={busy}
                  className="min-w-[60px] active:opacity-60"
                >
                  <Text variant="body" tone="muted">
                    Close
                  </Text>
                </Pressable>
                <Text
                  variant="label"
                  weight="semibold"
                  numberOfLines={1}
                  className="min-w-0 flex-1 text-center text-[16px]"
                >
                  {preview.title}
                </Text>
                <View className="min-w-[60px]" />
              </View>

              <ScrollView
                contentContainerStyle={{
                  padding: 20,
                  gap: 16,
                  paddingBottom: 40,
                }}
                showsVerticalScrollIndicator={false}
              >
                <View className="gap-1">
                  <Text variant="body" tone="muted" className="leading-5">
                    {preview.description}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {[
                      preview.registryName,
                      preview.author ? `by ${preview.author}` : null,
                      preview.filePaths.length > 0
                        ? `${preview.filePaths.length} extra ${preview.filePaths.length === 1 ? "file" : "files"}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>

                <Button
                  variant="primary"
                  label={busy ? "Installing…" : "Install skill"}
                  disabled={busy}
                  onPress={installPreview}
                />

                <SettingsCard>
                  <View className="gap-2 p-4">
                    <Text variant="caption" weight="semibold" tone="muted">
                      SKILL.md
                    </Text>
                    <Text
                      variant="caption"
                      selectable
                      className="font-mono leading-5"
                    >
                      {preview.markdown.slice(0, 4_000) +
                        (preview.markdown.length > 4_000 ? "\n…" : "")}
                    </Text>
                  </View>
                </SettingsCard>
              </ScrollView>
            </>
          ) : null}
        </View>
      </Modal>
    </>
  );
}
