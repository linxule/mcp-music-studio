/**
 * @file What a pattern plays, bar after bar: who, when, how high, how it moves and what comes back.
 * Everything is counted from the notes; nothing here guesses what they sound like (faults.ts) or
 * finds the words for them (words.ts). One cycle is called a bar, as our guides write them.
 */
import type { Note } from "../strudel/notes.js";
import type { Part as OnPage } from "../lanes/lanes.js";
import type { Ask } from "../strudel/notes.js";
import { wordFor } from "../lanes/words.js";
import { DRUMS } from "../sound/gm.js";
import { isOwnName } from "../core/own-name.js";
import type { Why } from "../sealed/crossing.js";
import { theirs } from "../shared/theirs.js";
import { isOurs, octavesOf } from "./sounds.js";

/** A note, with what the lane it stands in is called on the page. Its pitch is the one that is heard: `up` semitones above the written one. */
export interface PartNote extends Note { name: string; up: number }

export interface Part {
  id: string;
  name: string;
  /** The lanes it plays from: one, or one after the other in the sections of a piece. */
  places: { id: string; spans: Span[] }[];
  /** By time. Those that are turned all the way down are not here. */
  notes: PartNote[];
  /** Only drums: named by what is struck, and not by pitch. */
  kit: boolean;
  /** It plays a tune, a bass or chords. A taiko has a pitch, and none of these. */
  tuned: boolean;
  /** What plays it, in a word each, the busiest first. */
  words: string[];
  /** The bars in which a note begins or still sounds. */
  active: boolean[];
  /** From which bar to which it takes part, short rests counted in. */
  spans: Span[];
  /** After how many bars its notes come back; null when they do not, as far as was read. */
  loop: number | null;
  /** How many of its bars differ from each other. */
  different: number;
}

/** Bars from `from` up to, not including, `to`. */
export interface Span { from: number; to: number }

export interface Heard {
  parts: Part[];
  /** How many bars were read. */
  bars: number;
  /** After how many bars everything comes back, notes and what is done to them; null when it does not in what was read. */
  loop: number | null;
  /** The same for the notes alone. */
  notesLoop: number | null;
  cps: number;
  /** Whether what comes back was heard to go on doing so further on. If not, it only does in what was read. */
  sure: boolean;
  /** There was more than could be read in the time there is. */
  cut: boolean;
  /** Or it was asked for these bars and had to be stopped. */
  stopped: (Span & { why: Why }) | null;
  /** Or the pattern threw there: what it said. */
  failed: string | null;
  /** Beats in a bar, by where the notes fall: 4 where nothing speaks against it, 3, or the steps of an odd metre. */
  beats: number;
  /** Too many of its notes lie between the twelve steps for a key or the name of a chord. */
  ownTuning: boolean;
  /** Who is there, and turned all the way down. */
  down: string[];
}

/** Enough to see an eight-bar phrase come back. */
const FIRST = 16;
/** Whoever had to be stopped is asked again, bar by bar, to know at which one. That much longer, in milliseconds. */
const AGAIN_MS = 250;
/** Most pieces in sections have come round by then. What has not is said not to have. */
const MOST = 96;
const MOST_NOTES = 12_000;
/** Nobody hears more players than this, and code can make a hundred thousand. */
const MOST_PLAYERS = 40;

const fine = (x: number) => Math.round(x * 960 + 1e-6);
const inBar = (n: Note) => Math.floor(n.from + 1e-9);

/** After how many places a row comes back: if it does so twice over, or for `enough` places that are not all the same. */
export function loopOf(row: readonly string[], enough = Infinity): number | null {
  for (let l = 1; l < row.length; l++) {
    const again = row.length - l;
    if (again < l && (again < enough || new Set(row.slice(l)).size < 3)) return null;
    if (row.every((x, i) => i >= again || x === row[i + l])) return l;
  }
  return null;
}

