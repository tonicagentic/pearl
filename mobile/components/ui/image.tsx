import {
  Image as RNImage,
  type ImageProps as RNImageProps,
  type ImageResizeMode,
} from "react-native";

/**
 * App image primitive. Uses React Native `Image` so OTAs stay compatible with
 * binaries that do not ship the `expo-image` native module. Prefer this over
 * importing RN `Image` directly so hubs/chat stay consistent.
 *
 * Re-introduce `expo-image` only with a new native build + runtime bump.
 */
type ContentFit = "cover" | "contain" | "fill" | "none" | "scale-down";

const FIT_TO_RESIZE: Record<ContentFit, ImageResizeMode> = {
  cover: "cover",
  contain: "contain",
  fill: "stretch",
  none: "center",
  "scale-down": "contain",
};

export type ImageProps = RNImageProps & {
  /** expo-image-compatible alias mapped to RN `resizeMode`. */
  contentFit?: ContentFit;
};

export function Image({ contentFit, resizeMode, ...props }: ImageProps) {
  return (
    <RNImage
      {...props}
      resizeMode={contentFit ? FIT_TO_RESIZE[contentFit] : resizeMode}
    />
  );
}
