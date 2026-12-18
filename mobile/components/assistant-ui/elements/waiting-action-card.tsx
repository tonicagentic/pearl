import {
  QuestionsCard,
  type QuestionsWaitingAction,
  type WaitingQuestionItem,
} from "@/components/assistant-ui/elements/questions-card";
import {
  inkButton,
  mono,
  monoStyle,
  useAnnounce,
  useMotion,
} from "@/components/assistant-ui/elements/surfaces";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { type FC, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

export type { QuestionsWaitingAction, WaitingQuestionItem };

export type WaitingActionOption = {
  readonly id: string;
  readonly label: string;
};

/** Authorization or Allow/Deny approval — questions use `kind: "questions"`. */
export type WaitingAction =
  | {
      readonly kind: "authorization";
      readonly title: string;
      readonly detail?: string;
      readonly prompt?: string;
    }
  | {
      readonly kind: "approval";
      /** Stable request id, used to reset optimistic UI between approvals. */
      readonly requestId?: string;
      readonly sessionId?: string;
      readonly title: string;
      readonly detail?: string;
      readonly prompt?: string;
      readonly options?: readonly WaitingActionOption[];
      /** Optimistic submit failed; restore the action with this message. */
      readonly error?: string;
      readonly onRespond?: (response: {
        readonly optionId?: string;
        readonly text?: string;
      }) => void | Promise<void>;
    }
  | (QuestionsWaitingAction & { readonly sessionId?: string });

type MotionBoxProps = {
  readonly children: ReactNode;
  readonly className?: string;
  readonly entering?: object;
  readonly accessibilityRole?: "alert";
  readonly accessibilityLabel?: string;
  readonly testID?: string;
};

/** Animated when motion is on; plain View otherwise (and in tests). */
const MotionBox: FC<MotionBoxProps & { readonly motion: boolean }> = ({
  motion,
  children,
  entering,
  ...rest
}) => {
  if (!motion) {
    return <View {...rest}>{children}</View>;
  }
  return (
    <Animated.View entering={entering as never} {...rest}>
      {children}
    </Animated.View>
  );
};

/**
 * HITL response surface inside the composer shell (or a standalone card).
 * Questions use the lettered multi-ask card; approvals keep Allow/Deny pills.
 */
export const WaitingActionCard: FC<{
  readonly action: WaitingAction;
  readonly variant?: "composer" | "card";
}> = ({ action, variant = "composer" }) => {
  if (action.kind === "questions") {
    // A late Next from the previous queue must not advance the new first ask.
    return <QuestionsCard key={JSON.stringify([action.sessionId, action.items[0]?.id])} action={action} variant={variant} />;
  }

  const identity = action.kind === "approval" && action.requestId
    ? [action.sessionId, action.requestId]
    : [action.prompt ?? action.title, action.detail];
  return (
    <ApprovalOrAuthCard
      key={JSON.stringify([action.kind, ...identity])}
      action={action}
      variant={variant}
    />
  );
};

const ApprovalOrAuthCard: FC<{
  readonly action: Exclude<WaitingAction, QuestionsWaitingAction>;
  readonly variant: "composer" | "card";
}> = ({ action, variant }) => {
  const motion = useMotion();
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const actionError = action.kind === "approval" ? action.error : undefined;
  useAnnounce(error ?? actionError ?? undefined);

  const headline = action.prompt ?? action.title;
  const responding = useRef(false);

  const busy = submitting !== null;
  const showOptions =
    action.kind === "approval" &&
    action.options &&
    action.options.length > 0;

  const respond = (response: {
    readonly optionId?: string;
    readonly text?: string;
  }) => {
    if (responding.current || dismissed || action.kind !== "approval" || !action.onRespond) return;
    responding.current = true;
    setDismissed(true);
    setSubmitting(response.optionId ?? "text");
    setError(null);
    void (async () => {
      try {
        await action.onRespond!(response);
      } catch (cause) {
        // Restore the action so the user can retry the failed response.
        setDismissed(false);
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        responding.current = false;
        setSubmitting(null);
      }
    })();
  };

  if (dismissed && action.kind === "approval") return null;

  return (
    <MotionBox
      motion={motion}
      entering={
        motion
          ? FadeInDown.duration(180)
              .withInitialValues({
                opacity: 0,
                transform: [{ translateY: 6 }],
              })
          : undefined
      }
      className={cn(
        "overflow-hidden",
        variant === "card"
          ? "mb-2 rounded-2xl border border-border/70 bg-card px-3.5 py-3 shadow-sm shadow-black/5"
          : undefined,
      )}
      accessibilityRole="alert"
      accessibilityLabel={headline}
      testID="waiting-action-card"
    >
      <View className="gap-1.5">
        <Text
          variant="detail"
          weight="medium"
          className="leading-snug"
          testID={action.prompt ? "waiting-action-prompt" : undefined}
        >
          {headline}
        </Text>
        {action.detail ? (
          <ScrollView
            className="max-h-[112px]"
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            testID="waiting-action-detail-scroll"
          >
            <Text
              variant="secondary"
              className={action.kind === "authorization" ? mono : undefined}
              style={action.kind === "authorization" ? monoStyle : undefined}
              selectable
              testID="waiting-action-detail"
            >
              {action.detail}
            </Text>
          </ScrollView>
        ) : null}
      </View>
      {showOptions ? (
        <View className="mt-3 flex-row flex-wrap items-center gap-2">
          {action.options!.map((option, index) => {
            const primary = index === 0;
            return (
                <Pressable
                  key={option.id}
                  hitSlop={{ top: 4, bottom: 4 }}
                  onPress={() => respond({ optionId: option.id })}
                  disabled={busy || !action.onRespond}
                  accessibilityState={{ disabled: busy || !action.onRespond, busy: submitting === option.id }}
                  accessibilityRole="button"
                  accessibilityLabel={option.label}
                  testID={`waiting-action-option-${option.id}`}
                  className={cn(
                    "min-h-9 max-w-full justify-center rounded-full px-4 py-1 active:opacity-80 disabled:opacity-50",
                    primary
                      ? inkButton
                      : "border-border/70 bg-background border",
                  )}
                >
                  <Text
                    variant="secondary"
                    tone="default"
                    weight="medium"
                    className={primary ? "text-background" : undefined}
                  >
                    {option.label}
                  </Text>
                </Pressable>
            );
          })}
        </View>
      ) : null}
      {(error ?? actionError) ? (
        <Text variant="caption" tone="destructive" className="mt-2" selectable>
          {error ?? actionError}
        </Text>
      ) : null}
    </MotionBox>
  );
};
