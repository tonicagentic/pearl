import type { WaitingAction } from "@/components/assistant-ui/elements/waiting-action-card";
import type { ThreadMessageLike } from "@assistant-ui/react-native";
import type { ReadonlyJSONObject } from "assistant-stream/utils";
import type { CoderHandoff } from "../../lib/chat/coder-receipt";

import { ANSWER_THREAD_SAMPLES, type AnswerThreadSample } from "./thread-samples-answers";
import { IMPORTED_THREAD_SAMPLES } from "./thread-samples-imported";

export type ThreadSampleId =
  | "empty"
  | "approve"
  | "choose"
  | "ask"
  | "questions"
  | "authorize"
  | "gallery"
  | "one-read"
  | "mixed"
  | "imagine"
  | "markdown-parity"
  | "file-canvas"
  | "coder-handoff"
  | "prod-twitch"
  | "prod-mail"
  | "prod-pearl"
  | "prod-cacio"
  | "prod-coder"
  | "prod-logo"
  | "prod-kaiser"
  | AnswerThreadSample["id"]
  | "showcase-talk-through"
  | "showcase-contract-pdf"
  | "showcase-inbox-approval";

export type ThreadSampleGroup = "default" | "answer";

type SampleWaitingAction = Exclude<
  WaitingAction,
  { readonly kind: "questions" }
> | {
  readonly kind: "questions";
  readonly items: NonNullable<
    Extract<WaitingAction, { kind: "questions" }>["items"]
  >;
};

export type ThreadSample = {
  readonly id: ThreadSampleId;
  readonly label: string;
  /** Inspector pill row; answer samples sit on a second scroller. */
  readonly group?: ThreadSampleGroup;
  readonly messages: readonly ThreadMessageLike[];
  /** Local eve events for timeline duration and delegated task receipts. */
  readonly durationEvents: readonly unknown[];
  /** Optional HITL surface that morphs the composer (authorization / approval / questions). */
  readonly waitingAction?: SampleWaitingAction;
};

type SampleToolPart = Extract<
  Exclude<ThreadMessageLike["content"], string>[number],
  { type: "tool-call" }
>;

type ApprovalOption = NonNullable<
  NonNullable<SampleToolPart["approval"]>["options"]
>[number];

const APPROVE_TURN_ID = "sample-approve";
const CHOOSE_TURN_ID = "sample-choose";
const ASK_TURN_ID = "sample-ask";
const QUESTIONS_TURN_ID = "sample-questions";
const GALLERY_TURN_ID = "sample-gallery";
const MIXED_TURN_ID = "sample-mixed";
const MIXED_START = "2026-01-01T00:00:00.000Z";
const MIXED_END = "2026-01-01T00:00:18.000Z";
const GALLERY_END = "2026-01-01T00:00:42.000Z";
const SHORT_END = "2026-01-01T00:00:08.000Z";

function durationEvents(turnId: string, endAt: string) {
  return [
    {
      type: "message.appended",
      data: { turnId },
      meta: { at: MIXED_START },
    },
    {
      type: "session.completed",
      data: { turnId },
      meta: { at: endAt },
    },
  ] as const;
}

function toolCall(
  toolName: string,
  args: ReadonlyJSONObject,
  extras: Partial<SampleToolPart> = {},
): SampleToolPart {
  return {
    type: "tool-call",
    toolCallId: `sample-${toolName}-${Object.keys(args).join("-") || "x"}`,
    toolName,
    args,
    argsText: JSON.stringify(args, null, 2),
    result: "ok",
    ...extras,
  };
}

/** Parked decision: interrupt tool part + composer HITL surface. */
function approvalPart({
  id,
  prompt,
  summary,
}: {
  readonly id: string;
  readonly prompt: string;
  readonly summary: string;
}): SampleToolPart {
  return {
    type: "tool-call",
    toolCallId: id,
    toolName: "confirm_step",
    args: { summary },
    argsText: JSON.stringify({ summary }, null, 2),
    approval: {
      id,
      prompt,
      display: "decision",
    },
  };
}

