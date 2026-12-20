import { render } from "@testing-library/react-native";
import React from "react";

import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback";

// Keep the real receipt, watch stack and approval controls. Stub transports
// and unrelated native media so no deployment or child session is needed.
jest.mock("@assistant-ui/react-native", () => ({ toolApprovalAcceptsText: () => false }));
jest.mock("@/src/workspace-context", () => ({ useWorkspaceOptional: () => null }));
jest.mock("@/src/eve-transport", () => ({ AGENT_URL: "", getAuthCookie: () => null }));
jest.mock("../../lib/watch/client", () => ({
  ...jest.requireActual("../../lib/watch/client"),
  fetchWatchSnapshot: jest.fn().mockRejectedValue(new Error("offline")),
}));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("@/components/ui/text", () => ({ Text: jest.requireActual("react-native").Text }));
jest.mock("@/components/ui/image", () => ({}));
jest.mock("@/src/answer-https", () => ({}));
jest.mock("@/components/assistant-ui/elements/generate-image-tool", () => ({}));
jest.mock("@/components/assistant-ui/elements/generate-svg-tool", () => ({}));
jest.mock("@/components/assistant-ui/elements/writing-file-card", () => ({}));
jest.mock("@/components/assistant-ui/elements/file-tree", () => ({}));
jest.mock("@/components/assistant-ui/elements/job-progress", () => ({}));
jest.mock("@/components/assistant-ui/elements/link-preview", () => ({}));
jest.mock("@/components/assistant-ui/elements/media-player", () => ({}));
jest.mock("@/components/assistant-ui/elements/web-preview", () => ({}));
jest.mock("@/components/assistant-ui/elements/drive-file-card", () => ({
  DriveFileCard: () => null,
}));

const part = {
  type: "tool-call",
  toolCallId: "root-call",
  toolName: "vercel__create_deployment",
  status: { type: "complete" },
  args: {},
  argsText: "{}",
  result: { id: "dpl_test", readyState: "BUILDING" },
  addResult: jest.fn(),
  respondToApproval: jest.fn(),
  resume: jest.fn(),
} as const;

it("renders a root handoff summary without a task provider", async () => {
  const view = await render(
    <ToolFallback
      {...part}
      toolName="report_handoff"
      result={{ status: "ok", handoff: { summary: "Updated navigation" } }}
    />,
  );
  expect(view.getByText("Updated navigation")).toBeTruthy();
});

it("keeps approval controls until a deployment has been approved", async () => {
  const approval = { id: "approval", prompt: "Deploy this build?" };
  const view = await render(
    <ToolFallback
      {...part}
      status={{ type: "requires-action", reason: "tool-calls" }}
      approval={approval}
    />,
  );
  expect(view.getByText(approval.prompt)).toBeTruthy();
  expect(view.getByText("Allow")).toBeTruthy();
  expect(view.getByText("Deny")).toBeTruthy();
  expect(view.queryByTestId("deploy-watch-vercel")).toBeNull();

  await view.rerender(<ToolFallback {...part} approval={{ ...approval, approved: true }} />);
  expect(view.getByText("Approved")).toBeTruthy();
  expect(view.getByTestId("deploy-watch-vercel")).toBeTruthy();
  expect(view.getByText("Building")).toBeTruthy();
  expect(view.queryByText("Allow")).toBeNull();
});
