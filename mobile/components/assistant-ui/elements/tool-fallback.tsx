import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import {
  toolApprovalAcceptsText,
  type ToolApprovalOption,
  type ToolCallMessagePart,
  type ToolCallMessagePartComponent,
  type ToolCallMessagePartProps,
  type ToolCallMessagePartStatus,
} from "@assistant-ui/react-native";
import { CheckIcon, XIcon } from "@/components/ui/icons";
import { type FC, useEffect, useMemo, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { Text, textVariants } from "@/components/ui/text";
import {
  field,
  inkButton,
  mono,
  monoStyle,
  textButtonHitSlop,
  useAnnounce,
  useHydrated,
  webLiveRegion,
} from "./surfaces";
import { getToolPresentation } from "./tool-presentation";
import { inlineCodeResult } from "../../../../lib/chat/inline-code-result";
import { CoderSettledReceipt } from "./coder-receipt";
import { DeployWatchStack } from "./deploy-watch-card";
import { GenerateImageToolCard } from "./generate-image-tool";
import { GenerateSvgToolCard } from "./generate-svg-tool";
import { WritingFileCard } from "./writing-file-card";
import { DriveFileCard } from "./drive-file-card";
import { driveFilesFromToolResult } from "../../../../lib/drive/tool-result";
import { formatUnknownValue } from "../utils/task";
import { useWorkspaceOptional } from "@/src/workspace-context";
import { useComposerOwnsHitl } from "@/components/assistant-ui/elements/composer-owns-hitl";

function approvalDetail(args: Record<string, unknown> | undefined): string | null {
  if (!args) return null;
  if (typeof args.summary === "string" && args.summary.trim()) return args.summary.trim();
  if (typeof args.filePath === "string" && args.filePath.trim()) return args.filePath.trim();
  return null;
}

function approvalResolution(
  approval: ToolCallMessagePart["approval"],
): "approved" | "denied" | null {
  if (!approval) return null;
  if (approval.approved === true) return "approved";
  if (
    approval.approved === false ||
    approval.resolution === "cancelled" ||
    approval.resolution === "expired"
  ) {
    return "denied";
  }
  return null;
}

const APPROVED_RESULT = "Approved by user";
const DENIED_RESULT = "User denied tool execution";

const APPROVAL_OPTION_DEFAULT_LABELS: Record<string, string> = {
  "allow-once": "Allow",
  "allow-always": "Always allow",
  "reject-once": "Deny",
  "reject-always": "Always deny",
};

const isKnownKind = (kind: string) =>
  Object.hasOwn(APPROVAL_OPTION_DEFAULT_LABELS, kind);

const isAllowKind = (kind: string) =>
  kind === "allow-once" || kind === "allow-always";

const approvalOptionLabel = (option: ToolApprovalOption) =>
  option.label ??
  (isKnownKind(option.kind)
    ? APPROVAL_OPTION_DEFAULT_LABELS[option.kind]
    : undefined) ??
  option.id;

const isQuestion = (approval: ToolCallMessagePart["approval"]) =>
  approval?.display === "select" || approval?.display === "text";

export const offersInterruptAction = (
  status: ToolCallMessagePartStatus | undefined,
  approval: ToolCallMessagePart["approval"],
  interrupt: ToolCallMessagePart["interrupt"],
) =>
  status?.type !== "requires-action" ||
  status.reason !== "interrupt" ||
  approval != null ||
  interrupt != null;

const ApprovalButton: FC<{
  label: string;
  primary?: boolean;
  disabled: boolean;
  onPress: () => void;
}> = ({ label, primary = false, disabled, onPress }) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    accessibilityRole="button"
    accessibilityLabel={label}
    hitSlop={textButtonHitSlop}
    className={cn(
      "h-8 justify-center rounded-full px-3.5 disabled:opacity-50",
      primary ? inkButton : "border-border/60 active:bg-foreground/5 border",
    )}
  >
    <Text
      variant="caption"
      weight="medium"
      tone="default"
      className={primary ? "text-background" : undefined}
    >
      {label}
    </Text>
  </Pressable>
);

