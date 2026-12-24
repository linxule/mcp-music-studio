/**
 * @file A pattern as sheet music: its notes, bar by bar, as ABC.
 *
 * What a score can say is written as a musician would write it. What it cannot (a filter, a
 * recording of the sea, a beat that is late on purpose) is named in `left`.
 */
import { countWhile } from "../score/search.js";
import { DRUMS } from "../sound/gm.js";
import { barLength, canBeWritten, settle, WHOLE, writeBar, type Metre, type Slot } from "./bar.js";
import { beatsPerMinute, quartersOf, type Count } from "./count.js";
import type { Tempo } from "./engine.js";
import { keyOf, keySaid, nameOf, Speller, type Key } from "./key.js";
import { leftOut, many, played, type PlayedNote, type PlayedVoice, type Track } from "./tracks.js";

export interface Passage {
  tracks: readonly Track[];
  /** In cycles. */
  from: number;
  to: number;
  tempo: readonly Tempo[];
  count: Count;
  title?: string;
  /** After the last bar comes the first again. */
  repeats?: boolean;
}
export interface Sheet {
  abc: string;
  /** What the pattern has and the page does not, each in a few words. */
  left: string[];
}

// ------------------------------------------------------------------ lines

interface Chord { at: number; end: number; notes: PlayedNote[] }

/** The lines that a staff is written in: in each, one chord ends before the next begins. */
const MOST_LINES = 3;
function linesOf(notes: { at: number; end: number; note: PlayedNote }[]): { lines: Chord[][]; cut: number } {
  const chords = new Map<string, Chord>();
  for (const { at, end, note } of notes) {
    const key = `${at} ${end}`, chord = chords.get(key) ?? { at, end, notes: [] };
    if (!chord.notes.some((n) => n.pitch === note.pitch)) chord.notes.push(note);
    chords.set(key, chord);
  }
  const lines: Chord[][] = [];
  let cut = 0;
  const top = ({ notes }: Chord) => Math.max(...notes.map((n) => n.pitch));
  for (const chord of [...chords.values()].sort((a, b) => a.at - b.at || top(b) - top(a) || b.end - a.end)) {
    const free = lines.find((line) => line.at(-1)!.end <= chord.at);
    if (free) free.push(chord);
    else if (lines.length < MOST_LINES) lines.push([chord]);
    else {
      // More at once than can be read: the note that began first makes room.
      const line = lines.reduce((a, b) => (b.at(-1)!.at < a.at(-1)!.at ? b : a)), last = line.at(-1)!;
      cut++;
      if (last.at < chord.at) (last.end = chord.at), line.push(chord);
      else last.notes.push(...chord.notes.filter((n) => !last.notes.some((m) => m.pitch === n.pitch)));
    }
  }
  return { lines, cut };
}

// ----------------------------------------------------------------- staves

/** Those who play from one staff, whatever they play. */
const ONE_STAFF = [[24, 43], [56, 79], [104, 111]] as const;
/** What stays readable on a staff: two ledger lines. */
const [TREBLE_FROM, BASS_TO] = [57, 64];
const MIDDLE = 60;

interface Staff { name: string; program: number; clef: string; notes: PlayedNote[]; player?: number; plucked?: boolean; brace?: number }

function stavesOf(name: string, program: number, notes: PlayedNote[]): Staff[] {
  if (program === DRUMS) return [{ name, program, clef: "perc", notes }];
  const pitches = notes.map((n) => n.pitch).sort((a, b) => a - b), [low, high, half] = [pitches[0]!, pitches.at(-1)!, pitches[pitches.length >> 1]!];
  const one = ONE_STAFF.some(([from, to]) => program >= from && program <= to);
  if (!one && low < TREBLE_FROM - 7 && high > BASS_TO + 3) {
    const hands = [notes.filter((n) => n.pitch >= MIDDLE), notes.filter((n) => n.pitch < MIDDLE)];
    return [{ name, program, clef: clefOf(hands[0]!, true), notes: hands[0]! }, { name: "", program, clef: clefOf(hands[1]!, false), notes: hands[1]! }];
  }
  if (program >= 24 && program <= 31 && low >= 38) return [{ name, program, clef: "treble-8", notes }];
  if (program === 41 && half <= 76) return [{ name, program, clef: "alto", notes }];
  return [{ name, program, clef: clefOf(notes, low >= TREBLE_FROM - 2 || (high > BASS_TO && half >= MIDDLE)), notes }];
}
/** With an 8 above or below, where most of it would be in the air. */
function clefOf(notes: PlayedNote[], treble: boolean): string {
  const pitches = notes.map((n) => n.pitch).sort((a, b) => a - b), half = pitches[pitches.length >> 1] ?? MIDDLE;
  return treble ? (half > 88 ? "treble+8" : "treble") : half < 40 ? "bass-8" : "bass";
}