/** Where in the bar it is written. Who plays a little late, or never twice alike, still plays what is written. */
function step(n: Note): string {
  const x = n.from - inBar(n), exact = Math.round(x * 48);
  if (Math.abs(x * 48 - exact) < 0.02) return `${exact}`;
  // Fifths, sevenths and the like as they are written. Two fifths of a bar lie just between two sixteenths, and would fall now to one, now to the other.
  for (let by = 5; by <= 40; by++) if (Math.abs(x * by - Math.round(x * by)) < 1e-6) return `${Math.round(x * by)}/${by}`;
  return Math.abs(x * 16 - Math.round(x * 16)) < 0.4 ? `${Math.round(x * 16) * 3}` : x.toFixed(3);
}
/** Of a loop cut in slices, which slice it is counts as which note. */
const written = (n: Note) => `${step(n)} ${n.sound}:${n.variant} ${n.pitch === null ? "" : Math.round(n.pitch)} ${n.controls.begin ?? ""}`;
const NOT_HEARD = new Set(["color", "id", "label", "s", "bank", "note", "n", "freq"]);
/** What is done to a note, besides which note it is. */
const touch = (n: Note) => Object.entries(n.controls).flatMap(([k, v]) => (NOT_HEARD.has(k) ? [] : [`${k}=${typeof v === "number" ? v.toPrecision(4) : String(v)}`])).sort().join();

const whole = (n: Note) => `${written(n)} ${touch(n)}`;

/** Every bar as one string, so that bars can be held against each other. */
function rows(notes: readonly Note[], bars: number, say: (n: Note) => string): string[] {
  const out: string[][] = Array.from({ length: bars }, () => []);
  for (const n of notes) out[inBar(n)]?.push(say(n));
  return out.map((bar) => bar.sort().join("|"));
}

/** Rests shorter than this do not take a part out of the music. */
const SHORT_REST = 4;
/** Who plays no longer than this at a time, and comes back, is a crash or a fill: always there, and seldom heard. */
const ORNAMENT = 2;

function spansOf(active: readonly boolean[]): Span[] {
  const runs: Span[] = [];
  active.forEach((on, bar) => {
    if (!on) return;
    const last = runs.at(-1);
    if (last?.to === bar) last.to = bar + 1;
    else runs.push({ from: bar, to: bar + 1 });
  });
  const [first] = runs, last = runs.at(-1);
  if (!first || !last) return [];
  // There until it would have come again.
  if (runs.length > 1 && runs.every((r) => r.to - r.from <= ORNAMENT)) return [{ from: first.from, to: Math.min(active.length, 2 * last.from - runs.at(-2)!.from) }];
  const spans: Span[] = [];
  for (const run of runs) {
    const before = spans.at(-1);
    if (before && run.from - before.to < SHORT_REST) before.to = run.to;
    else spans.push({ ...run });
  }
  // Who rests now and then rests at the beginning and the end too.
  if (spans.some((s) => active.slice(s.from, s.to).includes(false))) {
    if (spans[0]!.from < SHORT_REST) spans[0]!.from = 0;
    if (active.length - spans.at(-1)!.to < SHORT_REST) spans.at(-1)!.to = active.length;
  }
  return spans;
}

/** In bars. */
const RINGS_OVER = 0.2;

/** A word from our own table, and not a name chosen by the listener or the piece. */
const ourWord = (sound: string) => isOurs(sound) && !isOwnName(sound);

/** What it is called. A sound that nobody here knows, or one of the listener's own, has the name that the pattern gave it. */
export const calling = (n: Note) => { const { word } = wordFor(n.sound, n.pitch !== null); return ourWord(n.sound) ? word : theirs(word, 32); };

const isDrum = (program: number | null, n: Note) => program === DRUMS || (program === null && n.pitch === null);

/** General MIDI's drums and effects that are played at a pitch and heard without one. */
const UNTUNED = (program: number) => program === 113 || (program > 114 && program < DRUMS);

