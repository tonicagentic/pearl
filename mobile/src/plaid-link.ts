import { Alert } from "react-native";

import { pauseMobileReplay, resumeMobileReplay } from "@/src/posthog";

type OpenPlaidLinkInput = {
  linkToken: string;
  onSuccess: (publicToken: string, institutionName: string | null) => void;
  onExit?: () => void;
};

type PlaidLinkSdkV13 = {
  createPlaidLinkSession?: (config: {
    token: string;
    onSuccess: (result: {
      publicToken: string;
      metadata?: { institution?: { name?: string } | null };
    }) => void;
    onExit: () => void;
    onEvent: () => void;
  }) => Promise<{ open: (fullScreen?: boolean) => Promise<void> }>;
};

const MISSING_NATIVE_MODULE_MESSAGE =
  "Bank linking needs a Pearl build that includes Plaid. Use Add sandbox bank when PLAID_ENV=sandbox, or install a new preview build.";

/**
 * Open native Plaid Link via react-native-plaid-link-sdk v13 when the Expo
 * module is linked into this binary.
 */
export async function openPlaidLink(
  input: OpenPlaidLinkInput,
): Promise<boolean> {
  let plaid: PlaidLinkSdkV13;
  try {
    // Native Expo module — missing in Expo Go / older binaries.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    plaid = require("react-native-plaid-link-sdk") as PlaidLinkSdkV13;
  } catch {
    Alert.alert("Plaid Link", MISSING_NATIVE_MODULE_MESSAGE);
    input.onExit?.();
    return false;
  }

  if (typeof plaid.createPlaidLinkSession !== "function") {
    Alert.alert("Plaid Link", MISSING_NATIVE_MODULE_MESSAGE);
    input.onExit?.();
    return false;
  }

  await pauseMobileReplay();
  try {
    const session = await plaid.createPlaidLinkSession({
      token: input.linkToken,
      onSuccess: (result) => {
        void resumeMobileReplay();
        input.onSuccess(
          result.publicToken,
          result.metadata?.institution?.name ?? null,
        );
      },
      onExit: () => {
        void resumeMobileReplay();
        input.onExit?.();
      },
      onEvent: () => {},
    });
    await session.open(false);
    return true;
  } catch (err) {
    void resumeMobileReplay();
    const message =
      err instanceof Error && err.message
        ? err.message
        : "Could not open Plaid Link.";
    Alert.alert("Plaid Link", message);
    input.onExit?.();
    return false;
  }
}
