import { Image as ExpoImage } from "expo-image";
import { withUniwind } from "uniwind";

/**
 * App image primitive. Prefer this over React Native `Image` so caching and
 * memory behavior stay consistent across hubs and chat.
 *
 * expo-image only lays out from `style`. Uniwind resolves `className` for
 * React Native views, not for this component, so an unwrapped image with
 * `size-14` collapses to nothing (composer attachment chips showed only the
 * remove button). `withUniwind` turns those classes into a style.
 */
export const Image = withUniwind(ExpoImage);

export type { ImageProps } from "expo-image";
