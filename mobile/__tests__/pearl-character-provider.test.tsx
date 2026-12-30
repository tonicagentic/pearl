import { act, render } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";

import { PearlCharacterProvider, usePearlCharacter } from "@/components/pearl-character/provider";
import { characterSeed, defaultCharacter, type Character } from "@/lib/pearl-character/config";
import { authedFetch } from "@/src/http";

jest.mock("@/src/http", () => ({ authedFetch: jest.fn() }));

function response(character: Character) {
  return { ok: true, json: async () => ({ character }) } as Response;
}

test("the mobile provider refreshes on foreground and resets immediately across accounts", async () => {
  let change!: (state: AppStateStatus) => void;
  const events = jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
    change = listener;
    return { remove: jest.fn() };
  });
  let current!: ReturnType<typeof usePearlCharacter>;
  function Consumer() {
    current = usePearlCharacter();
    return null;
  }
  function tree(accountId: string | null) {
    return <PearlCharacterProvider accountId={accountId}><Consumer /></PearlCharacterProvider>;
  }

  try {
    const request = jest.mocked(authedFetch);
    request.mockResolvedValueOnce(response(defaultCharacter));
    const view = await render(tree("alice"));
    expect(current.loading).toBe(false);
    expect(current.seed).toBe(characterSeed("alice"));
    const changed: Character = { ...defaultCharacter, glasses: true };
    request.mockResolvedValueOnce(response(changed));
    await act(async () => change("active"));
    expect(current.character).toEqual(changed);
    const previous = current;
    request.mockImplementationOnce(() => new Promise(() => {}));
    await view.rerender(tree("bob"));
    expect(current.seed).toBe(characterSeed("bob"));
    expect(current.loading).toBe(true);
    expect(current.character).toEqual(defaultCharacter);
    expect(await previous.save(changed)).toBe(false);
    await view.rerender(tree(null));
    expect(current.loading).toBe(false);
    expect(await current.save(changed)).toBe(false);
    expect(request).toHaveBeenCalledTimes(3);
    await view.unmount();
  } finally {
    events.mockRestore();
  }
});
