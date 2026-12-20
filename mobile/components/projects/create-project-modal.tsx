import { useState } from "react";
import { Alert, View } from "react-native";
import { BookUserIcon, UserIcon } from "@/components/ui/icons";

import { ProjectMark } from "@/components/project-mark";
import { PropertyPill } from "@/components/projects/project-detail/shared";
import {
  priorityLabel,
  priorityMeta,
  PROJECT_PRIORITY_OPTIONS,
  PROJECT_STATUS_OPTIONS,
  statusLabel,
  statusMeta,
} from "@/components/projects/project-property-meta";
import { ProjectIconSheet } from "@/components/projects/project-icon-sheet";
import { PropertyOptionSheet } from "@/components/projects/property-option-sheet";
import { AddComposer } from "@/components/ui/add-composer";
import { Icon } from "@/components/ui/icon";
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
  updateProjectRequest,
  type ProjectDto,
  type ProjectLabelColor,
  type ProjectPriority,
  type ProjectStatus,
} from "@/src/projects-client";

/** New-project create flow: name, summary, icon, and quick properties. */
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
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [iconKey, setIconKey] = useState<string | null>(null);
  const [color, setColor] = useState<ProjectLabelColor | null>(null);
  const [iconSheetOpen, setIconSheetOpen] = useState(false);
  const [statusSheetOpen, setStatusSheetOpen] = useState(false);
  const [prioritySheetOpen, setPrioritySheetOpen] = useState(false);
  const [status, setStatus] = useState<ProjectStatus>("planned");
  const [priority, setPriority] = useState<ProjectPriority>("none");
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
        status,
        priority,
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
        const projectPatch: {
          status?: ProjectStatus;
          priority?: ProjectPriority;
        } = {};
        if (status !== "backlog") projectPatch.status = status;
        if (priority !== "none") projectPatch.priority = priority;
        if (Object.keys(projectPatch).length > 0) {
          enqueueMutation({
            kind: "project:update",
            id: tempId,
            payload: projectPatch,
          });
        }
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
      .then(async (created) => {
        const patch: {
          status?: ProjectStatus;
          priority?: ProjectPriority;
        } = {};
        if (status !== "backlog") patch.status = status;
        if (priority !== "none") patch.priority = priority;
        if (Object.keys(patch).length === 0) {
          onCreated(created);
          return;
        }
        const updated = await updateProjectRequest(created.id, patch).catch(() => created);
        onCreated(updated);
      })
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

  const showComingSoon = (field: string) => {
    Alert.alert(
      `${field} soon`,
      `You can set ${field.toLowerCase()} right after creating the project.`,
    );
  };

  // One icon affordance only: the mark inline with the name (below).
  // The bar is a single wrapped row of property pills — no second mark.
  const propertyBar = (
    <View className="flex-row flex-wrap gap-1.5">
      <PropertyPill
        label={statusLabel(status)}
        icon={statusMeta(status).icon({ size: 14 })}
        onPress={() => setStatusSheetOpen(true)}
      />
      <PropertyPill
        label={priorityLabel(priority)}
        icon={priorityMeta(priority).icon({ size: 14 })}
        onPress={() => setPrioritySheetOpen(true)}
      />
      <PropertyPill
        label="Lead"
        icon={<Icon as={UserIcon} className="size-3.5 text-muted-foreground" />}
        onPress={() => showComingSoon("Lead")}
      />
      <PropertyPill
        label="Members"
        icon={<Icon as={BookUserIcon} className="size-3.5 text-muted-foreground" />}
        onPress={() => showComingSoon("Members")}
      />
    </View>
  );

  return (
    <>
      <AddComposer
        open={open}
        onClose={onClose}
        onSubmit={create}
        canSubmit={name.trim().length > 0 && !busy}
        busy={busy}
        sheetTitle="New project"
        submitLabel="Create project"
        leading="close"
        onLeadingPress={onClose}
        showTitleField
        title={name}
        onChangeTitle={setName}
        titlePlaceholder="Project name"
        titleAccessibilityLabel="Project name"
        titleMaxLength={120}
        titleAutoFocus
        scrollable
        linearStyle
        showHeaderSubmit
        showSubmit={false}
        titleFieldTopSpacing={12}
        titleFieldLeading={
          <ProjectMark
            name={name || "project"}
            iconKey={iconKey}
            color={color}
            size="lg"
            onPress={() => setIconSheetOpen(true)}
          />
        }
        propertyBar={propertyBar}
        error={error}
      >
        {/* Indent to the name's text edge (40pt mark + 12pt gap). */}
        <View className="pl-[52px]">
          <TextField
            variant="plain"
            accessibilityLabel="Project summary"
            className="min-h-24"
            style={TEXT_METRICS.body}
            multiline
            onChangeText={setInstructions}
            placeholder="Short summary..."
            value={instructions}
          />
        </View>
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

      <PropertyOptionSheet
        open={statusSheetOpen}
        onClose={() => setStatusSheetOpen(false)}
        title="Status"
        options={PROJECT_STATUS_OPTIONS.map((option) => ({
          value: option.value,
          label: option.label,
          icon: option.icon({ size: 16 }),
        }))}
        value={status}
        onSelect={setStatus}
      />

      <PropertyOptionSheet
        open={prioritySheetOpen}
        onClose={() => setPrioritySheetOpen(false)}
        title="Priority"
        options={PROJECT_PRIORITY_OPTIONS.map((option) => ({
          value: option.value,
          label: option.label,
          icon: option.icon({ size: 16 }),
        }))}
        value={priority}
        onSelect={setPriority}
      />
    </>
  );
}
