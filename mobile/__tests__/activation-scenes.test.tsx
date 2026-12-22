import { fireEvent, render } from "@testing-library/react-native";

jest.mock("uniwind", () => ({
  useCSSVariable: () => undefined,
  withUniwind: <T,>(component: T) => component,
}));

import {
  FocusScene,
  NameScene,
  TourScene,
  UpgradeScene,
  WelcomeScene,
} from "@/components/onboarding/activation-scenes";

describe("activation scenes", () => {
  test("name scene keeps validation attached to the field", async () => {
    const onChangeName = jest.fn();
    const onSubmit = jest.fn();
    const view = await render(
      <NameScene
        name=""
        error="Enter the name you’d like Pearl to use."
        disabled={false}
        onChangeName={onChangeName}
        onSubmit={onSubmit}
      />,
    );

    expect(view.getByText("What should Pearl call you?")).toBeTruthy();
    expect(
      view.getByText("Enter the name you’d like Pearl to use."),
    ).toBeTruthy();
    await fireEvent.changeText(view.getByLabelText("Your name"), "Alex");
    expect(onChangeName).toHaveBeenCalledWith("Alex");
  });

  test("welcome uses the saved name", async () => {
    const view = await render(<WelcomeScene name="Alex" />);
    expect(view.getByText("Nice to meet you, Alex")).toBeTruthy();
  });

  test("focus choices expose stable checkbox state and callbacks", async () => {
    const onToggle = jest.fn();
    const view = await render(
      <FocusScene selected={new Set(["planning"])} onToggle={onToggle} />,
    );

    const planning = view.getByLabelText(
      "Plan and organize. Priorities, routines, and decisions",
    );
    expect(planning.props.accessibilityState).toEqual({ checked: true });
    await fireEvent.press(
      view.getByLabelText(
        "Research and decide. Grounded research and clear tradeoffs",
      ),
    );
    expect(onToggle).toHaveBeenCalledWith("research");
  });

  test("tour and upgrade copy contain no example prompts", async () => {
    const view = await render(<TourScene index={0} />);
    expect(view.getByText("Bring anything into focus")).toBeTruthy();
    await view.rerender(<TourScene index={2} />);
    expect(view.getByText("A partner that remembers")).toBeTruthy();
    await view.rerender(
      <UpgradeScene error={null} includeAppleDisclosure={false} />,
    );
    expect(view.getByText("Prefer to start free?")).toBeTruthy();
    expect(view.getByText("$29.99")).toBeTruthy();
  });
});
