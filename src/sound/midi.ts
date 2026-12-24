/** @file Standard MIDI files: of a performance, with swing, repeats, band and all, and of whatever else has tracks. */
import type { Performance } from "../score/perform.js";
import { countWhile } from "../score/search.js";
import { soundsOf } from "../score/sounds.js";
import { DRUMS } from "./gm.js";

/** Divides by everything a tune is likely to use. */
const PER_QUARTER = 960;
const DRUM_CHANNEL = 9;
const CENTRE = 0x2000;
/** How far a bend can reach, in semitones. Two is the custom and too little for a slide. */
const REACH = 24;
/** A slide is written as this many small bends, from where strike() starts it to its end. */
const SLIDE_STEPS = 24;

const text = (s: string) => [...new TextEncoder().encode(s)];
const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];
/** MIDI's variable-length numbers: seven bits to a byte. */
function varlen(n: number): number[] {
  const bytes = [n & 127];
  while ((n >>= 7) > 0) bytes.unshift((n & 127) | 128);
  return bytes;
}
const meta = (kind: number, data: number[]) => [0xff, kind, ...varlen(data.length), ...data];

interface Event {
  tick: number;
  /** At one tick: settings, then notes ending, then notes starting. */
  order: number;
  bytes: number[];
}

function track(events: Event[], end = 0): number[] {
  let now = 0;
  const body = events.toSorted((a, b) => a.tick - b.tick || a.order - b.order).flatMap(({ tick, bytes }) => {
    const wait = varlen(tick - now);
    now = tick;
    return [...wait, ...bytes];
  });
  body.push(...varlen(Math.max(0, end - now)), ...meta(0x2f, []));
  return [...text("MTrk"), ...u32(body.length), ...body];
}

/** Channel 10 is the drums'; there are fifteen others. */
const CHANNELS = Array.from({ length: 16 }, (_, i) => (i + 1) % 16).filter((ch) => ch !== DRUM_CHANNEL);

/** Ticks to a quarter note. */
export const TICKS = PER_QUARTER;
export interface MidiNote {
  tick: number;
  end: number;
  /** 128 is the drum kit. */
  program: number;
  /** With a fraction, it is bent to its pitch. */
  pitch: number;
  /** 1 to 127 */
  velocity: number;
  /** Bends on the way, in semitones from `pitch`. */
  slides?: [tick: number, semitones: number][];
}
export interface MidiFile {
  title: string;
  tempo: { tick: number; secondsPerQuarter: number }[];
  /** Top and bottom, as in 6/8. */
  metre?: [number, number];
  tracks: { name: string; notes: MidiNote[] }[];
  /** Where the music ends, if that is after its last note. */
  end?: number;
}

/** What there was no room for. */
export interface NoRoom {
  /** So many notes are on the nearest key instead of their own pitch, because there were no more channels to bend. */
  rounded: number;
  /** So many are higher or lower than MIDI's keys go. */
  outside: number;
  /** Tracks that sound together with another on its channel, and so with its instrument. */
  sharing: string[];
}

