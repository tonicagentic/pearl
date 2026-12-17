import { useMemo } from "react";
import { View } from "react-native";
import {
  Button,
  Circle,
  ContextMenu,
  Host,
  HStack,
  Image,
  List,
  Section,
  Spacer,
  SwipeActions,
  Text as SwiftText,
  VStack,
} from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  alignmentGuide,
  buttonStyle,
  contentShape,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  listStyle,
  opacity,
  padding,
  refreshable,
  scrollContentBackground,
  scrollDismissesKeyboard,
  scrollEdgeEffectStyle,
  scrollIndicators,
  shapes,
  tint,
} from "@expo/ui/swift-ui/modifiers";

import {
  formatJobTimestamp,
  previewCopyForJob,
  type JobsListActionHandlers,
  type JobsListProps,
  type JobsListSection,
} from "@/components/jobs/jobs-list-types";
import {
  CHAT_PRESENCE_AMBER,
  CHAT_PRESENCE_BLUE,
  CHAT_PRESENCE_GREEN,
  chatListPresence,
  chatPresenceAccessibilityLabel,
} from "@/src/chat-presence";
import type { ChatListItem } from "@/src/chats-client";
import {
  usePearlMutedForeground,
  usePearlPrimary,
  usePearlScreenBackground,
} from "@/src/navigation-theme";

const STATUS_SLOT = 10;
const ROW_GAP = 10;
/** Aligns the plain list separator with the leading edge of the title column. */
const SEPARATOR_LEADING = STATUS_SLOT + ROW_GAP;

/** Full-row hit target: plain Buttons only hit visible labels unless shaped. */
const FULL_ROW_HIT = [
  contentShape(shapes.rectangle()),
  frame({ maxWidth: 9999, alignment: "leading" as const }),
];

/** Native iOS SwiftUI List for Jobs: status dots, pull-to-refresh, swipe-to-archive, swipe-to-link project. */
export function JobsList({
  jobs,
  sections,
  showProjectChip = true,
  projectNames,
  contentBottom,
  hasNextPage,
  isFetchingNextPage,
  onLoadMore,
  onRefresh,
  onOpenJob,
  actions,
}: JobsListProps) {
  const pageBackground = usePearlScreenBackground();
  const mutedColor = usePearlMutedForeground();
  const primaryColor = usePearlPrimary();

  // Keep the SwiftUI `.refreshable` modifier referentially stable across
  // re-renders while a pull-to-refresh or background poll is in flight.
  const listModifiers = useMemo(
    () => [
      listStyle("plain" as const),
      scrollContentBackground("hidden" as const),
      scrollIndicators("hidden" as const, "vertical" as const),
      scrollDismissesKeyboard("interactively" as const),
      scrollEdgeEffectStyle("soft" as const),
      refreshable(onRefresh),
    ],
    [onRefresh],
  );

  return (
    <View style={{ flex: 1, backgroundColor: pageBackground }}>
      <Host style={{ flex: 1, backgroundColor: pageBackground }}>
        <List modifiers={listModifiers}>
          {(sections ?? [{ id: "jobs", jobs }]).map((section) => (
            <JobSection
              key={section.id}
              section={section}
              pageBackground={pageBackground}
              mutedColor={mutedColor}
              primaryColor={primaryColor}
              projectNames={projectNames}
              showProjectChip={showProjectChip}
              onOpenJob={onOpenJob}
              actions={actions}
            />
          ))}
          <Section>
            {hasNextPage ? (
              <Button
                label={isFetchingNextPage ? "Loading…" : "Load more"}
                onPress={onLoadMore}
                modifiers={[
                  buttonStyle("plain"),
                  foregroundStyle({
                    type: "hierarchical",
                    style: "secondary",
                  }),
                  font({ size: 15 }),
                  listRowInsets({
                    top: 14,
                    bottom: 14,
                    leading: 20,
                    trailing: 20,
                  }),
                  listRowBackground(pageBackground),
                  listRowSeparator("hidden"),
                ]}
              />
            ) : null}

            {contentBottom > 0 ? (
              <Circle
                modifiers={[
                  frame({ width: 1, height: contentBottom }),
                  opacity(0),
                  listRowInsets({
                    top: 0,
                    bottom: 0,
                    leading: 0,
                    trailing: 0,
                  }),
                  listRowBackground(pageBackground),
                  listRowSeparator("hidden"),
                ]}
              />
            ) : null}
          </Section>
        </List>
      </Host>
    </View>
  );
}

function JobSection({
  section,
  pageBackground,
  mutedColor,
  primaryColor,
  projectNames,
  showProjectChip,
  onOpenJob,
  actions,
}: {
  readonly section: JobsListSection;
  readonly pageBackground: string;
  readonly mutedColor: string;
  readonly primaryColor: string;
  readonly projectNames: ReadonlyMap<string, string>;
  readonly showProjectChip: boolean;
  readonly onOpenJob: (job: ChatListItem) => void;
  readonly actions: JobsListActionHandlers;
}) {
  if (section.jobs.length === 0) return null;
  const rows = (
    <List.ForEach
      data={section.jobs}
      keyExtractor={(job) => job.id}
      estimatedItemSize={72}
      recycling={false}
    >
      {({ item: job }) => (
        <JobRow
          job={job}
          pageBackground={pageBackground}
          mutedColor={mutedColor}
          primaryColor={primaryColor}
          projectName={
            showProjectChip && job.projectId
              ? (projectNames.get(job.projectId) ?? "Project")
              : null
          }
          onOpen={() => onOpenJob(job)}
          actions={actions}
        />
      )}
    </List.ForEach>
  );
  if (!section.title) return <Section>{rows}</Section>;
  return <Section title={section.title}>{rows}</Section>;
}

