export type OtaValidation =
  | { readonly ok: true; readonly version: string; readonly publicEnv: readonly string[] }
  | { readonly ok: false; readonly error: string };

const SHA = /^[a-f0-9]{40}$/;

/** Stop an update that could reach the wrong binary or omit public app configuration. */
export function validateOtaRelease(input: {
  readonly sourceSha: string;
  readonly approvedSha: string;
  readonly appVersion: string | null;
  readonly runtimePolicy: string | null;
  readonly installedRuntime: string | null;
  readonly channel: string;
  readonly profileChannel: string | null;
  readonly publicEnv: readonly string[];
}): OtaValidation {
  if (!SHA.test(input.sourceSha) || input.sourceSha !== input.approvedSha) {
    return { ok: false, error: "The release commit does not match the approved commit." };
  }
  if (!input.appVersion || !input.installedRuntime) {
    return { ok: false, error: "The installed binary runtime is unknown. Stop before publishing." };
  }
  if (input.runtimePolicy !== "appVersion") {
    return { ok: false, error: "This app does not use the app version as its Expo runtime. Confirm compatibility before publishing." };
  }
  if (input.appVersion !== input.installedRuntime) {
    return { ok: false, error: `The app version ${input.appVersion} does not match the installed runtime ${input.installedRuntime}.` };
  }
  if (!input.profileChannel || input.profileChannel !== input.channel) {
    return { ok: false, error: "The requested channel does not match an EAS build profile." };
  }
  if (input.channel !== "preview" && input.channel !== "production") {
    return { ok: false, error: "Publish only to the preview or production channel." };
  }
  return { ok: true, version: input.appVersion, publicEnv: input.publicEnv };
}

export function updateWorkflow(channel: "preview" | "production"): { readonly fileName: string; readonly yaml: string } {
  const fileName = channel === "production" ? "publish-production.yml" : "publish-preview.yml";
  return {
    fileName,
    yaml: `name: Publish ${channel} update

on:
  workflow_dispatch:

jobs:
  publish:
    name: Publish ${channel}
    type: update
    environment: ${channel}
    permissions:
      account:
        role: release_manager
    params:
      channel: ${channel}
      platform: ios
`,
  };
}

export function workflowDispatchBody(input: {
  readonly appId: string;
  readonly sha: string;
  readonly fileName: string;
}) {
  return { appId: input.appId, gitRef: input.sha, fileName: input.fileName };
}
