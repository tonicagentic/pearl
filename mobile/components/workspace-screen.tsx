import { useEffect, useState, type ComponentType } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import {
  ComputerIcon,
  FileTextIcon,
  GlobeIcon,
  ShareIcon,
  XIcon,
} from "@/components/ui/icons";
import { Image } from "@/components/ui/image";
import { Icon } from "@/components/ui/icon";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";
import { cn } from "@/lib/utils";
import { isContentUrl } from "../../lib/design/file-preview";
import { previewKindForPath } from "../../lib/design/preview-kind";
import {
  shareWorkspaceFile,
  shareWorkspacePage,
} from "@/src/share-workspace-file";
import { useWorkspace } from "@/src/workspace-context";
import { usePaidActionGate } from "@/src/chat/use-paid-action-gate";
import { paidActionMessage } from "@/src/chat/paid-action";
import { AGENT_URL, getAuthCookie } from "@/src/eve-transport";

type WebViewComponent = ComponentType<{
  readonly source: { readonly uri: string } | { readonly html: string };
  readonly style?: object;
  readonly allowsBackForwardNavigationGestures?: boolean;
  readonly sharedCookiesEnabled?: boolean;
  readonly incognito?: boolean;
  readonly startInLoadingState?: boolean;
  readonly originWhitelist?: readonly string[];
  readonly javaScriptEnabled?: boolean;
  readonly scalesPageToFit?: boolean;
  readonly mediaPlaybackRequiresUserAction?: boolean;
}>;

function loadWebView(): WebViewComponent | null {
  try {
    return require("react-native-webview").WebView as WebViewComponent;
  } catch {
    return null;
  }
}

function basename(path: string): string {
  return path.split("/").pop() || path;
}

const PREVIEW_CSP_META =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;"/>`;

function isSafeWorkspaceWebViewUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" ||
      (__DEV__ && parsed.protocol === "http:")
    );
  } catch {
    return false;
  }
}

function injectPreviewCsp(html: string): string {
  if (/<head[\s>]/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, `<head$1>${PREVIEW_CSP_META}`);
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>${PREVIEW_CSP_META}</head><body>${html}</body></html>`;
}

function HtmlFilePreview({
  content,
  WebView,
}: {
  readonly content: string;
  readonly WebView: WebViewComponent | null;
}) {
  if (!WebView) {
    return (
      <ScrollView className="flex-1 px-4 py-3">
        <Text selectable className="text-foreground text-sm leading-6">
          {content}
        </Text>
      </ScrollView>
    );
  }
  return (
    <WebView
      source={{ html: injectPreviewCsp(content) }}
      style={{ flex: 1, backgroundColor: "#fff" }}
      originWhitelist={["about:blank"]}
      javaScriptEnabled={false}
      sharedCookiesEnabled={false}
      incognito
      scalesPageToFit
    />
  );
}

/** Render workspace SVG as an image tree (WebView, JS off) instead of raw XML. */
function SvgFilePreview({
  path,
  content,
  WebView,
}: {
  readonly path: string;
  readonly content: string;
  readonly WebView: WebViewComponent | null;
}) {
  if (!WebView) {
    return (
      <ScrollView className="flex-1 px-4 py-3">
        <Text className="text-muted-foreground mb-2 text-xs">{path}</Text>
        <Text selectable className="text-foreground text-sm leading-6">
          {content}
        </Text>
      </ScrollView>
    );
  }
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/>${PREVIEW_CSP_META}<meta name="viewport" content="width=device-width, initial-scale=1"/><style>html,body{margin:0;padding:24px;background:#fff;min-height:100%;display:flex;align-items:center;justify-content:center;}svg{max-width:100%;height:auto;}</style></head><body>${content}</body></html>`;
  return (
    <WebView
      source={{ html }}
      style={{ flex: 1, backgroundColor: "#fff" }}
      originWhitelist={["about:blank"]}
      javaScriptEnabled={false}
      sharedCookiesEnabled={false}
      incognito
      scalesPageToFit
    />
  );
}

