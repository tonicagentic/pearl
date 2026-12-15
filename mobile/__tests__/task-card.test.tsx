/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import { render } from "@testing-library/react-native";
import React from "react";

jest.mock("uniwind", () => ({
  useCSSVariable: () => "#111111",
  withUniwind: (Component: unknown) => Component,
}));

jest.mock("@/components/ui/icons", () => {
  const React = require("react");
  const StubIcon = React.forwardRef(() => null);
  StubIcon.displayName = "StubIcon";
  return new Proxy(
    {},
    {
      get: (_target, name) => {
        if (typeof name !== "string") return undefined;
        if (name === "__esModule") return false;
        return StubIcon;
      },
    },
  );
});

jest.mock("react-native-reanimated", () => {
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: { View },
  };
});

jest.mock("@/components/assistant-ui/elements/surfaces", () => {
  const React = require("react");
  const { Text } = require("react-native");
  return {
    mono: "",
    paper: "",
    stepEnter: undefined,
    ShimmerLabel: ({ children }: { children: string }) =>
      React.createElement(Text, { testID: "task-activity" }, children),
    useMotion: () => false,
  };
});

import { TaskCard } from "@/components/assistant-ui/elements/task-card";

describe("TaskCard", () => {
  test("renders live subagent activity without infinite re-render loops", async () => {
    const { getByTestId, rerender, queryByTestId } = await render(
      <TaskCard
        label="Researching options"
        meta="researcher"
        activity="Working…"
        state="working"
        startedAt={Date.now()}
      />,
    );

    expect(getByTestId("task-activity").props.children).toBe("Working…");

    // Holds sticky activity when activity momentarily drops while still live.
    await rerender(
      <TaskCard
        label="Researching options"
        meta="researcher"
        activity={undefined}
        state="working"
        startedAt={Date.now()}
      />,
    );
    expect(getByTestId("task-activity").props.children).toBe("Working…");

    // Updates cleanly to a new live activity label.
    await rerender(
      <TaskCard
        label="Researching options"
        meta="researcher"
        activity="Reading docs"
        state="working"
        startedAt={Date.now()}
      />,
    );
    expect(getByTestId("task-activity").props.children).toBe("Reading docs");

    // Clears activity once settled.
    await rerender(
      <TaskCard
        label="Researching options"
        meta="researcher"
        activity={undefined}
        state="done"
        startedAt={Date.now()}
      />,
    );
    expect(queryByTestId("task-activity")).toBeNull();
  });
});
