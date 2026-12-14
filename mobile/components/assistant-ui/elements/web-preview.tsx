import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  View,
} from "react-native";
import type { WebViewProps } from "react-native-webview";
import { ExternalLinkIcon, RefreshCwIcon } from "@/components/ui/icons";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { answerHttpsUrl } from "@/src/answer-https";
import { openWebUrlExternally } from "@/src/open-web-url";

type WebViewComponent = ComponentType<WebViewProps>;

function loadWebView(): WebViewComponent | null {
  if (Platform.OS === "web") return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("react-native-webview").WebView as WebViewComponent;
  } catch {
    return null;
  }
}

export function WebPreview({
  origin,
  loading,
  onReload,
  onOpenExternal,
  children,
  className,
  compact = false,
}: {
  readonly origin: string;
  readonly loading: boolean;
  readonly onReload?: () => void;
  readonly onOpenExternal?: () => void;
  readonly children: ReactNode;
  readonly className?: string;
  readonly compact?: boolean;
}) {
  return (
    <View className={cn("w-full", className)}>
      <View className="flex-row items-center">
        <Text variant="secondary" weight="medium" tone="default" numberOfLines={1} className="min-w-0 flex-1">
          {origin}
        </Text>
        {onReload && !loading ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reload preview"
            onPress={onReload}
            className="size-11 items-center justify-center active:opacity-60"
          >
            <Icon as={RefreshCwIcon} className="size-4 text-muted-foreground" />
          </Pressable>
        ) : null}
        {onOpenExternal ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Open preview"
            onPress={onOpenExternal}
            className="size-11 items-center justify-center active:opacity-60"
          >
            <Icon as={ExternalLinkIcon} className="size-4 text-muted-foreground" />
          </Pressable>
        ) : null}
      </View>
      <View className={cn("relative w-full overflow-hidden rounded-lg", loading && (compact ? "min-h-40" : "min-h-56"))}>
        {children}
        {loading ? (
          <View className="absolute inset-0 items-center justify-center bg-muted">
            <ActivityIndicator />
            <Text variant="caption" className="mt-2">
              Loading preview
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function PreviewWebFrame({
  url,
  onLoadEnd,
  onRetry,
  compact = false,
}: {
  readonly url: string;
  readonly onLoadEnd?: (success: boolean) => void;
  readonly onRetry?: () => void;
  readonly compact?: boolean;
}) {
  const height = compact ? 160 : 224;
  const [WebView] = useState(loadWebView);
  const [failure, setFailure] = useState<string>();
  const uri = answerHttpsUrl(url);
  useEffect(() => {
    if (!WebView || !uri) onLoadEnd?.(false);
  }, [WebView, uri, onLoadEnd]);

  if (!uri) return <Text variant="caption">Preview needs an HTTPS URL.</Text>;
  if (!WebView) return <Text variant="caption">Inline preview unavailable. Open it externally.</Text>;
  if (failure) {
    return (
      <PreviewFailure
        message={failure}
        onRetry={() => {
          setFailure(undefined);
          onRetry?.();
        }}
      />
    );
  }
  const fail = (message: string) => {
    setFailure(message);
    onLoadEnd?.(false);
  };
  return (
    <WebView
      source={{ uri }}
      containerStyle={{ height, flex: 0 }}
      style={{ width: "100%" }}
      // WebView hands unlisted schemes to the OS. Route all navigation through our HTTPS check.
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(request) => {
        if (answerHttpsUrl(request.url)) return true;
        if (request.isTopFrame) fail("Preview requires HTTPS.");
        return false;
      }}
      setSupportMultipleWindows={false}
      onLoad={() => onLoadEnd?.(true)}
      onError={({ nativeEvent }) => fail(nativeEvent.description || "Couldn’t load preview.")}
      onHttpError={({ nativeEvent }) => fail(`Preview returned HTTP ${nativeEvent.statusCode}.`)}
      onContentProcessDidTerminate={() => fail("Preview stopped responding.")}
    />
  );
}

function PreviewFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View className="items-center gap-1 px-3 py-3">
      <Text variant="secondary" accessibilityRole="alert" className="text-center">{message}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Retry preview"
        onPress={onRetry}
        className="min-h-11 justify-center px-3 active:opacity-60"
      >
        <Text variant="secondary" weight="medium" tone="default">Retry</Text>
      </Pressable>
    </View>
  );
}

export function LiveWebPreview({ url, compact = false }: { url: string; compact?: boolean }) {
  const uri = answerHttpsUrl(url);
  if (!uri) return <Text variant="caption">Preview needs an HTTPS URL.</Text>;
  return <LiveFrame key={uri} url={uri} compact={compact} />;
}

function LiveFrame({ url, compact }: { url: string; compact: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const retry = () => {
    setState("loading");
    setAttempt((current) => current + 1);
  };
  return (
    <WebPreview
      origin={new URL(url).host}
      compact={compact}
      loading={state === "loading"}
      onOpenExternal={() => openPreviewExternal(url)}
      onReload={state === "ready" ? retry : undefined}
    >
      <PreviewWebFrame
        key={attempt}
        url={url}
        compact={compact}
        onLoadEnd={(success) => setState(success ? "ready" : "failed")}
        onRetry={retry}
      />
    </WebPreview>
  );
}

export function openPreviewExternal(url: string) {
  const uri = answerHttpsUrl(url);
  if (uri) openWebUrlExternally(uri);
}
