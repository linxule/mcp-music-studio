/** @file What a line of music and a sound have in common on these pages, besides Play. */
import { el } from "../widget-host.js";

/** Sounds can be fetched and decoded before anyone presses anything. The context that plays them waits for a press. */
export const decoder = new OfflineAudioContext(1, 1, 44100);
let ctx: AudioContext | undefined;
export const audio = (): AudioContext => (ctx ??= new AudioContext());

/** One quiet line where somebody pressed, for when nothing came of it. It is empty until then, and has its place. */
export function trouble(): { el: HTMLElement; show(on: boolean): void } {
  const line = el("p", { className: "trouble mono", attrs: { role: "status" } });
  return { el: line, show(on) { line.textContent = on ? "No sound came. Press Play again." : ""; } };
}

/** So long after a press on an arrow, the next one is meant to go on from there. */
const NEXT_MS = 1000;
/**
 * What a press on the picture does, for a keyboard: the arrows go through it step by step, and it plays from there.
 * `at` says where the music has got to, or null: nothing plays. Whoever presses one arrow after the other goes on from
 * what they asked for last, and not from where the music is by then.
 */
export function places(title: string, last: number, says: (step: number) => string, from: (step: number) => void): { el: HTMLElement; at(step: number | null): void } {
  const input = el("input", { className: "places", attrs: { type: "range", min: "0", max: String(last), step: "1", value: "0", "aria-label": `Play ${title} from`, "aria-valuetext": says(0) } });
  let asked = -Infinity;
  const at = (step: number | null) => {
    if (step === null) asked = -Infinity;
    else if (performance.now() - asked < NEXT_MS) return;
    step ??= 0;
    const now = says(step);
    if (input.getAttribute("aria-valuetext") === now) return;
    input.value = String(step);
    input.setAttribute("aria-valuetext", now);
  };
  input.addEventListener("input", () => {
    const step = Number(input.value);
    asked = performance.now();
    input.setAttribute("aria-valuetext", says(step));
    from(step);
  });
  return { el: input, at };
}