// ------------------------------------------------------------------ drums

/** Where a drummer's part has them: the drum's General MIDI key, its place on the staff, and its head. */
const DRUM_PLACES: readonly (readonly [key: number, place: string, head?: string])[] = [
  [36, "F"], [35, "E"], [38, "c"], [40, "c"], [37, "B", "pshhd"], [39, "d", "pshhd"], [42, "g", "pshhd"], [44, "D", "pshhd"], [46, "b", "circle-x"], [49, "a", "pshhd"], [57, "a", "pshhd"],
  [51, "f", "pshhd"], [53, "f", "pshhd"], [41, "A"], [43, "A"], [45, "A"], [47, "d"], [48, "d"], [50, "e"], [56, "e", "pshhd"], [54, "c'", "pshhd"], [70, "c'", "pshhd"], [81, "d'", "pshhd"], [76, "G", "pshhd"], [67, "G", "pshhd"],
];
const PLACES = ["F", "c", "g", "A", "e", "d", "f", "a", "B", "G", "b", "E", "D", "c'", "d'", "e'", "C", "B,"];

/** Each drum of the piece on a place of its own. */
function drumPlaces(keys: ReadonlySet<number>): Map<number, { place: string; head?: string }> {
  const taken = new Set<string>(), places = new Map<number, { place: string; head?: string }>();
  for (const key of [...keys].sort((a, b) => rank(a) - rank(b))) {
    const [, wanted, head] = DRUM_PLACES[rank(key)] ?? [key, "G", "pshhd"];
    const place = taken.has(wanted) ? PLACES.find((p) => !taken.has(p)) : wanted;
    if (!place) continue;
    taken.add(place);
    places.set(key, { place, ...(head ? { head } : {}) });
  }
  return places;
  function rank(key: number) { const i = DRUM_PLACES.findIndex(([k]) => k === key); return i < 0 ? DRUM_PLACES.length : i; }
}

// ---------------------------------------------------------------- loudness

/** Decibels from an ordinary note, as the sheet player has them. */
const DYNAMICS = [["ppp", -15], ["pp", -11], ["p", -7], ["mp", -3], ["mf", 0], ["f", 3], ["ff", 6], ["fff", 8]] as const;
/** A bar must be this much louder or softer than the sign that holds, or there is a sign over every bar. */
const NEW_SIGN = 2.5;
const ACCENT = 2.5;
const dynamicOf = (decibels: number) => DYNAMICS.reduce((a, b) => (Math.abs(b[1] - decibels) < Math.abs(a[1] - decibels) ? b : a));
const median = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1]!;

/** Signs over the notes: how loud from here on, and which stand out. */
function signsOf(chords: readonly Chord[], bar: number, strong: number, kit: boolean): Map<Chord, string> {
  const signs = new Map<Chord, string>(), loud = (c: Chord) => Math.max(...c.notes.map((n) => n.decibels));
  if (kit) {
    // Hats are softer than a snare without a sign to say so: one for the whole part, by its louder half.
    const [name] = dynamicOf(chords.map(loud).sort((a, b) => a - b)[Math.floor(chords.length * 0.75)]!);
    return new Map(name === "mf" ? [] : [[chords[0]!, `!${name}!`]]);
  }
  let [holds, sign] = [null as number | null, ""];
  for (let i = 0; i < chords.length; ) {
    const from = i, index = Math.floor(chords[i]!.at / bar);
    while (i < chords.length && Math.floor(chords[i]!.at / bar) === index) i++;
    const here = chords.slice(from, i), usual = median(here.map(loud));
    if (holds === null || Math.abs(usual - holds) >= NEW_SIGN) {
      const [name, decibels] = dynamicOf(usual);
      // Nothing written is mf.
      if (name !== (sign || "mf")) signs.set(here[0]!, `!${name}!`);
      [holds, sign] = [decibels, name];
    }
    // That the strong beats are stronger is what a metre means.
    const out = here.filter((c) => loud(c) >= usual + ACCENT && c.at % strong !== 0);
    if (out.length * 2 < here.length) for (const c of out) signs.set(c, `${signs.get(c) ?? ""}!>!`);
  }
  return signs;
}

