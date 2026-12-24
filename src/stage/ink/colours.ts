/** @file The page's own colours, as the renderer wants them: mixed from its ground and its ink, so a host's colours and the dark come by themselves. */
import type { Ink } from "./mesh";
import type { Colours } from "../words";
import type { Palette, Rgb } from "./ink";

/** A little place to ask a browser what a CSS colour is. */
let pen: CanvasRenderingContext2D | null | undefined;

/** Lacquer and ebony on paper, in the light and in the shade. */
const BLACK: Rgb = [0.204, 0.196, 0.18], BLACKER: Rgb = [0.114, 0.106, 0.098];
/** Where the colours come from: the page, or, in forced colours, whoever has chosen those. */
const OURS = { ground: "var(--ground)", ink: "var(--ink)", sound: "var(--sound)", hand: "var(--bloom)" };
const FORCED: typeof OURS = { ground: "Canvas", ink: "CanvasText", sound: "Highlight", hand: "LinkText" };

export function paletteFor(el: HTMLElement): Palette {
  pen ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const probe = el.appendChild(document.createElement("i"));
  probe.hidden = true;
  // Where somebody has the browser use a few colours of their own, it would give this one theirs too, whatever is asked.
  probe.style.setProperty("forced-color-adjust", "none");
  const forced = matchMedia?.("(forced-colors: active)").matches, own = forced ? FORCED : OURS;
  const rgb = (css: string): Rgb => {
    probe.style.color = css;
    pen!.clearRect(0, 0, 1, 1); pen!.fillStyle = getComputedStyle(probe).color; pen!.fillRect(0, 0, 1, 1);
    const [r, g, b] = pen!.getImageData(0, 0, 1, 1).data;
    return [r! / 255, g! / 255, b! / 255];
  };
  /** So much ink on the page's ground. */
  const mixed = (n: number) => rgb(`color-mix(in srgb, ${own.ink} ${n}%, ${own.ground})`);
  const ground = rgb(own.ground), ink = rgb(own.ink), sound = rgb(own.sound);
  const light = (c: Rgb) => 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2], dark = light(ink) > light(ground);
  const tones = (paper: number, wood: number, open: number) => ({ paper: paper ? mixed(paper) : ground, wood: mixed(wood), open: mixed(open) });
  const lines = { hi: ink, mid: mixed(dark ? 80 : 88), lo: mixed(dark ? 46 : 50), faint: mixed(dark ? 30 : 26), vein: mixed(dark ? 90 : 50), still: mixed(dark ? 40 : 44), red: rgb(`color-mix(in srgb, ${own.sound} ${dark ? 45 : 40}%, ${dark ? own.ground : own.ink})`) };
  const none = { hi: ground, mid: ground, lo: ground, faint: ground, vein: ground, still: ground, red: ground };
  const made: Palette = {
    ground, sound, soundShade: sound.map((v) => v * 0.84) as unknown as Rgb, hand: rgb(own.hand),
    lit: { ...(dark ? tones(13, 20, 4) : tones(0, 13, 9)), dark: dark ? [0.051, 0.051, 0.051] : BLACK, stick: dark ? mixed(66) : BLACK, ...lines } as Record<Ink, Rgb>,
    shade: { ...(dark ? tones(4, 10, 1) : tones(11, 30, 18)), dark: dark ? [0.02, 0.02, 0.02] : BLACKER, stick: dark ? mixed(46) : BLACKER, ...none } as Record<Ink, Rgb>,
    shadow: dark ? [0, 0, 0] : ink, shadowAlpha: dark ? 0.4 : 0.1, board: ink, boardAlpha: 0.12, heavy: dark ? -1 : 1,
  };
  probe.remove();
  return made;
}

const css = (c: Rgb) => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`;
/** The same for what is written over the picture. */
export const coloursFor = (el: HTMLElement, p: Palette): Colours => ({ ink: css(p.lit.hi), quiet: css(p.lit.lo), paper: css(p.ground), sound: css(p.sound), hand: css(p.hand), font: getComputedStyle(el).fontFamily || "monospace" });
