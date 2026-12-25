// =============================================================================
// The Stage on its own: a synthetic band (no score, no widget), for drawing
// work and screenshots. Params: ?band=grand,guitar,ebass,drums (GM programs or
// names below), ?t=<seconds> (a frozen moment), ?focus=<n>,
// ?play=1, ?theme=dark, ?h=<px>, ?mute=<n> (that player's notes become "yours");
// ?solo=<n> (that player begins alone, for five bars: the camera goes there by itself, and back);
// ?up=<semitones> for all but the drums, ?fifths=<sharps, or flats below zero> or none, as in a pattern;
// ?focus=<n>, ?mute=<n> and ?solo=<n> count from 0 in ?band order. From a console: __hush(n), __at(seconds).
// =============================================================================
import "../src/stage/stage.css";
import { StageView } from "../src/stage/stage-view";
import type { Sound } from "../src/score/sounds";
import { playersFrom } from "../src/stage/stage-model";

const q = new URLSearchParams(location.search);
if (q.has("eye")) (globalThis as { __STAGE_EYE?: number }).__STAGE_EYE = Number(q.get("eye"));
if (q.get("theme")) document.documentElement.dataset.theme = q.get("theme")!;
const PROGRAMS: Record<string, number> = { grand: 0, keys: 4, organ: 16, flute: 73, piccolo: 72, recorder: 74, whistle: 78, clarinet: 71, trumpet: 56, soprano: 64, alto: 65, tenor: 66, baritone: 67, oboe: 68, english: 69, bassoon: 70, harp: 46, guitar: 24, electric: 27, ebass: 33, upright: 32, cello: 42, violin: 40, marimba: 12, drums: 128 };
const band = (q.get("band") ?? "grand,guitar,ebass,drums").split(",").map((s) => PROGRAMS[s] ?? Number(s));

// Eight bars of 4/4 at ♩=100: C Am F G under a stepwise tune.
const WHOLE = 2.4;
const chords = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
const tune = [60, 62, 64, 65, 67, 65, 64, 62, 60, 64, 67, 72, 71, 67, 65, 62, 64, 65, 67, 69, 67, 64, 62, 60, 59, 62, 65, 67, 72, 71, 72, 72];
const tracks = band.map((program, i) => {
  /** Bars and parts of a bar, as seconds. */
  const note = (pitch: number, start: number, len: number): Sound => ({ id: 0, voice: i, program, pitch: pitch + (program === 128 ? 0 : Number(q.get("up") ?? 0)), at: start * WHOLE, hold: len * 0.95 * WHOLE, release: 0.5, gain: 1, fades: 1 });
  const out: Sound[] = [];
  for (let bar = 0; bar < 8; bar++) {
    const s = bar, c = chords[bar % 4];
    if (program === 128) {
      for (let e = 0; e < 8; e++) out.push(note(42, s + e / 8, 1 / 8));
      out.push(note(36, s, 0.25), note(36, s + 0.5, 0.25), note(38, s + 0.25, 0.25), note(38, s + 0.75, 0.25));
      if (bar % 4 === 0) out.push(note(49, s, 0.5));
    } else if (program === 47) {
      // The roots of the chords and a fifth, and a roll at the end.
      for (const [p, at] of [[c[0] - 12, 0], [c[0] - 12, 0.375], [c[0] - (c[0] > 57 ? 17 : 5), 0.5], [c[0] - 12, 0.75]]) out.push(note(p, s + at, 1 / 8));
      if (bar === 7) for (let k = 1; k < 16; k++) out.push(note(c[0] - 12, s + k / 16, 1 / 16));
    } else if (i === 0) {
      for (let b = 0; b < 4; b++) out.push(note(tune[(bar * 4 + b) % tune.length] + (program >= 32 && program <= 43 && program !== 40 ? -12 : 0), s + b / 4, 1 / 4));
    } else if ((program >= 32 && program <= 39) || program === 43) {
      out.push(note(c[0] - 24, s, 0.5), note(c[0] - 17, s + 0.5, 0.5));
    } else {
      for (const half of [0, 0.5]) for (const p of c) out.push(note(p - (program === 42 ? 12 : 0), s + half, 0.25));
    }
  }
  return out;
});
if (q.has("solo")) tracks.forEach((track, i) => { if (i !== Number(q.get("solo"))) track.splice(0, track.length, ...track.filter((n) => n.at >= 5 * WHOLE)); });
const players = playersFrom(tracks.flat(), (voice) => q.get("mute") === String(voice));

let t0 = performance.now(), playing = q.get("play") === "1";
let frozen = q.has("t") ? Number(q.get("t")) : null;
let ctx: AudioContext | null = null;
const tones = new Map<string, { stop(): void }>();
const stage = new StageView({
  position: () => {
    if (frozen !== null) return { t: frozen, running: true, begun: true };
    if (!playing) return { t: 0, running: false, begun: false };
    return { t: ((performance.now() - t0) / 1000) % (8 * WHOLE), running: true, begun: true };
  },
  noteOn(program, pitch) {
    ctx ??= new AudioContext();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = program === 128 ? "square" : "triangle";
    o.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
    g.gain.setValueAtTime(0.2, ctx.currentTime);
    g.gain.setTargetAtTime(0.08, ctx.currentTime + 0.05, 0.3);
    o.connect(g).connect(ctx.destination);
    o.start();
    tones.get(`${program}:${pitch}`)?.stop();
    tones.set(`${program}:${pitch}`, { stop: () => { g.gain.setTargetAtTime(0, ctx!.currentTime, 0.08); o.stop(ctx!.currentTime + 0.5); } });
    (window as unknown as { __presses: unknown[] }).__presses.push({ program, pitch });
  },
  noteOff(program, pitch) {
    tones.get(`${program}:${pitch}`)?.stop();
    tones.delete(`${program}:${pitch}`);
  },
  join(player) {
    (window as unknown as { __joined: string | null }).__joined = player?.id ?? null;
  },
});
(window as unknown as { __presses: unknown[] }).__presses = [];
if (q.get("fifths") !== "none") stage.fifths = Number(q.get("fifths") ?? 0);
if (q.get("h")) stage.el.style.setProperty("--stage-h", `${q.get("h")}px`);
document.getElementById("wrap")!.appendChild(stage.el);
stage.setPlayers(players, "Stepwise in C", WHOLE / 4);
stage.setVisible(true);
if (q.get("focus")) stage.setFocus(players[Number(q.get("focus"))]?.id ?? null);
document.getElementById("play")!.onclick = () => { playing = !playing; t0 = performance.now(); stage.wake(); };
document.getElementById("names")!.onclick = () => stage.el.classList.toggle("names");
(window as unknown as { __stage: StageView }).__stage = stage;
// From a console: silence whoever has this number in ?band (or let them in), and go to a moment.
Object.assign(window, {
  __hush: (n: number | null) => stage.setPlayers(playersFrom(tracks.flat(), (voice) => voice === n), "Stepwise in C", WHOLE / 4),
  __at: (t: number) => { frozen = t; stage.wake(); },
});
