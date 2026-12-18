import {
  cleanup,
  fireEvent,
  render,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import React from "react";

import { WaitingActionCard } from "@/components/assistant-ui/elements/waiting-action-card";

afterEach(() => {
  cleanup();
});

describe("HITL optimistic response", () => {
  test("approval hides on tap and restores with an error when submit fails", async () => {
    let fail!: (cause: Error) => void;
    const onRespond = jest.fn(
      () => new Promise<void>((_resolve, reject) => { fail = reject; }),
    );
    const view = await render(
      <WaitingActionCard
        action={{
          kind: "approval",
          interactionId: "approval-1",
          title: "The agent is paused until you respond.",
          prompt: "Run the deployment?",
          options: [
            { id: "approve", label: "Allow" },
            { id: "deny", label: "Deny" },
          ],
          onRespond,
        }}
      />,
    );

    fireEvent.press(view.getByTestId("waiting-action-option-approve"));
    await waitFor(() => {
      expect(view.queryByTestId("waiting-action-card")).toBeNull();
    });

    fail(new Error("Could not reach Pearl."));
    await waitFor(() => {
      expect(view.getByTestId("waiting-action-card")).toBeTruthy();
    });
    expect(view.getByText("Could not reach Pearl.")).toBeTruthy();
  });

  test("final question answer hides on submit and restores on failure", async () => {
    let fail!: (cause: Error) => void;
    const onRespond = jest.fn(
      () => new Promise<void>((_resolve, reject) => { fail = reject; }),
    );
    const user = userEvent.setup();
    const view = await render(
      <WaitingActionCard
        action={{
          kind: "questions",
          items: [
            {
              id: "q-final",
              prompt: "Ship this change?",
              options: [
                { id: "yes", label: "Yes" },
                { id: "no", label: "No" },
              ],
              allowFreeform: false,
            },
          ],
          onRespond,
        }}
      />,
    );

    fireEvent.press(view.getByTestId("waiting-action-option-yes"));
    await waitFor(() => {
      expect(view.getByTestId("waiting-action-send")).toBeEnabled();
    });
    await user.press(view.getByTestId("waiting-action-send"));
    await waitFor(() => {
      expect(view.queryByTestId("waiting-action-card")).toBeNull();
    });

    fail(new Error("Answer not sent."));
    await waitFor(() => {
      expect(view.getByTestId("waiting-action-card")).toBeTruthy();
    });
    expect(view.getByText("Answer not sent.")).toBeTruthy();
  });
});