/** Parked question: select chips and/or free-text. */
function questionPart({
  id,
  prompt,
  options,
  allowFreeform = false,
}: {
  readonly id: string;
  readonly prompt: string;
  readonly options?: readonly { readonly id: string; readonly label: string }[];
  readonly allowFreeform?: boolean;
}): SampleToolPart {
  const hasOptions = Boolean(options?.length);
  const approvalOptions = options?.map(
    (option): ApprovalOption => ({
      id: option.id,
      kind: `_${option.id}`,
      label: option.label,
    }),
  );
  return {
    type: "tool-call",
    toolCallId: id,
    toolName: "ask_question",
    args: {
      prompt,
      ...(hasOptions ? { options } : {}),
    },
    argsText: JSON.stringify(
      { prompt, ...(hasOptions ? { options } : {}) },
      null,
      2,
    ),
    approval: {
      id,
      prompt,
      display: hasOptions ? "select" : "text",
      allowFreeform: allowFreeform || !hasOptions,
      ...(approvalOptions ? { options: approvalOptions } : {}),
    },
  };
}

const TODOS = [
  {
    content: "Update timeline defaults",
    status: "completed" as const,
    priority: "high" as const,
  },
  {
    content: "Write the patch notes",
    status: "completed" as const,
    priority: "medium" as const,
  },
  {
    content: "Confirm deploy",
    status: "in_progress" as const,
    priority: "high" as const,
  },
];

/** Tools → text → tools → text so the session timeline splits around prose. */
const mixedContent = [
  {
    type: "reasoning" as const,
    text: "Gather the timeline behavior and the React docs page.",
  },
  toolCall("read_file", { filePath: "session-timeline.tsx" }),
  toolCall("web_fetch", {
    url: "https://react.dev/reference/rsc",
  }),
  {
    type: "text" as const,
    text: "First pass: the timeline covers tools, and mid-turn prose should sit between tool clusters.",
  },
  {
    type: "reasoning" as const,
    text: "Run tests and file a tracking issue before wrapping up.",
  },
  toolCall("bash", { command: "pnpm test" }),
  toolCall("create_issue", {
    title: "Timeline should default every tool",
    message: "Timeline should default every tool",
  }),
  {
    type: "text" as const,
    text: "Tests are green and the issue is filed — live work stays under the latest tool cluster.",
  },
];

const approveConfirm = approvalPart({
  id: "sample-approve-1",
  prompt: "Deploy the timeline default to preview?",
  summary: "Deploy the timeline default to preview",
});

const chooseQuestion = questionPart({
  id: "sample-choose-1",
  prompt: "Which surface should we ship first?",
  allowFreeform: true,
  options: [
    { id: "mobile", label: "Mobile" },
    { id: "web", label: "Web" },
    { id: "both", label: "Both" },
  ],
});

const askQuestion = questionPart({
  id: "sample-ask-1",
  prompt: "Anything else before I open the PR?",
  allowFreeform: true,
});

/** Focused Allow / Deny — short timeline then one confirm. */
const approve: ThreadSample = {
  id: "approve",
  label: "Approve",
  durationEvents: durationEvents(APPROVE_TURN_ID, SHORT_END),
  waitingAction: {
    kind: "approval",
    title: "The agent is paused until you respond.",
    prompt: "Deploy the timeline default to preview?",
    options: [
      { id: "approve", label: "Allow" },
      { id: "cancel", label: "Deny" },
    ],
  },
  messages: [
    {
      role: "user",
      content: [{ type: "text", text: "Ship the timeline default when you're ready." }],
    },
    {
      role: "assistant",
      status: { type: "requires-action", reason: "tool-calls" },
      content: [
        {
          type: "reasoning",
          text: "Patch is ready. Confirm before deploying to preview.",
        },
        toolCall("read_file", { filePath: "notes.md" }),
        toolCall("bash", { command: "pnpm test" }),
        approveConfirm,
        {
          type: "text",
          text: "Ready when you are — approve to deploy preview.",
        },
      ],
      metadata: { custom: { turnId: APPROVE_TURN_ID } },
    },
  ],
};

