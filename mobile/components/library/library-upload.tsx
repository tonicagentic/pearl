import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, Modal, Pressable, ScrollView, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { getDocumentAsync, type DocumentPickerAsset } from "expo-document-picker";
import { Icon } from "@/components/ui/icon";
import { UploadIcon } from "@/components/ui/icons";
import { Text } from "@/components/ui/text";
import { releasePickedFile, uploadPickedFile, uploadScope } from "@/src/artifact-transfer";
import { HttpError, isTransportFailure } from "@/src/http";
import { useOfflineSyncStatus } from "@/src/offline-mutation-queue";
import { getLocal, subscribeLocal } from "@/src/offline/store";

type Job = {
  id: string;
  asset: DocumentPickerAsset;
  controller: AbortController;
  pathname?: string;
};
type Batch = { active: () => boolean; jobs: Job[] };
type Row = {
  job: Job;
  state: "waiting" | "transferring" | "placing" | "saved" | "cancelled" | "failed";
  percent: number;
  problem?: string;
};

function releaseBatch(batch: Batch) {
  for (const job of batch.jobs) {
    job.controller.abort();
    releasePickedFile(job.asset);
  }
}

function QueuedStatus({ pathname }: { pathname: string }) {
  const sync = useOfflineSyncStatus();
  const confirmed = useSyncExternalStore(subscribeLocal,
    () => !!getLocal(`alias:${pathname}`), () => false);
  const failed = sync.failures.find(({ op }) => op.kind === "registered"
    && op.action === "artifact.upload" && op.entity === `artifact:${pathname}`);
  if (failed) return (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={() => sync.resolve(failed.queueId, "retry")}>
      <Text variant="secondary" tone="destructive">{failed.failure?.message} · Retry</Text>
    </Pressable>
  );
  return <Text variant="secondary">{confirmed ? "Uploaded" : "Saved on device · Waiting to sync"}</Text>;
}

