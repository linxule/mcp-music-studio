/**
 * @file What is written on an instrument for whoever is close to it: the names of its keys, the
 * letters that play them, where a string is stopped and with which finger. Small, upright and
 * drawn over the picture, so that they are read and not looked at.
 */
import { add, dot, scale, sub, type Vec3 } from "./solids";
import { inSpace } from "./hold";
import { aimed, axesOf, placed, type Pose, type Shot } from "./ink/space";
import type { Figure } from "./figures";
import type { Struck } from "./playing";

/** Where something may be written: in the figure's space, as large as `size` centimetres. */
export interface Word { key: string; at: Vec3; /** Where it says that this comes next: behind the word, where the finger is not. */ soon?: Vec3; size: number; text: string; kind: "name" | "stop" | "open" | "mark"; /** In a bowl: its rim, which may be before it. */ rim?: Figure["rim"]; /** On ebony: a piano's black keys, a harpsichord's white ones. */ dark?: boolean; /** On the key of a keyboard, which has a case below it and, if it stands on the floor, a lid behind. */ cased?: boolean }

/** All a figure has room for. */
export function wordsOf(figure: Figure): Word[] {
  const out: Word[] = [];
  for (const part of figure.parts) {
    // The screen of a keyboard says what it plays. It is nobody's key.
    if (part.mat === "screen") for (const d of part.decals) out.push({ key: "", at: inSpace(d.o), size: 2.6, text: d.svg.replace(/<[^>]*>/g, ""), kind: "name" });
    if (!part.key) continue;
    const bar = figure.kind === "mallets";
    if (/^[ku]\d+$/.test(part.key)) {
      const { min, max } = part.box, black = isBlack(Number(part.key.slice(1))), written = part.decals.find((d) => d.svg.includes("<text")), [, large, name = ""] = /<text(?: font-size="([\d.]+)")?[^>]*>([^<]*)</.exec(written?.svg ?? "") ?? [];
      // A name that says how large it is stands where its figure puts it: on a kettledrum's skin, on a tine.
      if (large) { const { o, v } = written!; out.push({ key: part.key, at: inSpace(o), ...(part.faces.length ? { soon: inSpace(sub(o, scale(v, Number(large) * 1.3))) } : {}), size: Number(large), text: name, kind: "name" }); continue; }
      // An upper row has no names else: a harpsichord's are on the lower one.
      if (part.key[0] === "u") continue;
      // On a bar where its maker leaves room for it.
      const x = (min[0] + max[0]) / 2, long = max[1] - min[1], y = bar ? written?.o[1] ?? min[1] + long * 0.72 : max[1] - (black ? 1.5 : 2.1);
      out.push({ key: part.key, at: inSpace([x, y, max[2]]), soon: inSpace([x, y - (bar ? Math.min(6, long * 0.3) : 2.7), max[2]]), size: bar ? 2.4 : black ? 1.35 : 1.9, text: name, kind: "name", dark: part.mat === "ebony", cased: !bar });
    }
    for (const d of part.mat === "cell" ? part.decals : []) {
      const [, open, r] = /class="dot( open)?" r="([\d.]+)"/.exec(d.svg) ?? [], [, size, text] = /class="(?:fing|octmark)"[^>]*font-size="([\d.]+)"[^>]*>([^<]*)</.exec(d.svg) ?? [];
      if (/^s\d+f\d+$/.test(part.key)) { if (r) out.push({ key: part.key, at: inSpace(d.o), size: Number(r) * 2, text: text ?? "", kind: open ? "open" : "stop" }); }
      else if (text) out.push({ key: part.key, at: inSpace(d.o), size: Number(size), text, kind: "mark" });
    }
  }
  return figure.rim ? out.map((w) => ({ ...w, rim: figure.rim })) : out;
}

export interface Colours { ink: string; quiet: string; paper: string; sound: string; hand: string; font: string }
/** What there is to say about each key: how it sounds, what comes next, and the letter that plays it. */
export interface Saying { struck: ReadonlyMap<string, Struck>; next: ReadonlySet<string>; letters: ReadonlyMap<string, string>; /** Somebody is close to this one. From further away only what is large enough is written. */ close: boolean }