export const ToolFallbackApproval: FC<
  Partial<
    Pick<
      ToolCallMessagePartProps,
      "addResult" | "resume" | "respondToApproval" | "status"
    >
  > & {
    interrupt?: ToolCallMessagePart["interrupt"];
    approval?: ToolCallMessagePart["approval"];
    argsText?: string;
    className?: string;
  }
> = ({
  addResult,
  resume,
  interrupt,
  approval,
  respondToApproval,
  status,
  argsText,
  className,
}) => {
  const hydrated = useHydrated();
  const composerOwnsHitl = useComposerOwnsHitl();
  const [submitted, setSubmitted] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error ?? undefined);

  // Composer shell owns interactive HITL while waitingAction is set.
  if (composerOwnsHitl) return null;

  if (
    approval != null &&
    (approval.approved !== undefined || approval.resolution !== undefined)
  )
    return null;

  if (!offersInterruptAction(status, approval, interrupt)) return null;

  // A declared option list is a host constraint: the kit never adds an
  // approval path beyond it, and keeps a refusal path only for an action.
  const declaredOptions = respondToApproval ? approval?.options : undefined;
  const acceptsText =
    approval != null &&
    respondToApproval != null &&
    toolApprovalAcceptsText(approval);

  const submit = (send: () => Promise<void> | void) => {
    setSubmitted(true);
    setError(null);
    void (async () => {
      try {
        await send();
      } catch (sendError) {
        setSubmitted(false);
        setError(
          sendError instanceof Error ? sendError.message : String(sendError),
        );
      }
    })();
  };

  const typedNote = () => (answer.trim() ? { text: answer } : {});

  const respond = (approved: boolean) => {
    if (submitted) return;
    if (
      approval != null &&
      approval.approved === undefined &&
      respondToApproval
    ) {
      submit(() => respondToApproval({ approved, ...typedNote() }));
    } else if (interrupt) {
      submit(() => resume?.({ approved }));
    } else if (
      status?.type === "requires-action" &&
      status.reason === "interrupt"
    ) {
      return;
    } else {
      submit(() => addResult?.(approved ? APPROVED_RESULT : DENIED_RESULT));
    }
  };

  // A custom kind has no decision class for the runtime to derive, so picking
  // one resolves as approved.
  const respondWithOption = (option: ToolApprovalOption) => {
    if (submitted) return;
    setConfirmingId(null);
    submit(() =>
      respondToApproval?.(
        isKnownKind(option.kind)
          ? { optionId: option.id, ...typedNote() }
          : { optionId: option.id, approved: true, ...typedNote() },
      ),
    );
  };

  // An empty answer is sent as given; a host that cannot record one rejects
  // it, which reopens the controls.
  const submitAnswer = () => {
    if (submitted) return;
    submit(() => respondToApproval?.({ text: answer }));
  };

  const dismiss = () => {
    if (submitted) return;
    submit(() => respondToApproval?.({ approved: false }));
  };

  const handleOption = (option: ToolApprovalOption) => {
    if (option.confirm) {
      setConfirmingId(option.id);
    } else {
      respondWithOption(option);
    }
  };

  const confirming =
    confirmingId != null
      ? declaredOptions?.find((o) => o.id === confirmingId)
      : undefined;

  const question = isQuestion(approval);
  const dismissible =
    question && respondToApproval != null && approval?.dismissible === true;

  const dismissButton = dismissible ? (
    <ApprovalButton label="Dismiss" disabled={submitted} onPress={dismiss} />
  ) : null;

  const subject = argsText ? (
    <View className="aui-tool-fallback-approval-args bg-muted/40 rounded-xl px-2.5 py-2">
      <Text
        variant="caption"
        className={mono}
        style={monoStyle}
        selectable
      >
        {argsText}
      </Text>
    </View>
  ) : null;

  const promptText = approval?.prompt ? (
    <Text
      variant="secondary"
      tone="default"
      className="aui-tool-fallback-approval-prompt"
    >
      {approval.prompt}
    </Text>
  ) : null;

  const errorText = error ? (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion={webLiveRegion}
      variant="caption"
      tone="destructive"
      className="aui-tool-fallback-approval-error"
    >
      {error}
    </Text>
  ) : null;

  const answerField = acceptsText ? (
    <View className="aui-tool-fallback-approval-answer gap-2">
      <TextInput
        value={answer}
        onChangeText={setAnswer}
        editable={!submitted}
        multiline
        textAlignVertical="top"
        accessibilityLabel={question ? (approval?.prompt ?? "Answer") : "Note"}
        placeholder={
          question ? "Type your answer" : "Add a note to your decision"
        }
        placeholderTextColorClassName={
          hydrated ? "accent-muted-foreground/60" : undefined
        }
        className={cn(
          "web:resize-none web:outline-none min-h-16 rounded-lg px-2.5 py-2",
          textVariants({ variant: "secondary", tone: "default" }),
          field,
        )}
      />
      {question && (
        <View className="flex-row flex-wrap items-center gap-2">
          <ApprovalButton
            label="Send"
            primary
            disabled={submitted}
            onPress={submitAnswer}
          />
          {dismissButton}
        </View>
      )}
    </View>
  ) : null;

  if (confirming) {
    const confirmMeta =
      typeof confirming.confirm === "object" ? confirming.confirm : undefined;
    const confirmDescription =
      confirmMeta?.description ?? confirming.description;
    return (
      <View
        className={cn("aui-tool-fallback-approval-confirm gap-2", className)}
      >
        {subject}
        <Text variant="secondary" weight="semibold">
          {confirmMeta?.title ?? `${approvalOptionLabel(confirming)}?`}
        </Text>
        {confirmDescription && (
          <Text variant="secondary">{confirmDescription}</Text>
        )}
        {confirming.grants && confirming.grants.length > 0 && (
          <View className="aui-tool-fallback-approval-confirm-grants items-start gap-1">
            {confirming.grants.map((grant) => (
              <View key={grant} className={cn("rounded px-1.5 py-0.5", field)}>
                <Text
                  variant="caption"
                  tone="default"
                  className={mono}
                  style={monoStyle}
                  selectable
                >
                  {grant}
                </Text>
              </View>
            ))}
          </View>
        )}
        <View className="flex-row flex-wrap items-center gap-2">
          <ApprovalButton
            label="Confirm"
            primary
            disabled={submitted}
            onPress={() => respondWithOption(confirming)}
          />
          <ApprovalButton
            label="Back"
            disabled={submitted}
            onPress={() => setConfirmingId(null)}
          />
        </View>
      </View>
    );
  }

  if (declaredOptions && declaredOptions.length > 0) {
    const allowOptions = declaredOptions.filter((o) => isAllowKind(o.kind));
    const customOptions = declaredOptions.filter((o) => !isKnownKind(o.kind));
    const rejectOptions = declaredOptions.filter(
      (o) => isKnownKind(o.kind) && !isAllowKind(o.kind),
    );
    return (
      <View className={cn("aui-tool-fallback-approval gap-2", className)}>
        {subject}
        {promptText}
        <View className="flex-row flex-wrap items-center gap-2">
          {[...allowOptions, ...customOptions, ...rejectOptions].map(
            (option) => (
              <ApprovalButton
                key={option.id}
                label={approvalOptionLabel(option)}
                primary={option === allowOptions[0]}
                disabled={submitted}
                onPress={() => handleOption(option)}
              />
            ),
          )}
          {rejectOptions.length === 0 && !question && (
            <ApprovalButton
              label="Deny"
              disabled={submitted}
              onPress={() => respond(false)}
            />
          )}
          {!acceptsText && dismissButton}
        </View>
        {answerField}
        {errorText}
      </View>
    );
  }

  // A question carries no decision to fabricate, so it renders only what the
  // request declared.
  if (question) {
    return (
      <View className={cn("aui-tool-fallback-approval gap-2", className)}>
        {subject}
        {promptText}
        {answerField}
        {!acceptsText && dismissButton && (
          <View className="flex-row flex-wrap items-center gap-2">
            {dismissButton}
          </View>
        )}
        {errorText}
      </View>
    );
  }

  return (
    <View className={cn("aui-tool-fallback-approval gap-2", className)}>
      {subject}
      {promptText}
      <View className="flex-row flex-wrap items-center gap-2">
        <ApprovalButton
          label="Allow"
          primary
          disabled={submitted}
          onPress={() => respond(true)}
        />
        <ApprovalButton
          label="Deny"
          disabled={submitted}
          onPress={() => respond(false)}
        />
      </View>
      {answerField}
      {errorText}
    </View>
  );
};

