import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Pressable, View } from "react-native";
import { useAuiState } from "@assistant-ui/react-native";

import {
  deriveSubagentRuns,
  isWorkingReceipt,
  STALE_REVIEW_S,
  type SubagentRun,
} from "@/src/subagent-runs";
import { useActiveChat } from "@/src/chat-context";
import { useEveEvents } from "@/src/chat/eve-events";
import {
  agentForCall,
  useChatConversation,
} from "@/src/conversation-context";
import { pendingForDelegation } from "@/src/message-projection";
import { useSubagentInspect } from "@/src/subagent-inspect-context";
import { extractCoderHandoff } from "../../../../lib/chat/coder-receipt";
import {
  deriveSubagentRowContent,
  SUBAGENT_CANCELLED_LABEL,
  SUBAGENT_WORKING_ACTIVITY,
  subagentRowTitle,
} from "../../../../lib/chat/subagent-row";
import {
  stabilizeSubagentRuns,
  TASK_PAGE_SIZE,
} from "../../../../lib/chat/task-elapsed";
import { extractWatchHandles } from "../../../../lib/watch/deploy";
import { CoderSettledReceipt } from "./coder-receipt";
import { DeployWatchStack } from "./deploy-watch-card";
import { Text } from "@/components/ui/text";
import { TaskCard, type TaskCardState } from "./task-card";

// Runtime binding for the task-card element (docs: elements/task-card) —
// RN port of the web's task-card.aui.
//
// Delegated subagent work renders as a paper task card. The row state cannot
// come from the tool-call part alone: a delegation's tool call completes
// immediately with a "working" receipt, so the part reads "done" while the
// subagent still runs. The real lifecycle lives in the persisted subagent
// event stream, keyed by the delegation's call id. Opening the header mounts
// the existing transcript sheet (a nested thread on the phone is too heavy).

type TaskRuns = readonly SubagentRun[];

function createScope(key: string) {
  const seen = new Set<string>();
  let previous: TaskRuns | undefined;
  return {
    key,
    seen,
    get previous() {
      return previous;
    },
    commit(runs: TaskRuns) {
      previous = runs;
      // Include offscreen calls that may first mount during list recycling.
      for (const run of runs) seen.add(run.callId);
    },
  };
}

function staleDeadline(run: SubagentRun): number {
  return run.state === "running" && run.at > 0
    ? run.at + STALE_REVIEW_S * 1000
    : Infinity;
}

// During reconnect the store can publish a prefix of the same log. Keep a
// delivered call ahead of its receipt, but still age missing live calls.
function reconcileReplay(previous: TaskRuns, next: TaskRuns, now: number): TaskRuns {
  const calls = new Map(next.map((run) => [run.callId, run]));
  for (const run of previous) {
    const current = calls.get(run.callId);
    if (!current || (run.delivered && !current.delivered)) {
      calls.set(run.callId, staleDeadline(run) <= now ? { ...run, state: "failed" } : run);
    }
  }
  return [...calls.values()];
}

const TaskRunsContext = createContext<{
  runs: TaskRuns;
  scope: ReturnType<typeof createScope>;
  busy: boolean;
}>({ runs: [], scope: createScope(""), busy: false });

export function useSubagentRuns(): TaskRuns {
  return useContext(TaskRunsContext).runs;
}

export function SubagentRunsProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const events = useEveEvents();
  const { store, activeChatId } = useActiveChat();
  const subscribe = useCallback((cb: () => void) => store.subscribe(cb), [store]);
  const status = useSyncExternalStore(
    subscribe,
    () => store.snapshot.status,
    () => "idle",
  );
  const session = useSyncExternalStore(
    subscribe,
    () => store.snapshot.session?.sessionId ?? activeChatId ?? "",
    () => activeChatId ?? "",
  );
  const scope = useMemo(() => createScope(session), [session]);
  const [now, setNow] = useState(Date.now);
  const runs = useMemo(() => {
    const prev = scope.previous;
    const next = deriveSubagentRuns(events, now);
    return stabilizeSubagentRuns(
      prev,
      status === "resuming" && prev ? reconcileReplay(prev, next, now) : next,
    );
  }, [events, scope, status, now]);

  useLayoutEffect(() => scope.commit(runs), [scope, runs]);

  const nextAt = runs.reduce(
    (deadline, run) => Math.min(deadline, staleDeadline(run)),
    Infinity,
  );
  useEffect(() => {
    if (!Number.isFinite(nextAt)) return;
    const delay = Math.max(0, nextAt - Date.now() + 25);
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [nextAt]);

  const value = useMemo(
    () => ({ runs, scope, busy: status === "busy" }),
    [runs, scope, status],
  );

  return (
    <TaskRunsContext.Provider value={value}>{children}</TaskRunsContext.Provider>
  );
}

