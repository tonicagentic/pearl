import {
  describeAppleSignInError,
  describeGoogleSignInError,
} from "../src/social-auth";

const LINKED_MESSAGE =
  "This email is already linked to an existing Pearl account. Sign in with that account's method instead.";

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
