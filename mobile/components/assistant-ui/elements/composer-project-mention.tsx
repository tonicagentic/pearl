import { BlurView } from "expo-blur";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import * as Haptics from "expo-haptics";
import { ProjectMark, projectMarkFor } from "@/components/project-mark";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import type { ProjectDto } from "@/src/projects-client";
import { DRAWER_SPRING_FAST } from "@/src/drawer-spring";
import { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  useColorScheme,
  View,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import {
  COMPOSER_SHADOW_DARK,
  COMPOSER_SHADOW_LIGHT,
  COMPOSER_SHELL_RADIUS,
  COMPOSER_SHELL_STYLE,
  GLASS_SURFACE_STYLE,
} from "@/components/assistant-ui/elements/composer-morph";
import { useMotion } from "@/components/assistant-ui/elements/surfaces";

const CAN_USE_LIQUID_GLASS =
  Platform.OS === "ios" &&
  isGlassEffectAPIAvailable() &&
  isLiquidGlassAvailable();

/** Inline chip shown in the composer and user bubbles for a project mention. */
export function ProjectMentionChip({
  name,
  compact = false,
}: {
  readonly name: string;
  readonly compact?: boolean;
}) {
  const mark = projectMarkFor(name);
  const Glyph = mark.icon;
  const iconSize = compact ? 14 : 16;
  return (
    <View
      className={cn(
        "flex-row items-center gap-1 rounded-full bg-muted/80",
        compact ? "px-1.5 py-0.5" : "px-2 py-1",
      )}
      accessibilityLabel={`Project ${name}`}
    >
      <Glyph color={mark.color} size={iconSize} strokeWidth={2} />
      <Text
        variant="label"
        className={cn(
          "text-foreground shrink",
          compact ? "text-[13px] leading-[18px]" : "text-[15px] leading-5",
        )}
        numberOfLines={1}
      >
        {name}
      </Text>
    </View>
  );
}

export function ProjectMentionMenu({
  open,
  query,
  projects,
  loading,
  onSelect,
}: {
  readonly open: boolean;
  readonly query: string;
  readonly projects: readonly ProjectDto[];
  readonly loading: boolean;
  readonly onSelect: (project: ProjectDto) => void;
}) {
  const motion = useMotion();
  const scheme = useColorScheme();
  const glassShadow =
    scheme === "dark" ? COMPOSER_SHADOW_DARK : COMPOSER_SHADOW_LIGHT;
  const [reducedTransparency, setReducedTransparency] = useState(false);
  const enter = useSharedValue(0);

  useEffect(() => {
    if (!CAN_USE_LIQUID_GLASS) return;
    let mounted = true;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      setReducedTransparency,
    );
    void AccessibilityInfo.isReduceTransparencyEnabled()
      .then((enabled) => {
        if (mounted) setReducedTransparency(enabled);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!open) {
      enter.value = 0;
      return;
    }
    enter.value = motion ? withSpring(1, DRAWER_SPRING_FAST) : 1;
  }, [enter, motion, open]);

  const enterStyle = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [{ translateY: (1 - enter.value) * 8 }],
  }));

  if (!open) return null;

  const needle = query.trim().toLowerCase();
  const matches = needle
    ? projects.filter(
        (project) =>
          project.name.toLowerCase().includes(needle) ||
          project.id.toLowerCase().includes(needle),
      )
    : projects;

  const showGlass = CAN_USE_LIQUID_GLASS && !reducedTransparency;

  return (
    <View
      pointerEvents="box-none"
      className="absolute bottom-full left-0 right-0 z-20 mb-2"
    >
      <Animated.View
        style={[
          {
            overflow: "hidden",
            borderRadius: COMPOSER_SHELL_RADIUS,
            borderCurve: "continuous",
          },
          glassShadow,
          enterStyle,
        ]}
      >
        <View className="relative overflow-hidden" style={COMPOSER_SHELL_STYLE}>
          {showGlass ? (
            <GlassView
              pointerEvents="none"
              glassEffectStyle="regular"
              isInteractive
              style={GLASS_SURFACE_STYLE}
            />
          ) : Platform.OS === "ios" && !reducedTransparency ? (
            <BlurView
              pointerEvents="none"
              intensity={48}
              tint={scheme === "dark" ? "dark" : "light"}
              style={{
                ...GLASS_SURFACE_STYLE,
                borderRadius: COMPOSER_SHELL_RADIUS,
              }}
            />
          ) : (
            <View
              pointerEvents="none"
              className="border-border/60 bg-card absolute inset-0 border"
              style={{
                borderRadius: COMPOSER_SHELL_RADIUS,
                borderCurve: "continuous",
              }}
            />
          )}
          <Text
            variant="secondary"
            className="text-muted-foreground px-3.5 pb-1.5 pt-3 text-[13px]"
          >
            Type to search projects
          </Text>
          {loading ? (
            <Text
              variant="secondary"
              className="text-muted-foreground px-3.5 pb-3 text-[14px]"
            >
              Loading…
            </Text>
          ) : matches.length === 0 ? (
            <Text
              variant="secondary"
              className="text-muted-foreground px-3.5 pb-3 text-[14px]"
            >
              No projects
            </Text>
          ) : (
            <View className="pb-1.5">
              {matches.slice(0, 8).map((project, index) => (
                <Pressable
                  key={project.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Mention project ${project.name}`}
                  onPress={() => {
                    void Haptics.impactAsync(
                      Haptics.ImpactFeedbackStyle.Light,
                    ).catch(() => {});
                    onSelect(project);
                  }}
                  className={cn(
                    "mx-1.5 flex-row items-center gap-2.5 rounded-[14px] px-2.5 py-2.5 active:bg-foreground/10",
                    index === 0 && "bg-foreground/5",
                  )}
                >
                  <ProjectMark
                    name={project.name}
                    iconKey={project.iconKey}
                    color={project.color}
                    size="sm"
                  />
                  <Text
                    variant="label"
                    className="text-foreground flex-1 text-[15px] leading-5"
                    numberOfLines={1}
                  >
                    {project.name}
                  </Text>
                  <Text
                    variant="secondary"
                    className="text-muted-foreground text-[12px]"
                  >
                    Project
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </Animated.View>
    </View>
  );
}
