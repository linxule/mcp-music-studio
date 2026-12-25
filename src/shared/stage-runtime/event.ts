// =============================================================================
// Pure Strudel hap → StageEvent normalization
//
// Imported by the QuickJS validator bundle (`src/shared/strudel-eval.ts` →
// `dist/sealed.txt`) as well as the live stage runtime (`core.ts`). Keep this
// module 100% DOM-free and side-effect-free so `scripts/build-sealed.mjs`
// tree-shakes all browser, control-strip, sensor, and DSP code out of the
// sealed sandbox image.
// =============================================================================

import { noteNameToMidi } from "../hap-number.js";
import type { StageEvent, StageHapLike } from "./types.js";

/** Number(x) when it's a finite number (a Fraction's valueOf), else undefined. */
export function finite(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "bigint") {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  if (value && typeof value === "object") {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A hap → the event object onEvent hands its callback. */
export function stageEvent(hap: unknown, begin: number): StageEvent {
  const h =
    (typeof hap === "object" || typeof hap === "function") && hap !== null
      ? (hap as StageHapLike)
      : undefined;
  const raw = h?.value;
  const obj = isPlainRecord(raw) ? raw : undefined;
  const note = obj ? obj.note : raw;
  let midi: number | undefined;
  const freq = finite(obj?.freq);
  if (freq !== undefined && freq > 0) midi = 12 * Math.log2(freq / 440) + 69;
  else if (typeof note === "string") midi = noteNameToMidi(note.trim()) ?? finite(Number(note));
  else midi = finite(note);

  let duration = finite(h?.duration);
  if (duration === undefined) {
    const wholeEnd = finite(h?.whole?.end);
    duration = wholeEnd !== undefined ? wholeEnd - begin : 0;
  }

  return {
    cycle: begin,
    duration,
    note,
    midi,
    s: obj?.s,
    n: obj?.n,
    gain: obj?.gain,
    pan: obj?.pan,
    value: raw,
  };
}
