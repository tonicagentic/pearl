import { useState } from "react";

import { ProjectMark } from "@/components/project-mark";
import { ProjectIconSheet } from "@/components/projects/project-icon-sheet";
import { AddComposer } from "@/components/ui/add-composer";
import { TEXT_METRICS } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { useQueryClient } from "@tanstack/react-query";
import { cacheProject, writeLocal } from "@/src/offline/workspace-cache";
import { hasStore } from "@/src/offline/store";
import { useNetworkStatus } from "@/src/network-status";
import {
  createTempId,
  isRetryableMutationError,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
import {
  createProjectRequest,
  type ProjectDto,
  type ProjectLabelColor,
} from "@/src/projects-client";

type Step = 0 | 1;

/** New-project wizard: Name → Summary (+ optional icon). */
type CreateProjectProps = {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onCreated: (project: ProjectDto) => void;
};

export function CreateProjectModal(props: CreateProjectProps) {
  return <CreateProjectForm key={String(props.open)} {...props} />;
}

function CreateProjectForm({ open, onClose, onCreated }: CreateProjectProps) {
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const [step, setStep] = useState<Step>(0);
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [iconKey, setIconKey] = useState<string | null>(null);
  const [color, setColor] = useState<ProjectLabelColor | null>(null);
  const [iconSheetOpen, setIconSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = () => {
    if (busy || name.trim().length === 0) return;
    setBusy(true);
    setError(null);
    const trimmedName = name.trim();
    const trimmedInstructions = instructions.trim();

    const enqueueOfflineProject = () => {
      const tempId = createTempId();
      const now = new Date().toISOString();
      const optimistic: ProjectDto = {
        id: tempId,
        name: trimmedName,
        instructions: trimmedInstructions,
        status: "backlog",
        priority: "none",
        startDate: null,
        targetDate: null,
        iconKey,
        color,
        driveName: null,
        labels: [],
        openIssueCount: 0,
        resolvedIssueCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      writeLocal(() => {
        enqueueMutation({
          kind: "project:create",
          tempId,
          payload: {
            name: trimmedName,
            instructions: trimmedInstructions || undefined,
            icon: iconKey,
            color,
          },
        });
        cacheProject(client, optimistic);
      });
      onCreated(optimistic);
    };

    if (offline || hasStore()) {
      enqueueOfflineProject();
      return;
    }

    void createProjectRequest({
      name: trimmedName,
      instructions: trimmedInstructions || undefined,
      iconKey,
      color,
    })
      .then(onCreated)
      .catch((cause) => {
        if (isRetryableMutationError(cause)) {
          enqueueOfflineProject();
          return;
        }
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not create the project.",
        );
        setBusy(false);
      });
  };

  const goBack = () => {
    if (step === 0) {
      onClose();
      return;
    }
    setError(null);
    setStep(0);
  };

  const primary = () => {
    if (step === 0) {
      if (name.trim().length === 0) return;
      setError(null);
      setStep(1);
      return;
    }
    create();
  };

  return (
    <>
      <AddComposer
        open={open}
        onClose={onClose}
        onSubmit={primary}
        canSubmit={step === 0 ? name.trim().length > 0 && !busy : !busy}
        busy={busy && step === 1}
        sheetTitle="New project"
        submitLabel={step === 0 ? "Continue" : "Create project"}
        leading={step === 0 ? "close" : "back"}
        onLeadingPress={step === 0 ? onClose : goBack}
        showTitleField={step === 0}
        title={name}
        onChangeTitle={setName}
        titlePlaceholder="Project name"
        titleAccessibilityLabel="Project name"
        titleMaxLength={120}
        titleAutoFocus={step === 0}
        scrollable={step === 1}
        error={error}
        hero={
          step === 1 ? (
            <ProjectMark
              name={name || "project"}
              iconKey={iconKey}
              color={color}
              size="lg"
              onPress={() => setIconSheetOpen(true)}
            />
          ) : undefined
        }
      >
        {step === 1 ? (
          <TextField
            variant="plain"
            accessibilityLabel="Project summary"
            autoFocus
            className="min-h-24"
            style={TEXT_METRICS.body}
            multiline
            onChangeText={setInstructions}
            placeholder="Short summary…"
            value={instructions}
          />
        ) : null}
      </AddComposer>

      <ProjectIconSheet
        open={iconSheetOpen}
        onClose={() => setIconSheetOpen(false)}
        name={name || "project"}
        iconKey={iconKey}
        color={color}
        onChange={(next) => {
          setIconKey(next.iconKey);
          setColor(next.color);
        }}
      />
    </>
  );
}
