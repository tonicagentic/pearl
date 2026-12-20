import {
  STREAM_EASE,
  STREAM_FADE_MS,
  useHydrated,
  useMotion,
} from "@/components/assistant-ui/elements/surfaces";
import {
  CitationChip,
  isCitationLabel,
  linkChildrenToText,
} from "@/components/assistant-ui/elements/citation";
import { FilePreviewCard } from "@/components/assistant-ui/elements/file-preview-card";
import { DriveFileCard } from "@/components/assistant-ui/elements/drive-file-card";
import { parseDriveFileIdFromUrl } from "../../../../lib/drive/file-ref";
import { MermaidPreview } from "@/components/assistant-ui/elements/mermaid-preview";
import {
  WorkspaceSvgPreview,
  isWorkspaceSvgPath,
} from "@/components/assistant-ui/elements/workspace-svg-preview";
import { Image } from "@/components/ui/image";
import { openWebUrl } from "@/src/open-web-url";
import { traceStream } from "@/src/stream-trace";
import {
  splitClosedAndOpen,
  stabilizeStreamingMarkdown,
} from "../../../../lib/markdown-tail";
import { useStreamingTip } from "../../../../lib/streaming-text-reveal";
import type { TextMessagePartProps } from "@assistant-ui/react-native";
import {
  Component,
  type FC,
  Fragment,
  isValidElement,
  memo,
  type ReactElement,
  type ReactNode,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Dimensions,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  TextInput,
  type TextInputSelectionChangeEvent,
  type TextStyle,
  View,
  type ViewStyle,
} from "react-native";
import { useQuoteSelection } from "@/components/assistant-ui/elements/quote-selection";
import { useActiveChat } from "@/src/chat-context";
import { plainTextFromReactNode } from "@/src/plain-text-from-node";
import { queryKeys } from "@/src/query-client";
import { listQuotes } from "@/src/quotes-client";
import {
  QuoteHighlightText,
  wrapTextRanges,
} from "@/src/wrap-text-ranges";
import { findQuoteSpan } from "../../../../lib/library/quote-text";
import { useAuiState } from "@assistant-ui/react-native";
import { useQuery } from "@tanstack/react-query";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import {
  type MarkedStyles,
  MarkedTokenizer,
  Renderer,
  useMarkdown,
  type useMarkdownHookOptions,
} from "react-native-marked";
import { useCSSVariable, useUniwind } from "uniwind";

import { TEXT_METRICS, textVariants } from "@/components/ui/text";

/** Soft warm wash — mirrors web `--quote-highlight`. */
const QUOTE_HIGHLIGHT_LIGHT = "rgba(234, 198, 80, 0.45)";
const QUOTE_HIGHLIGHT_DARK = "rgba(160, 120, 40, 0.45)";

const MONOSPACE = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "monospace",
});

const BODY_SIZE = TEXT_METRICS.label.fontSize;
const BODY_LINE = TEXT_METRICS.label.lineHeight;
const MUTED_SIZE = TEXT_METRICS.body.fontSize;
const MUTED_LINE = TEXT_METRICS.body.lineHeight;

/** Match user/spoken selection highlight. */
const SELECTION_COLOR = "rgba(127, 127, 127, 0.35)";

/** Match web `ms-5` / ChatGPT-style hanging lists (marker gutter + wrap align). */
const LIST_INDENT = 12;
const LIST_MARKER_SLOT = 20;
const LIST_ITEM_GAP = 4;
/** Space between paragraphs / lists — tighter than a full blank `\n\n` line. */
const BLOCK_GAP = 8;
/** U+25CF BLACK CIRCLE — fuller than U+2022 • at the same point size. */
const LIST_BULLET = "\u25CF";
const INLINE_FILE_PATH_RE =
  /^[\w@.-]+(\/[\w@.-]+)*\.(mdx?|txt|tsx?|jsx?|json|csv|html?|svg|mmd|scene\.json)$/i;
const WINDOW_WIDTH = Dimensions.get("window").width;
const MARKDOWN_IMAGE_MAX_HEIGHT = 320;

