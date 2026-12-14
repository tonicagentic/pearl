/* eslint-disable import/first, @typescript-eslint/no-require-imports */
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

jest.mock("uniwind", () => ({
  useCSSVariable: () => "#111111",
  withUniwind: (Component: unknown) => Component,
}));

jest.mock("@/src/navigation-theme", () => ({
  usePearlHairlineBorder: () => "#E5E5EA",
  usePearlScreenBackground: () => "#F7F7F8",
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

jest.mock("@/components/assistant-ui/elements/surfaces", () => ({
  mono: "",
  paper: "",
  stepEnter: undefined,
  ThinkingStatesLabel: () => null,
  useMotion: () => false,
}));

jest.mock("@/components/settings/sheet-scaffold", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    SheetScaffold: ({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) =>
      React.createElement(View, null, children, footer ?? null),
  };
});

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { IconButton } from "@/components/ui/icon-button";
import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";
import { Section } from "@/components/ui/section";
import { PillChip } from "@/components/ui/pill-chip";
import {
  SettingsButton,
  SettingsFormText,
  SettingsPicker,
  SettingsSecureField,
} from "@/components/ui/settings-form";
import { TextField } from "@/components/ui/text-field";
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

  test("SettingsButton presses and forwards testID", async () => {
    const onPress = jest.fn();
    const { getByTestId } = await render(
      <SettingsButton
        label="Save"
        testID="e2e-save"
        onPress={onPress}
      />,
    );
    fireEvent.press(getByTestId("e2e-save"));
    expect(onPress).toHaveBeenCalled();
  });

  test("SettingsFormText marks destructive tone as an alert", async () => {
    const { getByRole } = await render(
      <SettingsFormText tone="destructive" testID="e2e-error">
        Bad password
      </SettingsFormText>,
    );
    expect(getByRole("alert")).toBeTruthy();
  });

  test("SettingsPicker selects an option by label", async () => {
    const onSelectionChange = jest.fn();
    const { getByText } = await render(
      <SettingsPicker
        label="Theme"
        selection="System"
        options={["System", "Light", "Dark"]}
        onSelectionChange={onSelectionChange}
      />,
    );
    fireEvent.press(getByText("Dark"));
    expect(onSelectionChange).toHaveBeenCalledWith("Dark");
  });

  test("SettingsSecureField exposes its Maestro testID", async () => {
    const { getByTestId } = await render(
      <SettingsSecureField
        label="Password"
        value=""
        onChangeText={() => {}}
        testID="e2e-current-password"
      />,
    );
    expect(getByTestId("e2e-current-password")).toBeTruthy();
  });

  test("Card and Badge render content", async () => {
    const { getByText } = await render(
      <Card>
        <Badge label="Synced" tone="success" />
      </Card>,
    );
    expect(getByText("Synced")).toBeTruthy();
  });

  test("Button supports destructive variant and triggers onPress", async () => {
    const onPress = jest.fn();
    const { getByRole } = await render(
      <Button
        label="Delete"
        variant="destructive"
        size="sm"
        onPress={onPress}
      />,
    );
    fireEvent.press(getByRole("button", { name: "Delete" }));
    expect(onPress).toHaveBeenCalled();
  });

  test("IconButton exposes accessibilityLabel and handles press", async () => {
    const onPress = jest.fn();
    const { getByRole } = await render(
      <IconButton
        label="Close sheet"
        variant="muted"
        shape="circle"
        size="sm"
        onPress={onPress}
      />,
    );
    fireEvent.press(getByRole("button", { name: "Close sheet" }));
    expect(onPress).toHaveBeenCalled();
  });

  test("TextField renders label and error copy", async () => {
    const { getByText } = await render(
      <TextField
        label="Title"
        error="Required"
        multiline
        value=""
        onChangeText={() => {}}
      />,
    );
    expect(getByText("Title")).toBeTruthy();
    expect(getByText("Required")).toBeTruthy();
  });

  test("EmptyState renders hub variant with title, description, and CTA", async () => {
    const onPress = jest.fn();
    const { getByText, getByRole } = await render(
      <EmptyState
        title="No projects yet"
        description="Create your first project."
        action={{ label: "New Project", onPress }}
      />,
    );
    expect(getByText("No projects yet")).toBeTruthy();
    expect(getByText("Create your first project.")).toBeTruthy();
    fireEvent.press(getByRole("button", { name: "New Project" }));
    expect(onPress).toHaveBeenCalled();
  });

  test("ErrorState renders retry button and alert role", async () => {
    const onRetry = jest.fn();
    const { getByRole, getByText } = await render(
      <ErrorState
        title="Could not load"
        message="Server unavailable"
        onRetry={onRetry}
      />,
    );
    expect(getByRole("alert")).toBeTruthy();
    expect(getByText("Server unavailable")).toBeTruthy();
    fireEvent.press(getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalled();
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

  test("shows no chevron when not pressable", async () => {
    const { queryByText } = await render(
      <TaskCard label="Standalone" state="done" />,
    );
    expect(queryByText("›")).toBeNull();
  });
});
