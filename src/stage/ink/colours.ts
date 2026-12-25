/** @file The page's own colours, as the renderer wants them: mixed from its ground and its ink, so a host's colours and the dark come by themselves. */
import type { Ink } from "./mesh";
import type { Colours } from "../words";
import type { Palette, Rgb } from "./ink";

/** Lacquer and ebony on paper, in the light and in the shade. */
const BLACK: Rgb = [0.204, 0.196, 0.18], BLACKER: Rgb = [0.114, 0.106, 0.098], WHITE: Rgb = [1, 1, 1];
/** Where the colours come from: the page, or, in forced colours, whoever has chosen those. */
const OURS = { ground: "var(--ground)", ink: "var(--ink)", sound: "var(--sound)", hand: "var(--bloom)" };
const FORCED: typeof OURS = { ground: "Canvas", ink: "CanvasText", sound: "Highlight", hand: "LinkText" };

export function paletteFor(el: HTMLElement): Palette {
  const forced = matchMedia?.("(forced-colors: active)").matches, own = forced ? FORCED : OURS;
  // All that may be wanted, by day and by night, is asked for together: at each question a browser works out the styles of the page anew.
  const wanted = new Set<string>();
  for (const [ground, ink] of [[WHITE, BLACK], [BLACK, WHITE]]) mixedFrom(own, (css) => { wanted.add(css); return css === own.ground ? ground! : ink!; });
  const probes = [...wanted].map((css) => {
    const probe = el.appendChild(document.createElement("i"));
    probe.hidden = true;
    // Where somebody has the browser use a few colours of their own, it would give this one theirs too, whatever is asked.
    probe.style.setProperty("forced-color-adjust", "none");
    // Mixed, if only with itself, a colour is told in red, green and blue, however the host has written it.
    probe.style.color = css.startsWith("color-mix") ? css : mix(css, 50, css);
    return probe;
  });
  const known = new Map([...wanted].map((css, i) => [css, rgbOf(getComputedStyle(probes[i]!).color)]));
  for (const probe of probes) probe.remove();
  return mixedFrom(own, (css) => known.get(css)!);
}
const mix = (a: string, much: number, b: string) => `color-mix(in srgb, ${a} ${much}%, ${b})`;
/** "color(srgb 0.1 0.2 0.3)" or "rgb(26 51 77)", as a screen has it: in steps of one in 255. */
function rgbOf(css: string): Rgb {
  const bytes = css.startsWith("rgb"), [r = 0, g = 0, b = 0] = css.replace(/none/g, "0").match(/-?[\d.]+(e-?\d+)?/g)?.map((v) => Math.min(255, Math.max(0, Math.round(Number(v) * (bytes ? 1 : 255)))) / 255) ?? [];
  return [r, g, b];
}

function mixedFrom(own: typeof OURS, rgb: (css: string) => Rgb): Palette {
  /** So much ink on the page's ground. */
  const mixed = (n: number) => rgb(mix(own.ink, n, own.ground));
  const ground = rgb(own.ground), ink = rgb(own.ink), sound = rgb(own.sound);
  const light = (c: Rgb) => 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2], dark = light(ink) > light(ground);
  const tones = (paper: number, wood: number, open: number, hair: number) => ({ paper: paper ? mixed(paper) : ground, wood: mixed(wood), open: mixed(open), hair: hair ? mixed(hair) : ground });
  const lines = { hi: ink, bow: ink, mid: mixed(dark ? 80 : 88), lo: mixed(dark ? 46 : 50), faint: mixed(dark ? 30 : 26), vein: mixed(dark ? 90 : 50), still: mixed(dark ? 40 : 44), red: rgb(mix(own.sound, dark ? 45 : 40, dark ? own.ground : own.ink)) };
  return {
    ground, sound, soundShade: sound.map((v) => v * 0.84) as unknown as Rgb, hand: rgb(own.hand),
    lit: { ...(dark ? tones(13, 20, 4, 92) : tones(0, 13, 9, 0)), dark: dark ? [0.051, 0.051, 0.051] : BLACK, stick: dark ? mixed(66) : BLACK, ...lines } as Record<Ink, Rgb>,
    shade: { ...(dark ? tones(4, 10, 1, 74) : tones(11, 30, 18, 11)), dark: dark ? [0.02, 0.02, 0.02] : BLACKER, stick: dark ? mixed(46) : BLACKER, ...lines } as Record<Ink, Rgb>,
    shadow: dark ? [0, 0, 0] : ink, shadowAlpha: dark ? 0.4 : 0.1, board: ink, boardAlpha: 0.12, heavy: dark ? -1 : 1,
  };
}

const css = (c: Rgb) => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`;
/** The same for what is written over the picture. */
export const coloursFor = (el: HTMLElement, p: Palette): Colours => ({ ink: css(p.lit.hi), quiet: css(p.lit.lo), paper: css(p.ground), sound: css(p.sound), hand: css(p.hand), font: getComputedStyle(el).fontFamily || "monospace" });