export function midiFile({ title, tempo, metre, tracks, end }: MidiFile): NoRoom & { file: Uint8Array<ArrayBuffer> } {
  const conductor: Event[] = [
    { tick: 0, order: 0, bytes: meta(3, text(title)) },
    ...(metre ? [{ tick: 0, order: 0, bytes: meta(0x58, [metre[0], Math.log2(metre[1]), 24, 8]) }] : []),
    ...tempo.map(({ tick, secondsPerQuarter }) => ({ tick, order: 0, bytes: meta(0x51, u32(Math.min(0xffffff, Math.round(secondsPerQuarter * 1e6))).slice(1)) })),
  ];
  // Each instrument of a track has a channel to itself, or one would change the sound of the other.
  const players = tracks.flatMap(({ notes }, track) => [...new Set(notes.map((n) => n.program))].map((program) => ({ track, program, notes: notes.filter((n) => n.program === program) })));
  const events = tracks.map(({ name }): Event[] => [{ tick: 0, order: 0, bytes: meta(3, text(name)) }]);
  let spare = Math.max(0, CHANNELS.length - players.filter(({ program }) => program !== DRUMS).length), [rounded, outside] = [0, 0];
  const hands = players.flatMap(({ track, program, notes }): Hand[] => {
    const drums = program === DRUMS, all = keysOf(notes, drums ? 0 : spare);
    spare -= all.hands.length - 1;
    rounded += drums ? 0 : all.off;
    outside += all.outside;
    return all.hands.filter((mine) => mine.length).map((mine) => ({ track, program, notes: mine }));
  });
  const { channels, sharing } = seated(hands);
  for (const [ch, there] of channels) {
    const drums = ch === DRUM_CHANNEL, notes = there.flatMap(({ track, program, notes }) => notes.map((n) => ({ ...n, track, program }))).sort((a, b) => a.tick - b.tick);
    if (!drums && notes.some((n) => n.slides || n.bent))
      events[notes[0]!.track]!.push({ tick: 0, order: 0, bytes: [[101, 0], [100, 0], [6, REACH], [38, 0]].flatMap(([control, value], i) => [...(i ? [0] : []), 0xb0 | ch, control!, value!]) });
    // Of what happens at one moment, a player takes the upper track first: there the key must be up before.
    const last = new Map<number, (typeof notes)[number]>();
    if (!drums) for (const n of notes) {
      const before = last.get(n.key);
      if (before && before.track > n.track && before.end === n.tick) before.end--;
      last.set(n.key, n);
    }
    let [bend, plays] = [0, -1];
    for (const { track, program, tick, end, key, bent, velocity, slides, alone } of notes) {
      const mine = events[track]!;
      const bendTo = (tick: number, semitones: number) => {
        const wanted = Math.round(Math.max(-1, Math.min(1, semitones / REACH)) * (CENTRE - 1));
        if (wanted === bend) return;
        bend = wanted;
        mine.push({ tick, order: 1, bytes: [0xe0 | ch, (CENTRE + wanted) & 127, (CENTRE + wanted) >> 7] });
      };
      if (!drums && program !== plays) mine.push({ tick, order: 1, bytes: [0xc0 | ch, (plays = program)] });
      if (!drums) bendTo(tick, bent);
      mine.push({ tick, order: 3, bytes: [0x90 | ch, key, velocity] }, { tick: end, order: 2, bytes: [0x80 | ch, key, 0] });
      // A bend moves the whole channel, so a slide is only written where its note is alone.
      if (alone) for (const [at, semitones] of slides ?? []) bendTo(Math.min(end - 1, at), bent + semitones);
    }
  }
  const written = events.map((mine) => track(mine, end));
  return {
    file: Uint8Array.from([...text("MThd"), ...u32(6), ...u16(1), ...u16(written.length + 1), ...u16(PER_QUARTER), ...track(conductor, end), ...written.flat()]),
    rounded, outside, sharing: [...new Set(sharing.map(({ track }) => tracks[track]!.name))],
  };
}

/** The same in words, for whoever gets the file. */
export function noRoom({ rounded, outside, sharing }: NoRoom): string[] {
  const notes = (n: number) => (n === 1 ? "1 note" : `${n} notes`);
  return [
    ...(rounded ? [`the exact pitch of ${notes(rounded)}, on the nearest key instead: a MIDI file can bend no more than fifteen at once`] : []),
    ...(outside ? [`${notes(outside)} above or below MIDI's keys`] : []),
    ...(sharing.length ? [`the instrument of ${sharing.map((name) => name || "one part").join(", ")}: a MIDI file has room for fifteen at once, so another's plays it, on the keys that are free`] : []),
  ];
}

/** What a channel plays, or a part of it. */
interface Hand { track: number; program: number; notes: Key[] }

/**
 * A channel to each, as long as there are any. The sixteenth sits down where nobody plays while it
 * does, or else, `sharing`, with whom it is in the way of least: then it has the instrument that is
 * there, on the keys that are free.
 */
function seated(hands: Hand[]): { channels: Map<number, Hand[]>; sharing: Hand[] } {
  const channels = new Map<number, Hand[]>(), sharing: Hand[] = [];
  const free = [...CHANNELS];
  for (const hand of hands) {
    if (hand.program === DRUMS) { channels.set(DRUM_CHANNEL, [...(channels.get(DRUM_CHANNEL) ?? []), hand]); continue; }
    const own = free.shift();
    if (own !== undefined) { channels.set(own, [hand]); continue; }
    const others = [...channels].filter(([ch]) => ch !== DRUM_CHANNEL).map(([ch, there]) => ({ ch, there, together: together(there.flatMap((h) => h.notes), hand.notes) + (there[0]!.program === hand.program ? 0 : 0.5) }));
    const { ch, there, together: beside } = others.reduce((a, b) => (b.together < a.together ? b : a));
    if (beside < 1) { channels.set(ch, [...there, hand]); continue; }
    const taken = there.flatMap((h) => h.notes), program = there[0]!.program;
    const notes = hand.notes.filter((n) => !taken.some((t) => t.key === n.key && t.tick < n.end && n.tick < t.end));
    // Two of the same instrument lose nothing by it.
    if (program !== hand.program || notes.length < hand.notes.length || [...taken, ...notes].some((n) => n.bent || n.slides)) sharing.push(hand);
    channels.set(ch, [...there, { ...hand, program, notes: notes.map((n) => ({ ...n, bent: 0, alone: false })) }]);
    for (const t of taken) if (hand.notes.some((n) => t.tick < n.end && n.tick < t.end)) t.alone = false;
  }
  return { channels, sharing };
}
/** How many of `b` sound while one of `a` does. */
function together(a: readonly Key[], b: readonly Key[]): number {
  const sorted = a.toSorted((x, y) => x.tick - y.tick), furthest: number[] = [];
  for (const n of sorted) furthest.push(Math.max(furthest.at(-1) ?? 0, n.end));
  return b.filter((n) => { const before = countWhile(sorted, (x) => x.tick < n.end); return before > 0 && furthest[before - 1]! > n.tick; }).length;
}

