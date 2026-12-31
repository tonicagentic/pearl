import { WebGLRenderer } from "three";
import type { Character, PearlPhase } from "./config.ts";
import { createPearlScene } from "./scene.ts";

export type CharacterProps = {
  size: number;
  character?: Character;
  phase?: PearlPhase;
  interactive?: boolean;
};

export type RenderState = {
  character: Character;
  seed: number;
  phase: PearlPhase;
  active: boolean;
  still: boolean;
  compact: boolean;
};

export function mountPearl(
  target: HTMLCanvasElement | (WebGL2RenderingContext & { endFrameEXP(): void }),
  initial: RenderState,
  onError: (error: unknown) => void,
) {
  const gl = "endFrameEXP" in target ? target : null;
  const software = gl && /software|swiftshader|llvmpipe/i.test(String(gl.getParameter(gl.RENDERER)));
  // GLView owns the drawing buffer. Three needs only its dimensions and
  // listener hooks; native context lifecycle is managed by the view.
  const canvas = gl ? {
    width: gl.drawingBufferWidth, height: gl.drawingBufferHeight,
    addEventListener() {}, removeEventListener() {},
  } : target;
  const renderer = new WebGLRenderer({
    canvas: canvas as HTMLCanvasElement, context: gl ?? undefined,
    antialias: true, alpha: true,
  });
  renderer.debug.onShaderError = (context, program) => {
    throw new Error(context.getProgramInfoLog(program) || "Pearl shader link failed");
  };
  renderer.setClearColor(0, 0);
  let state = initial;
  let rendered = initial.character;
  let model = createPearlScene(rendered);
  let frame: number | undefined;
  let elapsed = 0;
  let last: number | undefined;
  let disposed = false;
  let drag = 0;
  let yaw = 0;
  let reaction = -1;
  let blink = 2 + (state.seed % 1300) / 1000;
  let thinking = state.phase === "thinking" ? 1 : 0;

  function draw(now: number) {
    frame = undefined;
    if (disposed || !state.active) return;
    const dt = last === undefined ? 0 : (now - last) / 1000;
    const rate = software ? 12 : state.compact ? 15 : gl ? 24 : 30;
    if (last !== undefined && dt < 1 / rate - 0.001) {
      schedule();
      return;
    }
    last = now;
    // Keep the previous scene until the replacement has drawn once so
    // Three can reuse its compiled shader programs.
    let previous;
    // An error escaping an animation frame is fatal on native, so guard
    // the whole frame.
    try {
      if (rendered !== state.character) {
        previous = model;
        rendered = state.character;
        model = createPearlScene(rendered);
      }
      const { body, eyes, camera, scene, shadow } = model;
      const { personality } = state.character;
      const speed = personality === "calm" ? 0.85 : personality === "curious" ? 1.15 : 1.45;
      const amount = state.still ? 0 : state.compact ? 0.68 : 1;
      elapsed += Math.min(dt, 0.1);
      const t = elapsed * speed + (state.seed % 29);
      const ease = 1 - Math.exp(-dt * 10);
      yaw += (drag - yaw) * ease;
      thinking += (Number(state.phase === "thinking") - thinking) * ease;
      const progress = Math.min(1, (elapsed - reaction) * 1.55);
      const nod = Math.sin(progress * Math.PI * 2) * (1 - progress);
      const bounce = Math.sin(progress * Math.PI) * speed;
      const tilt = Math.sin(t * 0.83) * 0.021 * speed;
      body.rotation.set(
        amount * (0.22 * nod - 0.085 * thinking + 0.016 * Math.cos(t)),
        state.still ? drag : yaw + amount * (0.036 * Math.sin(t) + thinking * 0.09),
        amount * (tilt + 0.085 * thinking + (personality === "playful" ? nod * 0.12 : 0)),
      );
      body.position.y = amount * (0.031 * Math.sin(t * 1.8) + 0.078 * bounce);
      shadow.material.uniforms.opacity.value = 0.32 - body.position.y;
      shadow.scale.x = 1 - body.position.y * 0.85;
      if (elapsed > blink + 0.11) blink = elapsed + (3.6 + Math.sin(t * 1.7)) / speed;
      const closure = Math.max(0, 1 - Math.abs(blink - elapsed) / 0.095);
      for (const eye of eyes) {
        const open = state.still ? 1 : 1 - 0.93 * closure * closure;
        eye.scale.y = 0.139 * open;
        eye.scale.z = 0.067 * open;
      }
      renderer.render(scene, camera);
      gl?.endFrameEXP();
    } catch (error) {
      dispose();
      onError(error);
      return;
    } finally {
      previous?.dispose();
    }
    if (!state.still) schedule();
  }

  function schedule() {
    if (!disposed && state.active && frame === undefined) frame = requestAnimationFrame(draw);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (frame !== undefined) cancelAnimationFrame(frame);
    try {
      model.dispose();
      renderer.dispose();
    } catch {
      // The context may already be gone; nothing is left to release.
    }
  }

  schedule();
  return {
    dispose,
    update(next: RenderState) {
      if (disposed) return;
      if (state.phase === "thinking" && next.phase === "answering" && state.active) {
        reaction = elapsed;
      }
      if (!state.active || state.still || next.still) last = undefined;
      state = next;
      schedule();
    },
    turn(value: number) {
      drag = Math.max(-0.48, Math.min(value, 0.48));
      if (state.still) last = undefined;
      schedule();
    },
    react() {
      reaction = elapsed;
      blink = elapsed + 0.21;
      schedule();
    },
  };
}

export type PearlRenderer = ReturnType<typeof mountPearl>;
