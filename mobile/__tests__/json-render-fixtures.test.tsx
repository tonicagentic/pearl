import {
  ActionProvider,
  Renderer,
  StateProvider,
  VisibilityProvider,
} from "@json-render/react-native";
import { render } from "@testing-library/react-native";
import { WebView } from "react-native-webview";

import { SubagentRunsProvider, TaskGroup } from "@/components/assistant-ui/elements/task-card.aui";
import { chatRegistry } from "@/components/json-render/registry";
import { parseInlineSpec } from "@/lib/json-render/inline-spec";
import { EveEventsProvider } from "@/src/chat/eve-events";
import { threadSample } from "@/src/thread-samples";
import {
  ANSWER_THREAD_SAMPLES,
  type AnswerThreadSample,
} from "@/src/thread-samples-answers";

// Keep the card implementations, including their media wrappers, in the tree.
// Only the device players, image loader and browser should see remote sources.
jest.mock("expo-image", () => ({ Image: "Image" }));
jest.mock("expo-video", () => ({
  VideoView: "VideoView",
  useVideoPlayer: () => ({
    status: "readyToPlay",
    addListener: () => ({ remove: () => {} }),
  }),
}));
jest.mock("expo-audio", () => ({
  useAudioPlayer: () => ({}),
  useAudioPlayerStatus: () => ({ playing: false, currentTime: 0, duration: 0 }),
}));
jest.mock("react-native-webview", () => ({ WebView: jest.fn(() => null) }));
// Native glyph packages are ESM-only; no text should come from an icon.
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("uniwind", () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => "#111111",
}));
jest.mock("@/src/eve-transport", () => ({
  AGENT_URL: "https://agent.invalid",
  getAuthCookie: () => null,
}));

// Supply only the message/store inputs to the production delegation lane.
const mockCoderSample = threadSample("coder-handoff");
// Shared subagent-row resolves a separate ESM copy from the parent workspace.
jest.mock(require.resolve("eve/events", { paths: [`${__dirname}/../../lib`] }), () => ({
  runs: () => [],
}));
jest.mock("@assistant-ui/react-native", () => ({
  useAuiState: (select: (state: { message: { parts: unknown } }) => unknown) =>
    select({ message: { parts: mockCoderSample.messages[1]!.content } }),
}));
jest.mock("@/src/chat-context", () => ({
  useActiveChat: () => ({
    store: { subscribe: () => () => {}, snapshot: { status: "idle" } },
  }),
}));