/** Whether the way from `at` in a bowl to an eye goes through its wall: it does not come out within the rim's circle. */
function behind(at: Vec3, eye: Vec3, mid: Vec3, r: number, open: Vec3): boolean {
  const way = sub(eye, at), out = dot(way, open), deep = dot(sub(mid, at), open);
  return out <= deep || Math.hypot(...sub(add(at, scale(way, deep / out)), mid)) > r;
}

/** Smaller than this (pixels of the page) a word is a speck. */
const LEAST = 7.5;

export function write(ctx: CanvasRenderingContext2D, words: readonly Word[], body: Pose, shot: Shot, dpr: number, colours: Colours, say: Saying): void {
  const { width: W, height: H } = ctx.canvas, { right, up, ahead } = axesOf(aheadOfShot(shot)), f = H / 2 / shot.lens, busy = [...say.struck.values()].some((s) => s.on);
  ctx.save();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (const w of words) {
    const s = say.struck.get(w.key), sounds = s?.sounds ?? 0, hand = s?.hand ?? 0, next = say.next.has(w.key), letter = say.letters.get(w.key), text = letter ?? w.text;
    // A mark says how it is played now: it does not wait until its note has gone out if another has begun.
    const lit = Math.max(sounds, hand) > 0.15 && (w.kind !== "mark" || !busy || Boolean(s?.on)), stop = w.kind === "stop" || w.kind === "open";
    if (stop || w.kind === "mark" ? !lit && !next : !text && !next) continue;
    const p = sub(placed(body, w.at), shot.eye), d = dot(p, ahead);
    if (d < 5 || (w.rim && behind(placed(body, w.at), shot.eye, placed(body, inSpace(w.rim[0])), w.rim[1], aimed(body, inSpace(w.rim[2]))))) continue;
    const x = W / 2 + (dot(p, right) * f) / d, y = H / 2 - (dot(p, up) * f) / d, cm = f / d, size = w.size * cm;
    // What the frame would cut is left out.
    const all = stop ? -size : size * 0.6;
    if (x < all || y < -size || x > W - all || y > H + size) continue;
    // From under them one does not see the tops of the keys, and from behind what stands on the floor there is a lid or a cover before them.
    if (w.cased && (dot(p, [body[2], body[6], body[10]]) > 0 || (body[10] > 0.9 && dot(p, [body[1], body[5], body[9]]) < 0))) continue;
    if (!w.key) {
      // It lies on the screen, no wider than that is; from below there is none.
      const [a, b, c, e] = [[1, 0], [0, -1]].flatMap(([i, j]) => { const q = sub(placed(body, [w.at[0] + i!, w.at[1] + j!, w.at[2]]), shot.eye), e = dot(q, ahead) * 20; return [(W / 2 - x) / 20 + (dot(q, right) * f) / e, (H / 2 - y) / 20 - (dot(q, up) * f) / e]; }) as [number, number, number, number];
      if (size < LEAST * dpr || a * e < b * c) continue;
      ctx.save(); ctx.transform(a, b, c, e, x, y); ctx.font = `${w.size * 20}px ${colours.font}`; ctx.fillStyle = "#fff"; ctx.fillText(text, 0, 0, 400); ctx.restore();
      continue;
    }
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
    // What is on a key that is lit is left white; a mark has nothing under it but paper.
    say_(text, size * (letter ? 1.05 : 0.9), lit ? (w.kind !== "mark" ? colours.paper : hand > sounds ? colours.hand : colours.sound) : w.dark ? (letter ? "#fff" : "#aaa") : letter ? colours.ink : colours.quiet, letter ? 700 : 400);
    function say_(text: string, px: number, fill: string, weight = 700) { ctx.font = `${weight} ${px.toFixed(1)}px ${colours.font}`; ctx.fillStyle = fill; ctx.fillText(text, x, y); }
  }
  ctx.restore();
}
const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(p % 12);
const aheadOfShot = (shot: Shot): Vec3 => { const v = sub(shot.at, shot.eye), l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