// Declared subagents under agent/subagents/* plus eve's built-in `agent`.
export const DELEGATION_TOOLS = new Set([
  "agent",
  "coder",
  "designer",
  "editor",
  "list-builder",
  "mail",
  "researcher",
  "reviewer",
  "updates",
]);

type ToolCallPartState = {
  readonly type: "tool-call";
  readonly toolName: string;
  readonly toolCallId?: string;
  readonly args?: unknown;
  readonly status?: { readonly type: string };
  readonly isError?: boolean;
  readonly result?: unknown;
};

function isDelegationPart(part: unknown): part is ToolCallPartState {
  return (
    typeof part === "object" &&
    part !== null &&
    (part as { type?: string }).type === "tool-call" &&
    DELEGATION_TOOLS.has((part as { toolName?: string }).toolName ?? "")
  );
}

function delegationMessage(part: ToolCallPartState): string | undefined {
  const args = (part.args ?? {}) as { message?: unknown };
  return typeof args.message === "string" ? args.message : undefined;
}

function eveToolState(
  conversation: ReturnType<typeof useChatConversation>["conversation"],
  callId: string | undefined,
): string | undefined {
  if (!callId) return undefined;
  for (const message of conversation.messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.parts) {
      if (part.type === "tool" && part.callId === callId) {
        return part.state;
      }
    }
  }
  return undefined;
}

function partLooksCancelled(part: ToolCallPartState): boolean {
  if (!part.isError) return false;
  const result = part.result;
  if (!result || typeof result !== "object") return false;
  const error = (result as { error?: unknown }).error;
  return typeof error === "string" && /cancel/i.test(error);
}

function taskState(
  part: ToolCallPartState,
  run: SubagentRun | undefined,
  waiting: boolean,
  eveState: string | undefined,
): TaskCardState {
  if (
    eveState === "cancelled" ||
    run?.state === "cancelled" ||
    partLooksCancelled(part)
  ) {
    return "cancelled";
  }
  if (eveState === "failed" || eveState === "rejected" || part.isError) return "failed";
  if (run?.state === "ready") return "done";
  if (run?.state === "failed" && run.delivered) return "failed";
  if (waiting || part.status?.type === "requires-action") return "waiting";
  if (run?.state === "failed") return "failed";
  if (run || part.status?.type === "running" || isWorkingReceipt(part.result)) return "working";
  return "done";
}

function childMessagesFor(
  agent: ReturnType<typeof agentForCall>,
): readonly {
  readonly parts?: readonly {
    readonly type?: string;
    readonly name?: string;
    readonly input?: unknown;
    readonly state?: string;
    readonly output?: unknown;
  }[];
}[] {
  if (!agent || agent.observation.status === "not-followed") return [];
  return agent.observation.conversation.messages;
}

function coderWatches(agent: ReturnType<typeof agentForCall>) {
  const handles = extractWatchHandles({
    childMessages: childMessagesFor(agent),
  });
  return [handles.vercel, handles.eas].filter(
    (snap): snap is NonNullable<typeof snap> => snap != null,
  );
}

function taskResult(input: {
  readonly state: TaskCardState;
  readonly run?: SubagentRun;
  readonly result?: unknown;
  readonly agent: ReturnType<typeof agentForCall>;
  readonly waitPrompt?: string;
  readonly isCoder: boolean;
}): ReactNode {
  const { state, run, agent, waitPrompt, isCoder } = input;
  if (state === "waiting") return waitPrompt;
  if (state === "cancelled") return SUBAGENT_CANCELLED_LABEL;
  if (state === "failed") {
    return "no result arrived — the run was likely interrupted; ask again";
  }
  if (state === "working") return undefined;
  if (!isCoder) return undefined;
  const result = run?.result;
  const handoff = extractCoderHandoff({
    runResult: result && typeof result === "object" && "output" in result
      ? result.output
      : result,
    childMessages: childMessagesFor(agent),
  }) ?? extractCoderHandoff({ runResult: input.result });
  if (handoff) return <CoderSettledReceipt handoff={handoff} />;
  return undefined;
}