/** Select questionnaire with optional freeform. */
const choose: ThreadSample = {
  id: "choose",
  label: "Choose",
  durationEvents: durationEvents(CHOOSE_TURN_ID, SHORT_END),
  waitingAction: {
    kind: "questions",
    items: [
      {
        id: "sample-choose-1",
        prompt: "Which surface should we ship first?",
        allowFreeform: true,
        options: [
          { id: "mobile", label: "Mobile" },
          { id: "web", label: "Web" },
          { id: "both", label: "Both" },
        ],
      },
    ],
  },
  messages: [
    {
      role: "user",
      content: [{ type: "text", text: "Where should we land the timeline change first?" }],
    },
    {
      role: "assistant",
      status: { type: "requires-action", reason: "tool-calls" },
      content: [
        {
          type: "reasoning",
          text: "Mobile and web share the same timeline model; pick a surface to ship first.",
        },
        toolCall("read_file", { filePath: "session-timeline.tsx" }),
        chooseQuestion,
      ],
      metadata: { custom: { turnId: CHOOSE_TURN_ID } },
    },
  ],
};

/** Free-text question only — prompt in-thread; answer via the normal composer. */
const ask: ThreadSample = {
  id: "ask",
  label: "Ask",
  durationEvents: durationEvents(ASK_TURN_ID, SHORT_END),
  messages: [
    {
      role: "user",
      content: [{ type: "text", text: "Open a PR for the timeline default." }],
    },
    {
      role: "assistant",
      status: { type: "requires-action", reason: "tool-calls" },
      content: [
        {
          type: "reasoning",
          text: "Branch is ready. Check for any last notes before opening the PR.",
        },
        toolCall("bash", { command: "git status -sb" }),
        askQuestion,
      ],
      metadata: { custom: { turnId: ASK_TURN_ID } },
    },
  ],
};

const storeQuestion = questionPart({
  id: "sample-questions-1",
  prompt: "Which store should the sessions live in?",
  options: [
    { id: "postgres", label: "Postgres — alongside the app" },
    { id: "redis", label: "Redis — expiring keys" },
    { id: "sqlite", label: "SQLite — one file on the box" },
  ],
});

const surfaceQuestion = questionPart({
  id: "sample-questions-2",
  prompt: "Which surface should we ship first?",
  options: [
    { id: "mobile", label: "Mobile" },
    { id: "web", label: "Web" },
    { id: "both", label: "Both" },
  ],
});

const notesQuestion = questionPart({
  id: "sample-questions-3",
  prompt: "Anything else before I open the PR?",
  allowFreeform: true,
});

/** Three open questions in one composer pager. */
const questions: ThreadSample = {
  id: "questions",
  label: "Questions",
  durationEvents: durationEvents(QUESTIONS_TURN_ID, SHORT_END),
  waitingAction: {
    kind: "questions",
    items: [
      {
        id: "sample-questions-1",
        prompt: "Which store should the sessions live in?",
        detail: "Every request reads the session, so this is the hot path.",
        allowFreeform: false,
        options: [
          { id: "postgres", label: "Postgres — alongside the app" },
          { id: "redis", label: "Redis — expiring keys" },
          { id: "sqlite", label: "SQLite — one file on the box" },
          { id: "cookies", label: "Signed cookies — no store at all" },
          { id: "other", label: "Something else…" },
        ],
      },
      {
        id: "sample-questions-2",
        prompt: "Which surface should we ship first?",
        allowFreeform: false,
        options: [
          { id: "mobile", label: "Mobile" },
          { id: "web", label: "Web" },
          { id: "both", label: "Both" },
        ],
      },
      {
        id: "sample-questions-3",
        prompt: "Anything else before I open the PR?",
        allowFreeform: true,
        options: [],
      },
    ],
  },
  messages: [
    {
      role: "user",
      content: [
        {
          type: "text",
          text: "Decide the session store, pick a surface, then open the PR.",
        },
      ],
    },
    {
      role: "assistant",
      status: { type: "requires-action", reason: "tool-calls" },
      content: [
        {
          type: "reasoning",
          text: "Three clarifying questions before wiring the store and opening the PR.",
        },
        storeQuestion,
        surfaceQuestion,
        notesQuestion,
      ],
      metadata: { custom: { turnId: QUESTIONS_TURN_ID } },
    },
  ],
};