/** View hosts (lists, file cards) cannot nest inside the selectable Text tree. */
function isViewHost(node: ReactNode): node is ReactElement {
  if (!isValidElement(node)) return false;
  return (
    node.type === View ||
    node.type === ScrollView ||
    node.type === Pressable ||
    node.type === WorkspaceFileCard ||
    node.type === MermaidPreview ||
    node.type === MarkdownRemoteImage ||
    node.type === FilePreviewCard ||
    node.type === WorkspaceSvgPreview
  );
}

/**
 * List-item bodies may mix inline Text with nested View lists — keep Views
 * as siblings and wrap consecutive text nodes in one Text.
 */
function wrapListItemBody(
  children: ReactNode[],
  textStyle?: TextStyle,
): ReactNode[] {
  const out: ReactNode[] = [];
  let textBuf: ReactNode[] = [];
  const flush = () => {
    if (textBuf.length === 0) return;
    out.push(
      <RNText key={`li-t-${out.length}`} style={textStyle}>
        {textBuf}
      </RNText>,
    );
    textBuf = [];
  };
  for (const child of children) {
    if (isViewHost(child)) {
      flush();
      out.push(child);
    } else if (child != null && child !== false) {
      textBuf.push(child);
    }
  }
  flush();
  return out;
}

type ListToken = NonNullable<ReturnType<MarkedTokenizer["list"]>>;
type ListItemToken = ListToken["items"][number];

// react-native-marked renders a list item from its inline tokens and knows no
// checkbox token, so a task item gets its box folded into the text it owns.
// marked queues inline lexing by value when a token is created, so the folded
// text is queued again into a fresh array, which is the one the parser reads.
const foldTaskBox = (item: ListItemToken, lexer: MarkedTokenizer["lexer"]) => {
  const box = item.checked ? "☑" : "☐";
  const boxIndex = item.tokens.findIndex((token) => token.type === "checkbox");
  const target = item.tokens[boxIndex === -1 ? 0 : boxIndex + 1];
  if (!target || (target.type !== "text" && target.type !== "paragraph")) {
    return;
  }
  const text = `${box} ${target.text.replace(/^\[[ xX]\][ \t]+/, "")}`;
  target.text = text;
  target.raw = text;
  target.tokens = lexer.inline(text, []);
};

export class TaskListTokenizer extends MarkedTokenizer {
  override list(src: string) {
    const list = super.list(src);
    if (list) {
      for (const item of list.items) {
        if (item.task) foldTaskBox(item, this.lexer);
      }
    }
    return list;
  }
}

const taskListTokenizer = new TaskListTokenizer();

