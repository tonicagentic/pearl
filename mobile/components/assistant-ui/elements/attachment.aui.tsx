import { Icon } from "@/components/ui/icon";
import {
  ImageViewer,
  measureViewerOrigin,
  type ImageViewerItem,
  type ViewerOrigin,
} from "@/components/image-viewer";
import { AttachmentMenu } from "./attachment-menu";
import {
  AttachmentPrimitive,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  useAui,
  useAuiState,
} from "@assistant-ui/react-native";
import * as DocumentPicker from "expo-document-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { FileIcon, FileSpreadsheetIcon, FileTextIcon, XIcon } from "@/components/ui/icons";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ElementRef,
  type FC,
} from "react";
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { Image } from "@/components/ui/image";
import { Text } from "@/components/ui/text";

import { uploadImageAttachment } from "@/src/image-attachment";
import { shareRemoteMedia } from "@/src/media-actions";
import { seedMediaCache, useDisplayMediaUri } from "@/src/media-disk-cache";
import { uploadPdfAttachment } from "@/src/pdf-attachment";
import {
  isSupportedAttachment,
  uploadFileAttachment,
} from "@/src/file-attachment";
import {
  appendPendingAttachment,
  chatAttachmentKey,
  clearPendingAttachments,
  getPendingAttachments,
  mergePreviewUris,
  setPendingAttachments,
  type PendingAttachmentDraft,
} from "@/src/pending-attachments";
import { previewComposerAttachment } from "@/src/preview-composer-attachment";

// Match live-camera sizing so photo turns stay under the gateway body cap.
const MAX_IMAGE_EDGE = 1280;
const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 1 * 1024 * 1024;
const JPEG_QUALITY = 0.65;

