import { cn } from "@/lib/utils";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { withUniwind } from "uniwind";

import type { LucideIcon, LucideProps } from "./icons";

export type IconProps = LucideProps & {
  as: LucideIcon;
  className?: string;
};

type IconImplProps = IconProps & {
  iconClassName?: string;
};

const IconImpl = ({
  as: Component,
  iconClassName,
  ...props
}: IconImplProps) => <Component {...props} className={iconClassName} />;

// Resolve classes once on native. Web also needs the classes on the SVG for SSR.
const StyledIcon = withUniwind(IconImpl, {
  size: { fromClassName: "className", styleProperty: "width" },
  color: { fromClassName: "className", styleProperty: "color" },
});

const subscribe = () => () => {};
const getSnapshot = () => true;
const getServerSnapshot = () => false;

// The class to prop mapping reads the CSSOM, which the server does not have, and hydration never patches the resulting attribute mismatch, so the mapping starts from the first render after hydration while the svg carries the classes from the server render. On web a stylesheet size overrides the size, width and height props, so the default size class applies only when none of them is passed.
export const Icon = ({ className, ...props }: IconProps) => {
  const hydrated = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const hasExplicitSize =
    props.size !== undefined ||
    props.width !== undefined ||
    props.height !== undefined;
  const iconClassName = cn(
    "text-foreground",
    !hasExplicitSize && "size-5",
    className,
  );

  return (
    <StyledIcon
      className={hydrated ? iconClassName : undefined}
      iconClassName={Platform.OS === "web" ? iconClassName : undefined}
      {...props}
    />
  );
};