/** Preview card for agent `file://` workspace links (matches web canvas). */
function WorkspaceFileCard({
  href,
  label,
}: {
  readonly href: string;
  readonly label?: string;
}) {
  const path = decodeURIComponent(href.replace(/^file:\/\//i, ""));
  if (isWorkspaceSvgPath(path)) {
    return <WorkspaceSvgPreview path={path} label={label || path} />;
  }
  return <FilePreviewCard path={path} />;
}

function MarkdownRemoteImage({
  uri,
  label,
  href,
  style,
}: {
  readonly uri: string;
  readonly label: string;
  readonly href?: string;
  readonly style?: object;
}) {
  const [failed, setFailed] = useState(false);
  const image = (
    <Image
      source={{ uri }}
      contentFit="contain"
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[
        {
          width: WINDOW_WIDTH - 72,
          maxWidth: "100%",
          minHeight: 56,
          maxHeight: MARKDOWN_IMAGE_MAX_HEIGHT,
          borderRadius: 12,
        },
        style,
      ]}
      onError={() => setFailed(true)}
    />
  );

  if (failed) {
    return (
      <RNText
        accessibilityRole={href ? "link" : "text"}
        onPress={href ? () => openWebUrl(href) : undefined}
      >
        {`[${label}]`}
      </RNText>
    );
  }
  if (href) {
    return <Pressable onPress={() => openWebUrl(href)}>{image}</Pressable>;
  }
  return image;
}

/**
 * Renders only Text-compatible nodes so the whole message can sit under one
 * selectable parent (Text on Android, read-only TextInput on iOS). Native
 * selection cannot cross View boundaries.
 */
class MarkdownRenderer extends Renderer {
  keyIndex = 0;

  constructor(_source: string) {
    // Android Text.selectable; iOS uses UITextView via TextInput instead.
    super({ selectable: Platform.OS !== "ios" });
  }

  override getKey(): string {
    return `md-${this.keyIndex++}`;
  }

  /** Paragraphs are nested Text unless they host a file card (View). */
  override paragraph(children: ReactNode[], styles?: ViewStyle): ReactNode {
    if (children.some(isViewHost)) {
      return (
        <View key={this.getKey()} style={{ gap: 8 }}>
          {wrapListItemBody(children, styles as TextStyle)}
        </View>
      );
    }
    return (
      <RNText key={this.getKey()} style={styles as TextStyle}>
        {children}
      </RNText>
    );
  }

  override listItem(children: ReactNode[], styles?: ViewStyle): ReactNode {
    // flex:1 column beside the marker so wraps hang under the text, not the bullet.
    return (
      <View key={this.getKey()} style={{ flex: 1, minWidth: 0 }}>
        {wrapListItemBody(children, styles as TextStyle)}
      </View>
    );
  }

  override blockquote(children: ReactNode[], styles?: ViewStyle): ReactNode {
    return (
      <View
        key={this.getKey()}
        style={[
          {
            borderRadius: 12,
            borderWidth: 1,
            paddingHorizontal: 14,
            paddingVertical: 10,
            gap: 4,
          },
          styles,
        ]}
      >
        {children}
      </View>
    );
  }

  override hr(styles?: ViewStyle): ReactNode {
    return (
      <View
        key={this.getKey()}
        style={[
          {
            height: StyleSheet.hairlineWidth,
            marginVertical: 4,
          },
          styles,
        ]}
      />
    );
  }

  override code(
    text: string,
    language?: string,
    containerStyle?: ViewStyle,
    textStyle?: TextStyle,
  ): ReactNode {
    if (language?.toLowerCase() === "mermaid") {
      return (
        <MermaidPreview
          key={this.getKey()}
          code={text}
          fallback={
            <RNText style={textStyle}>
              {text}
            </RNText>
          }
        />
      );
    }
    const mergedCodeText = StyleSheet.flatten([
      {
        fontFamily: MONOSPACE,
        fontSize: 13,
        lineHeight: 20,
      },
      textStyle,
    ]) as TextStyle;
    return super.code(
      text,
      language,
      containerStyle,
      mergedCodeText,
    );
  }

  override image(
    uri: string,
    alt?: string,
    style?: object,
    title?: string,
  ): ReactNode {
    if (!/^https?:\/\//i.test(uri)) {
      const label = (alt || title || "image").trim() || "image";
      return <RNText key={this.getKey()}>{`[${label}]`}</RNText>;
    }
    const label = (alt || title || "image").trim() || "image";
    return (
      <MarkdownRemoteImage
        key={this.getKey()}
        uri={uri}
        label={label}
        style={style}
      />
    );
  }

  override linkImage(
    href: string,
    imageUrl: string,
    alt?: string,
    style?: object,
    title?: string,
  ): ReactNode {
    if (!/^https?:\/\//i.test(imageUrl)) {
      const label = (alt || title || "image").trim() || "image";
      return (
        <RNText
          key={this.getKey()}
          accessibilityRole="link"
          onPress={() => openWebUrl(href)}
        >
          {`[${label}]`}
        </RNText>
      );
    }
    const label = (alt || title || "image").trim() || "image";
    return (
      <MarkdownRemoteImage
        key={this.getKey()}
        uri={imageUrl}
        label={label}
        href={href}
        style={style}
      />
    );
  }

  override link(
    children: string | ReactNode[],
    href: string,
    styles?: TextStyle,
    title?: string,
  ): ReactNode {
    const label = linkChildrenToText(children);
    if (/^https?:\/\//i.test(href) && isCitationLabel(label)) {
      return (
        <CitationChip
          key={this.getKey()}
          index={label}
          href={href}
          title={title}
        />
      );
    }
    if (/^https?:\/\//i.test(href)) {
      const driveFileId = parseDriveFileIdFromUrl(href);
      if (driveFileId) {
        return (
          <DriveFileCard
            key={this.getKey()}
            fileId={driveFileId}
            label={label || undefined}
          />
        );
      }
      return (
        <RNText
          key={this.getKey()}
          accessibilityRole="link"
          accessibilityLabel={title || "Link"}
          onPress={() => openWebUrl(href)}
          style={styles}
        >
          {children}
        </RNText>
      );
    }
    if (/^file:\/\//i.test(href)) {
      return (
        <WorkspaceFileCard
          key={this.getKey()}
          href={href}
          label={label || undefined}
        />
      );
    }
    return super.link(children, href, styles, title);
  }

  override codespan(text: string, styles?: TextStyle): ReactNode {
    if (INLINE_FILE_PATH_RE.test(text)) {
      return (
        <WorkspaceFileCard
          key={this.getKey()}
          href={`file://${encodeURIComponent(text)}`}
          label={text}
        />
      );
    }
    return super.codespan(text, styles);
  }

  override list(
    ordered: boolean,
    li: ReactNode[],
    _listStyle?: ViewStyle,
    textStyle?: TextStyle,
    startIndex = 1,
  ): ReactNode {
    const listKey = this.getKey();
    const lastIndex = startIndex + Math.max(li.length, 1) - 1;
    const markerSlot = ordered
      ? Math.max(LIST_MARKER_SLOT, String(lastIndex).length * 10 + 12)
      : LIST_MARKER_SLOT;
    const fontSize =
      typeof textStyle?.fontSize === "number" ? textStyle.fontSize : BODY_SIZE;
    return (
      <View
        key={listKey}
        style={{
          gap: LIST_ITEM_GAP,
          // Indent the whole list (web `ms-5`); marker sits in the leading slot.
          paddingLeft: LIST_INDENT,
        }}
      >
        {li.map((item, index) => (
          <View
            key={`${listKey}-${index}`}
            style={{ flexDirection: "row", alignItems: "flex-start" }}
          >
            <RNText
              style={[
                textStyle,
                {
                  width: markerSlot,
                  textAlign: ordered ? "right" : "left",
                  paddingRight: ordered ? 6 : 8,
                  // Same color as body; bullet scaled to sit with the first line.
                  ...(ordered
                    ? null
                    : {
                        fontSize: Math.round(fontSize * 0.55),
                        lineHeight:
                          typeof textStyle?.lineHeight === "number"
                            ? textStyle.lineHeight
                            : BODY_LINE,
                      }),
                },
              ]}
            >
              {ordered ? `${startIndex + index}.` : LIST_BULLET}
            </RNText>
            {item}
          </View>
        ))}
      </View>
    );
  }
}

const asColor = (value: string | number | undefined) =>
  typeof value === "string" ? value : undefined;

type MarkdownTextVariant = "muted";

// The theme and the variables come from the CSSOM, so they apply from the first render after hydration.
const useMarkdownOptions = (
  variant?: MarkdownTextVariant,
): useMarkdownHookOptions => {
  const hydrated = useHydrated();
  const { theme } = useUniwind();
  const variables = useCSSVariable([
    "--color-foreground",
    "--color-primary",
    "--color-muted",
    "--color-muted-foreground",
    "--color-border",
  ]);
  const [foreground, primary, muted, mutedForeground, border] = hydrated
    ? variables
    : [];
  const colorScheme = hydrated && theme === "dark" ? "dark" : "light";

  return useMemo(() => {
    const text = asColor(variant === "muted" ? mutedForeground : foreground);
    const link = asColor(primary);
    const code = asColor(muted);
    const rule = asColor(border);
    const colors =
      text && link && code && rule
        ? { text, link, code, border: rule }
        : undefined;

    const bodyText =
      variant === "muted"
        ? { fontSize: MUTED_SIZE, lineHeight: MUTED_LINE }
        : { fontSize: BODY_SIZE, lineHeight: BODY_LINE };
    const styles: MarkedStyles = {
      text: bodyText,
      strong: { ...bodyText, fontWeight: "600" },
      em: bodyText,
      strikethrough: bodyText,
      // Spacing between blocks comes from `\n\n` in the selectable tree.
      paragraph: { paddingVertical: 0, marginBottom: 0 },
      li: bodyText,
      list: {},
      link: {
        ...bodyText,
        fontStyle: "normal",
        textDecorationLine: "underline",
      },
      codespan: {
        fontFamily: MONOSPACE,
        fontSize: variant === "muted" ? 13 : 14,
      },
      blockquote: {
        ...(muted ? { backgroundColor: asColor(muted) } : null),
        ...(border ? { borderColor: asColor(border) } : null),
      },
      code: {
        backgroundColor: asColor(muted),
        borderRadius: 12,
        paddingVertical: 10,
        paddingHorizontal: 12,
      },
      codeText: {
        fontFamily: MONOSPACE,
        fontSize: variant === "muted" ? 13 : 14,
        lineHeight: variant === "muted" ? 18 : 20,
      },
      hr: {
        backgroundColor: asColor(border),
      },
      h1: { ...bodyText, fontWeight: "600" },
      h2: { ...bodyText, fontWeight: "600" },
      h3: { ...bodyText, fontWeight: "600" },
      h4: { ...bodyText, fontWeight: "600" },
      h5: { ...bodyText, fontWeight: "600" },
      h6: { ...bodyText, fontWeight: "600" },
      table: {
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: asColor(border),
        borderRadius: 10,
      },
      tableRow: {
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderColor: asColor(border),
      },
      tableCell: {
        paddingVertical: 8,
        paddingHorizontal: 10,
      },
    };
    const options: useMarkdownHookOptions = {
      colorScheme,
      styles,
      tokenizer: taskListTokenizer,
    };
    if (colors) options.theme = { colors };
    return options;
  }, [
    variant,
    colorScheme,
    foreground,
    primary,
    muted,
    mutedForeground,
    border,
  ]);
};

type MarkdownTextProps = TextMessagePartProps & {
  variant?: MarkdownTextVariant;
  /** Isolates the word-reveal cursor across concurrent streaming parts. */
  revealKey?: string;
};

function useMarkdownTypeStyle(variant: MarkdownTextVariant | undefined) {
  const hydrated = useHydrated();
  const foreground = useCSSVariable("--color-foreground") as string | undefined;
  const mutedForeground = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  // muted → body (15); default answer → label (17). Size is pinned on the
  // native style — keep in lockstep with UserText bubbles.
  const fallbackClass =
    variant === "muted"
      ? textVariants({ variant: "body", tone: "muted", includeSize: false })
      : textVariants({ variant: "label", includeSize: false });
  const typeStyle = {
    padding: 0,
    paddingTop: 0,
    paddingBottom: 0,
    margin: 0,
    fontSize: variant === "muted" ? MUTED_SIZE : BODY_SIZE,
    lineHeight: variant === "muted" ? MUTED_LINE : BODY_LINE,
    ...(hydrated
      ? {
          color:
            variant === "muted"
              ? asColor(mutedForeground)
              : asColor(foreground),
        }
      : null),
  } as const;
  return { fallbackClass, typeStyle } as const;
}

/** Only the newest word owns animation state. It is readable on frame one. */
function StreamingTip({ word }: { readonly word: string }) {
  const progress = useSharedValue(0.72);
  useEffect(() => {
    progress.value = withTiming(1, {
      duration: STREAM_FADE_MS,
      easing: STREAM_EASE,
    });
  }, [progress]);
  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
  }));
  return <Animated.Text style={animatedStyle}>{word}</Animated.Text>;
}

