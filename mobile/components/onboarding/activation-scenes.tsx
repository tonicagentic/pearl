import { Pressable, StyleSheet, View } from "react-native";

import { AppleSubscriptionDisclosure } from "@/components/billing/apple-subscription-disclosure";
import { PearlIcon } from "@/components/pearl-icon";
import { Icon } from "@/components/ui/icon";
import {
  CalendarDaysIcon,
  CheckIcon,
  FilePenLineIcon,
  FolderKanbanIcon,
  LinkIcon,
  MailIcon,
  MemoryIcon,
  SearchIcon,
  ShieldCheckIcon,
  SparklesIcon,
  WalletIcon,
  type LucideIcon,
} from "@/components/ui/icons";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  ONBOARDING_FOCUS_OPTIONS,
  type OnboardingFocusId,
} from "@/lib/onboarding/catalog";
import {
  usePearlCardBackground,
  usePearlForeground,
  usePearlHairlineBorder,
  usePearlMutedBackground,
  usePearlPressWash,
} from "@/src/navigation-theme";

const FOCUS_ICONS: Record<OnboardingFocusId, LucideIcon> = {
  planning: CalendarDaysIcon,
  writing: FilePenLineIcon,
  research: SearchIcon,
  projects: FolderKanbanIcon,
  inbox: MailIcon,
  finances: WalletIcon,
};

const TOUR_SCENES = [
  {
    icon: SparklesIcon,
    title: "Bring anything into focus",
    body: "Turn a loose thought into clear research, decisions, and finished work.",
  },
  {
    icon: LinkIcon,
    title: "Work across your world",
    body: "Bring useful context together from the tools you already use.",
  },
  {
    icon: MemoryIcon,
    title: "A partner that remembers",
    body: "Pearl keeps the context that helps, while leaving you in control.",
  },
] as const;

export const ACTIVATION_TOUR_COUNT = TOUR_SCENES.length;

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

export function WelcomeScene({ name }: { readonly name: string }) {
  const foregroundColor = usePearlForeground();
  const cardColor = usePearlCardBackground();
  const borderColor = usePearlHairlineBorder();

  return (
    <View style={styles.welcome}>
      <View
        style={[
          styles.welcomeMark,
          { backgroundColor: cardColor, borderColor },
        ]}
      >
        <View style={[styles.welcomeOrbit, { borderColor }]} />
        <PearlIcon size={76} color={foregroundColor} />
      </View>
      <View style={styles.centeredCopy}>
        <Text variant="display" className="text-center tracking-tight">
          Nice to meet you, {name}
        </Text>
        <Text variant="body" tone="muted" className="max-w-sm text-center leading-[23px]">
          Let’s shape Pearl around the work and decisions that matter to you.
        </Text>
      </View>
    </View>
  );
}

