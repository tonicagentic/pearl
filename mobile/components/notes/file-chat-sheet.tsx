import { BottomSheet } from "@expo/ui/community/bottom-sheet";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Pressable, ScrollView, TextInput, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { ArrowUpIcon, Undo2Icon, XIcon } from "@/components/ui/icons";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";
import {
  fileHistory,
  resolveFileId,
  runFileChat,
  type FileChange,
  type FileTarget,
  type FileTurn,
} from "@/src/chat/file-chat";
import { openFileDraft } from "@/src/chat/file-draft";
import { paidActionMessage } from "@/src/chat/paid-action";
import { usePaidActionGate } from "@/src/chat/use-paid-action-gate";
import { useWorkspaceId } from "@/src/offline/workspace-cache";
import { useOfflineSyncStatus } from "@/src/offline-mutation-queue";

type Props = FileTarget & {
  open: boolean;
  title: string;
  selection: string;
  onClose: () => void;
  flush: () => Promise<boolean>;
  getContent: () => string;
  onChange: (change: FileChange) => void;
};

const snapPoints = ["58%", "100%"];
const complete = { type: "complete" } as const;
const running = { type: "running" } as const;

export function FileChatSheet(props: Props) {
  const { viewerId } = useAuth();
  const [origin, setOrigin] = useState(props.fileId);
  // Keep the presentation (and any send awaiting sync) alive across a temp
  // id promotion. A genuinely different file must never inherit that state.
  if (origin !== props.fileId && resolveFileId(origin) !== resolveFileId(props.fileId)) {
    setOrigin(props.fileId);
  }
  if (!props.open) return null;
  return (
    <FileChat
      key={JSON.stringify([viewerId, props.kind, origin])}
      {...props}
      viewerId={viewerId}
    />
  );
}

function Question({ text }: { text: string }) {
  return (
    <View className="max-w-[88%] self-end rounded-3xl bg-muted px-4 py-2">
      <Text variant="label" selectable>{text}</Text>
    </View>
  );
}

const Transcript = memo(function Transcript({
  turns, disabled, undo,
}: {
  turns: FileTurn[];
  disabled: boolean;
  undo: (turnId: string) => void;
}) {
  return turns.map((turn) => (
    <View key={turn.id} className="gap-3">
      <Question text={turn.message} />
      <MarkdownText type="text" text={turn.reply} status={complete} />
      {turn.undone ? (
        <Text variant="secondary">Edit undone</Text>
      ) : turn.canUndo ? (
        <Pressable
          accessibilityRole="button"
          disabled={disabled}
          onPress={() => undo(turn.id)}
          className="min-h-11 flex-row items-center gap-2 self-start active:opacity-60 disabled:opacity-40"
        >
          <Icon as={Undo2Icon} size={16} className="text-foreground" />
          <Text variant="detail" weight="medium">Undo edit</Text>
        </Pressable>
      ) : null}
    </View>
  ));
});