export const ToolFallback: ToolCallMessagePartComponent = ({
  toolName,
  args,
  argsText,
  status,
  approval,
  interrupt,
  addResult,
  resume,
  respondToApproval,
  result,
  isError,
}) => {
  const workspace = useWorkspaceOptional();
  const code = useMemo(
    () => inlineCodeResult({ toolName, args, result, isError, status, approval }),
    [toolName, args, result, isError, status, approval],
  );
  const isCancelled =
    status.type === "incomplete" && status.reason === "cancelled";
  const isRequiresAction = status.type === "requires-action";
  const shouldRenderApproval =
    isRequiresAction &&
    offersInterruptAction(status, approval, interrupt) &&
    respondToApproval != null;

  useEffect(() => {
    if (toolName !== "browser" || !workspace) return;
    if (!result || typeof result !== "object" || Array.isArray(result)) return;
    const tabs = (result as { tabs?: unknown }).tabs;
    if (!Array.isArray(tabs) || tabs.length === 0) return;
    workspace.openBrowserPages(
      tabs.filter(
        (tab): tab is {
          id: string;
          url: string;
          title: string;
          active: boolean;
        } =>
          !!tab &&
          typeof tab === "object" &&
          typeof (tab as { id?: unknown }).id === "string",
      ),
    );
    const mode = (result as { controlMode?: unknown }).controlMode;
    if (mode === "agent" || mode === "user") {
      workspace.setControlMode(mode);
    }
    void workspace.ensureViewUrl();
  }, [toolName, result, workspace]);

  useEffect(() => {
    if (toolName !== "desktop" || !workspace) return;
    if (!result || typeof result !== "object" || Array.isArray(result)) return;
    const ready = (result as { ready?: unknown }).ready;
    const ok = (result as { ok?: unknown }).ok;
    if (ready === true || ok === true) {
      workspace.openDesktop("Desktop");
      void workspace.ensureDesktopViewUrl();
    }
  }, [toolName, result, workspace]);
  const resolution = approvalResolution(approval);
  const detail = approvalDetail(
    args && typeof args === "object" && !Array.isArray(args)
      ? (args as Record<string, unknown>)
      : undefined,
  );
  const presentation = getToolPresentation(toolName);
  const label =
    status.type === "running"
      ? `Running ${presentation.label}…`
      : isRequiresAction
        ? `Waiting on ${presentation.label}`
        : status.type === "incomplete"
          ? `${isCancelled ? "Cancelled" : "Failed"} ${presentation.label}`
          : presentation.label;
  const error =
    status.type === "incomplete" && status.error != null
      ? formatUnknownValue(status.error)
      : "";
  const resultSummary =
    result && typeof result === "object" && !Array.isArray(result) && typeof (result as { summary?: unknown }).summary === "string"
      ? (result as { summary: string }).summary
      : null;

  // Text-only asks render like assistant prose; the normal composer answers.
  const textOnlyQuestion =
    isRequiresAction &&
    isQuestion(approval) &&
    (approval?.display === "text" ||
      !approval?.options ||
      approval.options.length === 0) &&
    Boolean(approval?.prompt);

  if (textOnlyQuestion) {
    return (
      <Text
        variant="body"
        className="leading-snug"
        testID="text-only-question-prompt"
      >
        {approval!.prompt}
      </Text>
    );
  }

  const codeCard = code?.kind === "receipt" ? (
    <CoderSettledReceipt handoff={code.handoff} />
  ) : code?.kind === "watch" ? (
    <DeployWatchStack handles={[code.handle]} />
  ) : null;
  if (codeCard && !resolution) return codeCard;

  if (toolName === "generate_image") {
    return (
      <GenerateImageToolCard
        args={
          args && typeof args === "object" && !Array.isArray(args)
            ? (args as {
                prompt?: string;
                size?: string;
                aspectRatio?: string;
              })
            : undefined
        }
        result={result}
        status={status}
      />
    );
  }

  if (toolName === "generate_svg") {
    return (
      <GenerateSvgToolCard
        args={
          args && typeof args === "object" && !Array.isArray(args)
            ? (args as { prompt?: string; filePath?: string })
            : undefined
        }
        result={result}
        status={status}
      />
    );
  }

  if (toolName === "list_drive_files" || toolName === "read_drive_file") {
    const files = driveFilesFromToolResult(result).filter(
      (file) => file.mimeType !== "application/vnd.google-apps.folder",
    );
    if (files.length === 0) return null;
    return (
      <View className="gap-2 py-1">
        {files.map((file) => (
          <DriveFileCard key={file.id} file={file} />
        ))}
      </View>
    );
  }

  if (toolName === "write_file") {
    return (
      <WritingFileCard
        args={
          args && typeof args === "object" && !Array.isArray(args)
            ? (args as Record<string, unknown>)
            : undefined
        }
        argsText={argsText}
        status={status}
        result={result}
      />
    );
  }

  return (
    <View className="aui-tool-fallback-root gap-2 py-0.5">
      <View className="aui-tool-fallback-header flex-row items-center gap-2">
        <Icon as={presentation.icon} className="text-muted-foreground size-4" />
        <Text
          variant="secondary"
          weight="medium"
          className="aui-tool-fallback-title flex-1 opacity-80"
        >
          {label}
        </Text>
        {resolution === "approved" ? (
          <View className="flex-row items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5">
            <Icon as={CheckIcon} className="size-3 text-emerald-700 dark:text-emerald-400" />
            <Text
              variant="caption"
              weight="medium"
              className="text-emerald-800 dark:text-emerald-300"
            >
              Approved
            </Text>
          </View>
        ) : null}
        {resolution === "denied" ? (
          <View className="flex-row items-center gap-1 rounded-full bg-foreground/5 px-2 py-0.5">
            <Icon as={XIcon} className="text-muted-foreground size-3" />
            <Text variant="caption" weight="medium">
              Cancelled
            </Text>
          </View>
        ) : null}
      </View>
      {detail ? (
        <Text
          variant="caption"
          className="ps-6 leading-snug"
          numberOfLines={3}
        >
          {detail}
        </Text>
      ) : null}
      {resolution === "approved" ? (
        <Text variant="caption" className="ps-6 leading-snug">
          {resultSummary
            ? `You approved · ${resultSummary}`
            : "You approved this step."}
        </Text>
      ) : null}
      {resolution === "denied" ? (
        <Text variant="caption" className="ps-6 leading-snug">
          {approval?.reason
            ? `You cancelled · ${approval.reason}`
            : "You cancelled this step."}
        </Text>
      ) : null}
      {error !== "" && (
        <View className="aui-tool-fallback-error gap-0.5 ps-6">
          <Text variant="caption" weight="semibold">
            {isCancelled ? "Cancelled reason:" : "Error:"}
          </Text>
          <Text variant="caption" selectable>
            {error}
          </Text>
        </View>
      )}
      {shouldRenderApproval && (
        <ToolFallbackApproval
          addResult={addResult}
          resume={resume}
          interrupt={interrupt}
          approval={approval}
          respondToApproval={respondToApproval}
          status={status}
          argsText={argsText}
        />
      )}
      {codeCard}
    </View>
  );
};