/** Composer authorization banner (no in-thread tool park). */
const authorize: ThreadSample = {
  id: "authorize",
  label: "Authorize",
  durationEvents: [],
  waitingAction: {
    kind: "authorization",
    title: "Connect GitHub to continue.",
    detail:
      "Pearl needs access to open the pull request. Sign in, then return here.",
  },
  messages: [
    {
      role: "user",
      content: [{ type: "text", text: "Open the PR on GitHub." }],
    },
    {
      role: "assistant",
      status: { type: "requires-action", reason: "interrupt" },
      content: [
        {
          type: "text",
          text: "I can open the pull request once GitHub is connected.",
        },
      ],
      metadata: { custom: { turnId: "sample-authorize" } },
    },
  ],
};

/**
 * One natural conversation that surfaces every common thread card in order:
 * user bubble → Worked-for timeline → todos → write preview → task card →
 * approval → ask_question → markdown with citations → composer HITL.
 */
const gallery: ThreadSample = {
  id: "gallery",
  label: "All cards",
  durationEvents: durationEvents(GALLERY_TURN_ID, GALLERY_END),
  waitingAction: {
    kind: "approval",
    title: "The agent is paused until you respond.",
    prompt: "Deploy the timeline default to preview?",
    options: [
      { id: "approve", label: "Allow" },
      { id: "cancel", label: "Deny" },
    ],
  },
  messages: [
    {
      role: "user",
      content: [
        {
          type: "text",
          text: "Ship the timeline default, update the notes, and open a PR when you're ready.",
        },
      ],
    },
    {
      role: "assistant",
      status: { type: "requires-action", reason: "tool-calls" },
      content: [
        {
          type: "reasoning",
          text: "Read the current notes, patch them, run a quick check, delegate the PR wiring, then ask before deploying.",
        },
        toolCall("read_file", { filePath: "notes.md" }),
        toolCall("web_fetch", {
          url: "https://react.dev/reference/rsc",
        }),
        toolCall("web_search", { query: "react cache components" }),
        toolCall("bash", { command: "pnpm test" }),
        toolCall("create_issue", {
          title: "Timeline should default every tool",
          message: "Timeline should default every tool",
        }),
        toolCall(
          "todo",
          { todos: TODOS },
          { result: { todos: TODOS } },
        ),
        toolCall("write_file", {
          filePath: "notes.md",
          content:
            "# Notes\n\n- Timeline is the default tool row\n- Settled headers use past rollups (Edited, explored, ran)\n- Approvals, todos, and task cards stay as their own surfaces\n",
        }),
        toolCall(
          "coder",
          { message: "Wire isTimelineToolCall through the thread renderer and drop ToolGroup" },
          { toolCallId: "sample-coder-1" },
        ),
        approveConfirm,
        chooseQuestion,
        {
          type: "text",
          text: `Here's the layout after the change:

1. Timeline steps stay quiet under the settled activity header.
2. Todos, write previews, and task cards keep their own chrome.
3. Approvals and questions stay open until you answer.

See [1](https://react.dev/reference/rsc "React docs") and [2](https://docs.expo.dev "Expo docs") for the related docs.`,
        },
      ],
      metadata: { custom: { turnId: GALLERY_TURN_ID } },
    },
  ],
};

