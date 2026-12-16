import type { FC, ReactNode } from "react";
import { Pressable, type PressableProps } from "react-native";
import type { LucideIcon } from "@/components/ui/icons";

import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

export const iconButtonClassName =
  "aui-icon-button active:bg-muted size-11 items-center justify-center rounded-md";

export const iconButtonHitSlop = 10;

/** Extra touch area around the 36px chat-composer controls. */
export const composerControlHitSlop = 8;

/**
 * Asymmetric hitSlop for composer row controls so bottom touch expansion stays
 * inside the composer shell padding and never overlaps the tab bar below.
 */
export const composerControlHitSlopInsets = {
  top: 8,
  bottom: 6,
  left: 8,
  right: 8,
} as const;

// Fills the gap-1 between grouped icon buttons without reaching the neighbor.
export const groupedIconButtonHitSlop = {
  top: 10,
  bottom: 10,
  left: 2,
  right: 2,
};

export type IconButtonVariant = "ghost" | "muted" | "filled";
export type IconButtonShape = "rounded" | "circle";
export type IconButtonSize = "sm" | "md" | "lg";

export type IconButtonProps = Omit<PressableProps, "accessibilityLabel"> & {
  readonly label: string;
  readonly icon?: LucideIcon;
  readonly iconSize?: number;
  readonly iconClassName?: string;
  readonly variant?: IconButtonVariant;
  readonly shape?: IconButtonShape;
  readonly size?: IconButtonSize;
  readonly className?: string;
  readonly children?: ReactNode;
};

const SIZE_CLASS: Record<IconButtonSize, string> = {
  sm: "size-9",
  md: "size-10",
  lg: "size-11",
};

const SHAPE_CLASS: Record<IconButtonShape, string> = {
  rounded: "rounded-md",
  circle: "rounded-full",
};

const VARIANT_CLASS: Record<IconButtonVariant, string> = {
  ghost: "active:bg-muted",
  muted: "bg-muted/70 active:opacity-80",
  filled: "bg-primary active:opacity-90",
};

/** Shared icon-only button for toolbars, sheet headers, and thread actions. */
export const IconButton: FC<IconButtonProps> = ({
  label,
  icon,
  iconSize = 18,
  iconClassName,
  variant = "ghost",
  shape = "rounded",
  size = "lg",
  className,
  children,
  ...props
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    hitSlop={size === "sm" ? 4 : size === "md" ? 2 : 0}
    accessibilityState={{ disabled: !!props.disabled }}
    className={cn(
      "aui-icon-button items-center justify-center disabled:opacity-40",
      SIZE_CLASS[size],
      SHAPE_CLASS[shape],
      VARIANT_CLASS[variant],
      className,
    )}
    {...props}
  >
    {icon ? (
      <Icon
        as={icon}
        size={iconSize}
        className={cn(
          variant === "filled" ? "text-primary-foreground" : "text-foreground",
          iconClassName,
        )}
      />
    ) : (
      children
    )}
  </Pressable>
);
