import { Platform } from "react-native";
import {
  describeAppleSignInError,
  describeGoogleSignInError,
  isGoogleSignInAvailable,
} from "../src/social-auth";

const LINKED_MESSAGE =
  "This email is already linked to an existing Pearl account. Sign in with that account's method instead.";

describe("isGoogleSignInAvailable", () => {
  const originalWeb = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  const originalIos = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

  afterEach(() => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = originalWeb;
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = originalIos;
  });

  it("returns false when client ids are missing", () => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = "";
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = "";
    // Without a linked native module (Jest) this stays false even with ids.
    expect(isGoogleSignInAvailable()).toBe(false);
  });

  it("requires an iOS client id on iOS", () => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = "web.apps.googleusercontent.com";
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = "";
    if (Platform.OS === "ios") {
      expect(isGoogleSignInAvailable()).toBe(false);
    }
  });
});

describe("social sign-in error mapping", () => {
  it("maps the backend account-not-linked error for Apple", () => {
    const cause = new Error(
      "Invalid error response format: account not linked: The account is already linked to a different provider.",
    );
    expect(describeAppleSignInError(cause)).toBe(LINKED_MESSAGE);
  });

  it("maps the backend account-not-linked error for Google", () => {
    const cause = new Error("account not linked: provider account does not exist.");
    expect(describeGoogleSignInError(cause)).toBe(LINKED_MESSAGE);
  });

  it("maps account-not-linked passed as a plain string", () => {
    expect(describeAppleSignInError("account not linked")).toBe(LINKED_MESSAGE);
    expect(describeGoogleSignInError("account not linked")).toBe(LINKED_MESSAGE);
  });

  it("passes through unrelated errors", () => {
    expect(describeAppleSignInError(new Error("Apple sign-in was cancelled."))).toBe(
      "Apple sign-in was cancelled.",
    );
    expect(describeGoogleSignInError(new Error("Network request failed"))).toBe(
      "Network request failed",
    );
  });
});