const oneRead: ThreadSample = {
  id: "one-read",
  label: "One read",
  durationEvents: [],
  messages: [
    {
      role: "user",
      content: [{ type: "text", text: "What's in notes.md?" }],
    },
    {
      role: "assistant",
      status: { type: "complete", reason: "stop" },
      content: [
        toolCall("read_file", { filePath: "notes.md" }),
        {
          type: "text",
          text: "notes.md is a short scratch pad with today's priorities.",
        },
      ],
      metadata: { custom: { turnId: "sample-one-read" } },
    },
  ],
};

const mixed: ThreadSample = {
  id: "mixed",
  label: "Mixed turn",
  durationEvents: durationEvents(MIXED_TURN_ID, MIXED_END),
  messages: [
    {
      role: "user",
      content: [
        {
          type: "text",
          text: "Review the timeline, check the docs, and open an issue.",
        },
      ],
    },
    {
      role: "assistant",
      status: { type: "complete", reason: "stop" },
      content: mixedContent,
      metadata: { custom: { turnId: MIXED_TURN_ID } },
    },
  ],
};

const IMAGINE_TURN_ID = "sample-imagine";
const IMAGINE_PROMPT =
  "Quiet coastal road at dusk, soft amber light, long shadows, photographic, 16:9";
const IMAGINE_IMAGE_URL =
  "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=1024&h=576&fit=crop";

/** Settled generate_image card — pair with Stream Replay → Imagine for live process. */
const imagine: ThreadSample = {
  id: "imagine",
  label: "Imagine",
  durationEvents: durationEvents(IMAGINE_TURN_ID, "2026-01-01T00:00:12.000Z"),
  messages: [
    {
      role: "user",
      content: [
        {
          type: "text",
          text: "Make a photo of a quiet coastal road at dusk, 16:9.",
        },
      ],
    },
    {
      role: "assistant",
      status: { type: "complete", reason: "stop" },
      content: [
        {
          type: "text",
          text: "Generating that now — coastal road at dusk, wide frame.",
        },
        toolCall(
          "generate_image",
          {
            prompt: IMAGINE_PROMPT,
            aspectRatio: "16:9",
          },
          {
            toolCallId: "sample-generate-image-1",
            result: {
              success: true,
              url: IMAGINE_IMAGE_URL,
              downloadUrl: IMAGINE_IMAGE_URL,
              pathname: "design/generated/coastal-road.png",
              contentType: "image/jpeg",
              model: "spacexai/grok-imagine-image-2.0",
              prompt: IMAGINE_PROMPT,
            },
          },
        ),
        {
          type: "text",
          text: "Here's the dusk coastal road — 16:9, soft amber light.",
        },
      ],
      metadata: { custom: { turnId: IMAGINE_TURN_ID } },
    },
  ],
};

const MARKDOWN_PARITY_TURN_ID = "sample-markdown-parity";
const MARKDOWN_PARITY_TEXT = `# Markdown parity check

This fixture exercises the mobile markdown renderer against web parity.

| Surface | Status | Notes |
| --- | --- | --- |
| Tables | Pending | Should render as a horizontal grid |
| Mermaid | Pending | Should render diagram block |
| Images | Pending | HTTPS image with fallback |

\`\`\`ts
type Status = "ok" | "warn";
const next: Status = "ok";
console.log("code block", next);
\`\`\`

\`\`\`mermaid
flowchart TD
  Start --> Parse
  Parse --> Render
  Render --> Done
\`\`\`

![Pearl screenshot](https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1200&q=80)

Citation chip demo: [1](https://react.dev/reference/react "React docs")

Workspace file link: [notes.md](file://notes.md)

Inline workspace path: \`notes/plan.md\`

- [x] task list item
- [ ] pending task item

> Blockquote text should keep chat bubble styling.

---

Regular **bold text** and a plain [https link](https://expo.dev).`;

