export function activateOnboardingPrompt({
  id,
  prompt,
  version,
  prefill,
  focus,
  capture,
  haptic,
}: {
  readonly id: string;
  readonly prompt: string;
  readonly version: number;
  readonly prefill: (text: string) => void;
  readonly focus: () => void;
  readonly capture: (
    event: string,
    properties: Record<string, string | number>,
  ) => void;
  readonly haptic: () => void;
}): void {
  haptic();
  capture("onboarding_first_prompt_selected", {
    platform: "mobile",
    version,
    prompt_id: id,
  });
  prefill(prompt);
  focus();
}