export function FocusScene({
  selected,
  onToggle,
}: {
  readonly selected: ReadonlySet<OnboardingFocusId>;
  readonly onToggle: (id: OnboardingFocusId) => void;
}) {
  const foregroundColor = usePearlForeground();
  const cardColor = usePearlCardBackground();
  const mutedColor = usePearlMutedBackground();
  const borderColor = usePearlHairlineBorder();
  const pressColor = usePearlPressWash();

  return (
    <View style={styles.sceneStack}>
      <View style={styles.centeredCopy}>
        <Text variant="display" className="text-center tracking-tight">
          What matters most right now?
        </Text>
        <Text variant="body" tone="muted" className="text-center">
          Choose one or more. Pearl will personalize your starting point.
        </Text>
      </View>
      <View style={styles.focusGrid}>
        {ONBOARDING_FOCUS_OPTIONS.map((option) => {
          const active = selected.has(option.id);
          const FocusIcon = FOCUS_ICONS[option.id];
          return (
            <Pressable
              key={option.id}
              accessibilityLabel={`${option.label}. ${option.detail}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: active }}
              onPress={() => onToggle(option.id)}
              style={({ pressed }) => [
                styles.focusCard,
                {
                  borderColor: active ? foregroundColor : borderColor,
                  backgroundColor: pressed
                    ? pressColor
                    : active
                      ? mutedColor
                      : cardColor,
                },
              ]}
            >
              <View style={styles.focusTopRow}>
                <Icon as={FocusIcon} size={19} color={foregroundColor} />
                <View
                  style={[
                    styles.check,
                    {
                      borderColor: active ? foregroundColor : borderColor,
                      backgroundColor: active ? foregroundColor : "transparent",
                    },
                  ]}
                >
                  {active ? (
                    <Icon as={CheckIcon} size={12} color={cardColor} />
                  ) : null}
                </View>
              </View>
              <Text variant="label" weight="semibold">
                {option.label}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={2}>
                {option.detail}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function TourScene({ index }: { readonly index: number }) {
  const foregroundColor = usePearlForeground();
  const cardColor = usePearlCardBackground();
  const mutedColor = usePearlMutedBackground();
  const borderColor = usePearlHairlineBorder();
  const scene = TOUR_SCENES[index] ?? TOUR_SCENES[0];

  return (
    <View style={styles.tourStack}>
      <View
        style={[
          styles.tourCard,
          { backgroundColor: cardColor, borderColor },
        ]}
      >
        <View style={[styles.tourIcon, { backgroundColor: mutedColor }]}>
          <Icon as={scene.icon} size={26} color={foregroundColor} />
        </View>
        {index === 0 ? (
          <View style={styles.threadVignette}>
            {[0.88, 0.66, 0.78].map((width, row) => (
              <View
                key={row}
                style={[
                  styles.threadLine,
                  {
                    width: `${width * 100}%`,
                    backgroundColor: row === 0 ? foregroundColor : borderColor,
                    opacity: row === 0 ? 0.78 : 1,
                  },
                ]}
              />
            ))}
          </View>
        ) : index === 1 ? (
          <View style={styles.connectedTools}>
            {[
              [MailIcon, "Mail"],
              [CalendarDaysIcon, "Calendar"],
              [FolderKanbanIcon, "Projects"],
            ].map(([ToolIcon, label]) => (
              <View key={String(label)} style={[styles.toolPill, { borderColor }]}>
                <Icon as={ToolIcon as LucideIcon} size={16} color={foregroundColor} />
                <Text variant="secondary" weight="medium">
                  {String(label)}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <View style={[styles.memoryVignette, { backgroundColor: mutedColor }]}>
            <Icon as={ShieldCheckIcon} size={24} color={foregroundColor} />
            <View style={styles.memoryCopy}>
              <Text variant="label" weight="semibold">
                Your context, your control
              </Text>
              <Text variant="caption" tone="muted">
                Review or remove saved context anytime.
              </Text>
            </View>
          </View>
        )}
        <View style={styles.centeredCopy}>
          <Text variant="title" className="text-center">
            {scene.title}
          </Text>
          <Text variant="body" tone="muted" className="max-w-sm text-center leading-[23px]">
            {scene.body}
          </Text>
        </View>
      </View>
      <View style={styles.dots}>
        {TOUR_SCENES.map((_, dotIndex) => (
          <View
            key={dotIndex}
            style={[
              styles.dot,
              {
                width: dotIndex === index ? 20 : 6,
                backgroundColor:
                  dotIndex === index ? foregroundColor : borderColor,
              },
            ]}
          />
        ))}
      </View>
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
  welcome: {
    alignItems: "center",
    gap: 28,
  },
  welcomeMark: {
    width: 148,
    height: 148,
    borderRadius: 48,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  welcomeOrbit: {
    position: "absolute",
    width: 108,
    height: 108,
    borderRadius: 54,
    borderWidth: StyleSheet.hairlineWidth,
  },
  focusGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  focusCard: {
    width: "48%",
    minHeight: 128,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 15,
    gap: 7,
    flexGrow: 1,
  },
  focusTopRow: {
    minHeight: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  tourStack: {
    width: "100%",
    alignItems: "center",
    gap: 20,
  },
  tourCard: {
    width: "100%",
    minHeight: 390,
    borderRadius: 30,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 24,
    paddingVertical: 28,
    alignItems: "center",
    justifyContent: "space-between",
    gap: 22,
  },
  tourIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  threadVignette: {
    width: "82%",
    minHeight: 90,
    justifyContent: "center",
    gap: 13,
  },
  threadLine: {
    height: 9,
    borderRadius: 5,
  },
  connectedTools: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  toolPill: {
    minHeight: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  memoryVignette: {
    width: "100%",
    minHeight: 90,
    borderRadius: 20,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  memoryCopy: {
    flex: 1,
    gap: 2,
  },
  dots: {
    minHeight: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  dot: {
    height: 6,
    borderRadius: 3,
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
