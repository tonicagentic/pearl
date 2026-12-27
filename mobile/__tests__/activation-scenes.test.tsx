import { fireEvent, render } from "@testing-library/react-native";

jest.mock("uniwind", () => ({
  useCSSVariable: () => undefined,
  withUniwind: <T,>(component: T) => component,
}));

import {
  NameScene,
  UpgradeScene,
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

  test("upgrade scene shows the plan and the free option", async () => {
    const view = await render(
      <UpgradeScene error={null} includeAppleDisclosure={false} />,
    );
    expect(view.getByText("Prefer to start free?")).toBeTruthy();
    expect(view.getByText("$29.99")).toBeTruthy();
  });
});
