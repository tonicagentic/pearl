import { GLView } from "expo-gl";
import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";
import { mountPearl, type PearlRenderer, type RenderState } from "@/lib/pearl-character/renderer";

export default function Surface({ ref, size, scale, state, onError }: {
  ref: Ref<Pick<PearlRenderer, "turn" | "react">>;
  size: number;
  scale: number;
  state: RenderState;
  onError: () => void;
}) {
  const engine = useRef<PearlRenderer | null>(null);
  useImperativeHandle(ref, () => ({
    turn: (value) => engine.current?.turn(value),
    react: () => engine.current?.react(),
  }), []);
  useLayoutEffect(() => {
    engine.current?.update(state);
  }, [state]);
  useLayoutEffect(() => () => {
    engine.current?.dispose();
    engine.current = null;
  }, []);

  return (
    <GLView
      pointerEvents="none"
      msaaSamples={0}
      style={{ width: size, height: size, transform: [{ scale }] }}
      onContextCreate={(gl) => {
        try {
          engine.current?.dispose();
          engine.current = mountPearl(gl, state, onError);
        } catch {
          onError();
        }
      }}
    />
  );
}