/** Two that are closer than this are one key, struck by two who are not quite in tune. */
const DOUBLED = 0.1;
interface Key extends MidiNote { key: number; bent: number; alone: boolean }

/**
 * The notes as keys of a keyboard: the nearest key, and by how much it is bent. A key that is
 * struck while it is down is let go first; one struck twice at once is struck once. A bend moves
 * all that a channel plays, so notes that sound together and are bent differently, or slide, are
 * given to as many hands, each with a channel. Without a hand to `spare` they stay unbent: `off`.
 */
function keysOf(notes: readonly MidiNote[], spare: number): { hands: Key[][]; off: number; outside: number } {
  const keys = notes.map((n): Key => ({ ...n, end: Math.max(n.end, n.tick + 1), key: Math.round(n.pitch), bent: n.pitch - Math.round(n.pitch), alone: true }))
    .filter(({ key }) => key >= 0 && key <= 127).sort((a, b) => a.tick - b.tick || b.velocity - a.velocity);
  const hands: Key[][] = [[]], down = new Map<Key[], Key[]>();
  let off = 0;
  for (const n of keys) {
    const sounding = (hand: Key[]) => (down.get(hand) ?? []).filter((d) => d.end > n.tick);
    const twin = hands.flatMap(sounding).find((d) => d.tick === n.tick && d.key === n.key && Math.abs(d.bent - n.bent) < DOUBLED);
    if (twin) { twin.end = Math.max(twin.end, n.end); continue; }
    const goes = (hand: Key[]) => sounding(hand).every((d) => Math.abs(d.bent - n.bent) < 0.01 && !d.slides && !n.slides);
    let hand = hands.find(goes);
    if (!hand && spare > 0) { spare--; hands.push((hand = [])); }
    if (!hand) {
      hand = hands[0]!;
      const others = sounding(hand);
      // A slide is left out; a pitch is only off if it was not on its key.
      if (others.some((d) => Math.abs(d.bent - n.bent) >= 0.01)) for (const d of [...others, n]) if (d.bent) { off++; d.bent = 0; }
      for (const d of [...others, n]) d.alone = false;
    }
    const others = sounding(hand), same = others.find((d) => d.key === n.key);
    if (same) same.end = n.tick;
    down.set(hand, [...others, n]);
    hand.push(n);
  }
  return { hands: hands.map((hand) => hand.filter((n) => n.end > n.tick)), off, outside: notes.length - keys.length };
}

/** `left`: what the music has and the file does not. */
export function toMidi(performance: Performance, title = ""): { file: Uint8Array<ArrayBuffer>; left: string[] } {
  const { tempo, begins, voices } = performance;
  const wholeAt = (seconds: number) => {
    const t = tempo.findLast((c) => c.seconds <= seconds) ?? tempo[0]!;
    return t.whole + (seconds - t.seconds) / t.secondsPerWhole;
  };
  const first = wholeAt(begins);
  const tick = (seconds: number) => Math.round((wholeAt(seconds) - first) * 4 * PER_QUARTER);
  const notes = voices.map((): MidiNote[] => []);
  for (const { voice, at, hold, program, pitch, gain, slideTo } of soundsOf(performance))
    notes[voice]!.push({
      tick: tick(at), end: tick(at + hold), program, pitch, velocity: Math.min(127, Math.max(1, Math.round(gain * 96))),
      ...(slideTo === undefined ? {} : { slides: Array.from({ length: SLIDE_STEPS }, (_, k): [number, number] => [tick(at + hold * (0.4 + (0.6 * (k + 1)) / SLIDE_STEPS)), ((slideTo - pitch) * (k + 1)) / SLIDE_STEPS]) }),
    });
  const made = midiFile({
    title,
    tempo: tempo.map((t, i) => ({ tick: i ? tick(t.seconds) : 0, secondsPerQuarter: t.secondsPerWhole / 4 })),
    tracks: voices.map(({ name }, v) => ({ name, notes: notes[v]! })),
    end: tick(performance.seconds),
  });
  return { file: made.file, left: noRoom(made) };
}