// Check content from the actual child, never the surrounding prose or Card title.
const visibleText: Record<AnswerThreadSample["id"], string> = {
  "answer-web": "Breville Bambino Plus review",
  "answer-location": "1 Ferry Building, San Francisco",
  "answer-places": "Blue Bottle",
  "answer-products": "Nike Pegasus 41",
  "answer-brief": "West Coast port talks extend overnight",
  "answer-entry": "Roman pasta",
  "answer-pronounce": "KAH-cho eh PEH-peh",
  "answer-phrase": "ありがとうございます",
  "answer-chord": "G major",
  "answer-theory": "I–V–vi–IV in C major",
  "answer-votes": "Inland Empire",
  "answer-table": "ThermoJet",
  "answer-explain": "Starch in the water",
  "answer-recipe": "200 g spaghetti",
  "answer-chart": "Runs this week",
  "answer-spec": "1,000,000 tokens",
  "answer-mermaid": "Checkout",
  "answer-flight": "UA 872",
  "answer-event": "Conference Room B",
  "answer-create-event": "Design review",
  "answer-goal-definition": "Walk 3× a week",
  "answer-goal-list": "Ship dark mode",
  "answer-booking": "State Bird Provisions",
  "answer-email-message": "March services",
  "answer-email-list": "Invoice #4821 for March",
  "answer-email-draft": "Thanks for today",
  "answer-email-batch": "Weekly digest",
  "answer-surf": "Ocean Beach",
  "answer-surf-pick": "Cleanest face",
  "answer-snow": "Packed powder",
  "answer-mountain-pick": "Closest fresh snow",
  "answer-daily": "Markets open mixed",
  "answer-video": "Big Buck Bunny",
  "answer-vercel-project": "tonicagentic",
  "answer-vercel-project-list": "tempo",
  "answer-deploy": "feat/answer-cards",
  "answer-deploy-list": "feat/broken",
  "answer-pr": "Add devops answer cards",
  "answer-pr-list": "Add devops answer cards",
  "answer-issue": "Neon branch pick card",
  "answer-issue-list": "Neon branch pick card",
  "answer-neon-project": "aws-us-west-2",
  "answer-neon-branch": "preview/feat-cards",
  "answer-schema": "session",
  "answer-ship": "feat/devops-cards",
  "answer-env-names": "DATABASE_URL",
  "answer-domains": "pearl.tonicagentic.com",
  "answer-slow-queries": "SELECT * FROM session",
  "answer-repo-pick": "Owns Pearl chat UI",
  "answer-project-pick": "Production Pearl deployment",
  "answer-neon-branch-pick": "Isolated schema changes",
  "answer-photo-edit": "Exposure",
  "answer-music-prod": "Kick",
  "answer-storyboard": "Logo hold",
  "answer-indicator": "CO₂ emissions per capita",
  "answer-slides": "Pearl launch",
  "answer-pdf": "W3C dummy PDF",
  "answer-chess": "Open Sicilian",
  "answer-terminal": "pnpm vitest run composer",
  "answer-audio": "Pearl sting",
  "answer-model3d": "Damaged Helmet",
  "answer-web-preview": "example.com",
  "answer-timeline": "Code freeze",
  "answer-comparison": "Branching",
  "answer-math": "Move the constant",
  "answer-score": "Clarity",
  "answer-action-brief": "Kanso Q1 sponsor redlines",
  "answer-document-review": "Perpetual paid ad usage",
  "answer-shortlist": "Claire Sato",
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(globalThis, "fetch").mockImplementation(() => {
    throw new Error("Unexpected network request during fixture rendering");
  });
  jest.spyOn(console, "error");
});

afterEach(() => {
  try {
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  } finally {
    jest.restoreAllMocks();
  }
});

test("the completed coder task renders its handoff without loading a live preview", async () => {
  const { getByText } = await render(
    <EveEventsProvider events={mockCoderSample.durationEvents}>
      <SubagentRunsProvider>
        <TaskGroup group={{ indices: [0] }} />
      </SubagentRunsProvider>
    </EveEventsProvider>,
  );
  expect(getByText("Restore unsent drafts")).toBeVisible();
  expect(getByText("Drafts now survive a restart. All 12 tests passed.")).toBeVisible();
  expect(getByText("tests/drafts.test.ts")).toBeVisible();
  expect(getByText("fieldnote/mobile")).toBeVisible();
  expect(getByText("#128 Restore unsent drafts")).toBeVisible();
  expect(getByText(/Preview requires sign-in/)).toBeVisible();
  expect(WebView).not.toHaveBeenCalled();
});

test("every answer fixture is reachable by ID and has a content assertion", () => {
  expect(ANSWER_THREAD_SAMPLES).toHaveLength(69);
  expect(ANSWER_THREAD_SAMPLES.map(({ id }) => id).sort()).toEqual(
    Object.keys(visibleText).sort(),
  );
  for (const sample of ANSWER_THREAD_SAMPLES) {
    expect(threadSample(sample.id)).toBe(sample);
  }
});

test.each(ANSWER_THREAD_SAMPLES)(
  "renders $id through the native chat registry",
  async ({ id, messages }) => {
    const reply = messages.find((message) => message.role === "assistant");
    const { spec } = parseInlineSpec(reply?.content[0]?.text ?? "", { complete: true });
    if (!spec) throw new Error(`Missing inline spec: ${id}`);
    for (const element of Object.values(spec.elements)) {
      expect(chatRegistry).toHaveProperty(element.type);
    }

    const { getAllByText } = await render(
      <StateProvider initialState={spec.state ?? {}}>
        <VisibilityProvider>
          <ActionProvider handlers={{ reply: jest.fn() }}>
            <Renderer
              spec={spec}
              registry={chatRegistry}
              includeStandard={false}
              loading={false}
            />
          </ActionProvider>
        </VisibilityProvider>
      </StateProvider>,
    );
    expect(getAllByText(visibleText[id], { exact: false })[0]).toBeVisible();
  },
);
