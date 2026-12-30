import { fireEvent, render } from "@testing-library/react-native";

import { CharacterEditor } from "@/components/pearl-character/character-editor";
import { usePearlCharacter } from "@/components/pearl-character/provider";
import { defaultCharacter } from "@/lib/pearl-character/config";

// Match Metro's React resolution for hooks in the shared web tree.
jest.mock(require.resolve("react", { paths: [__dirname + "/../../lib"] }), () =>
  jest.requireActual("react"));

jest.mock("uniwind", () => ({
  useCSSVariable: () => undefined,
  withUniwind: <T,>(component: T) => component,
}));
jest.mock("@/components/pearl-character/provider", () => ({
  usePearlCharacter: jest.fn(),
}));
jest.mock("@/components/pearl-character/pearl-character", () => ({
  PearlCharacter: () => null,
}));

const source = {
  seed: 1,
  character: defaultCharacter,
  error: null,
  loading: false,
  refresh: jest.fn(),
  save: jest.fn(),
};
const actions = { onSave: jest.fn(), onCancel: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(usePearlCharacter).mockReturnValue(source);
  source.save.mockResolvedValue(true);
});

test("retry uses the loaded character, not the initial fallback", async () => {
  jest.mocked(usePearlCharacter).mockReturnValue({ ...source, error: "Offline" });
  const view = await render(<CharacterEditor {...actions} />);
  expect(view.queryByLabelText("Sage")).toBeNull();
  await fireEvent.press(view.getByLabelText("Try again"));
  expect(source.refresh).toHaveBeenCalledTimes(1);
  jest.mocked(usePearlCharacter).mockReturnValue({
    ...source,
    character: { ...defaultCharacter, glasses: true, personality: "playful" },
  });
  await view.rerender(<CharacterEditor {...actions} />);
  await fireEvent.press(view.getByLabelText("Sage"));
  expect(view.queryByLabelText("Shape")).toBeNull();
  await fireEvent.press(view.getByLabelText("Accessories"));
  for (const name of ["Crown", "Cat ears", "Sprout", "Cowboy hat"]) {
    await fireEvent.press(view.getByLabelText(`Headwear: ${name}`));
    expect(view.getByLabelText(`Headwear: ${name}`)).toBeChecked();
  }
  await fireEvent.press(view.getByLabelText("Save"));
  expect(source.save).toHaveBeenCalledWith({
    ...defaultCharacter, color: "sage", glasses: true, personality: "playful", headwear: "cowboy",
  });
  expect(actions.onSave).toHaveBeenCalledTimes(1);
});

test("accessories combine independently, and a failed save keeps the draft", async () => {
  source.save.mockResolvedValueOnce(false);
  const view = await render(<CharacterEditor {...actions} onboarding />);
  await fireEvent.press(view.getByLabelText("Accessories"));
  await fireEvent.press(view.getByLabelText("Headwear: Beanie"));
  await fireEvent.press(view.getByLabelText("Glasses: Round"));
  await fireEvent.press(view.getByLabelText("Headwear: None"));
  await fireEvent.press(view.getByLabelText("Continue"));
  expect(actions.onSave).not.toHaveBeenCalled();
  jest.mocked(usePearlCharacter).mockReturnValue({ ...source, error: "Save failed" });
  await view.rerender(<CharacterEditor {...actions} onboarding />);
  expect(view.getByText("Save failed")).toBeTruthy();
  await fireEvent.press(view.getByLabelText("Continue"));
  expect(source.save).toHaveBeenNthCalledWith(2, {
    ...defaultCharacter, glasses: true,
  });
  expect(actions.onSave).toHaveBeenCalledTimes(1);
});

test("reset stays local, and skipping or cancelling never saves", async () => {
  const view = await render(<CharacterEditor {...actions} />);
  await fireEvent.press(view.getByLabelText("Blush"));
  await fireEvent.press(view.getByLabelText("Reset"));
  expect(view.getByText("Ivory")).toBeTruthy();
  await fireEvent.press(view.getByLabelText("Cancel"));
  jest.mocked(usePearlCharacter).mockReturnValue({ ...source, seed: 2, loading: true });
  await view.rerender(<CharacterEditor {...actions} onboarding />);
  await fireEvent.press(view.getByLabelText("Skip"));
  expect(actions.onCancel).toHaveBeenCalledTimes(2);
  expect(source.save).not.toHaveBeenCalled();
});
