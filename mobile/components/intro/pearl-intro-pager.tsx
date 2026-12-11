import { useCallback, useRef, useState, type ComponentRef } from "react";
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";

import { PearlIntroGraphic } from "@/components/intro/pearl-intro-graphic";
import { PEARL_INTRO_PANELS } from "@/components/intro/pearl-intro-panels";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";

/**
 * Full-bleed horizontal intro pager: graphic collage on top, short copy below,
 * page dots, and optional primary CTA (Next / continue) with Self-host.
 * Pass `showActions={false}` for a swipe-only carousel (signed-out gate).
 */
export function PearlIntroPager({
  onContinueWithHost,
  onSelfHost,
  continueLabel = "Get started",
  compact = false,
  showActions = true,
}: {
  readonly onContinueWithHost?: () => void;
  /** Omitted on locked TestFlight builds that only talk to the host. */
  readonly onSelfHost?: () => void;
  /** Last-slide primary label (About). */
  readonly continueLabel?: string;
  /** Slightly tighter spacing for form sheets / signed-out gate. */
  readonly compact?: boolean;
  /** When false, only the swipeable panels + dots render (no Next / Done). */
  readonly showActions?: boolean;
}) {
  const { width: windowWidth } = useWindowDimensions();
  const [pageWidth, setPageWidth] = useState(windowWidth);
  const [index, setIndex] = useState(0);
  const pagerRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const lastIndex = PEARL_INTRO_PANELS.length - 1;
  const onLast = index >= lastIndex;

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const x = event.nativeEvent.contentOffset.x;
      const next = Math.round(x / Math.max(pageWidth, 1));
      if (next !== index) {
        setIndex(Math.max(0, Math.min(lastIndex, next)));
      }
    },
    [index, lastIndex, pageWidth],
  );

  const goNext = useCallback(() => {
    if (onLast) {
      onContinueWithHost?.();
      return;
    }
    const nextIndex = Math.min(lastIndex, index + 1);
    pagerRef.current?.scrollTo({
      x: nextIndex * pageWidth,
      animated: true,
    });
    setIndex(nextIndex);
  }, [index, lastIndex, onContinueWithHost, onLast, pageWidth]);

  return (
    <View
      className="flex-1"
      onLayout={(event) => {
        const next = event.nativeEvent.layout.width;
        if (next > 0 && Math.abs(next - pageWidth) > 0.5) {
          setPageWidth(next);
        }
      }}
    >
      <ScrollView
        ref={pagerRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        onScroll={onScroll}
        scrollEventThrottle={16}
        className="flex-1"
      >
        {PEARL_INTRO_PANELS.map((panel, pageIndex) => (
          <View
            key={panel.id}
            className="flex-1 px-6"
            style={{ width: pageWidth }}
          >
            <View
              className={
                compact
                  ? "mb-2 mt-0 min-h-[140px] flex-1 overflow-hidden"
                  : "mb-3 mt-2 min-h-[220px] flex-1 overflow-hidden"
              }
            >
              <PearlIntroGraphic
                panelId={panel.id}
                active={pageIndex === index}
              />
            </View>
            <View className="gap-2.5 pb-2">
              <Text
                variant={compact ? "title" : "display"}
                className={
                  compact
                    ? "text-center tracking-tight leading-7"
                    : "text-center tracking-tight leading-8"
                }
              >
                {panel.title}
              </Text>
              <Text
                variant="body"
                tone="muted"
                className="text-center leading-[23px]"
              >
                {panel.body}
              </Text>
            </View>
          </View>
        ))}
      </ScrollView>

      <View
        className={
          showActions
            ? "gap-3.5 px-6 pb-1 pt-2"
            : "gap-0 px-6 pb-0 pt-2"
        }
      >
        <View className="flex-row justify-center gap-2">
          {PEARL_INTRO_PANELS.map((panel, i) => (
            <View
              key={panel.id}
              className={
                i === index
                  ? "size-[7px] rounded-full bg-foreground"
                  : "size-[7px] rounded-full bg-border opacity-55"
              }
            />
          ))}
        </View>
        {showActions ? (
          <View className="gap-2.5">
            <Button
              label={onLast ? continueLabel : "Next"}
              onPress={goNext}
            />
            {onLast && onSelfHost ? (
              <Button
                label="Self-host"
                variant="secondary"
                onPress={onSelfHost}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}
