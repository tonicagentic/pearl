"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { PEARL_SYMBOL } from "@/lib/brand/pearl-paths";
import { colors } from "@/lib/pearl-character/config";
import type { CharacterProps, PearlRenderer } from "@/lib/pearl-character/renderer";
import { usePearlCharacter } from "./provider";

export const PearlCharacter = memo(function PearlCharacter({
  size, character, phase = "idle", interactive = false,
}: CharacterProps) {
  const saved = usePearlCharacter();
  const appearance = character ?? saved.character;
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<PearlRenderer | null>(null);
  const drag = useRef<{ start: number; moved: boolean } | null>(null);
  const [visible, setVisible] = useState(false);
  const [still, setStill] = useState(true);
  const [ready, setReady] = useState(false);
  const state = useMemo(() => ({
    character: appearance, seed: saved.seed, phase, active: visible, still, compact: size < 80,
  }), [appearance, saved.seed, phase, visible, still, size]);
  const current = useRef(state);
  useEffect(() => {
    current.current = state;
    engine.current?.update(state);
  }, [state]);

  useEffect(() => {
    const element = canvas.current!;
    let inView = false;
    let unmounted = false;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => setStill(motion.matches);
    const fallback = () => {
      engine.current?.dispose();
      engine.current = null;
      setReady(false);
    };
    const load = async () => {
      try {
        const { mountPearl } = await import("@/lib/pearl-character/renderer");
        if (unmounted || engine.current || !inView || document.hidden) return;
        const ratio = Math.min(3, Math.max(2, window.devicePixelRatio));
        element.width = element.height = Math.min(768, Math.ceil(size * ratio));
        engine.current = mountPearl(element, current.current, fallback);
        setReady(true);
      } catch {
        if (!unmounted) fallback();
      }
    };
    const onVisibility = () => {
      setVisible(inView && !document.hidden);
      if (inView && !document.hidden && !engine.current) void load();
    };
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      onVisibility();
    });
    observer.observe(element);
    onMotion();
    motion.addEventListener("change", onMotion);
    document.addEventListener("visibilitychange", onVisibility);
    element.addEventListener("webglcontextlost", fallback);
    element.addEventListener("webglcontextrestored", onVisibility);
    return () => {
      unmounted = true;
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      motion.removeEventListener("change", onMotion);
      element.removeEventListener("webglcontextlost", fallback);
      element.removeEventListener("webglcontextrestored", onVisibility);
      engine.current?.dispose();
      engine.current = null;
    };
  }, [size]);

  const image = (
    <>
      {!ready && (
        <svg aria-hidden className="absolute inset-[14%] size-[72%]" viewBox={PEARL_SYMBOL.viewBox}>
          <path d={PEARL_SYMBOL.d} fill={colors[appearance.color]} stroke="#8883" strokeWidth="3" />
          <ellipse cx="168" cy="159" rx="18" ry="27" />
          <ellipse cx="246" cy="159" rx="18" ry="27" />
        </svg>
      )}
      <canvas key={size} aria-hidden ref={canvas} className="relative size-full" />
    </>
  );
  const style = { width: size, height: size };
  if (!interactive) return <span className="pointer-events-none relative block shrink-0" style={style}>{image}</span>;
  return (
    <button
      type="button"
      aria-label="Play with Pearl"
      className="relative block shrink-0 cursor-grab touch-pan-y rounded-full focus-visible:outline-2 active:cursor-grabbing"
      style={style}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { start: event.clientX, moved: false };
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        const dx = event.clientX - drag.current.start;
        if (Math.abs(dx) > 4) drag.current.moved = true;
        engine.current?.turn(dx * 2 / size);
      }}
      onLostPointerCapture={() => {
        engine.current?.turn(0);
        if (drag.current && !drag.current.moved) engine.current?.react();
        drag.current = null;
      }}
      onClick={(event) => {
        if (event.detail === 0) engine.current?.react();
      }}
    >
      {image}
    </button>
  );
});