const markdownParity: ThreadSample = {
  id: "markdown-parity",
  label: "Markdown parity",
  durationEvents: durationEvents(MARKDOWN_PARITY_TURN_ID, "2026-01-01T00:00:16.000Z"),
  messages: [
    {
      role: "user",
      content: [{ type: "text", text: "Show me a markdown parity fixture on mobile." }],
    },
    {
      role: "assistant",
      status: { type: "complete", reason: "stop" },
      content: [{ type: "text", text: MARKDOWN_PARITY_TEXT }],
      metadata: { custom: { turnId: MARKDOWN_PARITY_TURN_ID } },
    },
  ],
};

const FILE_CANVAS_TURN_ID = "sample-file-canvas";
const FILE_CANVAS_MD = `# Mobile canvas

Full-screen editable text while Pearl writes.

- Auto-opens on \`write_file\`
- Floating Ask Pearl composer
- Undo, redo, and copy
`;

/** Settled write_file card for the editable mobile canvas. */
const fileCanvas: ThreadSample = {
  id: "file-canvas",
  label: "File canvas",
  durationEvents: durationEvents(FILE_CANVAS_TURN_ID, "2026-01-01T00:00:14.000Z"),
  messages: [
    {
      role: "user",
      content: [
        {
          type: "text",
          text: "Write a short README for the mobile canvas.",
        },
      ],
    },
    {
      role: "assistant",
      status: { type: "complete", reason: "stop" },
      content: [
        {
          type: "text",
          text: "I'll draft `docs/mobile-canvas.md` now.",
        },
        toolCall(
          "write_file",
          {
            filePath: "docs/mobile-canvas.md",
            content: FILE_CANVAS_MD,
          },
          {
            toolCallId: "sample-write-file-canvas",
            result: {
              path: "docs/mobile-canvas.md",
              existed: false,
              persisted: true,
            },
          },
        ),
        {
          type: "text",
          text: "Saved the README — open it in the canvas to edit.",
        },
      ],
      metadata: { custom: { turnId: FILE_CANVAS_TURN_ID } },
    },
  ],
};

const CODER_TURN_ID = "sample-coder-handoff";
const CODER_CALL_ID = "sample-coder-drafts";
const coderResult = {
  handoff: {
    summary: "Drafts now survive a restart. All 12 tests passed.",
    repo: {
      owner: "fieldnote",
      name: "mobile",
      branch: "fix/restore-drafts",
      url: "https://github.example.invalid/fieldnote/mobile",
    },
    pullRequest: {
      number: 128,
      title: "Restore unsent drafts",
      draft: true,
      url: "https://github.example.invalid/fieldnote/mobile/pull/128",
    },
    files: [
      { path: "src/composer.tsx", additions: 14, deletions: 5 },
      { path: "src/drafts.ts", additions: 28, deletions: 0 },
      { path: "tests/drafts.test.ts", additions: 36, deletions: 0 },
    ],
    // A protected preview renders the real sign-in state without loading a WebView.
    preview: { url: "https://drafts.fieldnote.invalid", authWall: true, httpStatus: 401 },
  } satisfies CoderHandoff,
};

const coderHandoff: ThreadSample = {
  id: "coder-handoff",
  label: "Coder handoff",
  durationEvents: [
    { type: "delivery.consumed", data: { turnId: CODER_TURN_ID }, meta: { at: MIXED_START } },
    {
      type: "task.started",
      data: {
        turnId: CODER_TURN_ID,
        taskId: "sample-task-drafts",
        kind: "agent",
        name: "coder",
        startedBy: { callId: CODER_CALL_ID },
      },
      meta: { at: MIXED_START },
    },
    {
      type: "call.settled",
      data: { turnId: CODER_TURN_ID, callId: CODER_CALL_ID, output: coderResult },
      meta: { at: GALLERY_END },
    },
    { type: "turn.settled", data: { turnId: CODER_TURN_ID }, meta: { at: GALLERY_END } },
  ],
  messages: [
    {
      role: "user",
      content: "Fix the lost drafts bug in Fieldnote and open a draft PR.",
    },
    {
      role: "assistant",
      status: { type: "complete", reason: "stop" },
      metadata: { custom: { turnId: CODER_TURN_ID } },
      content: [
        toolCall("coder", { message: "Restore unsent drafts" }, {
          toolCallId: CODER_CALL_ID,
          result: coderResult,
        }),
        { type: "text", text: "Draft PR #128 is ready for review. Nothing has been merged." },
      ],
    },
  ],
};