function DelegationLane({
  part,
  run,
  state,
  waitPrompt,
  identity,
}: {
  readonly part: ToolCallPartState;
  readonly run?: SubagentRun;
  readonly state: TaskCardState;
  readonly waitPrompt?: string;
  readonly identity: string;
}) {
  const { conversation } = useChatConversation();
  const { open } = useSubagentInspect();
  const { scope, busy } = useContext(TaskRunsContext);
  const [animateEnter] = useState(
    () => busy && scope.previous !== undefined && state === "working" && !scope.seen.has(identity),
  );
  useLayoutEffect(() => {
    scope.seen.add(identity);
  }, [scope, identity]);
  const agent = agentForCall(conversation.agents, part.toolCallId);
  const isCoder = part.toolName === "coder" || run?.name === "coder";
  const agentName = run?.name ?? part.toolName;
  const title = subagentRowTitle(delegationMessage(part), agentName);
  const row = deriveSubagentRowContent({
    title,
    child: agent as Parameters<typeof deriveSubagentRowContent>[0]["child"],
  });
  const watches = isCoder ? coderWatches(agent) : [];
  const result = taskResult({
    state,
    run,
    agent,
    result: part.result,
    waitPrompt,
    isCoder,
  });

  return (
    <View className={isCoder ? "max-w-xl flex-col gap-2" : "flex-col gap-2"}>
      <TaskCard
        label={row.title}
        meta={agentName}
        activity={row.activity}
        activityFallback={state === "waiting" ? "Waiting for a response" : SUBAGENT_WORKING_ACTIVITY}
        state={state}
        startedAt={run?.at || undefined}
        settledAt={run?.settledAt}
        animateEnter={animateEnter}
        onPress={() => {
          open({
            sessionId: agent?.sessionId ?? part.toolCallId ?? part.toolName,
            name: agentName,
            callId: part.toolCallId,
            agent,
          });
        }}
        result={result}
      />
      {watches.length > 0 ? <DeployWatchStack handles={watches} /> : null}
    </View>
  );
}

// The lane renderer for delegated tool calls. Thread routes a group whose
// parts are all delegations here instead of the tool group.
export function TaskGroup({
  group,
}: {
  readonly group: { readonly indices: readonly number[] };
}) {
  const { runs, scope } = useContext(TaskRunsContext);
  const { conversation } = useChatConversation();
  const parts = useAuiState((s) => s.message.parts) as readonly unknown[];
  const messageId = useAuiState((s) => s.message.id);
  const [visible, setVisible] = useState(TASK_PAGE_SIZE);
  const delegations = group.indices.flatMap((index) => {
    const part = parts[index];
    if (!isDelegationPart(part)) return [];
    const identity = part.toolCallId || `${messageId}:${index}:${part.toolName}`;
    const run = runs.find((r) => r.callId === part.toolCallId);
    const wait = pendingForDelegation(conversation, part.toolCallId);
    const eveState = eveToolState(conversation, part.toolCallId);
    const state = taskState(part, run, wait != null, eveState);
    return [{ part, identity, run, state, waitPrompt: wait?.prompt }];
  });

  if (delegations.length === 0) return null;

  const laneStates = delegations.map((lane) => lane.state);
  const running = laneStates.filter((s) => s === "working").length;
  const failed = laneStates.filter((s) => s === "failed").length;
  const waiting = laneStates.filter((s) => s === "waiting").length;

  const shown = delegations.slice(0, visible);
  const hidden = delegations.length - shown.length;
  const summary =
    delegations.length > 1
      ? [
          `${delegations.length} tasks`,
          running > 0 && `${running} running`,
          waiting > 0 && `${waiting} waiting`,
          failed > 0 && `${failed} failed`,
        ]
          .filter((entry): entry is string => typeof entry === "string")
          .join(" · ")
      : null;

  return (
    <View className="flex-col gap-2">
      {summary ? (
        <Text variant="caption" tone="default" className="px-1 opacity-55">
          {summary}
        </Text>
      ) : null}
      {shown.map((lane) => (
        <DelegationLane key={`${scope.key}:${lane.identity}`} {...lane} />
      ))}
      {hidden > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setVisible((count) => count + TASK_PAGE_SIZE)}
          className="px-1"
        >
          <Text variant="caption" tone="default" className="opacity-55">
            Show {Math.min(hidden, TASK_PAGE_SIZE)} more
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
