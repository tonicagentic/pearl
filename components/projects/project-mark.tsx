import {
  BriefcaseIcon,
  FolderIcon,
  HeartIcon,
  HomeIcon,
  LightbulbIcon,
  RocketIcon,
  StarIcon,
  TargetIcon,
  type LucideIcon,
} from "lucide-react";

import {
  hashProjectColor,
  PROJECT_MARK_COLOR_HEX,
} from "@/lib/projects/mark-colors";
import type { ProjectLabelColor } from "@/lib/db/schema";
import { cn } from "@/lib/utils";

const ICON_BY_KEY: Record<string, LucideIcon> = {
  briefcase: BriefcaseIcon,
  folder: FolderIcon,
  heart: HeartIcon,
  home: HomeIcon,
  lightbulb: LightbulbIcon,
  rocket: RocketIcon,
  star: StarIcon,
  target: TargetIcon,
};

function resolveIcon(iconKey: string | null | undefined): LucideIcon {
  if (iconKey && ICON_BY_KEY[iconKey]) return ICON_BY_KEY[iconKey]!;
  return FolderIcon;
}

function resolveColor(
  name: string,
  color: ProjectLabelColor | null | undefined,
): string {
  if (color && PROJECT_MARK_COLOR_HEX[color]) {
    return PROJECT_MARK_COLOR_HEX[color];
  }
  return hashProjectColor(name);
}

/** Compact project identity mark for web lists and headers. */
export function ProjectMark({
  name,
  iconKey,
  color,
  size = "md",
  className,
}: {
  readonly name: string;
  readonly iconKey?: string | null;
  readonly color?: ProjectLabelColor | null;
  readonly size?: "sm" | "md" | "lg";
  readonly className?: string;
}) {
  const Glyph = resolveIcon(iconKey);
  const tint = resolveColor(name, color);
  const box =
    size === "lg" ? "size-10" : size === "sm" ? "size-7" : "size-8";
  const iconSize = size === "lg" ? 20 : size === "sm" ? 14 : 16;

  return (
    <span
      className={cn(
        box,
        "inline-flex shrink-0 items-center justify-center rounded-lg",
        className,
      )}
      style={{ backgroundColor: `${tint}22` }}
      aria-hidden
    >
      <Glyph color={tint} size={iconSize} strokeWidth={2} />
    </span>
  );
}