/** Match a literal final Marked leaf, never guess offsets inside transformed
 * links, citations, code or other markup. Keep whitespace in the static run. */
class StreamingMarkdownRenderer extends MarkdownRenderer {
  private position = 0;
  constructor(private readonly source: string, private readonly tip: number | null) {
    super(source);
  }

  override text(text: string | ReactNode[], styles?: TextStyle): ReactNode {
    if (typeof text !== "string" || !text || this.tip === null) {
      return super.text(text, styles);
    }
    const offset = this.source.indexOf(text, this.position);
    if (offset < 0) return super.text(text, styles);
    this.position = offset + text.length;
    if (this.position !== this.source.length || this.tip < offset || this.tip >= this.position) {
      return super.text(text, styles);
    }
    const index = this.tip - offset;
    return (
      <RNText key={this.getKey()} style={styles}>
        {text.slice(0, index)}
        <StreamingTip key={this.tip} word={text.slice(index)} />
      </RNText>
    );
  }
}

// The closed subtree keeps its element identities while the open tail grows.
const LiveMarkdownBlock = memo(function LiveMarkdownBlock({
  source, variant, tip = null,
}: {
  source: string;
  variant?: MarkdownTextVariant;
  tip?: number | null;
}) {
  const { typeStyle } = useMarkdownTypeStyle(variant);
  const baseOptions = useMarkdownOptions(variant);
  const options = useMemo(
    () => ({ ...baseOptions, renderer: new StreamingMarkdownRenderer(source, tip) }),
    [baseOptions, source, tip],
  );
  const elements = useMarkdown(source, options);
  return elements.map((element, index) => isViewHost(element)
    ? <Fragment key={`v-${index}`}>{element}</Fragment>
    : <RNText key={`t-${index}`} style={typeStyle}>{element}</RNText>);
});

