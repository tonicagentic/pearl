import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";

import { CostMeter } from "@/components/assistant-ui/elements/cost-meter";
import { QuotaBanner } from "@/components/assistant-ui/elements/quota-banner";
import { TraceWaterfall } from "@/components/assistant-ui/elements/trace-waterfall";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Text } from "@/components/ui/text";
import { fetchBillingStatus } from "@/src/billing-client";
import { useEveEvents } from "@/src/chat/eve-events";
import {
  costMeterProps,
  formatUsd,
  quotaBannerProps,
  threadTraceFromEvents,
  type BillingStatusLike,
  type ThreadTraceEvent,
} from "@/src/thread-trace";

export function ThreadCostDrawer({
  open,
  onClose,
  events: eventsProp,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  /** When set, use these events instead of the active chat store (home list). */
  readonly events?: readonly ThreadTraceEvent[];
}) {
  const router = useRouter();
  const liveEvents = useEveEvents() as readonly ThreadTraceEvent[];
  const events = eventsProp ?? liveEvents;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [billing, setBilling] = useState<BillingStatusLike | null>(null);

  useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    let cancelled = false;
    void fetchBillingStatus().then((next) => {
      if (!cancelled) setBilling(next);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const trace = useMemo(
    () => threadTraceFromEvents(events, { nowMs }),
    [events, nowMs],
  );
  const meter = useMemo(() => costMeterProps(trace), [trace]);
  const quota = useMemo(
    () => quotaBannerProps(billing, { nowMs }),
    [billing, nowMs],
  );
  const empty = trace.totals.modelCalls === 0 && trace.tools.count === 0;

  return (
    <PlatformSheet
      open={open}
      onClose={onClose}
      title="Cost"
      snapPoints={["half", "full"]}
    >
      <View className="gap-4 pb-4">
        <Text variant="secondary">Models and tools for this thread</Text>

        {empty ? (
          <View className="rounded-2xl border border-border bg-card px-3 py-4">
            <Text variant="secondary">
              No billed usage in this thread yet.
            </Text>
          </View>
        ) : (
          <>
            <CostMeter
              runCost={meter.runCost}
              sessionCost={meter.sessionCost}
              lines={meter.lines}
            />

            {trace.tools.bySource.length > 0 ? (
              <View className="gap-1.5 px-1">
                {trace.tools.bySource.map((row) => (
                  <View
                    key={row.source}
                    className="flex-row items-baseline justify-between gap-3"
                  >
                    <Text
                      variant="secondary"
                      className="min-w-0 flex-1 text-sm"
                      numberOfLines={1}
                    >
                      {row.label} · {row.count}
                    </Text>
                    <Text
                      variant="secondary"
                      className="shrink-0 tabular-nums text-foreground/75"
                    >
                      {formatUsd(row.costUsd)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {trace.spans.length > 0 ? (
              <TraceWaterfall
                spans={trace.spans}
                totalMs={trace.totalMs}
                visibleCount={trace.spans.length}
              />
            ) : null}
          </>
        )}

        {quota ? (
          <QuotaBanner
            used={quota.used}
            limit={quota.limit}
            unit={quota.unit}
            resetsIn={quota.resetsIn}
            upgradeLabel="Upgrade"
            onUpgrade={() => {
              onClose();
              router.push("/settings/billing");
            }}
          />
        ) : null}
      </View>
    </PlatformSheet>
  );
}
