import { useState } from "react";
import { Pressable, View } from "react-native";

import { AddComposer } from "@/components/ui/add-composer";
import { Text } from "@/components/ui/text";
import {
  createBusinessRequest,
  type BusinessHubListItem,
  type CreateBusinessInput,
} from "@/src/businesses-client";

const TAX_CLASS_OPTIONS: ReadonlyArray<{
  readonly value: CreateBusinessInput["taxClass"];
  readonly label: string;
}> = [
  { value: "disregarded", label: "Disregarded LLC" },
  { value: "partnership", label: "Partnership" },
  { value: "s_corp", label: "S corporation" },
  { value: "c_corp", label: "C corporation" },
  { value: "individual", label: "Individual" },
];

type Step = 0 | 1;

type CreateBusinessModalProps = {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onCreated: (
    createdId: string,
    hubs: readonly BusinessHubListItem[],
  ) => void;
};

export function CreateBusinessModal(props: CreateBusinessModalProps) {
  return <CreateBusinessForm key={String(props.open)} {...props} />;
}

function CreateBusinessForm({
  open,
  onClose,
  onCreated,
}: CreateBusinessModalProps) {
  const [step, setStep] = useState<Step>(0);
  const [name, setName] = useState("");
  const [taxClass, setTaxClass] =
    useState<CreateBusinessInput["taxClass"]>("disregarded");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    if (busy) return;
    if (step === 0) {
      if (!name.trim()) return;
      setError(null);
      setStep(1);
      return;
    }

    const trimmedName = name.trim();
    if (!trimmedName) return;
    setBusy(true);
    setError(null);
    void createBusinessRequest({ name: trimmedName, taxClass })
      .then((result) => {
        onCreated(result.createdId, result.hubs);
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not create business.",
        );
        setBusy(false);
      });
  };

  return (
    <AddComposer
      open={open}
      onClose={onClose}
      onSubmit={submit}
      canSubmit={step === 0 ? name.trim().length > 0 && !busy : !busy}
      busy={busy}
      sheetTitle="New business"
      submitLabel={step === 0 ? "Continue" : "Create business"}
      leading={step === 0 ? "close" : "back"}
      onLeadingPress={step === 0 ? onClose : () => setStep(0)}
      showTitleField={step === 0}
      title={name}
      onChangeTitle={setName}
      titlePlaceholder="Business name"
      titleAccessibilityLabel="Business name"
      titleMaxLength={120}
      titleAutoFocus={step === 0}
      scrollable={step === 1}
      error={error}
    >
      {step === 1 ? (
        <View className="gap-3">
          <Text variant="secondary" tone="muted">
            Tax class
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {TAX_CLASS_OPTIONS.map((option) => {
              const selected = taxClass === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityLabel={`Select ${option.label}`}
                  onPress={() => setTaxClass(option.value)}
                  className={`rounded-full border px-3.5 py-2 ${
                    selected
                      ? "border-foreground bg-foreground"
                      : "border-border/70 bg-muted/40"
                  }`}
                >
                  <Text
                    variant="caption"
                    weight="medium"
                    className={selected ? "text-background" : "text-foreground"}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
    </AddComposer>
  );
}