function FileBody({
  path,
  content,
  WebView,
}: {
  readonly path: string;
  readonly content: string;
  readonly WebView: WebViewComponent | null;
}) {
  const kind = previewKindForPath(path);
  const trimmed = content.trim();

  switch (kind) {
    case "markdown":
      return (
        <ScrollView className="flex-1 px-4 py-3">
          <MarkdownText
            type="text"
            text={content}
            status={{ type: "complete" }}
          />
        </ScrollView>
      );
    case "html":
      return <HtmlFilePreview content={content} WebView={WebView} />;
    case "svg":
      return (
        <SvgFilePreview path={path} content={content} WebView={WebView} />
      );
    case "image":
      if (isContentUrl(trimmed)) {
        return (
          <View className="flex-1 items-center justify-center bg-black/5 p-4">
            <Image
              source={{ uri: trimmed }}
              accessibilityLabel={basename(path)}
              className="h-full w-full"
              contentFit="contain"
            />
          </View>
        );
      }
      break;
    case "pdf":
      if ((isContentUrl(trimmed) || /^file:/i.test(trimmed)) && WebView) {
        return (
          <WebView
            source={{ uri: trimmed }}
            style={{ flex: 1 }}
            startInLoadingState
          />
        );
      }
      break;
    case "audio":
      if (isContentUrl(trimmed) || /^file:/i.test(trimmed)) {
        return (
          <View className="flex-1 items-center justify-center p-6">
            <Text className="text-foreground text-sm">{basename(path)}</Text>
            <Text className="text-muted-foreground mt-2 text-xs">
              Play this file from its card in the chat.
            </Text>
          </View>
        );
      }
      break;
    default:
      break;
  }

  return (
    <ScrollView className="flex-1 px-4 py-3">
      <Text className="text-muted-foreground mb-2 text-xs">{path}</Text>
      <Text selectable className="text-foreground text-sm leading-6">
        {content}
      </Text>
    </ScrollView>
  );
}

/**
 * In-place workspace pane: file/page tabs + preview body.
 * Used as Computer detail drill-in (not a full-screen overlay).
 */