const TALK_THROUGH_TURN_ID = "sample-showcase-talk-through";
const showcaseTalkThrough: ThreadSample = {
  id: "showcase-talk-through",
  label: "Talk it through",
  durationEvents: durationEvents(TALK_THROUGH_TURN_ID, "2026-12-13T15:00:08.000Z"),
  messages: [
    {
      role: "user",
      content: [
        {
          type: "text",
          text: "A brand offered $12k for 2 newsletter issues + 12-month paid ad usage rights. Should I counter or pass?",
        },
      ],
    },
    {
      role: "assistant",
      status: { type: "complete", reason: "stop" },
      content: [
        {
          type: "text",
          text: [
            "The base fee matches your rate card, but 12-month paid ad usage is usually priced separately at 1.5–2× the placement fee.",
            "",
            "- **Usage rights** — 12 months of paid whitelisting keeps your name in ad feeds long after the issue ships.",
            "- **Opportunity cost** — Category exclusivity locks you out of higher-fit Q1/Q2 tech briefs in your Pipeline.",
            "- **Runway upside** — Covers two full months of studio overhead if scoped cleanly to 90-day usage.",
            "",
            "> **Suggested counter**  \n> Counter at **$18k with 90-day paid usage** — or keep **$12k for organic newsletter placement only**.",
            "",
            "Do you want the cash locked in for Q1 runway, or would you rather keep the February slot open for a stronger brand fit?",
          ].join("\n"),
        },
      ],
      metadata: { custom: { turnId: TALK_THROUGH_TURN_ID } },
    },
  ],
};

const CONTRACT_PDF_TURN_ID = "sample-showcase-contract-pdf";
const showcaseContractPdf: ThreadSample = {
  id: "showcase-contract-pdf",
  label: "Contract PDF review",
  durationEvents: durationEvents(CONTRACT_PDF_TURN_ID, "2026-12-13T15:05:11.000Z"),
  messages: [
    {
      role: "user",
      attachments: [
        {
          id: "att-kanso-q1-pdf",
          type: "document",
          name: "Kanso_Sponsor_Agreement_Q1.pdf",
          contentType: "application/pdf",
          status: { type: "complete" },
          content: [
            {
              type: "text",
              text: "Kanso Sponsor Agreement Q1 (4 pages, 184 KB). §4.2 perpetual paid usage; §6.1 Net-60 payment; §8.3 6-month productivity software exclusivity.",
            },
          ],
        },
      ],
      content: [
        {
          type: "text",
          text: "Flag anything risky in this sponsorship contract and draft redlines.",
        },
      ],
    },
    {
      role: "assistant",
      status: { type: "complete", reason: "stop" },
      content: [
        {
          type: "text",
          text: [
            "Analyzed all 4 pages against your standard rate card.",
            "",
            "```spec",
            JSON.stringify({ op: "add", path: "/root", value: "card" }),
            JSON.stringify({
              op: "add",
              path: "/elements/card",
              value: {
                type: "Card",
                props: { title: null, description: null },
                children: ["review"],
              },
            }),
            JSON.stringify({
              op: "add",
              path: "/elements/review",
              value: {
                type: "DocumentReview",
                props: {
                  documentName: "Kanso_Sponsor_Agreement_Q1.pdf · 4 pages",
                  summary: "3 clauses to redline",
                  findings: [
                    {
                      severity: "high",
                      section: "§4.2",
                      title: "Perpetual paid ad usage",
                      detail:
                        "Grants paid-media rights forever with no renewal fee. Cap at 90 days.",
                    },
                    {
                      severity: "medium",
                      section: "§6.1",
                      title: "Net-60 payment terms",
                      detail:
                        "Your standard terms are 50% on signature, balance Net-15.",
                    },
                    {
                      severity: "medium",
                      section: "§8.3",
                      title: "Broad software exclusivity",
                      detail:
                        "Blocks all productivity sponsors for 6 mo. Narrow to 30 days.",
                    },
                  ],
                  suggestedLanguageLabel: "Ready-to-send redline language",
                  suggestedLanguage:
                    "Usage is limited to organic channels plus 90 days of paid promotion. Payment is 50% on signature, 50% Net-15.",
                  followUpLabel: "Draft redline email",
                  followUpMessage:
                    "Draft a polite email to Kanso with these redlines.",
                },
              },
            }),
            "```",
          ].join("\n"),
        },
      ],
      metadata: { custom: { turnId: CONTRACT_PDF_TURN_ID } },
    },
  ],
};