const StreamingMarkdownText: FC<MarkdownTextProps> = ({ text, variant, revealKey }) => {
  useEffect(() => {
    traceStream("paint", text.length);
  }, [text.length]);
  const motion = useMotion();
  const tip = useStreamingTip(text, revealKey, motion);
  const { closed, open } = useMemo(() => splitClosedAndOpen(text), [text]);
  const display = stabilizeStreamingMarkdown(open);
  const openTip = tip !== null && tip >= closed.length && display === open
    ? tip - closed.length : null;

  return (
    <View className="aui-md-root" style={{ gap: BLOCK_GAP }} accessibilityState={{ busy: true }}>
      {closed ? <LiveMarkdownBlock source={closed} variant={variant} /> : null}
      {display ? <LiveMarkdownBlock source={display} variant={variant} tip={openTip} /> : null}
    </View>
  );
};

function useMessageQuoteTexts(): readonly string[] {
  const messageId = useAuiState((s) => s.message.id);
  const { activeChatId } = useActiveChat();
  const quotesQuery = useQuery({
    queryKey: queryKeys.quotesForChat(activeChatId ?? ""),
    queryFn: () => listQuotes(activeChatId),
    enabled: Boolean(activeChatId),
    staleTime: 30_000,
  });

  return useMemo(() => {
    const rows = quotesQuery.data ?? [];
    return rows
      .filter((quote) => quote.messageId === messageId)
      .map((quote) => quote.text);
  }, [messageId, quotesQuery.data]);
}