function JobRow({
  job,
  pageBackground,
  mutedColor,
  primaryColor,
  projectName,
  onOpen,
  actions,
}: {
  readonly job: ChatListItem;
  readonly pageBackground: string;
  readonly mutedColor: string;
  readonly primaryColor: string;
  readonly projectName: string | null;
  readonly onOpen: () => void;
  readonly actions: JobsListActionHandlers;
}) {
  const presence = chatListPresence(job);
  const timestamp = formatJobTimestamp(job.updatedAt);
  const preview = previewCopyForJob(job);
  const projectId = job.projectId ?? null;

  const dotColor =
    presence === "working"
      ? CHAT_PRESENCE_GREEN
      : presence === "waiting"
        ? CHAT_PRESENCE_AMBER
        : presence === "unread"
          ? CHAT_PRESENCE_BLUE
          : null;

  const statusDot = dotColor ? (
    <Image
      systemName="circle.fill"
      size={9}
      modifiers={[
        frame({ width: STATUS_SLOT, height: STATUS_SLOT }),
        tint(dotColor),
      ]}
    />
  ) : (
    <Circle
      modifiers={[
        frame({ width: STATUS_SLOT, height: STATUS_SLOT }),
        opacity(0),
      ]}
    />
  );

  // Button (not onTapGesture) so ContextMenu.Trigger still receives taps.
  const row = (
    <Button
      onPress={onOpen}
      modifiers={[
        buttonStyle("plain"),
        ...FULL_ROW_HIT,
        accessibilityLabel(
          [chatPresenceAccessibilityLabel(job.title, presence), projectName, timestamp]
            .filter(Boolean)
            .join(", "),
        ),
      ]}
    >
      <HStack spacing={ROW_GAP} alignment="top">
        <VStack modifiers={[padding({ top: 6 })]}>{statusDot}</VStack>

        <VStack spacing={3} alignment="leading">
          <HStack spacing={6} alignment="center">
            <SwiftText
              modifiers={[
                lineLimit(1),
                font({ size: 16, weight: "semibold" }),
              ]}
            >
              {job.title}
            </SwiftText>
            <Spacer />
            {timestamp ? (
              <SwiftText
                modifiers={[
                  lineLimit(1),
                  font({ size: 13 }),
                  foregroundStyle({
                    type: "hierarchical",
                    style: "secondary",
                  }),
                ]}
              >
                {timestamp}
              </SwiftText>
            ) : null}
            <Image
              systemName="chevron.right"
              size={11}
              modifiers={[
                foregroundStyle({
                  type: "hierarchical",
                  style: "tertiary",
                }),
              ]}
            />
          </HStack>

          <SwiftText
            modifiers={[
              lineLimit(2),
              font({ size: 14 }),
              foregroundStyle({
                type: "hierarchical",
                style: "secondary",
              }),
            ]}
          >
            {preview}
          </SwiftText>

          {projectName ? (
            <HStack spacing={4} alignment="center">
              <Image
                systemName="folder.fill"
                size={11}
                modifiers={[tint(mutedColor)]}
              />
              <SwiftText
                modifiers={[
                  lineLimit(1),
                  font({ size: 12 }),
                  foregroundStyle({
                    type: "hierarchical",
                    style: "secondary",
                  }),
                ]}
              >
                {projectName}
              </SwiftText>
            </HStack>
          ) : null}
        </VStack>
      </HStack>
    </Button>
  );

  return (
    <SwipeActions
      modifiers={[
        listRowInsets({
          top: 12,
          bottom: 12,
          leading: 12,
          trailing: 16,
        }),
        listRowBackground(pageBackground),
        alignmentGuide("listRowSeparatorLeading", SEPARATOR_LEADING),
      ]}
    >
      <ContextMenu>
        <ContextMenu.Trigger>{row}</ContextMenu.Trigger>
        <ContextMenu.Items>
          <Button
            label="Rename"
            systemImage="pencil"
            onPress={() => actions.onRename(job)}
          />
          <Button
            label={projectId ? "Move to project" : "Link to project"}
            systemImage={projectId ? "folder" : "folder.badge.plus"}
            onPress={() => actions.onMoveToProject(job)}
          />
          {projectId ? (
            <Button
              label="Remove from project"
              systemImage="folder.badge.minus"
              onPress={() => actions.onRemoveFromProject(job)}
            />
          ) : null}
          <Button
            label="Archive"
            systemImage="archivebox"
            role="destructive"
            onPress={() => actions.onArchive(job)}
          />
        </ContextMenu.Items>
      </ContextMenu>

      <SwipeActions.Actions edge="leading">
        <Button
          label={projectId ? "Move" : "Project"}
          systemImage={projectId ? "folder" : "folder.badge.plus"}
          onPress={() => actions.onMoveToProject(job)}
          modifiers={[tint(primaryColor)]}
        />
      </SwipeActions.Actions>

      <SwipeActions.Actions edge="trailing" allowsFullSwipe>
        <Button
          label="Archive"
          systemImage="archivebox"
          role="destructive"
          onPress={() => actions.onArchive(job)}
        />
      </SwipeActions.Actions>
    </SwipeActions>
  );
}
