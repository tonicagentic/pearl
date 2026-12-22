import { useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Platform, View } from "react-native";
import * as Haptics from "expo-haptics";

import {
  ACTIVATION_TOUR_COUNT,
  FocusScene,
  NameScene,
  TourScene,
  UpgradeScene,
  WelcomeScene,
} from "@/components/onboarding/activation-scenes";
import { ActivationShell } from "@/components/onboarding/activation-shell";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { markActivationHandoff } from "@/components/shell/boot-entrance";
import {
  type OnboardingFocusId,
  type OnboardingPatch,
} from "@/lib/onboarding/catalog";
import { useAuth } from "@/src/auth";
import { fetchBillingStatus, startBillingCheckout } from "@/src/billing-client";
import { AGENT_URL, getAuthCookie } from "@/src/eve-transport";
import { purchaseAppleSubscription, restoreApplePurchases } from "@/src/iap";
import { useOnboarding } from "@/src/onboarding";
import { activationSceneKey } from "@/src/onboarding-motion";
import { openWebUrlExternally } from "@/src/open-web-url";
import { captureMobileEvent } from "@/src/posthog";

export function OnboardingScreen() {
  const { error, refresh, save, saving, state } = useOnboarding();
  const { setViewerName, viewerName } = useAuth();
  const [selected, setSelected] = useState<readonly OnboardingFocusId[]>(
    state.focusIds,
  );
  const [name, setName] = useState(viewerName?.trim() ?? "");
  const [nameError, setNameError] = useState<string | null>(null);
  const [tourIndex, setTourIndex] = useState(0);
  const [purchasePending, setPurchasePending] = useState(false);
  const [restorePending, setRestorePending] = useState(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const started = useRef(false);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const step = state.currentStep;

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    captureMobileEvent("onboarding_started", {
      platform: "mobile",
      version: state.version,
      resumed_step: state.currentStep,
    });
  }, [state.currentStep, state.version]);

  useEffect(() => {
    setSelected(state.focusIds);
  }, [state.focusIds]);

  useEffect(() => {
    if (viewerName?.trim()) setName(viewerName.trim());
  }, [viewerName]);

  useEffect(() => {
    if (step !== "tour") setTourIndex(0);
  }, [step]);

  const persist = (
    patch: Partial<OnboardingPatch> & Pick<OnboardingPatch, "currentStep">,
  ) =>
    save({
      status: patch.status ?? state.status,
      focusIds: patch.focusIds ?? selected,
      currentStep: patch.currentStep,
      tourCompleted: patch.tourCompleted ?? state.tourCompleted,
      upgradeOutcome: patch.upgradeOutcome ?? state.upgradeOutcome,
    });

  const toggle = (id: OnboardingFocusId) => {
    void Haptics.selectionAsync().catch(() => {});
    setSelected((current) =>
      current.includes(id)
        ? current.filter((candidate) => candidate !== id)
        : [...current, id],
    );
  };

  const saveName = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError("Enter the name you’d like Pearl to use.");
      return;
    }
    Keyboard.dismiss();
    setNameError(null);
    try {
      const credential = getAuthCookie();
      const response = await fetch(`${AGENT_URL}/api/auth/update-user`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(credential ? { authorization: `Bearer ${credential}` } : {}),
        },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!response.ok) throw new Error("Could not save your name.");
      setViewerName(trimmed);
      if (await persist({ currentStep: "welcome" })) {
        captureMobileEvent("onboarding_name_saved");
      }
    } catch (cause) {
      setNameError(
        cause instanceof Error ? cause.message : "Could not save your name.",
      );
    }
  };

  const finish = async (outcome: "subscribed" | "continued_free") => {
    markActivationHandoff();
    const ok = await save({
      status: "completed",
      focusIds: selected,
      currentStep: "done",
      tourCompleted: state.tourCompleted,
      upgradeOutcome: outcome,
    });
    if (!ok) return;
    captureMobileEvent("onboarding_completed", {
      platform: "mobile",
      version: state.version,
      focus_count: selected.length,
      upgrade_outcome: outcome,
    });
    // Completing onboarding changes the protected-route guard. Let that
    // single state transition own navigation into the app.
  };

  const subscribe = async () => {
    setPurchasePending(true);
    setPurchaseError(null);
    try {
      const current = await fetchBillingStatus();
      if (current?.tier === "paid" || current?.exempt) {
        await finish("subscribed");
        return;
      }
      if (Platform.OS === "ios") {
        await purchaseAppleSubscription();
      } else {
        openWebUrlExternally(await startBillingCheckout());
        setPurchaseError("Finish checkout, then return and tap Upgrade again.");
        return;
      }
      const billing = await fetchBillingStatus();
      if (billing?.tier !== "paid" && !billing?.exempt) {
        throw new Error("Your purchase is still confirming. Try again shortly.");
      }
      await finish("subscribed");
    } catch (cause) {
      setPurchaseError(
        cause instanceof Error ? cause.message : "Could not complete the purchase.",
      );
    } finally {
      setPurchasePending(false);
    }
  };

  const restore = async () => {
    setRestorePending(true);
    setPurchaseError(null);
    try {
      await restoreApplePurchases();
      const billing = await fetchBillingStatus();
      if (billing?.tier !== "paid" && !billing?.exempt) {
        throw new Error("No active Pearl subscription was found.");
      }
      await finish("subscribed");
    } catch (cause) {
      setPurchaseError(
        cause instanceof Error ? cause.message : "Could not restore purchases.",
      );
    } finally {
      setRestorePending(false);
    }
  };

  const next = async () => {
    if (step === "name") return saveName();
    if (step === "welcome") return persist({ currentStep: "focus" });
    if (step === "focus") {
      return persist({ currentStep: "tour", focusIds: selected });
    }
    if (step === "tour") {
      if (tourIndex < ACTIVATION_TOUR_COUNT - 1) {
        setTourIndex((value) => value + 1);
        return;
      }
      return persist({ currentStep: "upgrade", tourCompleted: true });
    }
  };

  const titleName = name.trim() || viewerName?.trim() || "there";

  const scene =
    step === "name" ? (
      <NameScene
        name={name}
        error={nameError}
        disabled={saving}
        onChangeName={(value) => {
          setName(value);
          setNameError(null);
        }}
        onSubmit={() => void next()}
      />
    ) : step === "welcome" ? (
      <WelcomeScene name={titleName} />
    ) : step === "focus" ? (
      <FocusScene selected={selectedSet} onToggle={toggle} />
    ) : step === "tour" ? (
      <TourScene index={tourIndex} />
    ) : (
      <UpgradeScene
        error={purchaseError}
        includeAppleDisclosure={Platform.OS === "ios"}
      />
    );

  const footer = (
    <>
      {error ? (
        <View className="items-center gap-1">
          <Text accessibilityRole="alert" tone="destructive" className="text-center">
            {error}
          </Text>
          <Button
            label="Try again"
            variant="ghost"
            size="sm"
            onPress={() => void refresh()}
          />
        </View>
      ) : null}
      {step === "upgrade" ? (
        <>
          <Button
            testID="e2e-onboarding-upgrade"
            label={Platform.OS === "ios" ? "Upgrade with Apple" : "Upgrade"}
            loading={purchasePending}
            loadingLabel="Purchasing…"
            disabled={restorePending || saving}
            onPress={() => void subscribe()}
          />
          {Platform.OS === "ios" ? (
            <Button
              testID="e2e-onboarding-restore"
              label="Restore purchases"
              variant="secondary"
              loading={restorePending}
              loadingLabel="Restoring…"
              disabled={purchasePending || saving}
              onPress={() => void restore()}
            />
          ) : null}
          <Button
            testID="e2e-onboarding-continue-free"
            label="Continue free"
            variant="ghost"
            loading={saving}
            loadingLabel="Finishing…"
            disabled={purchasePending || restorePending}
            onPress={() => void finish("continued_free")}
          />
        </>
      ) : (
        <Button
          label={
            step === "tour" && tourIndex < ACTIVATION_TOUR_COUNT - 1
              ? "Next"
              : "Continue"
          }
          loading={saving}
          loadingLabel="Saving…"
          disabled={step === "focus" && selected.length === 0}
          onPress={() => void next()}
        />
      )}
    </>
  );

  return (
    <ActivationShell
      step={step}
      sceneKey={activationSceneKey(step, tourIndex)}
      allowScroll={step === "focus" || step === "upgrade"}
      onSkipTour={
        step === "tour"
          ? () =>
              void persist({
                currentStep: "upgrade",
                tourCompleted: false,
              })
          : undefined
      }
      footer={footer}
    >
      {scene}
    </ActivationShell>
  );
}
