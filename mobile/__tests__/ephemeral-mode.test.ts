import { EPHEMERAL_MARKER } from "../../lib/agent-mode-context";
import {
  getEphemeralMode,
  setEphemeralMode,
  toggleEphemeralMode,
} from "@/src/ephemeral-mode";
import { buildTurnClientContext } from "@/src/turn-client-context";

describe("ephemeral chat mode", () => {
  afterEach(() => {
    setEphemeralMode(false);
  });

  test("omits eveEphemeral marker by default and stamps it when enabled", () => {
    expect(getEphemeralMode()).toBe(false);
    expect(buildTurnClientContext()[EPHEMERAL_MARKER]).toBeUndefined();

    toggleEphemeralMode();
    expect(getEphemeralMode()).toBe(true);
    expect(buildTurnClientContext()[EPHEMERAL_MARKER]).toBe("true");

    setEphemeralMode(false);
    expect(buildTurnClientContext()[EPHEMERAL_MARKER]).toBeUndefined();
  });
});
