import * as Haptics from "expo-haptics";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  Text,
  View,
  type TextStyle,
} from "react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { PearlIcon } from "@/components/pearl-icon";
import { Image } from "@/components/ui/image";

const INTRO_VIDEO = require("../../assets/intro/signed-out-intro.mp4");
const INTRO_POSTER = require("../../assets/intro/signed-out-intro-poster.jpg");

const CAPABLE_LINE = "You're more capable than you think.";
/** Keep trailing spaces so wrap matches a continuous sentence. */
const CAPABLE_WORDS = CAPABLE_LINE.match(/\S+\s*/g) ?? [CAPABLE_LINE];

/** Pause on black after splash clears before the capable line types. */
const BEAT_MS = 1400;
/** Matches chat StreamingWord fade length. */
const STREAM_FADE_MS = 400;
/** ~5 wps — deliberate intro pace so Soft taps stay distinct. */
const WORD_INTERVAL_MS = Math.round(1000 / 5);
const HOLD_MS = 3000;
const CROSS_MS = 700;
const EASE = Easing.out(Easing.cubic);
const STREAM_EASE = Easing.bezier(0.22, 1, 0.36, 1);

/**
 * Process-level gate: capable-line reveal plays once per JS process.
 * Later in-session sign-outs skip straight to the settled gate.
 */
let revealConsumedThisProcess = false;

function shouldReplayReveal(): boolean {
  return !revealConsumedThisProcess;
}

function consumeReveal(): void {
  revealConsumedThisProcess = true;
}

type Phase = "black" | "line" | "hold" | "cross" | "settled";

/**
 * Same motion as chat `StreamingWord`: opacity 0→1 + light rise.
 */
function CapableWord({
  word,
  style,
  fade,
}: {
  readonly word: string;
  readonly style: TextStyle;
  readonly fade: boolean;
}) {
  const progress = useSharedValue(fade ? 0 : 1);
  useEffect(() => {
    if (!fade) {
      progress.value = 1;
      return;
    }
    progress.value = withTiming(1, {
      duration: STREAM_FADE_MS,
      easing: STREAM_EASE,
    });
  }, [fade, progress]);
  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * 3 }],
  }));
  if (!fade) {
    return <Text style={style}>{word}</Text>;
  }
  return <Animated.Text style={[style, animatedStyle]}>{word}</Animated.Text>;
}

/**
 * Cold signed-out gate: black → word-stream capable line + Soft per word →
 * 3s hold → video/logo/CTAs. `children` is methods or the in-place email form.
 */
