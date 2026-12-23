import { act, fireEvent, render } from "@testing-library/react-native";
import { AppState, Platform, type AppStateStatus } from "react-native";

import { PrivacyShieldOverlay } from "@/components/shell/privacy-shield-overlay";
import {
  authenticateBiometric,
  getAppLockPreference,
} from "@/src/biometric-lock";

jest.mock("uniwind", () => ({
  withUniwind: (component: unknown) => component,
}));

jest.mock("@/components/ui/icons", () => ({
  LockIcon: () => null,
}));

jest.mock("@/src/biometric-lock", () => ({
  ...jest.requireActual("@/src/biometric-lock"),
  authenticateBiometric: jest.fn(),
  getAppLockPreference: jest.fn(),
  restoreAppLockPreference: jest.fn(),
}));

let appStateListener: (status: AppStateStatus) => void;

async function changeAppState(status: AppStateStatus) {
  await act(async () => appStateListener(status));
}

beforeEach(() => {
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AppState, "addEventListener").mockImplementation((_event, listener) => {
    appStateListener = listener as (status: AppStateStatus) => void;
    return { remove: jest.fn() };
  });
  jest.mocked(getAppLockPreference).mockReturnValue("off");
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.resetAllMocks();
});

test("iOS leaves the app switcher preview unmasked with App Lock off", async () => {
  const { toJSON } = await render(<PrivacyShieldOverlay enabled />);

  for (const status of ["inactive", "background", "active"] as const) {
    await changeAppState(status);
    expect(toJSON()).toBeNull();
  }
  expect(authenticateBiometric).not.toHaveBeenCalled();
});

test("iOS leaves the preview unmasked and still requires App Lock on return", async () => {
  const now = jest.spyOn(Date, "now").mockReturnValue(1_000);
  jest.mocked(getAppLockPreference).mockReturnValue("1m");
  jest.mocked(authenticateBiometric)
    .mockResolvedValueOnce({ ok: false, cancelled: true })
    .mockResolvedValueOnce({ ok: true });

  const { getByRole, toJSON } = await render(<PrivacyShieldOverlay enabled />);

  await changeAppState("inactive");
  expect(toJSON()).toBeNull();
  await changeAppState("background");
  expect(toJSON()).toBeNull();
  now.mockReturnValue(60_999);
  await changeAppState("active");
  expect(toJSON()).toBeNull();
  expect(authenticateBiometric).not.toHaveBeenCalled();

  await changeAppState("background");
  now.mockReturnValue(120_999);
  await changeAppState("inactive");
  expect(toJSON()).toBeNull();
  await changeAppState("active");
  expect(authenticateBiometric).toHaveBeenCalledTimes(1);
  await fireEvent.press(getByRole("button", { name: "Unlock Pearl" }));
  expect(authenticateBiometric).toHaveBeenCalledTimes(2);
  expect(toJSON()).toBeNull();
});

test("Android keeps its existing background preview shield", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  const { toJSON } = await render(<PrivacyShieldOverlay enabled />);

  await changeAppState("background");
  expect(toJSON()).not.toBeNull();
  await changeAppState("active");
  expect(toJSON()).toBeNull();
});