const encodeJpeg = async (asset: ImagePicker.ImagePickerAsset) => {
  const context = ImageManipulator.manipulate(asset.uri);
  try {
    if (Math.max(asset.width, asset.height) > MAX_IMAGE_EDGE) {
      context.resize(
        asset.width >= asset.height
          ? { width: MAX_IMAGE_EDGE }
          : { height: MAX_IMAGE_EDGE },
      );
    }
    const image = await context.renderAsync();
    try {
      const { base64 } = await image.saveAsync({
        format: SaveFormat.JPEG,
        compress: JPEG_QUALITY,
        base64: true,
      });
      return base64;
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
};

function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/[\t\n\f\r ]/g, "");
  const binary = globalThis.atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const useAttachmentImageUri = () =>
  useAuiState((s) => {
    const part = s.attachment.content?.find((c) => c.type === "image");
    return part?.type === "image" ? part.image : undefined;
  });

const useAttachmentTextPreview = () =>
  useAuiState((s) => {
    const part = s.attachment.content?.find((c) => c.type === "text");
    return part?.type === "text" ? part.text : undefined;
  });

// Select primitives only — a fresh object from useAuiState fails React's
// getSnapshot caching check and infinite-loops (see citation.tsx).
const useAttachmentMeta = () => {
  const name = useAuiState((s) => s.attachment.name);
  const contentType = useAuiState((s) => s.attachment.contentType);
  const type = useAuiState((s) => s.attachment.type);
  return { name, contentType, type };
};

function CachedRemoteImage({
  uri,
  className,
  style,
  contentFit = "cover",
  accessibilityLabel,
}: {
  readonly uri: string;
  readonly className?: string;
  readonly style?: ComponentProps<typeof Image>["style"];
  readonly contentFit?: ComponentProps<typeof Image>["contentFit"];
  readonly accessibilityLabel?: string;
}) {
  const displayUri = useDisplayMediaUri(uri);
  return (
    <Image
      cachePolicy="memory"
      source={{ uri: displayUri }}
      className={className}
      style={style}
      contentFit={contentFit}
      accessibilityLabel={accessibilityLabel}
    />
  );
}

function AttachmentPreviewSheet({
  open,
  onClose,
  name,
  contentType,
  imageUri,
  text,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly name: string;
  readonly contentType: string;
  readonly imageUri?: string;
  readonly text?: string;
}) {
  const insets = useSafeAreaInsets();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  return (
    <Modal
      visible={open}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View className="flex-1 justify-end">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          className="absolute inset-0 bg-foreground/50"
          onPress={onClose}
        />
        <View
          style={{
            backgroundColor,
            paddingBottom: Math.max(insets.bottom, 16),
          }}
          className="max-h-[88%] rounded-t-3xl border-t border-border/60"
        >
          <View className="items-center pt-2.5 pb-1">
            <View className="h-1 w-9 rounded-full bg-border" />
          </View>
          <View className="flex-row items-center justify-between px-5 pb-3">
            <View className="min-w-0 flex-1 pr-3">
              <Text variant="label" weight="semibold" numberOfLines={2}>
                {name}
              </Text>
              <Text variant="caption" className="mt-0.5">
                {contentType}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              className="min-h-9 justify-center px-1"
              onPress={onClose}
            >
              <Text variant="body" tone="muted">
                Done
              </Text>
            </Pressable>
          </View>
          <ScrollView
            className="px-5"
            contentContainerClassName="pb-6"
            bounces={false}
          >
            {imageUri ? (
              <CachedRemoteImage
                uri={imageUri}
                className="w-full rounded-2xl bg-muted"
                style={{ aspectRatio: 1, maxHeight: 420 }}
                contentFit="contain"
                accessibilityLabel={name}
              />
            ) : (
              <View className="rounded-2xl bg-muted/40 px-4 py-4">
                <View className="mb-3 flex-row items-center gap-2">
                  <Icon as={FileIcon} className="size-5 text-foreground" />
                  <Text variant="body" weight="medium">
                    Document
                  </Text>
                </View>
                <Text selectable variant="secondary" tone="default">
                  {text?.slice(0, 8_000) || "No preview available."}
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function documentMetaBadge(name: string, contentType?: string) {
  const lowerName = name.toLowerCase();
  const lowerType = (contentType ?? "").toLowerCase();
  if (lowerType === "application/pdf" || lowerName.endsWith(".pdf")) {
    return {
      kind: "PDF",
      icon: FileTextIcon,
      bg: "bg-red-500/15",
      fg: "text-red-600 dark:text-red-400",
    };
  }
  if (
    lowerType.includes("csv") ||
    lowerName.endsWith(".csv") ||
    lowerName.endsWith(".tsv")
  ) {
    return {
      kind: "CSV",
      icon: FileSpreadsheetIcon,
      bg: "bg-emerald-500/15",
      fg: "text-emerald-700 dark:text-emerald-300",
    };
  }
  if (lowerName.endsWith(".md") || lowerType.includes("markdown")) {
    return {
      kind: "Markdown",
      icon: FileTextIcon,
      bg: "bg-muted",
      fg: "text-foreground/75",
    };
  }
  if (lowerName.endsWith(".json") || lowerType.includes("json")) {
    return {
      kind: "JSON",
      icon: FileTextIcon,
      bg: "bg-muted",
      fg: "text-foreground/75",
    };
  }
  return {
    kind: "Document",
    icon: FileIcon,
    bg: "bg-muted",
    fg: "text-foreground/75",
  };
}

const AttachmentName: FC = () => {
  const meta = useAttachmentMeta();
  const badge = documentMetaBadge(meta.name, meta.contentType);
  return (
    <View className="aui-attachment-file bg-card border-border/70 mb-1.5 max-w-[260px] flex-row items-center gap-2.5 rounded-2xl border px-3 py-2">
      <View
        className={`size-8 shrink-0 items-center justify-center rounded-lg ${badge.bg}`}
      >
        <Icon as={badge.icon} className={`size-4 ${badge.fg}`} />
      </View>
      <View className="min-w-0 shrink flex-col gap-0.5">
        <AttachmentPrimitive.Name
          className="aui-attachment-name text-foreground text-[13px] font-medium"
          numberOfLines={1}
        />
        <Text variant="caption" numberOfLines={1}>
          {badge.kind}
        </Text>
      </View>
    </View>
  );
};

/** Badge-only hit expansion — never cover the thumbnail preview target. */
const removeHitSlop = { top: 6, right: 6, bottom: 6, left: 6 };

const ComposerAttachment: FC<{
  conversationId?: string | null;
}> = ({ conversationId = null }) => {
  const uri = useAttachmentImageUri();
  const text = useAttachmentTextPreview();
  const meta = useAttachmentMeta();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [opening, setOpening] = useState(false);
  const chatKey = chatAttachmentKey(conversationId);

  const openPreview = useCallback(() => {
    if (opening) return;
    setOpening(true);
    void (async () => {
      try {
        const pending = getPendingAttachments(chatKey).find(
          (item) =>
            item.name === meta.name &&
            item.contentType === (meta.contentType ?? "application/octet-stream"),
        );
        const opened = await previewComposerAttachment({
          name: meta.name,
          contentType: meta.contentType,
          previewUri: pending?.previewUri,
          imageUri: uri,
        });
        if (!opened) setPreviewOpen(true);
      } finally {
        setOpening(false);
      }
    })();
  }, [chatKey, meta.contentType, meta.name, opening, uri]);

  return (
    <AttachmentPrimitive.Root className="aui-composer-attachment-root relative">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Preview ${meta.name}`}
        disabled={opening}
        onPress={openPreview}
      >
        {uri ? (
          <CachedRemoteImage
            uri={uri}
            className="aui-composer-attachment-image bg-muted size-14 rounded-xl"
            contentFit="cover"
          />
        ) : (
          <AttachmentName />
        )}
      </Pressable>
      <AttachmentPrimitive.Remove
        className="aui-composer-attachment-remove bg-foreground absolute -top-1.5 -right-1.5 z-10 size-5 items-center justify-center rounded-full"
        hitSlop={removeHitSlop}
        accessibilityLabel="Remove attachment"
      >
        <Icon as={XIcon} className="text-background size-3" />
      </AttachmentPrimitive.Remove>
      <AttachmentPreviewSheet
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        name={meta.name}
        contentType={meta.contentType ?? "application/octet-stream"}
        imageUri={uri}
        text={text}
      />
    </AttachmentPrimitive.Root>
  );
};

export type ComposerAttachmentOwnerRef = {
  current: string | null;
  /** This composer has held attachments for `current` since the last switch. */
  seen: boolean;
};

function PendingAttachmentsSync({
  chatKey,
  ownerRef,
}: {
  readonly chatKey: string;
  readonly ownerRef: ComposerAttachmentOwnerRef;
}) {
  const attachments = useAuiState((s) => s.composer.attachments);
  const lastChatKey = useRef(chatKey);
  useEffect(() => {
    if (lastChatKey.current !== chatKey) {
      lastChatKey.current = chatKey;
      ownerRef.seen = false;
    }
    // The runtime composer is shared across chats. Ignore attachments that
    // belong to another thread until this chat's drafts are restored.
    if (ownerRef.current !== chatKey) return;
    const previous = getPendingAttachments(chatKey);
    const drafts: PendingAttachmentDraft[] = mergePreviewUris(
      previous,
      attachments.map((attachment) => ({
        name: attachment.name,
        contentType: attachment.contentType ?? "application/octet-stream",
        type: attachment.type === "image" ? "image" : "document",
        content: [
          ...(attachment.content ?? []),
        ] as PendingAttachmentDraft["content"],
      })),
    );
    if (drafts.length > 0) {
      ownerRef.seen = true;
      setPendingAttachments(chatKey, drafts);
      return;
    }
    // Empty after the composer previously held attachments = user removed them.
    // Empty on first paint = remount; keep the durable store for restore.
    if (ownerRef.seen) {
      ownerRef.seen = false;
      clearPendingAttachments(chatKey);
    }
  }, [attachments, chatKey, ownerRef]);
  return null;
}

export const ComposerAttachments: FC<{
  conversationId?: string | null;
  ownerRef: ComposerAttachmentOwnerRef;
}> = ({ conversationId = null, ownerRef }) => {
  const chatKey = chatAttachmentKey(conversationId);
  return (
    <>
      <PendingAttachmentsSync chatKey={chatKey} ownerRef={ownerRef} />
      <AuiIf condition={(s) => s.composer.attachments.length > 0}>
        <View className="aui-composer-attachments flex-row flex-wrap gap-2 px-1 pt-1">
          <ComposerPrimitive.Attachments>
            {() => <ComposerAttachment conversationId={conversationId} />}
          </ComposerPrimitive.Attachments>
        </View>
      </AuiIf>
    </>
  );
};

export const ComposerAddAttachment: FC<{
  preparing: boolean;
  onPreparingChange: (preparing: boolean) => void;
  conversationId?: string | null;
  /** Changes when the composer should drop the previous chat's drafts. */
  resetKey?: string;
  ownerRef: ComposerAttachmentOwnerRef;
}> = ({
  preparing,
  onPreparingChange,
  conversationId = null,
  resetKey,
  ownerRef,
}) => {
  const aui = useAui();
  const canAttach = useAuiState((s) => s.composer.isEditing);
  const attachmentCount = useAuiState((s) => s.composer.attachments.length);
  const imageCount = useAuiState(
    (s) => s.composer.attachments.filter((a) => a.type === "image").length,
  );
  const chatKey = chatAttachmentKey(conversationId);
  const restoreGeneration = useRef(0);
  const restorePromise = useRef<Promise<void> | null>(null);
  const resetToken = useRef(0);
  const resettingRef = useRef(false);
  const lastResetKey = useRef(resetKey);

  const restorePending = useCallback((): Promise<void> => {
    if (restorePromise.current) return restorePromise.current;
    const pending = getPendingAttachments(chatKey);
    if (pending.length === 0) return Promise.resolve();
    const generation = restoreGeneration.current;
    ownerRef.current = chatKey;
    const task = (async () => {
      try {
        for (const draft of pending) {
          if (generation !== restoreGeneration.current) return;
          await aui.composer.addAttachment({
            name: draft.name,
            contentType: draft.contentType,
            type: draft.type,
            content: draft.content,
          });
        }
      } catch {
        // Keep the durable store; the next mount can retry.
      } finally {
        restorePromise.current = null;
      }
    })();
    restorePromise.current = task;
    return task;
  }, [aui, chatKey, ownerRef]);

  // The external-store composer survives a thread switch, so clear drafts that
  // belong to the previous chat and restore this chat's pending attachments.
  useEffect(() => {
    if (lastResetKey.current === resetKey) return;
    lastResetKey.current = resetKey;
    const token = ++resetToken.current;
    restoreGeneration.current += 1;
    resettingRef.current = true;
    void (async () => {
      try {
        // Let a restore for the previous chat observe the generation bump and
        // stop before clearing, so it cannot leak drafts into this chat.
        await restorePromise.current;
        if (token !== resetToken.current) return;
        // Empty is expected for the destination chat while its drafts restore;
        // do not let the sync treat it as a user removal.
        ownerRef.current = null;
        ownerRef.seen = false;
        await aui.composer.clearAttachments();
        if (token !== resetToken.current) return;
        await restorePending();
      } finally {
        if (token === resetToken.current) resettingRef.current = false;
      }
    })();
  }, [aui, resetKey, restorePending, ownerRef]);

  // Rehydrate after remounts that cleared composer state but left the store.
  // The reset path above owns restoration while a chat switch is in flight.
  useEffect(() => {
    if (attachmentCount > 0 || resettingRef.current) return;
    void restorePending();
  }, [attachmentCount, restorePending]);

  // A remounted composer can already hold this chat's attachments (the runtime
  // outlives the React tree). Claim them so removals keep the durable store in
  // sync; the reset path owns ownership while a switch is in flight.
  useEffect(() => {
    if (resettingRef.current || attachmentCount === 0) return;
    if (ownerRef.current === null) {
      ownerRef.current = chatKey;
      ownerRef.seen = true;
    }
  }, [attachmentCount, chatKey, ownerRef]);

  const remember = (draft: PendingAttachmentDraft) => {
    ownerRef.current = chatKey;
    appendPendingAttachment(chatKey, draft);
  };

  const addImageAsset = async (
    asset: ImagePicker.ImagePickerAsset,
    previewUri?: string,
  ) => {
    const base64 = await encodeJpeg(asset);
    if (!base64 || Math.ceil((base64.length * 3) / 4) > MAX_IMAGE_BYTES) {
      throw new Error("Photo is too large after resizing (1 MB limit).");
    }
    const name = `${(asset.fileName ?? "photo").replace(/\.[^.]+$/, "")}.jpg`;
    const bytes = base64ToBytes(base64);
    let imageUri: string;
    try {
      imageUri = await uploadImageAttachment({
        bytes,
        name,
        mediaType: "image/jpeg",
      });
      // Store once while the original bytes are still available.
      await seedMediaCache({ url: imageUri, bytes });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      // Blob misconfig / private-store issues: still attach as a data URL so
      // vision works; keep size under the resize cap above.
      if (
        /Blob|public URL|No Blob|private store|signed URL|Photo upload/i.test(
          message,
        )
      ) {
        imageUri = `data:image/jpeg;base64,${base64}`;
      } else {
        throw cause;
      }
    }
    const draft: PendingAttachmentDraft = {
      name,
      contentType: "image/jpeg",
      type: "image",
      content: [{ type: "image", image: imageUri }],
      previewUri: previewUri ?? asset.uri,
    };
    remember(draft);
    await aui.composer.addAttachment({
      name: draft.name,
      contentType: draft.contentType,
      type: draft.type,
      content: draft.content,
    });
  };

  const takePhoto = async () => {
    if (imageCount >= MAX_IMAGES)
      throw new Error(`You can attach up to ${MAX_IMAGES} photos.`);
    if (Platform.OS !== "web") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        throw new Error("Allow camera access to take a photo.");
      }
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (!asset) return;
    await addImageAsset(asset);
  };

  const pickImages = async () => {
    if (imageCount >= MAX_IMAGES)
      throw new Error(`You can attach up to ${MAX_IMAGES} photos.`);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: MAX_IMAGES - imageCount,
    });
    if (result.canceled) return;
    for (const asset of result.assets) {
      await addImageAsset(asset);
    }
  };

  const pickFile = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: [
        "application/pdf",
        "text/*",
        "text/csv",
        "text/plain",
        "text/markdown",
        "application/json",
        "application/csv",
        "public.comma-separated-values-text",
      ],
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (!asset) return;
    if (!isSupportedAttachment(asset.name, asset.mimeType ?? undefined)) {
      throw new Error("Choose a PDF, CSV, text, Markdown, or JSON file.");
    }

    if (/\.pdf$/i.test(asset.name) || asset.mimeType === "application/pdf") {
      const summary = await uploadPdfAttachment({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType ?? "application/pdf",
        size: asset.size,
      });
      const draft: PendingAttachmentDraft = {
        name: asset.name,
        contentType: "application/pdf",
        type: "document",
        content: [{ type: "text", text: summary }],
        previewUri: asset.uri,
      };
      remember(draft);
      await aui.composer.addAttachment({
        name: draft.name,
        contentType: draft.contentType,
        type: draft.type,
        content: draft.content,
      });
      return;
    }

    const uploaded = await uploadFileAttachment({
      uri: asset.uri,
      name: asset.name,
      mimeType: asset.mimeType ?? undefined,
      size: asset.size,
    });
    const draft: PendingAttachmentDraft = {
      name: asset.name,
      contentType: uploaded.mediaType,
      type: "document",
      content: [{ type: "text", text: uploaded.summary }],
      previewUri: asset.uri,
    };
    remember(draft);
    await aui.composer.addAttachment({
      name: draft.name,
      contentType: draft.contentType,
      type: draft.type,
      content: draft.content,
    });
  };

  const runPicker = (picker: () => Promise<void>) => {
    if (preparing || !canAttach) return;
    onPreparingChange(true);
    void picker()
      .catch((cause) => {
        Alert.alert(
          "Could not attach file",
          cause instanceof Error ? cause.message : "Try again.",
        );
      })
      .finally(() => onPreparingChange(false));
  };

  return (
    <AttachmentMenu
      disabled={preparing || !canAttach}
      onTakePhoto={() => runPicker(takePhoto)}
      onChoosePhoto={() => runPicker(pickImages)}
      onChooseFile={() => runPicker(pickFile)}
    />
  );
};

/** Clear durable pending attachments after a successful send or new chat. */
export function discardPendingAttachments(conversationId: string | null) {
  clearPendingAttachments(chatAttachmentKey(conversationId));
}

function viewerImageId(name: string, uri: string): string {
  return `${name}:${uri}`;
}

const UserMessageAttachment: FC<{
  readonly onOpenImage: (
    id: string,
    node: ElementRef<typeof View> | null,
  ) => void;
}> = ({ onOpenImage }) => {
  const uri = useAttachmentImageUri();
  const text = useAttachmentTextPreview();
  const meta = useAttachmentMeta();
  const [previewOpen, setPreviewOpen] = useState(false);
  const tileRef = useRef<ElementRef<typeof View> | null>(null);

  return (
    <>
      <View ref={tileRef}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`View ${meta.name}`}
          onPress={() => {
            if (uri) {
              onOpenImage(viewerImageId(meta.name, uri), tileRef.current);
              return;
            }
            setPreviewOpen(true);
          }}
        >
          {uri ? (
            <CachedRemoteImage
              uri={uri}
              className="aui-user-message-attachment-image bg-muted size-[200px] rounded-2xl"
              contentFit="cover"
            />
          ) : (
            <AttachmentName />
          )}
        </Pressable>
      </View>
      {!uri ? (
        <AttachmentPreviewSheet
          open={previewOpen}
          onClose={() => setPreviewOpen(false)}
          name={meta.name}
          contentType={meta.contentType ?? "application/octet-stream"}
          text={text}
        />
      ) : null}
    </>
  );
};

export const UserMessageAttachments: FC = () => {
  const attachments = useAuiState(
    (s) => s.message.submission?.attachments ?? s.message.attachments,
  );
  const viewerImages = useMemo((): ImageViewerItem[] => {
    const items: ImageViewerItem[] = [];
    for (const attachment of attachments ?? []) {
      const part = attachment.content?.find((c) => c.type === "image");
      const uri = part?.type === "image" ? part.image : undefined;
      if (!uri) continue;
      items.push({
        id: viewerImageId(attachment.name, uri),
        uri,
        title: attachment.name,
      });
    }
    return items;
  }, [attachments]);

  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [viewerOrigin, setViewerOrigin] = useState<ViewerOrigin | null>(null);

  const openImage = useCallback(
    (id: string, node: ElementRef<typeof View> | null) => {
      const index = viewerImages.findIndex((item) => item.id === id);
      if (index < 0) return;
      void (async () => {
        const origin = await measureViewerOrigin(
          node && typeof node.measureInWindow === "function" ? node : null,
        );
        setViewerOrigin(origin);
        setViewerIndex(index);
      })();
    },
    [viewerImages],
  );

  const closeViewer = useCallback(() => {
    setViewerIndex(null);
    setViewerOrigin(null);
  }, []);

  const shareImage = useCallback(async (item: ImageViewerItem) => {
    await shareRemoteMedia({ url: item.uri, filename: item.title });
  }, []);

  return (
    <AuiIf
      condition={(s) =>
        ((s.message.submission?.attachments ?? s.message.attachments)?.length ??
          0) > 0
      }
    >
      <View className="aui-user-message-attachments flex-row flex-wrap justify-end gap-1.5">
        <MessagePrimitive.Attachments>
          {() => <UserMessageAttachment onOpenImage={openImage} />}
        </MessagePrimitive.Attachments>
      </View>
      {viewerIndex != null ? (
        <ImageViewer
          images={viewerImages}
          index={viewerIndex}
          origin={viewerOrigin}
          onClose={closeViewer}
          onIndexChange={setViewerIndex}
          onShare={shareImage}
        />
      ) : null}
    </AuiIf>
  );
};