// -------------------------------------------------------------- the page

const BARS_TO_A_LINE = 4;
/** `Z|Z|Z` is `Z3`. */
const together = (bars: string[]) => bars.reduce<string[]>((all, bar) => {
  const [, rest, count] = (bar === "Z" && /^((?:\[Q[^\]]*\])?Z)(\d*)$/.exec(all.at(-1) ?? "")) || [];
  return rest ? [...all.slice(0, -1), `${rest}${Number(count || 1) + 1}`] : [...all, bar];
}, []);
const UNIT = WHOLE / 8;
const plain = (text: string) => text.replace(/["\\%\r\n]+/g, " ").trim();

/** More changes of tempo in one bar than this are a rubato, and are written once to a beat. */
const MOST_CHANGES = 4;
/** The slots of a bar with a change of tempo at this moment: what sounds then is written as two notes, tied. A drum is not held. */
const changing = (slots: readonly Slot[], at: number, before: string, kit: boolean): Slot[] => slots.flatMap((s): Slot[] => {
  if (s.from === at) return [{ ...s, before }];
  if (at <= s.from || at >= s.to) return [s];
  return [{ ...s, to: at, on: !kit }, kit ? { from: at, to: s.to, before } : { ...s, from: at, into: true, before }];
});

export function toAbc({ tracks, from, to, tempo, count, title = "", repeats = false }: Passage): Sheet {
  const metre: Metre = { top: count.top, bottom: count.bottom }, bar = barLength(metre), beat = count.bottom === 8 && count.top % 3 === 0 ? (WHOLE * 3) / 8 : WHOLE / 4;
  const strong = bar % (2 * beat) === 0 ? 2 * beat : bar;
  const cycle = (quartersOf(count) * WHOLE) / 4, bars = Math.max(1, Math.ceil(((to - from) * cycle) / bar - 1e-9)), end = bars * bar;
  const all = played(tracks, from, to), parts = all.voices;
  // Turned down as a whole it is the same music: the loudest part is not less than an ordinary one.
  const louder = Math.max(0, -Math.max(...parts.map((v) => median(v.notes.map((n) => n.decibels)))));
  const voices = players(parts.map((v) => ({ ...v, notes: v.notes.map((n) => ({ ...n, decibels: n.decibels + louder })) })));
  const key = keyFor(voices.filter((v) => v.program !== DRUMS).flatMap((v) => v.notes));
  const staves = voices.flatMap(({ name, program, plucked, notes }, i) => {
    const own = stavesOf(name, program, notes);
    return own.map((staff): Staff => ({ ...staff, player: i, plucked, ...(own.length > 1 ? { brace: i } : {}) }));
  });
  const drums = drumPlaces(new Set(voices.flatMap((v) => (v.program === DRUMS ? v.notes.map((n) => n.pitch) : []))));

  /** Chord names still to be put over a note, by player; the left hand has those that begin without the right. */
  const names = new Map(voices.map((v, i) => [i, chordNames(v.notes)]));

  let [moved, lost, bent, cut, longer, paced, unpaced] = [0, 0, 0, 0, 0, 0, 0];
  const pace = (cps: number) => `[Q:1/4=${Math.round(10 * beatsPerMinute(count, { cps })) / 10}]`;
  const changes = Map.groupBy(tempo.filter(({ cps }, i) => i > 0 && pace(cps) !== pace(tempo[i - 1]!.cps)).map(({ at, cps }) => ({ at: Math.round((at - from) * cycle), cps })).filter(({ at }) => at < end), ({ at }) => Math.floor(at / bar));
  /** Where they can be written in a bar, given where something `begins` in it. */
  const changesIn = (index: number, begins: readonly number[]): Map<number, string> => {
    const all = (changes.get(index) ?? []).map(({ at, cps }) => ({ at: at - index * bar, cps }));
    const kept = all.length > MOST_CHANGES ? all.filter(({ at }, i) => i === 0 || Math.floor(at / beat) !== Math.floor(all[i - 1]!.at / beat)) : all;
    unpaced += all.length - kept.length;
    const bounds = begins.filter((x) => x > 0), written = new Map<number, string>();
    for (const { at, cps } of kept) {
      const fits = (x: number) => x === 0 || bounds.includes(x) || canBeWritten([...bounds, x], metre);
      let there = at;
      if (!fits(at)) {
        paced++;
        const others = [...bounds, ...Array.from({ length: bar / (WHOLE / 16) }, (_, i) => (i * WHOLE) / 16)].filter(fits);
        there = others.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a), 0);
      }
      written.set(there, pace(cps));
      if (there > 0 && !bounds.includes(there)) bounds.push(there);
    }
    return written;
  };
  const music = staves.map((staff, s) => {
    const kit = staff.program === DRUMS;
    // An 8 at the clef means that it sounds an octave from where it is written.
    const octave = staff.clef.endsWith("-8") ? 1 : staff.clef.endsWith("+8") ? -1 : 0;
    const name = (n: PlayedNote) => { const it = nameOf(n.pitch, key, n.written); return { ...it, octave: it.octave + octave }; };
    const notes = staff.notes.flatMap((note) => {
      const at = Math.round((note.from - from) * cycle), until = Math.round((note.to - from) * cycle);
      if (at >= end) return [];
      const pitch = kit ? note.pitch : Math.round(2 * note.pitch) / 2;
      if (Math.abs(pitch - note.pitch) > 0.1) bent++;
      return [{ at, end: Math.min(end, until > at ? until : at + WHOLE / 64), note: { ...note, pitch } }];
    });
    if (kit) {
      // A drum has no length: it is written up to the next one, and no further than its beat.
      const hits = [...new Set(notes.map((n) => n.at))].sort((a, b) => a - b);
      for (const n of notes) n.end = Math.min(hits[countWhile(hits, (h) => h <= n.at)] ?? end, (Math.floor(n.at / beat) + 1) * beat);
    }
    const { lines: exact, cut: short } = linesOf(notes);
    cut += short;
    const lines = exact.map((line) => {
      // First all of them, and then the bars: a note may end just after a bar line, and be written up to it.
      const inBars = Map.groupBy(line.flatMap((c) => [c.at, c.end]), (x) => Math.floor(x / bar));
      const settled = new Map([...inBars].map(([i, moments]) => [i, settle(moments.map((x) => x - i * bar), metre)]));
      const near = (x: number) => { const i = Math.floor(x / bar); return i * bar + settled.get(i)!(x - i * bar); };
      return line.flatMap((c): Chord[] => {
        const [at, until] = [near(c.at), near(c.end)];
        if (at !== c.at) moved += c.notes.length;
        else if (until !== c.end) longer += c.notes.length;
        if (at < until) return [{ ...c, at, end: until }];
        lost += c.notes.length;
        return [];
      });
    }).filter((line) => line.length);
    const signs = new Map(lines.flatMap((line) => [...signsOf(line, bar, strong, kit)]));
    const open = names.get(staff.player!)!;
    for (const line of lines) for (const chord of line) {
      const named = chord.notes.find((n) => open.get(n.from) === n.chord && n.chord);
      if (!named) continue;
      signs.set(chord, `"${plain(named.chord!)}"${signs.get(chord) ?? ""}`);
      open.delete(named.from);
    }
    if (staff.plucked) for (const [first] of lines) signs.set(first!, `"^pizz."${signs.get(first!) ?? ""}`);

    const heads = (chord: Chord, held: boolean, speller: Speller): string => {
      const texts = chord.notes.toSorted((a, b) => a.pitch - b.pitch).map((n) => (kit ? drums.get(n.pitch)!.place : speller.write(name(n), held)));
      const over = held ? "" : `${signs.get(chord) ?? ""}${!kit && chord.notes.every((n) => n.short) ? "." : ""}`;
      return over + (texts.length === 1 ? texts[0]! : `[${texts.join("")}]`);
    };
    return Array.from({ length: bars }, (_, index): string => {
      const [begins, ends] = [index * bar, (index + 1) * bar], first = new Speller(key);
      const over = (c: Chord) => c.at < ends && c.end > begins && (c.at < begins || c.end > ends);
      const tied = lines.findLastIndex((line) => line.some(over));
      // A tempo is everybody's, and is written in the uppermost line.
      let turns = s === 0;
      const write = (slots: Slot[], silence: string): string => {
        const all = turns ? changesIn(index, slots.map((it) => it.from)) : [];
        turns = false;
        return writeBar([...all].reduce((some, [at, text]) => changing(some, at, text, kit), slots), metre, UNIT, silence);
      };
      const texts = lines.flatMap((line, l) => {
        const here = line.filter((c) => c.at < ends && c.end > begins), speller = l ? first.beside() : first;
        // What is held over a bar line is found again on the line where it was.
        if (!here.length) return l < tied ? [write([{ from: 0, to: bar }], "x")] : [];
        const slots: Slot[] = [];
        let at = 0;
        const rest = (until: number) => { if (until > at) slots.push({ from: at, to: until }); };
        for (const chord of here) {
          const [from, to] = [Math.max(chord.at, begins) - begins, Math.min(chord.end, ends) - begins];
          rest(from);
          slots.push({ from, to, into: chord.at < begins, on: chord.end > ends, write: (held) => heads(chord, held, speller) });
          at = to;
        }
        rest(bar);
        return [write(slots, l ? "x" : "z")];
      });
      if (!texts.length && s === 0 && changes.has(index)) {
        const rest = write([{ from: 0, to: bar }], "z");
        // Only at the beginning: the bar is one rest all the same.
        return /^\[Q[^\]]*\]z\S*$/.test(rest) ? rest.replace(/z\S*$/, "Z") : rest;
      }
      return texts.length ? texts.join(" & ") : "Z";
    });
  });

  const left = [
    ...leftOut(all),
    ...(moved ? [`${many(moved, "note")} between the beats, written on the nearest that can be`] : []),
    ...(longer ? [`the exact length of ${many(longer, "note")}`] : []),
    ...(lost ? [`${many(lost, "note")} too quick to be written`] : []),
    ...(cut ? [`${many(cut, "note")} held on under too many others`] : []),
    ...(paced ? [`the exact place of ${many(paced, "change")} of tempo`] : []),
    ...(unpaced ? [`${many(unpaced, "change")} of tempo between the beats`] : []),
    ...(bent ? [`the exact pitch of ${many(bent, "note")}, written to the nearest quarter-tone`] : []),
  ];
  return { abc: page(), left };

  function page(): string {
    const id = (i: number) => i + 1;
    // One after the other, but the two hands of a player together.
    const order = staves.map(({ brace }, i) => (brace === undefined ? id(i) : staves[i - 1]?.brace === brace ? "" : `{${id(i)} ${id(i + 1)}}`)).filter(Boolean).join(" ");
    const voicesAbove = staves.flatMap(({ name, clef, program }, i) => [
      `V:${id(i)} clef=${clef}${plain(name) ? ` name="${plain(name)}"` : ""}`,
      ...(program === DRUMS ? ["%%MIDI channel 10", "%%voicemap drums"] : [`%%MIDI program ${program}`]),
    ]);
    const lines = Array.from({ length: Math.ceil(bars / BARS_TO_A_LINE) }, (_, l) => staves.map((_, i) => {
      const [begins, ends] = [l * BARS_TO_A_LINE, Math.min(bars, (l + 1) * BARS_TO_A_LINE)];
      return `[V:${id(i)}] ${repeats && begins === 0 ? "|:" : ""}${together(music[i]!.slice(begins, ends)).join("|")}${ends < bars ? "|" : repeats ? ":|" : "|]"}`;
    }).join("\n"));
    return [
      "X:1", ...(plain(title) ? [`T:${plain(title)}`] : []), `M:${count.top}/${count.bottom}`, "L:1/8", pace(tempo[0]!.cps).slice(1, -1),
      ...(bars > BARS_TO_A_LINE && staves.length > 1 ? ["%%staffnonote 0"] : []),
      ...[...drums].flatMap(([key, { place, head }]) => [`%%MIDI drummap ${place} ${key}`, ...(head ? [`%%map drums ${place} heads=${head}`] : [])]),
      ...(staves.length > 1 ? [`%%score ${order}`] : []), `K:${key.name}`, ...voicesAbove, ...lines, "",
    ].join("\n");
  }
}

