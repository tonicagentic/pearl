import {
  Button,
  Host,
  HStack,
  List,
  Section,
  Spacer,
  SwipeActions,
  Text as SwiftText,
  Toggle,
  VStack,
} from "@expo/ui/swift-ui";
import {
  buttonStyle,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  listStyle,
  scrollContentBackground,
  scrollEdgeEffectStyle,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useCSSVariable } from "uniwind";
import { View } from "react-native";

import { formatQuietCheck } from "../../../lib/automations/schedule";
import { OfflineBanner } from "@/components/shell/offline-banner";
import type { AutomationDto } from "@/src/automations-client";
import {
  usePearlCardBackground,
  usePearlScreenBackground,
} from "@/src/navigation-theme";

const ROW_CHROME = [
  listRowInsets({ top: 10, bottom: 10, leading: 16, trailing: 16 }),
];

/** iOS Scheduled hub: inset grouped SwiftUI list with swipe-to-delete. */
export function AutomationsListIOS({
  rows,
  busyId,
  pending,
  showError,
  contentBottomInset,
  onOpenEdit,
  onToggle,
  onDelete,
  onRetry,
}: {
  readonly rows: readonly AutomationDto[];
  readonly busyId: string | null;
  readonly pending: boolean;
  readonly showError: boolean;
  readonly contentBottomInset: number;
  readonly onOpenEdit: (id: string) => void;
  readonly onToggle: (row: AutomationDto, enabled: boolean) => void;
  readonly onDelete: (row: AutomationDto) => void;
  readonly onRetry: () => void;
}) {
  const pageBackground = usePearlScreenBackground();
  const cardBackground = usePearlCardBackground();
  const primary = useCSSVariable("--color-primary") as string | undefined;

  return (
    <View style={{ flex: 1, backgroundColor: pageBackground, overflow: "hidden" }}>
      <OfflineBanner compact />
      <Host style={{ flex: 1, backgroundColor: pageBackground }}>
        <List
          modifiers={[
            listStyle("insetGrouped"),
            scrollContentBackground("hidden"),
            scrollEdgeEffectStyle("soft"),
          ]}
        >
          <Section>
            {pending ? (
              <SwiftText
                modifiers={[
                  foregroundStyle({ type: "hierarchical", style: "secondary" }),
                  font({ size: 15 }),
                  ...ROW_CHROME,
                ]}
              >
                Schedule changes pending sync. Existing schedules may still run on
                the server.
              </SwiftText>
            ) : null}
            {showError ? (
              <Button
                label="Couldn't refresh scheduled jobs. Tap to retry."
                onPress={onRetry}
                modifiers={[buttonStyle("plain"), ...ROW_CHROME]}
              />
            ) : null}

            <List.ForEach
              data={rows}
              keyExtractor={(row) => row.id}
              estimatedItemSize={64}
              recycling={false}
            >
              {({ item: row }) => (
                <AutomationScheduleRow
                  row={row}
                  busy={busyId === row.id}
                  rowBackground={cardBackground}
                  tintColor={primary}
                  onOpenEdit={() => onOpenEdit(row.id)}
                  onToggle={(enabled) => onToggle(row, enabled)}
                  onDelete={() => onDelete(row)}
                />
              )}
            </List.ForEach>

            {contentBottomInset > 0 ? (
              <Spacer
                modifiers={[
                  frame({ height: contentBottomInset }),
                  listRowInsets({ top: 0, leading: 0, bottom: 0, trailing: 0 }),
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

function AutomationScheduleRow({
  row,
  busy,
  rowBackground,
  tintColor,
  onOpenEdit,
  onToggle,
  onDelete,
}: {
  readonly row: AutomationDto;
  readonly busy: boolean;
  readonly rowBackground: string;
  readonly tintColor?: string;
  readonly onOpenEdit: () => void;
  readonly onToggle: (enabled: boolean) => void;
  readonly onDelete: () => void;
}) {
  const subtitle = row.lastQuietCheckAt
    ? `${row.scheduleSummary}\n${formatQuietCheck(row.lastQuietCheckAt)}`
    : row.scheduleSummary;

  const rowBody = (
    <HStack spacing={12} alignment="center">
      <Button
        onPress={onOpenEdit}
        modifiers={[
          buttonStyle("plain"),
          frame({ maxWidth: 9999, alignment: "leading" }),
        ]}
      >
        <VStack spacing={2} alignment="leading">
          <SwiftText modifiers={[lineLimit(1), font({ size: 17, weight: "medium" })]}>
            {row.name}
          </SwiftText>
          <SwiftText
            modifiers={[
              lineLimit(2),
              font({ size: 13 }),
              foregroundStyle({ type: "hierarchical", style: "secondary" }),
            ]}
          >
            {subtitle}
          </SwiftText>
        </VStack>
      </Button>
      <Spacer />
      <Toggle
        label={row.name}
        isOn={row.enabled}
        onIsOnChange={(enabled) => {
          if (!busy) onToggle(enabled);
        }}
        modifiers={tintColor ? [tint(tintColor)] : []}
      />
    </HStack>
  );

  return (
    <SwipeActions
      modifiers={[...ROW_CHROME, listRowBackground(rowBackground)]}
    >
      {rowBody}
      <SwipeActions.Actions edge="trailing" allowsFullSwipe={false}>
        <Button
          label="Delete"
          systemImage="trash"
          role="destructive"
          onPress={onDelete}
        />
      </SwipeActions.Actions>
    </SwipeActions>
  );
}