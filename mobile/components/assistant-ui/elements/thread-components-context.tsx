import {
  MessagePrimitive,
  type ToolCallMessagePartComponent,
} from "@assistant-ui/react-native";
import { createContext, type ComponentType } from "react";

export type ThreadGroupPart = MessagePrimitive.GroupedParts.GroupPart;

export type ThreadComponents = {
  AssistantMessage?: ComponentType | undefined;
  Welcome?: ComponentType | undefined;
  /** Only the main chat, when addressed to a built-in agent. */
  showPearl?: boolean;
  ToolFallback?: ToolCallMessagePartComponent | undefined;
  /** Renders tool calls that carry a nested conversation and have no registered UI; without it they render like any other tool call. */
  TaskGroup?: ComponentType<{ group: ThreadGroupPart }> | undefined;
  /** Replaces the text input of both the new message composer and the edit composer; read `composer.type` to tell them apart. */
  ComposerInput?:
    | ComponentType<{ autoFocus?: boolean; defaultPlaceholder?: string }>
    | undefined;
  /** Overlays the message list, which keeps a gutter free along its left edge for it; it reads the list through `useThreadViewport`. Mounting or unmounting it remounts the list. */
  Rail?: ComponentType | undefined;
};

export const EMPTY_THREAD_COMPONENTS: ThreadComponents = {};

export const ThreadComponentsContext =
  createContext<ThreadComponents>(EMPTY_THREAD_COMPONENTS);