/** Where a chord begins that is another than the one before, and what it is called. */
function chordNames(notes: readonly PlayedNote[]): Map<number, string> {
  const names = new Map<number, string>();
  let last: string | undefined;
  for (const { from, chord } of notes.toSorted((a, b) => a.from - b.from)) if (chord && chord !== last) names.set(from, (last = chord));
  return names;
}

/** General MIDI's synthesizers. */
const isSynth = (program: number) => program === 38 || program === 39 || (program >= 80 && program <= 103);
/** Two parts for one instrument, one of which rests while the other plays, are one player's; and all the drums are the drummer's. Two synthesizers are two. */
const RANKS = [[80, 87], [72, 79], [64, 71], [56, 63], [47, 47], [8, 15], [112, 127], [52, 54], [24, 31], [0, 7], [16, 23], [46, 46], [88, 111], [40, 40], [41, 41], [42, 42], [44, 45], [48, 51], [55, 55], [43, 43], [32, 39]] as const;
/** From the top of a score to its foot: tunes and winds, what is struck and plucked, strings, the bass, the drums. */
const rankOf = ({ program }: PlayedVoice) => (RANKS.findIndex(([from, to]) => program >= from && program <= to) + RANKS.length + 1) % (RANKS.length + 1);
function players(parts: readonly PlayedVoice[]): PlayedVoice[] {
  const all: PlayedVoice[] = [];
  for (const part of parts) {
    const kit = part.program === DRUMS, same = all.find((v) => v.program === part.program && v.plucked === part.plucked && (kit || (!isSynth(v.program) && !overlap(v.notes, part.notes))));
    if (same) Object.assign(same, { notes: [...same.notes, ...part.notes].sort((a, b) => a.from - b.from) }, kit && { name: "drums" });
    else all.push({ ...part });
  }
  return all.sort((a, b) => rankOf(a) - rankOf(b));
}
/** Whether one plays in a cycle that the other plays in. */
function overlap(a: readonly PlayedNote[], b: readonly PlayedNote[]): boolean {
  const cycles = (n: PlayedNote) => Array.from({ length: Math.max(1, Math.ceil(n.to - 1e-9) - Math.floor(n.from)) }, (_, i) => Math.floor(n.from) + i);
  const busy = new Set(a.flatMap(cycles));
  return b.some((n) => cycles(n).some((cycle) => busy.has(cycle)));
}

/** The one the author names, if most of the notes are from its scale, or else the one that fits. */
function keyFor(notes: readonly PlayedNote[]): Key {
  const said = new Map<string, number>(), long = (n: PlayedNote) => n.to - n.from, all = notes.reduce((sum, n) => sum + long(n), 0);
  for (const n of notes) if (n.scale) said.set(n.scale, (said.get(n.scale) ?? 0) + long(n));
  const [most] = [...said].sort((a, b) => b[1] - a[1]), named = most && most[1] > all / 2 ? keySaid(most[0]) : null;
  if (named) return named;
  // The lowest note with which a cycle begins.
  const ground = new Map<number, number>();
  for (const n of notes) if (Math.abs(n.from - Math.round(n.from)) < 1e-6) ground.set(Math.round(n.from), Math.min(ground.get(Math.round(n.from)) ?? Infinity, n.pitch));
  return keyOf(notes.map((n) => ({ pitch: n.pitch, weight: long(n), ground: ground.get(n.from) === n.pitch })));
}