export function SignInGateReveal({
  children,
  showMark = true,
}: {
  readonly children: ReactNode;
  /** Hide the Pearl mark while the email form owns the chrome. */
  readonly showMark?: boolean;
}) {
  const skipReplay = !shouldReplayReveal();
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(
    skipReplay ? false : null,
  );
  const [phase, setPhase] = useState<Phase>(skipReplay ? "settled" : "black");
  const [visibleWords, setVisibleWords] = useState(
    skipReplay ? CAPABLE_WORDS.length : 0,
  );
  const [firstFrame, setFirstFrame] = useState(false);

  const lineOpacity = useSharedValue(skipReplay ? 0 : 1);
  const restOpacity = useSharedValue(skipReplay ? 1 : 0);

  const lineStyle = useAnimatedStyle(() => ({ opacity: lineOpacity.value }));
  const restStyle = useAnimatedStyle(() => ({ opacity: restOpacity.value }));

  const player = useVideoPlayer(INTRO_VIDEO, (p) => {
    p.loop = true;
    p.muted = true;
    p.audioMixingMode = "mixWithOthers";
  });

  const startVideo = useCallback(() => {
    try {
      player.play();
    } catch {
      // Poster still covers if play fails.
    }
  }, [player]);

  useEffect(() => {
    if (skipReplay) {
      consumeReveal();
      startVideo();
      return;
    }
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      setReduceMotion(enabled);
    });
    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => sub.remove();
  }, [skipReplay, startVideo]);

  // Reduce Motion → settled immediately, no haptic / word stream.
  useEffect(() => {
    if (reduceMotion !== true) return;
    consumeReveal();
    lineOpacity.value = 0;
    restOpacity.value = 1;
    setVisibleWords(CAPABLE_WORDS.length);
    setPhase("settled");
    startVideo();
  }, [lineOpacity, reduceMotion, restOpacity, startVideo]);

  // Black beat → start word stream.
  useEffect(() => {
    if (reduceMotion !== false) return;
    if (skipReplay) return;
    if (phase !== "black") return;

    const beat = setTimeout(() => {
      setPhase("line");
    }, BEAT_MS);

    return () => clearTimeout(beat);
  }, [phase, reduceMotion, skipReplay]);

  // Reveal one word at a time with Soft haptic; then hold.
  useEffect(() => {
    if (phase !== "line") return;
    if (visibleWords >= CAPABLE_WORDS.length) {
      setPhase("hold");
      return;
    }

    const tick = setTimeout(() => {
      setVisibleWords((n) => n + 1);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft).catch(
        () => {},
      );
    }, visibleWords === 0 ? 0 : WORD_INTERVAL_MS);

    return () => clearTimeout(tick);
  }, [phase, visibleWords]);

  // Hold 3s → crossfade line out, video/logo/CTAs in.
  useEffect(() => {
    if (phase !== "hold") return;
    const hold = setTimeout(() => {
      setPhase("cross");
      consumeReveal();
      startVideo();
      lineOpacity.value = withTiming(0, {
        duration: CROSS_MS,
        easing: EASE,
      });
      restOpacity.value = withTiming(
        1,
        { duration: CROSS_MS, easing: EASE },
        (done) => {
          if (done) runOnJS(setPhase)("settled");
        },
      );
    }, HOLD_MS);
    return () => clearTimeout(hold);
  }, [lineOpacity, phase, restOpacity, startVideo]);

  useEffect(() => {
    if (phase === "cross" || phase === "settled" || skipReplay) return;
    try {
      player.pause();
    } catch {
      // ok
    }
  }, [phase, player, skipReplay]);

  const settled = phase === "settled";
  const showVideoLayer =
    phase === "cross" || phase === "settled" || skipReplay;
  const showLine =
    phase === "line" || phase === "hold" || phase === "cross";

  return (
    <View style={styles.root}>
      <View style={styles.blackField} />

      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, restStyle]}
      >
        {showVideoLayer ? (
          <View style={styles.filmHost}>
            {!firstFrame || reduceMotion === true ? (
              <Image
                accessibilityIgnoresInvertColors
                source={INTRO_POSTER}
                style={styles.film}
                contentFit="cover"
              />
            ) : null}
            {reduceMotion === true ? null : (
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
        ) : null}
      </Animated.View>

      {showLine ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.lineWrap, lineStyle]}
        >
          <Text
            style={styles.capableLine}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            {CAPABLE_WORDS.map((word, idx) =>
              idx < visibleWords ? (
                <CapableWord
                  key={`cw-${idx}`}
                  word={word}
                  style={styles.capableLine}
                  fade
                />
              ) : null,
            )}
          </Text>
        </Animated.View>
      ) : null}

      <Animated.View
        style={[StyleSheet.absoluteFill, restStyle]}
        pointerEvents={settled ? "box-none" : "none"}
      >
        <SafeAreaView
          // Email: no bottom inset — sticky Continue owns keyboard + home-indicator clearance.
          edges={showMark ? undefined : ["top", "left", "right"]}
          style={[styles.chrome, !showMark ? styles.chromeEmail : null]}
          pointerEvents="box-none"
        >
          {showMark ? (
            <View style={styles.brandBlock} accessibilityRole="header">
              <View
                accessible
                accessibilityLabel="Pearl"
                style={styles.brandMark}
              >
                <PearlIcon size={56} color="#FFFFFF" />
              </View>
            </View>
          ) : null}
          <View style={showMark ? undefined : styles.chromeFill}>
            {children}
          </View>
        </SafeAreaView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#000",
  },
  blackField: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#000",
  },
  filmHost: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#000",
  },
  film: {
    ...StyleSheet.absoluteFill,
  },
  lineWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  capableLine: {
    color: "rgba(255,255,255,0.96)",
    fontSize: 20,
    lineHeight: 26,
    fontWeight: "500",
    textAlign: "center",
    letterSpacing: -0.3,
  },
  chrome: {
    flex: 1,
    paddingBottom: 12,
  },
  chromeEmail: {
    paddingBottom: 0,
  },
  chromeFill: {
    flex: 1,
    minHeight: 0,
  },
  brandBlock: {
    flex: 1,
    minHeight: 0,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 36,
  },
  brandMark: {
    alignItems: "center",
    justifyContent: "center",
  },
});