function FileChat(props: Props & { viewerId: string | null }) {
  const { kind, title } = props;
  const fileId = useWorkspaceId(props.fileId);
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; });
  const gate = usePaidActionGate();
  const offline = gate.block === "offline";
  const { flushNow } = useOfflineSyncStatus();
  const [backgroundColor, placeholder] = useCSSVariable([
    "--color-background", "--color-muted-foreground",
  ]) as [string, string];
  const sheet = useRef<BottomSheet>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const follow = useRef(true);
  const active = useRef<AbortController | null>(null);
  const historyRead = useRef<AbortController | null>(null);
  const closing = useRef(false);
  const [draft] = useState(() => openFileDraft(props, props.viewerId));
  const [text, setText] = useState(draft.text);
  const [selection, setSelection] = useState(props.selection);
  const [turns, setTurns] = useState<FileTurn[]>([]);
  const [history, setHistory] = useState<"loading" | "loaded" | "error">("loading");
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [revealKey] = useState(() => `file:${kind}:${fileId}:${Date.now()}`);

  useLayoutEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (offline || active.current) return;
    const read = new AbortController();
    historyRead.current = read;
    setHistory("loading");
    void fileHistory({ kind, fileId }, read.signal).then((rows) => {
      if (read.signal.aborted || active.current) return;
      setTurns(rows);
      setHistory("loaded");
    }, () => {
      if (!read.signal.aborted && !active.current) setHistory("error");
    });
    return () => read.abort();
  }, [offline, kind, fileId, retry]);

  function edit(value: string) {
    if (active.current) return;
    setText(value);
    try {
      draft.write(value);
      setError("");
    } catch {
      setError("Couldn’t save your draft on this device.");
    }
  }

  const submit = useCallback(async (turnId?: string) => {
    const question = text.trim();
    if (closing.current || active.current || offline || (!turnId && (!question || gate.getBlock()))) return;
    // A slow history response must not replace the newer finish/undo result.
    historyRead.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const timeout = setTimeout(() => {
      controller.abort();
      active.current = null;
      setBusy(false);
      setMessage("");
      setReply("");
      setError("The request timed out. Check the file before retrying.");
      setRetry((n) => n + 1);
    }, 180_000);
    controller.signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
    setBusy(true);
    setError("");
    if (!turnId) {
      follow.current = true;
      setMessage(question);
    }
    try {
      const rows = await runFileChat(
        () => latest.current, flushNow, gate,
        turnId
          ? { action: "undo", turnId }
          : { action: "send", message: question, selection, onReply: setReply },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setTurns(rows);
      setHistory("loaded");
      if (!turnId) {
        setText("");
        setSelection("");
        try {
          draft.write("");
        } catch {
          setError("Message sent, but the saved draft couldn’t be cleared.");
        }
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Couldn’t complete your request.");
        setRetry((n) => n + 1);
      }
    } finally {
      clearTimeout(timeout);
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
        setMessage("");
        setReply("");
      }
    }
  }, [draft, flushNow, gate, offline, selection, text]);

  const notice = gate.block ? paidActionMessage[gate.block] : error;
  return (
    <BottomSheet
      ref={sheet}
      snapPoints={snapPoints}
      enablePanDownToClose={!busy}
      backgroundStyle={{ backgroundColor }}
      onClose={() => {
        closing.current = true;
        active.current?.abort();
        latest.current.onClose();
      }}
    >
      <View className="flex-1 bg-background">
        <View className="flex-row items-center gap-3 px-4 pb-2">
          <Text className="flex-1" variant="label" weight="semibold" numberOfLines={1}>
            {title.trim() || (kind === "note" ? "Untitled note" : "Untitled file")}
          </Text>
          <IconButton label="Close file chat" icon={XIcon} size="sm" variant="muted"
            shape="circle" disabled={busy} onPress={() => {
              if (active.current) return;
              closing.current = true;
              sheet.current?.close();
            }} />
        </View>
        <ScrollView
          ref={scroll}
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ padding: 16, gap: 24, flexGrow: 1 }}
          onScroll={({ nativeEvent: { contentOffset, layoutMeasurement, contentSize } }) => {
            follow.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 64;
          }}
          scrollEventThrottle={32}
          onContentSizeChange={() => {
            if (follow.current) scroll.current?.scrollToEnd({ animated: false });
          }}
        >
          {!offline && !busy && history === "loading" ? <ActivityIndicator /> : null}
          {!offline && !busy && history === "error" ? (
            <Pressable accessibilityRole="button" onPress={() => setRetry((n) => n + 1)}
              className="min-h-11 justify-center self-center active:opacity-60">
              <Text variant="detail">Couldn’t load history. Tap to retry.</Text>
            </Pressable>
          ) : null}
          {!turns.length && !busy && (offline || history === "loaded") ? (
            <View className="flex-1 items-center justify-center px-4">
              <Text tone="muted" className="text-center">
                {selection ? "Ask about the selected text or request an edit."
                  : `Ask about this ${kind === "note" ? "note" : "file"} or request an edit.`}
              </Text>
            </View>
          ) : null}
          <Transcript turns={turns} disabled={busy || offline} undo={submit} />
          {message ? (
            <View className="gap-3">
              <Question text={message} />
              {reply ? (
                <MarkdownText type="text" text={reply} status={running}
                  revealKey={`${revealKey}:${turns.length}`} />
              ) : null}
              {!/\S+\s/.test(reply) ? (
                <Text tone="muted" accessibilityLiveRegion="polite">Thinking…</Text>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
        <View className="gap-2 px-3 pb-3">
          {notice ? (
            <Text variant="secondary" tone={gate.block ? "muted" : "destructive"}
              className="px-2" accessibilityLiveRegion="polite">{notice}</Text>
          ) : null}
          <View className="rounded-3xl bg-muted p-2">
            {selection && !message ? (
              <View className="mb-1 flex-row items-center gap-2 rounded-2xl bg-background py-1 pl-3 pr-1">
                <Text numberOfLines={2} variant="secondary" className="flex-1">{selection}</Text>
                <IconButton label="Remove selected text" icon={XIcon} size="sm" disabled={busy}
                  onPress={() => setSelection("")} />
              </View>
            ) : null}
            <View className="flex-row items-end gap-2">
              <TextInput
                accessibilityLabel="Message Pearl"
                className="max-h-28 min-h-9 flex-1 px-2 py-2 text-base text-foreground"
                multiline
                editable={!busy}
                value={message ? "" : text}
                onChangeText={edit}
                placeholder="Ask Pearl…"
                placeholderTextColor={placeholder}
              />
              {busy ? <ActivityIndicator className="size-9" accessibilityLabel={message ? "Sending" : "Undoing edit"} /> : (
                <IconButton label="Send message" icon={ArrowUpIcon} size="sm" variant="filled"
                  shape="circle" disabled={!text.trim() || !!gate.block} onPress={() => void submit()} />
              )}
            </View>
          </View>
        </View>
      </View>
    </BottomSheet>
  );
}
