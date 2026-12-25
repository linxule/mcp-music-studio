/**
 * @file Hydra, for `await initHydra()` in a pattern. As @strudel/hydra has it, but what is started
 * here can be stopped: its frames, its picture and its hold on the graphics card.
 */
import * as core from "@strudel/core";
import { getDrawContext } from "@strudel/draw";
import { hapNumber } from "../shared/hap-number.js";
import { HYDRA_SYNTH_CDN } from "../shared/visual-presets.js";
import type { Hap } from "./engine.js";

/* eslint-disable @typescript-eslint/no-explicit-any -- hydra-synth ships no types */
export interface HydraOptions {
  /** Put the canvas on the page, at its size: Hydra reads that once, when it starts. */
  place(canvas: HTMLCanvasElement, id: string): void;
  /** A frame has been drawn. Its pixels can be read now and not later. */
  onFrame?(): void;
}

/** Names that Hydra puts on the page, some of them over Strudel's. Code that starts it means Hydra's. */
export const HYDRA_NAMES: ReadonlySet<string> = new Set(["time", "bpm", "width", "height", "fps", "stats", "speed", "mouse", "render", "setResolution", "update", "afterUpdate", "hush", "tick", "a", "src", "osc", "noise", "voronoi", "shape", "gradient", "solid", "prev"]);

/** A number for a shader, at each frame. A rest is 0: Strudel's own `H` throws there, and the picture stands still. */
export function H(value: unknown): () => number {
  const pattern = core.reify(value);
  return () => {
    const now = core.getTime(), hap = pattern.queryArc(now, now)[0] as Hap | undefined;
    return hapNumber(hap?.value);
  };
}

export function createHydra({ place, onFrame }: HydraOptions) {
  let hydra: any = null, wanted = "", canvas: HTMLCanvasElement | null = null, chip: WEBGL_lose_context | null = null, frame = 0;
  /** Which start is the last one. Its script comes over the network, and by then it may be another. */
  let start = 0;

  const under = (hidden: boolean) => { getDrawContext().canvas.style.display = hidden ? "none" : ""; };

  function run(): void {
    cancelAnimationFrame(frame);
    let last = performance.now();
    const next = (now: number) => {
      frame = requestAnimationFrame(next);
      hydra.tick(now - last);
      last = now;
      onFrame?.();
    };
    frame = requestAnimationFrame(next);
  }

  function clear(): void {
    start++;
    cancelAnimationFrame(frame);
    if (canvas) under(false);
    hydra?.hush();
    hydra?.regl.destroy();
    // A browser that nobody tells keeps it, and has only so many.
    chip?.loseContext();
    canvas?.remove();
    hydra = canvas = chip = null;
    wanted = "";
  }

  async function init(options: Record<string, unknown> = {}): Promise<unknown> {
    const { src = HYDRA_SYNTH_CDN, feedStrudel = false, contextType = "webgl", pixelRatio: _, pixelated = true, ...more } = options;
    const asked = JSON.stringify(options);
    if (!hydra || asked !== wanted) {
      clear();
      const mine = start, own = (canvas = document.createElement("canvas"));
      own.id = "hydra-canvas";
      if (pixelated) own.style.imageRendering = "pixelated";
      place(own, own.id);
      chip = own.getContext(contextType as "webgl")?.getExtension("WEBGL_lose_context") ?? null;
      await import(/* @vite-ignore */ src as string);
      if (mine !== start) throw new Error("Hydra was stopped before it had started");
      hydra = new (globalThis as any).Hydra({ detectAudio: false, ...more, autoLoop: false, canvas: own });
      wanted = asked;
      if (feedStrudel) hydra.synth.s0.init({ src: getDrawContext().canvas });
    }
    // Strudel's names have been put back since it was started.
    Object.assign(globalThis, hydra.synth);
    under(feedStrudel === true);
    run();
    return hydra;
  }

  return { init, clear, get running() { return canvas !== null; } };
}