const SettledMarkdownText: FC<MarkdownTextProps> = (props) => {
  // QuoteSelectionProvider only wraps assistant replies — keep AUI/query
  // hooks out of workspace previews and user bubbles.
  const quoteSelection = useQuoteSelection();
  if (quoteSelection) {
    return (
      <SettledQuotedMarkdownText {...props} quoteSelection={quoteSelection} />
    );
  }
  return <SettledPlainMarkdownText {...props} />;
};

const SettledPlainMarkdownText: FC<
  MarkdownTextProps & {
    readonly quoteSelection?: {
      readonly reportSelection: (text: string | null) => void;
    };
    readonly messageQuoteTexts?: readonly string[];
  }
> = ({ text, variant, quoteSelection, messageQuoteTexts = [] }) => {
  const { fallbackClass, typeStyle } = useMarkdownTypeStyle(variant);
  const baseOptions = useMarkdownOptions(variant);
  const renderer = useMemo(() => new MarkdownRenderer(text), [text]);
  const options = useMemo(
    () => ({ ...baseOptions, renderer }),
    [baseOptions, renderer],
  );
  const elements = useMarkdown(text || " ", options);
  const { theme } = useUniwind();
  const quoteHighlight =
    theme === "dark" ? QUOTE_HIGHLIGHT_DARK : QUOTE_HIGHLIGHT_LIGHT;

  if (!text) {
    return <View className="aui-md-root" />;
  }

  // Each block is its own row with BLOCK_GAP — tighter than joining
  // paragraphs with `\n\n` (a full blank line). List Views stay outside
  // TextInput so hanging indents keep working.
  // Multiline TextInput uses UITextView / Android editable surface so
  // partial selection works; offsets map onto flattened Text children.
  return (
    <View className="aui-md-root" style={{ gap: BLOCK_GAP }}>
      {elements.map((element, index) => {
        if (isViewHost(element)) {
          return <Fragment key={`md-v-${index}`}>{element}</Fragment>;
        }
        const blockText = plainTextFromReactNode(element);
        const highlightRanges = messageQuoteTexts
          .map((needle) => findQuoteSpan(blockText, needle))
          .filter((span): span is NonNullable<typeof span> => span != null);
        const painted =
          highlightRanges.length > 0
            ? wrapTextRanges(element, highlightRanges, (slice, key) => (
                <QuoteHighlightText
                  key={key}
                  text={slice}
                  backgroundColor={quoteHighlight}
                />
              ))
            : element;
        const onSelectionChange = quoteSelection
          ? (event: TextInputSelectionChangeEvent) => {
              const { start, end } = event.nativeEvent.selection;
              if (end <= start) {
                quoteSelection.reportSelection(null);
                return;
              }
              quoteSelection.reportSelection(blockText.slice(start, end));
            }
          : undefined;

        return (
          <TextInput
            key={`md-t-${index}`}
            multiline
            editable={false}
            readOnly
            scrollEnabled={false}
            selectionColor={SELECTION_COLOR}
            style={[
              typeStyle,
              {
                paddingTop: 0,
                paddingBottom: 0,
                paddingLeft: 0,
                paddingRight: 0,
                margin: 0,
                textAlignVertical: "top",
              },
            ]}
            className={fallbackClass}
            onSelectionChange={onSelectionChange}
          >
            {painted}
          </TextInput>
        );
      })}
    </View>
  );
};

const SettledQuotedMarkdownText: FC<
  MarkdownTextProps & {
    readonly quoteSelection: {
      readonly reportSelection: (text: string | null) => void;
    };
  }
> = ({ quoteSelection, ...props }) => {
  const messageQuoteTexts = useMessageQuoteTexts();
  return (
    <SettledPlainMarkdownText
      {...props}
      quoteSelection={quoteSelection}
      messageQuoteTexts={messageQuoteTexts}
    />
  );
};

const MarkdownTextImpl: FC<MarkdownTextProps> = (props) => {
  if (props.status?.type === "running") {
    return <StreamingMarkdownText {...props} />;
  }
  return <SettledMarkdownText {...props} />;
};

class MarkdownRenderBoundary extends Component<
  { readonly text: string; readonly children: ReactNode },
  { readonly failed: boolean }
> {
  state = { failed: false };

  componentDidCatch(): void {
    this.setState({ failed: true });
  }

  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

export const MarkdownText = memo(function MarkdownText(props: MarkdownTextProps) {
  return (
    <MarkdownRenderBoundary text={props.text}>
      <MarkdownTextImpl {...props} />
    </MarkdownRenderBoundary>
  );
});
