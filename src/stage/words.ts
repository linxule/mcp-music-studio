/**
 * @file What is written on an instrument for whoever is close to it: the names of its keys, the
 * letters that play them, where a string is stopped and with which finger. Small, upright and
 * drawn over the picture, so that they are read and not looked at.
 */
import { dot, sub, type Vec3 } from "./solids";
import { inSpace } from "./hold";
import { axesOf, placed, type Pose, type Shot } from "./ink/space";
import type { Figure } from "./figures";
import type { Struck } from "./playing";

/** Where something may be written: in the figure's space, as large as `size` centimetres. */
export interface Word { key: string; at: Vec3; /** Where it says that this comes next: behind the word, where the finger is not. */ soon?: Vec3; size: number; text: string; kind: "name" | "stop" | "open" | "mark" }

/** All a figure has room for. */
export function wordsOf(figure: Figure): Word[] {
  const out: Word[] = [];
  for (const part of figure.parts) {
    if (!part.key) continue;
    const bar = figure.kind === "mallets";
    if (/^k\d+$/.test(part.key)) {
      const { min, max } = part.box, black = isBlack(Number(part.key.slice(1))), name = /<text[^>]*>([^<]*)</.exec(part.decals.map((d) => d.svg).join(""))?.[1] ?? "";
      const x = (min[0] + max[0]) / 2, y = bar ? min[1] + (max[1] - min[1]) * 0.72 : max[1] - (black ? 1.5 : 2.1);
      out.push({ key: part.key, at: inSpace([x, y, max[2]]), soon: inSpace([x, y - (bar ? 6 : 2.7), max[2]]), size: bar ? 2.4 : black ? 1.35 : 1.9, text: name, kind: "name" });
    }
    for (const d of part.mat === "cell" ? part.decals : []) {
      const [, open, r] = /class="dot( open)?" r="([\d.]+)"/.exec(d.svg) ?? [], [, size, text] = /class="(?:fing|octmark)"[^>]*font-size="([\d.]+)"[^>]*>([^<]*)</.exec(d.svg) ?? [];
      if (/^s\d+f\d+$/.test(part.key)) out.push({ key: part.key, at: inSpace(d.o), size: Number(r) * 2, text: text ?? "", kind: open ? "open" : "stop" });
      else if (text) out.push({ key: part.key, at: inSpace(d.o), size: Number(size), text, kind: "mark" });
    }
  }
  return out;
}

export interface Colours { ink: string; quiet: string; paper: string; sound: string; hand: string; font: string }
/** What there is to say about each key: how it sounds, what comes next, and the letter that plays it. */
export interface Saying { struck: ReadonlyMap<string, Struck>; next: ReadonlySet<string>; letters: ReadonlyMap<string, string>; /** Somebody is close to this one. From further away only what is large enough is written. */ close: boolean }

/** Smaller than this (pixels of the page) a word is a speck. */
const LEAST = 7.5;

export function write(ctx: CanvasRenderingContext2D, words: readonly Word[], body: Pose, shot: Shot, dpr: number, colours: Colours, say: Saying): void {
  const { width: W, height: H } = ctx.canvas, { right, up, ahead } = axesOf(aheadOfShot(shot)), f = H / 2 / shot.lens;
  ctx.save();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (const w of words) {
    const s = say.struck.get(w.key), sounds = s?.sounds ?? 0, hand = s?.hand ?? 0, next = say.next.has(w.key), letter = say.letters.get(w.key), text = letter ?? w.text;
    const lit = Math.max(sounds, hand) > 0.15, stop = w.kind === "stop" || w.kind === "open";
    if (stop || w.kind === "mark" ? !lit && !next : !text && !next) continue;
    const p = sub(placed(body, w.at), shot.eye), d = dot(p, ahead);
    if (d < 5) continue;
    const x = W / 2 + (dot(p, right) * f) / d, y = H / 2 - (dot(p, up) * f) / d, cm = f / d, size = w.size * cm;
    // What the frame would cut is left out.
    const all = stop ? -size : size * 0.6;
    if (x < all || y < -size || x > W - all || y > H + size) continue;
    if (stop) {
      if (!say.close && size < 5 * dpr) continue;
      // A ring for what comes next, half full when it is yours to play, and full while you hold it: on paper, or it is lost on a black fingerboard.
      const yours = !lit || hand > sounds, hollow = w.kind === "open" && !yours, there = !lit ? 1 : yours ? Math.min(1, 2 * hand) : sounds, colour = yours ? colours.hand : colours.sound, r = Math.max(size / 2, 3.2 * dpr);
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
      ctx.globalAlpha = there; ctx.strokeStyle = ctx.fillStyle = colours.paper; ctx.lineWidth = 4.2 * dpr;
      if (yours) ctx.stroke();
      if (lit && (yours || hollow)) ctx.fill();
      if (lit && !hollow) { ctx.globalAlpha = Math.max(sounds, hand); ctx.fillStyle = colour; ctx.fill(); ctx.globalAlpha = there; }
      ctx.strokeStyle = yours || hollow ? colour : colours.ink; ctx.lineWidth = (yours ? 1.8 : 1.4) * dpr; ctx.stroke();
      if (lit && w.text && r * 1.25 >= LEAST * 0.7 * dpr) say_(w.text, r * 1.3, hollow || (yours && hand < 0.75) ? colours.ink : colours.paper);
      ctx.globalAlpha = 1;
      continue;
    }
    if (next && !lit && w.soon) {
      const q = sub(placed(body, w.soon), shot.eye), e = dot(q, ahead);
      ctx.beginPath(); ctx.arc(W / 2 + (dot(q, right) * f) / e, H / 2 - (dot(q, up) * f) / e, Math.max(size * 0.28, 2.4 * dpr), 0, 7); ctx.fillStyle = colours.hand; ctx.fill();
    }
    if (!text || size < LEAST * dpr * (letter ? 0.8 : 1)) continue;
    const dark = /^k\d+$/.test(w.key) && isBlack(Number(w.key.slice(1))) && w.size < 2;
    say_(text, size * (letter ? 1.05 : 0.9), lit ? colours.paper : letter ? (dark ? "#fff" : colours.ink) : colours.quiet, letter ? 700 : 400);
    function say_(text: string, px: number, fill: string, weight = 700) { ctx.font = `${weight} ${px.toFixed(1)}px ${colours.font}`; ctx.fillStyle = fill; ctx.fillText(text, x, y); }
  }
  ctx.restore();
}
const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(p % 12);
const aheadOfShot = (shot: Shot): Vec3 => { const v = sub(shot.at, shot.eye), l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
