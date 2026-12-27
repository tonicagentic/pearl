import { StyleSheet, View } from "react-native";

import { AppleSubscriptionDisclosure } from "@/components/billing/apple-subscription-disclosure";
import { PearlIcon } from "@/components/pearl-icon";
import { Icon } from "@/components/ui/icon";
import { CheckIcon } from "@/components/ui/icons";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  usePearlCardBackground,
  usePearlForeground,
  usePearlHairlineBorder,
  usePearlMutedBackground,
} from "@/src/navigation-theme";

export function NameScene({
  name,
  error,
  disabled,
  onChangeName,
  onSubmit,
}: {
  readonly name: string;
  readonly error: string | null;
  readonly disabled: boolean;
  readonly onChangeName: (value: string) => void;
  readonly onSubmit: () => void;
}) {
  return (
    <View style={styles.sceneStack}>
      <View style={styles.centeredCopy}>
        <Text variant="caption" tone="muted" weight="semibold">
          MAKE IT YOURS
        </Text>
        <Text variant="display" className="text-center tracking-tight">
          What should Pearl call you?
        </Text>
        <Text variant="body" tone="muted" className="max-w-sm text-center leading-[23px]">
          Just your first name is perfect. You can change it anytime.
        </Text>
      </View>
      <TextField
        accessibilityLabel="Your name"
        autoCapitalize="words"
        autoComplete="name"
        autoFocus
        editable={!disabled}
        error={error}
        label="Name"
        onChangeText={onChangeName}
        onSubmitEditing={onSubmit}
        placeholder="Your name"
        returnKeyType="done"
        textContentType="name"
        value={name}
      />
    </View>
  );
}

export function UpgradeScene({
  error,
  includeAppleDisclosure,
}: {
  readonly error: string | null;
  readonly includeAppleDisclosure: boolean;
}) {
  const foregroundColor = usePearlForeground();
  const cardColor = usePearlCardBackground();
  const mutedColor = usePearlMutedBackground();
  const borderColor = usePearlHairlineBorder();

  return (
    <View style={styles.upgradeStack}>
      <View style={styles.centeredCopy}>
        <View
          style={[
            styles.upgradeMark,
            { backgroundColor: cardColor, borderColor },
          ]}
        >
          <PearlIcon size={48} color={foregroundColor} />
        </View>
        <Text variant="display" className="text-center tracking-tight">
          Get the best of Pearl
        </Text>
        <Text variant="body" tone="muted" className="max-w-sm text-center leading-[23px]">
          Upgrade for higher usage and Pearl’s highest-quality models.
        </Text>
      </View>

      <View style={[styles.planCard, { backgroundColor: cardColor, borderColor }]}>
        <View style={styles.planHeader}>
          <View>
            <Text variant="title">Pearl Monthly</Text>
            <Text variant="secondary" tone="muted">
              Full access, billed monthly
            </Text>
          </View>
          <View style={[styles.pricePill, { backgroundColor: mutedColor }]}>
            <Text variant="label" weight="semibold">$29.99</Text>
            <Text variant="caption" tone="muted">/month</Text>
          </View>
        </View>
        <View style={styles.benefits}>
          {[
            "Full model access",
            "Higher monthly usage",
            "Priority quality and reasoning",
          ].map((benefit) => (
            <View key={benefit} style={styles.benefit}>
              <View style={[styles.benefitCheck, { backgroundColor: foregroundColor }]}>
                <Icon as={CheckIcon} size={11} color={cardColor} />
              </View>
              <Text variant="body">{benefit}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={[styles.freeCard, { borderColor }]}>
        <Text variant="label" weight="semibold">Prefer to start free?</Text>
        <Text variant="secondary" tone="muted">
          Keep Auto routing and up to $5 of usage each month. Upgrade whenever
          it becomes useful.
        </Text>
      </View>

      {error ? (
        <Text accessibilityRole="alert" tone="destructive" className="text-center">
          {error}
        </Text>
      ) : null}
      {includeAppleDisclosure ? <AppleSubscriptionDisclosure /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sceneStack: {
    width: "100%",
    gap: 24,
  },
  upgradeStack: {
    width: "100%",
    gap: 16,
  },
  centeredCopy: {
    alignItems: "center",
    gap: 8,
  },
  upgradeMark: {
    width: 64,
    height: 64,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  planCard: {
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 15,
    gap: 14,
  },
  planHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  pricePill: {
    minHeight: 48,
    borderRadius: 16,
    paddingHorizontal: 13,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  benefits: { gap: 8 },
  benefit: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  benefitCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  freeCard: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 4,
  },
});
