import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";

import { AiTraceSharingSection } from "@/components/settings/ai-trace-sharing-section";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { useAccountDataExport } from "@/components/settings/use-account-data-export";
import { Section } from "@/components/ui/section";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";
import { fetchBusinesses } from "@/src/businesses-client";
import { listChats } from "@/src/chats-client";
import { fetchDataStorageDetails } from "@/src/data-storage-client";
import { fetchFinanceAccounts } from "@/src/finances-client";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import { memories } from "@/src/offline/settings";
import {
  localStorageBytes,
  subscribeLocal,
} from "@/src/offline/store";
import { fetchProjects } from "@/src/projects-client";
import {
  DOMAIN_LIST_STALE_MS,
  queryKeys,
} from "@/src/query-client";
import { listArtifacts } from "@/src/artifacts-client";

export function DataScreen() {
  const dataExport = useAccountDataExport();
  const localBytes = useSyncExternalStore(
    subscribeLocal,
    localStorageBytes,
    () => null,
  );
  const storageQuery = useQuery({
    queryKey: queryKeys.library,
    queryFn: () => listArtifacts(),
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const metadataQuery = useQuery({
    queryKey: queryKeys.dataStorage,
    queryFn: fetchDataStorageDetails,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const memoryQuery = useQuery({
    queryKey: queryKeys.memories,
    queryFn: memories.read,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: () => fetchProjects(),
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const chatsQuery = useQuery({
    queryKey: ["data-summary", "chats"],
    queryFn: () => listChats(),
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const financesQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: FINANCES_ENABLED,
  });
  const businessesQuery = useQuery({
    queryKey: queryKeys.businesses,
    queryFn: fetchBusinesses,
    staleTime: DOMAIN_LIST_STALE_MS,
  });

  const artifacts = storageQuery.data?.artifacts;
  const cloudDetail =
    artifacts === undefined
      ? storageQuery.isError
        ? "Unavailable"
        : "Calculating…"
      : `${formatBytes(
          artifacts.reduce((total, artifact) => total + artifact.size, 0),
        )} in ${countLabel(artifacts.length, "file")}`;
  const database = metadataQuery.data?.database;
  const encryption = metadataQuery.data?.encryption;

  return (
    <SheetScaffold>
      <AiTraceSharingSection />

      <Section
        title="Storage"
        footer="Saved-file size is separate from structured records such as chats, profile fields, and financial data."
      >
        <SettingsRow
          label="Pearl Cloud"
          detail={cloudDetail}
          showSeparator
        />
        <SettingsRow
          label="This device"
          detail={
            localBytes === null
              ? "Encrypted offline cache"
              : `${formatBytes(localBytes)} · ${
                  encryption?.onDevice ?? "Encrypted offline cache"
                }`
          }
        />
      </Section>

      <Section
        title="Stored data"
        footer="Counts describe records available to this account. Some categories contain nested records and attachments."
      >
        <SettingsRow
          label="Account & profile"
          detail="Profile, sign-in & settings"
          showSeparator
        />
        <SettingsRow
          label="Memory"
          detail={queryCount(
            memoryQuery.data?.entries.length,
            memoryQuery.isError,
            "memory",
            "memories",
          )}
          showSeparator
        />
        <SettingsRow
          label="Chats & projects"
          detail={combinedCount(
            chatsQuery.data?.chats.length,
            projectsQuery.data?.length,
            chatsQuery.isError || projectsQuery.isError,
          )}
          showSeparator
        />
        <SettingsRow
          label="Files"
          detail={cloudDetail}
          showSeparator
        />
        <SettingsRow
          label="Finances"
          detail={
            FINANCES_ENABLED
              ? financeDetail(
                  financesQuery.data?.accounts.length,
                  financesQuery.data?.feeds.length,
                  financesQuery.isError,
                )
              : "Not enabled"
          }
          showSeparator
        />
        <SettingsRow
          label="Business entities"
          detail={queryCount(
            businessesQuery.data?.length,
            businessesQuery.isError,
            "entity",
            "entities",
          )}
          showSeparator
        />
        <SettingsRow
          label="Tasks & agent"
          detail="Tasks, skills, schedules & activity"
        />
      </Section>

      <Section
        title="Protection"
        footer={
          encryption
            ? `Sensitive fields receive an additional ${encryption.sensitiveFields} encryption layer.`
            : undefined
        }
      >
        <SettingsRow
          label="Database region"
          detail={
            metadataQuery.isError
              ? "Unavailable"
              : database
                ? `${database.provider} · ${database.regionLabel}`
                : "Loading…"
          }
          showSeparator
        />
        <SettingsRow
          label="Encryption"
          detail={
            metadataQuery.isError
              ? "Unavailable"
              : encryption
                ? `${encryption.atRest} at rest · ${encryption.inTransit}`
                : "Loading…"
          }
        />
      </Section>

      <Section
        title="Your data"
        footer="Downloads a ZIP containing your profile, memory, projects, goals, tasks, documents, decrypted wiki, scheduled jobs, and activity log."
      >
        <SettingsRow
          label={dataExport.busy ? "Exporting data…" : "Export all data"}
          detail="ZIP archive"
          onPress={dataExport.exportData}
          accessibilityLabel="Export all data"
        />
      </Section>

      {dataExport.error ? (
        <Text
          accessibilityRole="alert"
          variant="secondary"
          tone="destructive"
          className="px-1"
        >
          {dataExport.error}
        </Text>
      ) : null}
    </SheetScaffold>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function queryCount(
  count: number | undefined,
  failed: boolean,
  singular: string,
  plural?: string,
) {
  if (failed) return "Unavailable";
  return count === undefined
    ? "Loading…"
    : countLabel(count, singular, plural);
}

function combinedCount(
  chats: number | undefined,
  projects: number | undefined,
  failed: boolean,
) {
  if (failed) return "Unavailable";
  if (chats === undefined || projects === undefined) return "Loading…";
  return `${countLabel(chats, "recent chat")} · ${countLabel(projects, "project")}`;
}

function financeDetail(
  accounts: number | undefined,
  feeds: number | undefined,
  failed: boolean,
) {
  if (failed) return "Unavailable";
  if (accounts === undefined || feeds === undefined) return "Loading…";
  return `${countLabel(accounts, "account")} · ${countLabel(feeds, "bank feed")}`;
}
