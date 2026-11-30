import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";

import { Image } from "@/components/ui/image";

const INTRO_VIDEO = require("../../assets/intro/signed-out-intro.mp4");
const INTRO_POSTER = require("../../assets/intro/signed-out-intro-poster.jpg");

/**
 * Full-bleed looping background for the signed-out gate.
 * Cover-crops the 2.35:1 open to the phone; Reduce Motion freezes on the poster.
 */
export function SignInGateVideoBackground() {
  const [reduceMotion, setReduceMotion] = useState(false);
  const [firstFrame, setFirstFrame] = useState(false);

  const player = useVideoPlayer(INTRO_VIDEO, (p) => {
    p.loop = true;
    p.muted = true;
    p.audioMixingMode = "mixWithOthers";
  });

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      setReduceMotion(enabled);
    });
    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      try {
        player.pause();
      } catch {
        // Released.
      }
      return;
    }
    try {
      player.play();
    } catch {
      // Player may fail on rare device states; poster still covers.
    }
  }, [player, reduceMotion]);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={styles.field}>
        {!firstFrame || reduceMotion ? (
          <Image
            accessibilityIgnoresInvertColors
            source={INTRO_POSTER}
            style={styles.film}
            contentFit="cover"
          />
        ) : null}
        {reduceMotion ? null : (
          <VideoView
            player={player}
            style={styles.film}
            contentFit="cover"
            nativeControls={false}
            fullscreenOptions={{ enable: false }}
            allowsPictureInPicture={false}
            onFirstFrameRender={() => setFirstFrame(true)}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#000",
  },
  film: {
    ...StyleSheet.absoluteFill,
  },
});
