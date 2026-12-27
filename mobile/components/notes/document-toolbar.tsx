import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import {
  Bold,
  Heading1,
  Heading2,
  Heading3,
  IndentDecrease,
  IndentIncrease,
  Italic,
  ListOrdered,
  SquareCheck,
  Strikethrough,
  Underline,
  Unlink,
} from "lucide-react-native";

import { Icon } from "@/components/ui/icon";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  CodeIcon,
  LinkIcon,
  ListIcon,
  QuoteIcon,
  SparklesIcon,
  XIcon,
  type LucideIcon,
} from "@/components/ui/icons";
import { LiquidGlassShell } from "@/components/ui/liquid-glass";
import { Text } from "@/components/ui/text";
import { documentLink, type DocumentCommand, type DocumentFormat } from "./document-format";

type Tool = {
  label: string;
  icon?: LucideIcon;
  active?: boolean;
  disabled?: boolean;
  compact?: boolean;
  press: () => void;
};

function ToolButton({ label, icon, active, disabled, compact, press }: Tool) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={press}
      className={`h-11 items-center justify-center ${compact ? "w-[38px]" : "w-11"} ${
        disabled ? "opacity-35" : "active:opacity-55"
      }`}
    >
      <View
        className={`size-9 items-center justify-center rounded-full ${active ? "bg-foreground/15" : ""}`}
      >
        {icon ? (
          <Icon as={icon} size={20} strokeWidth={1.8} />
        ) : (
          <Text weight="medium" className="text-[17px]">
            Aa
          </Text>
        )}
      </View>
    </Pressable>
  );
}

function ToolStrip({ children }: { children: ReactNode }) {
  return (
    <View className="items-center px-3 pb-1.5 pt-1">
      <LiquidGlassShell
        style={{ width: "100%", maxWidth: 408, borderRadius: 24 }}
        contentStyle={{
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 4,
          paddingVertical: 1,
        }}
      >
        {children}
      </LiquidGlassShell>
    </View>
  );
}

// Swap controls in place so the URL field and body use the same keyboard
// and don't need to coordinate focus with a modal presentation.
export function DocumentLinkToolbar({
  destination,
  onClose,
}: {
  destination: string | null;
  onClose: (url?: string | null) => void;
}) {
  const [input, setInput] = useState(destination ?? "");
  const url = documentLink(input);
  const submit = () => {
    if (url) onClose(url);
  };
  return (
    <ToolStrip>
      <ToolButton label="Cancel link" icon={XIcon} press={() => onClose()} />
      <TextInput
        accessibilityLabel={destination === null ? "Add link" : "Edit link"}
        className="h-11 min-w-0 flex-1 px-1 text-base text-foreground"
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        placeholder="https://example.com"
        returnKeyType="done"
        submitBehavior="submit"
        onSubmitEditing={submit}
        value={input}
        onChangeText={setInput}
      />
      {destination !== null ? (
        <ToolButton label="Remove link" icon={Unlink} press={() => onClose(null)} />
      ) : null}
      <ToolButton label="Apply link" icon={CheckIcon} disabled={!url} press={submit} />
    </ToolStrip>
  );
}

export function FileChatToolbar({ onChat, onDismiss }: { onChat: () => void; onDismiss: () => void }) {
  return (
    <ToolStrip>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Ask Pearl"
        className="h-11 flex-1 flex-row items-center gap-2 px-3 active:opacity-55"
        onPress={onChat}
      >
        <Icon as={SparklesIcon} size={19} />
        <Text weight="medium">Ask Pearl</Text>
      </Pressable>
      <View className="mx-1 h-5 w-px bg-border" />
      <ToolButton label="Dismiss keyboard" icon={ChevronDownIcon} press={onDismiss} />
    </ToolStrip>
  );
}

export function DocumentToolbar({
  run,
  format,
  onChat,
  onLink,
  onDismiss,
}: {
  run: (command: DocumentCommand) => void;
  format: DocumentFormat | null;
  onChat?: () => void;
  onLink: () => void;
  onDismiss: () => void;
}) {
  const [group, setGroup] = useState<"main" | "format" | "lists">("main");
  const active = (command: DocumentCommand) => !!format?.active.includes(command);
  const tool = (
    name: DocumentCommand,
    label: string,
    icon: LucideIcon,
    disabled = false,
  ): Tool => ({
    label,
    icon,
    active: active(name),
    disabled,
    press: () => run(name),
  });
  const tools: Tool[] =
    group === "format"
      ? [
          tool("bold", "Bold", Bold),
          tool("italic", "Italic", Italic),
          tool("underline", "Underline", Underline),
          tool("strike", "Strikethrough", Strikethrough),
          tool("h1", "Heading 1", Heading1),
          tool("h2", "Heading 2", Heading2),
          tool("h3", "Heading 3", Heading3),
        ]
      : group === "lists"
        ? [
            tool("bulletList", "Bulleted list", ListIcon),
            tool("orderedList", "Numbered list", ListOrdered),
            tool("taskList", "Checklist", SquareCheck),
            tool("outdent", "Outdent", IndentDecrease, !format?.canOutdent),
            tool("indent", "Indent", IndentIncrease, !format?.canIndent),
          ]
        : [
            {
              label: "Formatting",
              press: () => setGroup("format"),
              active: (["bold", "italic", "underline", "strike", "h1", "h2", "h3"] as const).some(
                active,
              ),
            },
            {
              label: "Lists",
              icon: ListIcon,
              active: active("bulletList") || active("orderedList"),
              press: () => setGroup("lists"),
            },
            tool("taskList", "Checklist", SquareCheck),
            { label: "Link", icon: LinkIcon, active: !!format?.link, press: onLink },
            tool("code", "Inline code", CodeIcon),
            tool("blockquote", "Quote", QuoteIcon),
          ];

  return (
    <ToolStrip>
      {group !== "main" ? (
        <ToolButton label="All tools" icon={ChevronLeftIcon} press={() => setGroup("main")} />
      ) : onChat ? (
        <ToolButton label="Ask Pearl" icon={SparklesIcon} press={onChat} />
      ) : null}
      <ScrollView
        key={group}
        horizontal
        className="flex-1"
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, justifyContent: "space-around" }}
      >
        {tools.map((tool) => (
          <ToolButton key={tool.label} compact={group !== "lists"} {...tool} />
        ))}
      </ScrollView>
      <View className="mx-1 h-5 w-px bg-border" />
      <ToolButton label="Dismiss keyboard" icon={ChevronDownIcon} press={onDismiss} />
    </ToolStrip>
  );
}