const INBOX_APPROVAL_TURN_ID = "sample-showcase-inbox-approval";
const showcaseInboxApproval: ThreadSample = {
  id: "showcase-inbox-approval",
  label: "Inbox approval",
  durationEvents: durationEvents(INBOX_APPROVAL_TURN_ID, "2026-12-13T15:10:09.000Z"),
  waitingAction: {
    kind: "approval",
    title: "Save 1 Gmail draft & archive 9 newsletters",
    prompt: "Save 1 Gmail draft & archive 9 newsletters",
    detail:
      "Nothing is sent or archived without your approval. You can review the draft before sending.",
    options: [
      { id: "allow", label: "Allow" },
      { id: "deny", label: "Deny" },
    ],
  },
  messages: [
    {
      role: "user",
      content: [
        {
          type: "text",
          text: "Triage my unread Gmail, archive newsletters, and draft replies for anything urgent.",
        },
      ],
    },
    {
      role: "assistant",
      status: { type: "complete", reason: "stop" },
      content: [
        {
          type: "text",
          text: [
            "Checked 14 unread threads — queued 9 promos to archive and drafted a reply for Sara in your voice:",
            "",
            "```spec",
            JSON.stringify({ op: "add", path: "/root", value: "card" }),
            JSON.stringify({
              op: "add",
              path: "/elements/card",
              value: {
                type: "Card",
                props: { title: null, description: null },
                children: ["draft"],
              },
            }),
            JSON.stringify({
              op: "add",
              path: "/elements/draft",
              value: {
                type: "EmailDraft",
                props: {
                  to: "sara@calmtools.co",
                  cc: null,
                  bcc: null,
                  subject: "Re: Field Notes × Calm Tools feature",
                  body: "Hi Sara — thanks for featuring Fieldnote! Attached are two fresh v1.8 shots showing offline sync and our new daily log. Happy to hop on a quick call Thursday if helpful.",
                  accountId: "elena-work",
                  threadId: "thr_calmtools_42",
                },
              },
            }),
            "```",
          ].join("\n"),
        },
      ],
      metadata: { custom: { turnId: INBOX_APPROVAL_TURN_ID } },
    },
  ],
};

/** Blank thread for new-chat composer / keyboard seed checks. */
const empty: ThreadSample = {
  id: "empty",
  label: "Empty",
  durationEvents: [],
  messages: [],
};

export const THREAD_SAMPLES: readonly ThreadSample[] = [
  empty,
  approve,
  coderHandoff,
  choose,
  ask,
  questions,
  authorize,
  gallery,
  oneRead,
  mixed,
  imagine,
  markdownParity,
  fileCanvas,
  showcaseTalkThrough,
  showcaseContractPdf,
  showcaseInboxApproval,
  ...IMPORTED_THREAD_SAMPLES,
  ...ANSWER_THREAD_SAMPLES,
];

export function threadSamplesForGroup(
  group: ThreadSampleGroup = "default",
): readonly ThreadSample[] {
  return THREAD_SAMPLES.filter((sample) => (sample.group ?? "default") === group);
}

export function threadSample(id: ThreadSampleId): ThreadSample {
  return THREAD_SAMPLES.find((sample) => sample.id === id) ?? approve;
}