export function LibraryUpload({ onUploaded }: {
  readonly onUploaded?: (pathname: string) => Promise<void>;
} = {}) {
  const client = useQueryClient();
  const batch = useRef<Batch | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [picking, setPicking] = useState(false);
  const busy = rows.some(({ state }) => state === "transferring" || state === "waiting" || state === "placing");

  useEffect(() => {
    const unsubscribe = subscribeLocal(() => {
      const current = batch.current;
      if (current && !current.active()) {
        batch.current = null;
        releaseBatch(current);
        setRows([]);
        setPicking(false);
      }
    });
    return () => {
      unsubscribe();
      if (batch.current) releaseBatch(batch.current);
      batch.current = null;
    };
  }, []);

  function update(job: Job, patch: Partial<Row>) {
    setRows((items) => items.map((row) => row.job === job ? { ...row, ...patch } : row));
  }

  async function run(current: Batch, job: Job) {
    const { asset, controller: { signal } } = job;
    const active = () => batch.current === current && current.active() && !signal.aborted;
    if (!active()) return;
    try {
      if (!job.pathname) {
        update(job, { state: "transferring", percent: 0, problem: undefined });
        let last = 0;
        job.pathname = await uploadPickedFile(asset, job.id, client, signal, (percent) => {
          if (active() && percent > last) {
            last = percent;
            update(job, { percent });
          }
        });
        releasePickedFile(asset);
      }
      if (!active()) return;
      update(job, { state: "placing", percent: 100, problem: undefined });
      // Placement may fail independently. Retry just this step if the bytes
      // already made it to the outbox or Blob.
      await onUploaded?.(getLocal<string>(`alias:${job.pathname}`) ?? job.pathname);
      if (active()) update(job, { state: "saved" });
    } catch (cause) {
      if (!active()) return;
      const problem = job.pathname ? "Uploaded, but couldn’t move to this folder."
        : cause instanceof HttpError ? cause.message
        : isTransportFailure(cause) ? "Check your connection and retry."
        : cause instanceof Error && !/https?:|file:/i.test(cause.message) ? cause.message
        : "Couldn’t read or transfer this file. Choose it again.";
      update(job, { state: "failed", problem });
    }
  }

  const pick = async () => {
    if (batch.current) return;
    const current: Batch = { active: uploadScope(), jobs: [] };
    batch.current = current;
    setPicking(true);
    try {
      const result = await getDocumentAsync({ multiple: true, copyToCacheDirectory: true, base64: false });
      if (!result.assets?.length) return;
      current.jobs = result.assets.map((asset) => ({ id: randomUUID(), asset, controller: new AbortController() }));
      if (batch.current !== current || !current.active()) {
        releaseBatch(current);
        return;
      }
      setPicking(false);
      setRows(current.jobs.map((job) => ({ job, state: "waiting", percent: 0 })));
      // Bound native transfers and the small-file read buffer to one file.
      for (const job of current.jobs) await run(current, job);
    } catch {
      if (batch.current === current) Alert.alert("Could not choose files", "Open the picker and try again.");
    } finally {
      if (batch.current === current && (!current.jobs.length || !current.active())) {
        batch.current = null;
        releaseBatch(current);
        setRows([]);
        setPicking(false);
      }
    }
  };

  function close() {
    if (busy || !batch.current) return;
    releaseBatch(batch.current);
    batch.current = null;
    setRows([]);
  }

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="Upload" disabled={picking}
        onPress={pick} hitSlop={5}
        className="flex-row items-center gap-1.5 rounded-full bg-muted px-3 py-2 active:opacity-60 disabled:opacity-50">
        <Icon as={UploadIcon} size={16} />
        <Text variant="secondary" weight="medium" tone="default">Upload</Text>
      </Pressable>
      <Modal visible={rows.length > 0} onRequestClose={close} animationType="slide" presentationStyle="pageSheet">
        <View className="flex-1 bg-background px-5 pt-12 pb-8">
          <View className="mb-3 flex-row items-center justify-between">
            <Text variant="title">Uploads</Text>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={close} disabled={busy}
              className="py-2 active:opacity-60 disabled:opacity-40">
              <Text weight="medium">Done</Text>
            </Pressable>
          </View>
          <ScrollView>
            {rows.map(({ job, state, percent, problem }) => {
              const cancellable = state === "waiting" || (state === "transferring" && percent < 95);
              const status = state === "saved" ? "Uploaded" : state === "waiting" ? "Waiting"
                : state === "cancelled" ? "Cancelled" : state === "placing" ? "Saving to folder…"
                : state === "failed" ? problem : percent >= 95 ? "Checking file…" : `${percent}%`;
              return (
                <View key={job.id} className="gap-2 border-b border-border py-4">
                  <View className="flex-row items-center gap-3">
                    <View className="flex-1 gap-1">
                      <Text variant="detail" weight="medium" numberOfLines={2}>{job.asset.name}</Text>
                      {state === "saved" && job.pathname?.startsWith("temp:") ?
                        <QueuedStatus pathname={job.pathname} /> :
                        <Text variant="secondary" tone={problem ? "destructive" : "muted"}>{status}</Text>}
                    </View>
                    {cancellable ? (
                      <Pressable accessibilityRole="button" accessibilityLabel={`Cancel ${job.asset.name}`}
                        className="py-2 active:opacity-60" hitSlop={8} onPress={() => {
                          job.controller.abort();
                          releasePickedFile(job.asset);
                          update(job, { state: "cancelled" });
                        }}>
                        <Text variant="detail">Cancel</Text>
                      </Pressable>
                    ) : state === "failed" ? (
                      <Pressable accessibilityRole="button" accessibilityLabel={`Retry ${job.asset.name}`}
                        className="py-2 active:opacity-60 disabled:opacity-40" hitSlop={8} disabled={busy}
                        onPress={() => { if (batch.current) void run(batch.current, job); }}>
                        <Text variant="detail">Retry</Text>
                      </Pressable>
                    ) : null}
                  </View>
                  {state === "transferring" ? (
                    <View accessibilityRole="progressbar" accessibilityValue={{ now: percent, min: 0, max: 100 }}
                      className="h-1 overflow-hidden rounded-full bg-muted">
                      <View className="h-full rounded-full bg-foreground" style={{ width: `${percent}%` }} />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}
