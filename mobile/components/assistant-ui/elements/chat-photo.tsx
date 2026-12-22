import { Image } from "@/components/ui/image";
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type ImageStyle, type StyleProp } from "react-native";

const MAX_PHOTO_HEIGHT = 320;

type ChatPhotoProps = {
  readonly uri: string;
  readonly label: string;
  readonly style?: StyleProp<ImageStyle>;
  readonly onPress?: () => void;
  readonly caption?: ReactNode;
  readonly fallback?: ReactNode;
};

/** Fit a remote image to the message column, without stretching or cropping it. */
export function ChatPhoto(props: ChatPhotoProps) {
  return <MeasuredPhoto key={props.uri} {...props} />;
}

function MeasuredPhoto({
  uri,
  label,
  style,
  onPress,
  caption,
  fallback = null,
}: ChatPhotoProps) {
  const [availableWidth, setAvailableWidth] = useState(0);
  const [aspectRatio, setAspectRatio] = useState(0);
  const [failed, setFailed] = useState(false);

  if (failed) return fallback;
  const width = Math.min(availableWidth, MAX_PHOTO_HEIGHT * aspectRatio);
  const size = width > 0
    ? { width, height: width / aspectRatio }
    : styles.initialSize;
  const image = (
    <Image
      source={{ uri }}
      contentFit="contain"
      accessible={!onPress}
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[styles.image, style, size]}
      onLoad={({ source }) => {
        const ratio = source.width / source.height;
        if (Number.isFinite(ratio) && ratio > 0) setAspectRatio(ratio);
      }}
      onError={() => setFailed(true)}
    />
  );

  return (
    <View
      testID="chat-photo-frame"
      style={styles.column}
      onLayout={({ nativeEvent }) => setAvailableWidth(nativeEvent.layout.width)}
    >
      {onPress ? (
        <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onPress}>
          {image}
        </Pressable>
      ) : image}
      {caption}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { width: "100%", alignItems: "flex-start", gap: 6 },
  image: { borderRadius: 12 },
  initialSize: { width: "100%", height: 192 },
});
