import { View } from "react-native";
import { Image } from "expo-image";
import { UserIcon } from "@/components/ui/icons";

import { Icon } from "@/components/ui/icon";
import { Text, type TextVariant } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { initials } from "@/src/initials";

/** User avatar rendering `user.image` when set, falling back to initials. */
export function UserAvatar({
  image,
  name,
  email,
  size = 56,
  shape = "circle",
  textVariant,
  className,
}: {
  readonly image?: string | null;
  readonly name?: string | null;
  readonly email?: string | null;
  readonly size?: number;
  readonly shape?: "circle" | "squircle";
  readonly textVariant?: TextVariant;
  readonly className?: string;
}) {
  const mark = initials(name ?? null, email ?? null);
  const borderRadius = shape === "circle" ? size / 2 : Math.round(size * 0.28);
  const resolvedTextVariant: TextVariant =
    textVariant ?? (size >= 72 ? "display" : size >= 48 ? "title" : "secondary");

  return (
    <View
      className={cn(
        "items-center justify-center overflow-hidden bg-muted",
        className,
      )}
      style={{ width: size, height: size, borderRadius }}
    >
      {image ? (
        <Image
          source={{ uri: image }}
          contentFit="cover"
          transition={150}
          style={{ width: size, height: size }}
          accessibilityIgnoresInvertColors
        />
      ) : mark ? (
        <Text variant={resolvedTextVariant} weight="semibold">
          {mark}
        </Text>
      ) : (
        <Icon
          as={UserIcon}
          className={size >= 72 ? "size-9 text-foreground" : "size-5 text-foreground"}
        />
      )}
    </View>
  );
}
