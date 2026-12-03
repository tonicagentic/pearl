/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

jest.mock("uniwind", () => ({
  useCSSVariable: () => "#111111",
}));

jest.mock("lucide-react-native", () => {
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

jest.mock("@/components/assistant-ui/elements/surfaces", () => ({
  mono: "",
  paper: "",
  stepEnter: undefined,
  ThinkingStatesLabel: () => null,
  useMotion: () => false,
}));

import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";
import { Section } from "@/components/ui/section";
import { PillChip } from "@/components/ui/pill-chip";
import { TaskCard } from "@/components/assistant-ui/elements/task-card";
import { Text } from "@/components/ui/text";

describe("shared UI primitives", () => {
  test("SettingsCard renders children", async () => {
    const { getByText } = await render(
      <SettingsCard>
        <Text>inside-card</Text>
      </SettingsCard>,
    );
    expect(getByText("inside-card")).toBeTruthy();
  });

  test("Section renders the title and wraps children in a SettingsCard", async () => {
    const { getByText } = await render(
      <Section title="Plugins">
        <Text>plugin-copy</Text>
      </Section>,
    );
    expect(getByText("Plugins")).toBeTruthy();
    expect(getByText("plugin-copy")).toBeTruthy();
  });

  test("SettingsRow renders label and detail, and presses when onPress is set", async () => {
    const onPress = jest.fn();
    const { getByText, getByRole } = await render(
      <SettingsRow label="Gmail" detail="Connected" onPress={onPress} />,
    );
    expect(getByText("Gmail")).toBeTruthy();
    expect(getByText("Connected")).toBeTruthy();
    fireEvent.press(getByRole("button"));
    expect(onPress).toHaveBeenCalled();
  });

  test("SettingsRow omits the chevron when there is no onPress", async () => {
    const { queryByText } = await render(<SettingsRow label="Static row" />);
    expect(queryByText("›")).toBeNull();
  });

  test("PillChip renders its label and reports presses", async () => {
    const onPress = jest.fn();
    const { getByText } = await render(
      <PillChip label="All" selected={false} onPress={onPress} />,
    );
    expect(getByText("All")).toBeTruthy();
    fireEvent.press(getByText("All"));
    expect(onPress).toHaveBeenCalled();
  });
});

describe("TaskCard", () => {
  test("renders label, meta, and result copy", async () => {
    const { getByText } = await render(
      <TaskCard
        label="Review the plan"
        meta="reviewer"
        state="done"
        result="Approved"
      />,
    );
    expect(getByText("Review the plan")).toBeTruthy();
    expect(getByText("reviewer")).toBeTruthy();
    expect(getByText("Approved")).toBeTruthy();
  });

  test("opens the subagent when the header is pressed", async () => {
    const onPress = jest.fn();
    const { getByRole } = await render(
      <TaskCard
        label="Review the plan"
        meta="reviewer"
        state="working"
        onPress={onPress}
      />,
    );
    fireEvent.press(getByRole("button"));
    expect(onPress).toHaveBeenCalled();
  });

  test("shows no chevron when not pressable or expandable", async () => {
    const { queryByText } = await render(
      <TaskCard label="Standalone" state="done" />,
    );
    expect(queryByText("›")).toBeNull();
  });
});