export function WorkspacePanel({
  topInset = 0,
}: {
  /** Extra top padding under floating iOS chrome. */
  readonly topInset?: number;
}) {
  const {
    tabs,
    activeTabId,
    viewUrl,
    desktopViewUrl,
    controlMode,
    chatId,
    selectWorkspaceTab,
    closeWorkspaceTab,
    setControlMode,
    ensureViewUrl,
    ensureDesktopViewUrl,
  } = useWorkspace();
  const { height } = useWindowDimensions();
  const gate = usePaidActionGate();
  const [WebView] = useState<WebViewComponent | null>(loadWebView);
  const [sharing, setSharing] = useState(false);
  const [savingSiteSession, setSavingSiteSession] = useState(false);
  const [siteSessionFeedback, setSiteSessionFeedback] = useState<string | null>(
    null,
  );

  const active = tabs.find((tab) => tab.id === activeTabId) ?? null;

  const saveSiteSession = async () => {
    if (!chatId || active?.kind !== "page" || savingSiteSession) return;
    let domain = "";
    try {
      domain = new URL(active.url).hostname;
    } catch {
      setSiteSessionFeedback("Open a real site before saving a login.");
      return;
    }
    setSavingSiteSession(true);
    setSiteSessionFeedback(null);
    try {
      const cookie = getAuthCookie();
      const res = await fetch(
        `${AGENT_URL}/api/browser/site-sessions/capture`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({ chatId, domain }),
        },
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error ?? "Could not save login.");
      }
      const data = (await res.json().catch(() => null)) as {
        domain?: string;
      } | null;
      setSiteSessionFeedback(`Saved ${data?.domain ?? domain}`);
    } catch (cause) {
      setSiteSessionFeedback(
        cause instanceof Error ? cause.message : "Could not save login.",
      );
    } finally {
      setSavingSiteSession(false);
    }
  };

  useEffect(() => {
    if (active?.kind === "page") {
      void ensureViewUrl();
    }
    if (active?.kind === "desktop") {
      void ensureDesktopViewUrl();
    }
  }, [active?.kind, ensureViewUrl, ensureDesktopViewUrl]);

  const onSelect = (tabId: string) => {
    selectWorkspaceTab(tabId);
    const tab = tabs.find((t) => t.id === tabId);
    if (gate.getBlock()) return;
    if (tab?.kind === "desktop") void ensureDesktopViewUrl();
    if (tab?.kind === "page" && chatId) {
      void ensureViewUrl();
      void fetch(
        `${AGENT_URL}/api/chats/${encodeURIComponent(chatId)}/browser`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(getAuthCookie()
              ? { authorization: `Bearer ${getAuthCookie()}` }
              : {}),
          },
          body: JSON.stringify({ op: "select", tabId: tab.pageId }),
        },
      ).then((res) => {
        if (res.status === 402) void gate.refresh("denied");
      }).catch(() => {});
    }
  };

  const setMode = (mode: "agent" | "user") => {
    if (gate.getBlock()) return;
    setControlMode(mode);
    if (!chatId) return;
    void fetch(
      `${AGENT_URL}/api/chats/${encodeURIComponent(chatId)}/browser`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(getAuthCookie()
            ? { authorization: `Bearer ${getAuthCookie()}` }
            : {}),
        },
        body: JSON.stringify({ op: "control", mode }),
      },
    ).then((res) => {
      if (res.status === 402) void gate.refresh("denied");
    }).catch(() => {});
  };

  const onShare = () => {
    if (!active || sharing) return;
    setSharing(true);
    const done = () => setSharing(false);
    if (active.kind === "file") {
      void shareWorkspaceFile({
        path: active.path,
        content: active.content,
      }).finally(done);
      return;
    }
    if (active.kind === "desktop" || active.kind === "library") {
      done();
      return;
    }
    void shareWorkspacePage({
      url: active.url,
      title: active.title,
    }).finally(done);
  };

  const canShare =
    active?.kind === "file"
      ? Boolean(active.content !== undefined)
      : active?.kind === "page"
        ? Boolean(active.url)
        : false;

  return (
    <View className="bg-background flex-1" style={{ paddingTop: topInset }}>
      <View className={cn("border-border/60 flex-row items-center gap-1 border-b px-2 py-1", tabs.length === 0 && "hidden")}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="flex-1"
          contentContainerStyle={{ alignItems: "center", gap: 4 }}
        >
          {tabs.map((tab) => {
            const activeTab = tab.id === activeTabId;
            const label =
              tab.kind === "file"
                ? basename(tab.path)
                : tab.kind === "desktop"
                  ? tab.title || "Desktop"
                  : tab.kind === "library"
                    ? tab.title || "Library"
                    : tab.title || tab.url || "Page";
            return (
              <View
                key={tab.id}
                className={cn(
                  "max-w-[11rem] flex-row items-center rounded-xl pl-2",
                  activeTab ? "bg-foreground/10" : "bg-transparent",
                )}
              >
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: activeTab }}
                  accessibilityLabel={label}
                  className="min-h-11 min-w-11 shrink flex-row items-center gap-1.5 active:opacity-70"
                  onPress={() => onSelect(tab.id)}
                >
                  <Icon
                    as={
                      tab.kind === "page"
                        ? GlobeIcon
                        : tab.kind === "desktop"
                          ? ComputerIcon
                          : FileTextIcon
                    }
                    className="text-muted-foreground size-3.5"
                  />
                  <Text
                    numberOfLines={1}
                    className="text-foreground min-w-0 shrink text-sm font-medium"
                  >
                    {label}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Close ${label}`}
                  className="size-11 items-center justify-center active:opacity-70"
                  onPress={() => closeWorkspaceTab(tab.id)}
                >
                  <Icon as={XIcon} className="text-muted-foreground size-3.5" />
                </Pressable>
              </View>
            );
          })}
        </ScrollView>
        {canShare ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share"
            accessibilityState={{ disabled: sharing }}
            disabled={sharing}
            className="size-11 items-center justify-center disabled:opacity-40"
            onPress={onShare}
          >
            {sharing ? (
              <ActivityIndicator size="small" />
            ) : (
              <Icon as={ShareIcon} className="text-foreground size-5" />
            )}
          </Pressable>
        ) : null}
        {active?.kind === "page" && !gate.block ? (
          <Pressable
            accessibilityRole="button"
            className="min-h-11 justify-center px-2"
            onPress={() =>
              setMode(controlMode === "user" ? "agent" : "user")
            }
          >
            <Text className="text-foreground text-xs">
              {controlMode === "user" ? "Hand back" : "Take over"}
            </Text>
          </Pressable>
        ) : null}
        {active?.kind === "page" && !gate.block && controlMode === "user" && chatId ? (
          <Pressable
            accessibilityRole="button"
            className="min-h-11 justify-center px-2"
            disabled={savingSiteSession}
            onPress={() => void saveSiteSession()}
          >
            <Text className="text-foreground text-xs">
              {savingSiteSession ? "Saving…" : "Save login"}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {siteSessionFeedback ? (
        <Text
          className={
            siteSessionFeedback.startsWith("Saved")
              ? "text-muted-foreground px-3 pb-1 text-xs"
              : "text-destructive px-3 pb-1 text-xs"
          }
        >
          {siteSessionFeedback}
        </Text>
      ) : null}

      <View style={{ flex: 1, minHeight: height * 0.5 }}>
        {tabs.length === 0 ? (
          <View className="flex-1 items-center justify-center px-8">
            <Icon as={FileTextIcon} className="text-muted-foreground mb-3 size-8" />
            <Text className="text-foreground mb-1 text-center text-base font-medium">
              No open tabs
            </Text>
            <Text className="text-muted-foreground text-center text-sm leading-5">
              Files and pages Pearl opens will appear here.
            </Text>
          </View>
        ) : gate.block && (active?.kind === "page" || active?.kind === "desktop") ? (
          <View className="flex-1 items-center justify-center px-6">
            <Text className="text-muted-foreground text-sm">
              {gate.block === "offline" ? "Reconnect to view this session." : paidActionMessage[gate.block]}
            </Text>
          </View>
        ) : active?.kind === "page" ? (
          viewUrl && isSafeWorkspaceWebViewUrl(viewUrl) && WebView ? (
            <WebView
              source={{ uri: viewUrl }}
              style={{ flex: 1 }}
              startInLoadingState
              allowsBackForwardNavigationGestures
              sharedCookiesEnabled={false}
              incognito
            />
          ) : (
            <View className="flex-1 items-center justify-center px-6">
              <Text className="text-muted-foreground text-sm">
                {!WebView || viewUrl ? "Browser preview unavailable." : "Starting browser…"}
              </Text>
            </View>
          )
        ) : active?.kind === "desktop" ? (
          desktopViewUrl && isSafeWorkspaceWebViewUrl(desktopViewUrl) && WebView ? (
            <WebView
              source={{ uri: desktopViewUrl }}
              style={{ flex: 1 }}
              startInLoadingState
              allowsBackForwardNavigationGestures
              sharedCookiesEnabled={false}
              incognito
              mediaPlaybackRequiresUserAction={false}
            />
          ) : (
            <View className="flex-1 items-center justify-center px-6">
              <Text className="text-muted-foreground text-sm">
                {!WebView || desktopViewUrl ? "Desktop preview unavailable." : "Starting desktop…"}
              </Text>
            </View>
          )
        ) : active?.kind === "file" ? (
          <FileBody
            path={active.path}
            content={active.content}
            WebView={WebView}
          />
        ) : active?.kind === "library" ? (
          <View className="flex-1 items-center justify-center px-6">
            <Text className="text-muted-foreground text-center text-sm">Open this item in Library to preview it.</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