/** `once`: how long the piece is, when it comes round within what was read. */
function partOf(id: string, notes: PartNote[], bars: number, once: number): Part {
  const active = Array.from({ length: bars }, () => false);
  // What only rings over the bar line has not come in there. A drum is struck, and over.
  for (const n of notes) { const at = inBar(n); if (at < bars) active[at] = true; if (n.pitch !== null) for (let b = at + 1; b < bars && n.to - b > RINGS_OVER; b++) active[b] = true; }
  const counts = new Map<string, number>();
  let drums = 0, untuned = 0;
  for (const n of notes) {
    const { program } = wordFor(n.sound, n.pitch !== null), word = calling(n);
    if (isDrum(program, n)) drums++;
    if (n.pitch === null || program === null || UNTUNED(program)) untuned++;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const spans = spansOf(active.slice(0, once));
  const longest = spansOf(active).reduce<Span>((a, b) => (b.to - b.from > a.to - a.from ? b : a), { from: 0, to: 0 });
  const row = rows(notes, bars, written);
  return {
    id, name: notes[0]!.name, notes, active, spans, places: [{ id, spans }],
    kit: drums === notes.length,
    tuned: untuned < notes.length / 2,
    words: [...counts].sort((a, b) => b[1] - a[1]).map(([word]) => word).slice(0, 24),
    loop: loopOf(row.slice(longest.from, longest.to)),
    different: new Set(row.filter((_, b) => active[b])).size,
  };
}

/** What shares a line in the code need not be one player: `stack(s("bd*4"), note("c2").s("saw"))` is two. */
function byPlayer(notes: readonly Note[]): Map<string, Note[]> {
  const players = new Map<string, Note[]>();
  for (const n of notes) {
    const { program } = wordFor(n.sound, n.pitch !== null), who = isDrum(program, n) ? "drums" : calling(n);
    players.get(who)?.push(n) ?? players.set(who, [n]);
  }
  return players;
}

/** All but what is turned down to 0. Below 0 it plays too, upside down. */
const sounds = (n: Note) => ["gain", "velocity", "postgain"].every((key) => n.controls[key] !== 0) && (n.gain > 0 || ["gain", "velocity", "postgain"].some((key) => Number(n.controls[key]) < 0));

/** Drums on one line of the code that never meet in a bar are not one drummer's beat: one leaves, and another comes. */
function apart(notes: Note[]): Note[][] {
  const beats: { words: Set<string>; bars: Set<number>; notes: Note[] }[] = [], by = new Map<string, Note[]>();
  for (const n of notes) { const word = calling(n); by.get(word)?.push(n) ?? by.set(word, [n]); }
  for (const [word, its] of by) {
    const bars = new Set(its.map(inBar)), met = beats.filter((b) => [...bars].some((bar) => b.bars.has(bar))), one = { words: new Set([word]), bars, notes: its };
    for (const b of met) { b.words.forEach((w) => one.words.add(w)); b.bars.forEach((bar) => one.bars.add(bar)); one.notes = one.notes.concat(b.notes); beats.splice(beats.indexOf(b), 1); }
    beats.push(one);
  }
  // A crash or a fill in a bar of its own belongs to whoever plays around it.
  return beats.length > 1 && beats.every((b) => b.bars.size > 1) ? beats.map((b) => b.notes.sort((x, y) => x.from - y.from)) : [notes];
}

/** Whoever has no name in the code is called by what one hears of them. */
const byEar = (notes: readonly Note[]) => { const words = new Set(notes.map(calling)); return words.size > 1 ? "drums" : [...words][0]!; };

/** By where the notes fall that are not on the first beat; and where they do not tell, as the author counts. */
function beatsIn(notes: readonly Note[], said: number | null): number {
  const places = notes.map((n) => n.from - inBar(n)).filter((x) => x > 0.01 && x < 0.99), on = (n: number) => places.filter((x) => Math.abs(x * n - Math.round(x * n)) < 0.02).length / places.length;
  if (places.length < 2) return said && [3, 5, 7, 9, 11, 13].includes(said) ? said : 4;
  const quarters = on(4);
  if (on(16) > 0.6 || quarters > 0.15) return 4;
  if (on(12) > 0.6) return 3;
  return [5, 7, 9, 11, 13].find((n) => on(n) > 0.7) ?? [5, 7, 9, 11, 13].find((n) => on(2 * n) > 0.85) ?? 4;
}

/** A piece in sections writes the same player down again in each of them. Whoever has the same name, and never plays at the same time, is one. */
function samePlayers(parts: readonly Part[], bars: number, once: number): Part[] {
  const out: Part[] = [];
  for (const part of parts) {
    const at = out.findIndex((p) => p.name === part.name && p.kit === part.kit && !p.active.some((on, b) => on && part.active[b]));
    if (at < 0) { out.push(part); continue; }
    const one = out[at]!;
    out[at] = { ...partOf(one.id, [...one.notes, ...part.notes].sort((a, b) => a.from - b.from), bars, once), places: [...one.places, ...part.places] };
  }
  return out;
}

type Lane = Pick<OnPage, "id" | "name" | "silent" | "notes"> & { place: Pick<OnPage["place"], "name" | "from" | "to"> };
/** What the lanes' own Reading gives, so that every part is called here what it is called on the page; and the sealed reader the same (src/sealed). */
export interface Readable { parts(from: number, to: number, ask: Ask): { parts: Lane[]; until: number; problem?: string | null; /** It had to be, and nothing came. */ stopped?: Why | null } }

/** `now`: the clock that `ms` is counted on. `beats`: how many the code says there are to a cycle, as in setcps(96/60/3). */
export function hear(reading: Readable, { cps, ms, now = () => performance.now(), beats = null }: { cps: number; ms: number; now?: () => number; beats?: number | null }): Heard {
  const lanes = new Map<string, Lane>();
  let stopAt = now() + ms, by = FIRST, notes: Note[] = [], bars = 0, sure = false, cut = false, failed: string | null = null, stopped = null as Heard["stopped"];
  /** After it was stopped: whether to go on, bar by bar. What is known to have no end is worth it, and only once. */
  const again = (): boolean => {
    if (stopped?.why !== "work" || by === 1) return false;
    by = 1;
    stopAt = now() + AGAIN_MS;
    return true;
  };
  /**
   * Whether bars further on are what a loop of this length would play there. `<a!16 b>` is the same for sixteen
   * bars, and what comes twice in `arrange` goes on the next time round where it left off.
   */
  const refuted = { all: new Set<number | null>(), notes: new Set<number | null>() };
  const goesOn = (row: readonly string[], loop: number | null, say: (n: Note) => string): boolean => {
    if (!loop) return false;
    for (const [from, count] of [[bars, 4], [2 * bars, 1], [4 * bars, 1], [MOST - 1, 1]] as const) {
      if (from + count > MOST) continue;
      const left = stopAt - now();
      // What did not come, or not all of it, is no proof.
      if (left <= 0) return false;
      const { parts, until, stopped: why } = reading.parts(from, from + count, { most: MOST_NOTES, ms: left });
      if (why) { stopped = { why, from, to: from + count }; return false; }
      const its = parts.filter((lane) => !lane.silent).flatMap((lane) => lane.notes.filter((n) => n.sound !== "-" && n.sound !== "~"));
      for (let bar = from; bar < Math.floor(until + 1e-9); bar++) if (its.filter((n) => inBar(n) === bar).map(say).sort().join("|") !== row[bar % loop]) { refuted[say === whole ? "all" : "notes"].add(loop); return false; }
      if (until < from + count) return false;
    }
    return true;
  };
  while (bars < MOST) {
    const left = stopAt - now();
    const more = left > 0 ? reading.parts(bars, bars + by, { most: MOST_NOTES - notes.length, ms: left }) : null;
    if (more?.stopped) {
      stopped = { why: more.stopped, from: bars, to: bars + by };
      if (again()) continue;
    }
    // What was read of a chunk that was not finished ends inside a bar: only whole bars count.
    const to = more ? Math.floor(more.until + 1e-9) : bars;
    for (const lane of more?.parts ?? []) {
      const its = lane.silent ? [] : lane.notes.filter((n) => n.from < to && n.sound !== "-" && n.sound !== "~");
      if (!its.length) continue;
      const known = lanes.get(lane.id);
      if (known) known.notes.push(...its);
      else lanes.set(lane.id, { ...lane, notes: its });
      notes = notes.concat(its);
    }
    failed = more?.problem ?? null;
    cut = !more || to < bars + by || notes.length > MOST_NOTES;
    bars = to;
    if (cut) break;
    // An intro of silence is not a loop of one bar.
    if (!notes.length || by < FIRST) continue;
    const all = rows(notes, bars, whole);
    if ((sure = goesOn(all, loopOf(all, FIRST / 2), whole))) break;
    // Its sound may drift for as long as it likes: the notes have come back.
    const row = !stopped && bars >= 2 * FIRST ? rows(notes, bars, written) : null;
    if (row && (sure = goesOn(row, loopOf(row, FIRST / 2), written))) break;
    if (stopped && !again()) { cut = true; break; }
  }
  const all = rows(notes, bars, whole);
  // What was found out beyond the bars that were read holds as well.
  const found = (row: readonly string[], not: Set<number | null>) => { const l = loopOf(row, FIRST / 2); return not.has(l) ? null : l; };
  const loop = found(all, refuted.all), notesLoop = found(rows(notes, bars, written), refuted.notes), once = loop ?? notesLoop ?? bars;
  const down: string[] = [];
  const parts = [...lanes.values()].sort((a, b) => a.place.to - b.place.to || a.place.from - b.place.from).flatMap(({ id, name, place, notes: its }) => {
    const heard = its.filter(sounds), players = byPlayer(heard), own = place.name ? theirs(place.name, 32) : null;
    for (const [who, silent] of byPlayer(its)) if (!players.has(who)) down.push(players.size || !own ? byEar(silent) : own);
    // The page calls it by all it finds there, also by what is turned down.
    const called = own ?? (heard.length === its.length && its.every((n) => ourWord(n.sound)) ? name : null);
    const all = [...players].flatMap(([word, notes]) => (word === "drums" && !own ? apart(notes).map((beat): [string, Note[]] => [byEar(beat), beat]) : [[word, notes] as [string, Note[]]]));
    return all.map(([word, notes]) => {
      const says = all.length === 1 ? called ?? byEar(notes) : own ? `${own} ${word}` : word;
      return partOf(all.length === 1 ? id : `${id} ${word}`, notes.map((n) => { const up = n.pitch === null ? 0 : octavesOf(n.sound); return { ...n, name: says, up, pitch: n.pitch === null ? null : n.pitch + up }; }), bars, once);
    });
  });
  const pitched = notes.filter((n) => n.pitch !== null && sounds(n)), between = pitched.filter((n) => Math.abs(n.pitch! - Math.round(n.pitch!)) > 0.2);
  return {
    parts: samePlayers(parts.length > MOST_PLAYERS ? [...parts].sort((a, b) => b.notes.length - a.notes.length).slice(0, MOST_PLAYERS) : parts, bars, once),
    bars, cps, sure: sure || bars >= MOST, cut, stopped, failed, loop, notesLoop, beats: beatsIn(notes, beats), ownTuning: between.length > pitched.length * 0.1, down: [...new Set(down)],
  };
}

// ------------------------------------------------------------ how a bar goes

/** The bar that a part plays most often. */
export function usualBar(part: Part): PartNote[] {
  const bars = new Map<number, PartNote[]>();
  for (const n of part.notes) bars.get(inBar(n))?.push(n) ?? bars.set(inBar(n), [n]);
  const same = new Map<string, { count: number; notes: PartNote[] }>();
  for (const notes of bars.values()) {
    const key = notes.map(written).sort().join("|"), it = same.get(key);
    if (it) it.count++;
    else same.set(key, { count: 1, notes });
  }
  return [...same.values()].reduce((a, b) => (b.count > a.count ? b : a), { count: 0, notes: [] as PartNote[] }).notes;
}

/** Where in its bar each note begins, each place once. */
export const onsets = (notes: readonly Note[]): number[] => [...new Set(notes.map((n) => fine(n.from - inBar(n))))].sort((a, b) => a - b).map((x) => x / 960);

// --------------------------------------------------------- who is there when

export interface Section extends Span {
  parts: Part[];
  /** Those of them who were there before, and play what they have not played before. */
  changed: Part[];
}

/** Stretches with the same players playing the same thing, in order, once through. */
export function sectionsOf({ parts, bars: read, loop, notesLoop }: Heard): Section[] {
  const bars = loop ?? notesLoop ?? read;
  // One bar of something is an event, and no section of its own.
  const places = parts.filter((p) => p.active.filter(Boolean).length > 1).flatMap((part) => part.places.map((p) => ({ ...p, part })));
  const out: Section[] = [], bar = new Map(parts.map((p) => [p, rows(p.notes, bars, written)]));
  let now: typeof places = [];
  for (let at = 0; at < bars; at++) {
    const here = places.filter((p) => p.spans.some((s) => s.from <= at && at < s.to)), last = out.at(-1);
    if (last && now.length === here.length && now.every((p, i) => p === here[i])) { last.to = at + 1; continue; }
    now = here;
    out.push({ from: at, to: at + 1, parts: [...new Set(here.map((p) => p.part))], changed: [] });
  }
  return out.reduce<Section[]>((all, section) => {
    const before = all.at(-1);
    const changed = !before ? [] : section.parts.filter((p) => { const its = bar.get(p)!, known = new Set(its.slice(0, section.from)); return before.parts.includes(p) && its.slice(section.from, section.to).some((x) => x && !known.has(x)); });
    // Written down again, and the same to the ear.
    if (before && !changed.length && before.parts.length === section.parts.length && before.parts.every((p) => section.parts.includes(p))) { before.to = section.to; return all; }
    return [...all, { ...section, changed }];
  }, []);
}

// ------------------------------------------------------- what moves in a part

export interface Move { control: string; low: number; high: number; /** In how many bars it goes there and back; null when it does not within what was read. */ bars: number | null }

const LOUDNESS = "loudness";
/** What a listener hears move, and what we call it. */
const MOVES: Record<string, string> = { cutoff: "lpf", hcutoff: "hpf", bandf: "bpf", pan: "pan", room: "room", delay: "delay", fmi: "fm", detune: "detune", distort: "distort", shape: "shape", crush: "crush", djf: "djf", speed: "speed", begin: "begin", wt: "wt", lpenv: "lpenv", pw: "pw" };
/** Heard as a ratio, and not as a difference. */
const RATIO = new Set(["lpf", "hpf", "bpf", "fm"]);

/** What changes from bar to bar while the part plays on. What comes back in every bar is part of its rhythm, and not a move. */
export function movesOf(part: Part, bars: number): Move[] {
  const out: Move[] = [];
  const names = new Set(part.notes.flatMap((n) => Object.keys(n.controls).filter((k) => Object.hasOwn(MOVES, k))));
  for (const key of [...names, LOUDNESS]) {
    const sums = new Map<number, [sum: number, count: number]>();
    let low = Infinity, high = -Infinity;
    for (const n of part.notes) {
      const v = key === LOUDNESS ? n.gain : n.controls[key];
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      low = Math.min(low, v);
      high = Math.max(high, v);
      const it = sums.get(inBar(n)) ?? [0, 0];
      sums.set(inBar(n), [it[0] + v, it[1] + 1]);
    }
    if (sums.size < 2) continue;
    const means = [...sums].map(([, [sum, count]]) => sum / count), name = MOVES[key] ?? key;
    const [least, most] = [Math.min(...means), Math.max(...means)];
    const enough = RATIO.has(name) ? most / Math.max(least, 1e-6) > 1.4 : name === "pan" ? most - least > 0.25 : most - least > 0.3 * Math.max(Math.abs(most), Math.abs(least));
    if (!enough) continue;
    const row = Array.from({ length: bars }, (_, b) => { const it = sums.get(b); return it ? (it[0] / it[1]).toPrecision(3) : ""; });
    out.push({ control: name, low, high, bars: loopOf(row) });
  }
  return out;
}

// -------------------------------------------------------------- how much there is

/** Over everything read: how many parts and notes sound together at the most, and how many notes begin in a second. */
export function fullness({ parts, bars, cps }: Heard): { parts: number; notes: number; perSecond: number } {
  const edges: [at: number, by: number, part: number][] = [];
  parts.forEach((p, i) => { for (const n of p.notes) edges.push([fine(n.from), 1, i], [Math.max(fine(n.from) + 1, fine(n.to) - 1), -1, i]); });
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const on = parts.map(() => 0);
  let notes = 0, most = 0, mostParts = 0;
  for (const [, by, part] of edges) {
    notes += by;
    on[part]! += by;
    if (by > 0) { most = Math.max(most, notes); mostParts = Math.max(mostParts, on.filter(Boolean).length); }
  }
  const total = parts.reduce((n, p) => n + p.notes.length, 0);
  return { parts: mostParts, notes: most, perSecond: bars ? (total / bars) * cps : 0 };
}
