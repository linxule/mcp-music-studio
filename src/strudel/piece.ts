/**
 * @file A piece as it can be read: the notes of a stretch of cycles, each with its place in the
 * code. Nothing here needs a browser, or knows which Strudel made the pattern.
 */
import { noteNameToMidi } from "../shared/hap-number.js";
import type { Ask, Hap, Note, Notes, Part, Pattern, Piece, Range, Tempo } from "./notes.js";

/** Strudel's own, when nobody says anything. */
export const DEFAULT_CPS = 0.5;

/** `_drums` and `drums_` are silent. */
export const isMuted = (id: string): boolean => /^_|_$/.test(id);

const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

function pitchOf({ freq, note }: Record<string, unknown>): number | null {
  if (typeof freq === "number" && freq > 0) return 12 * Math.log2(freq / 440) + 69;
  return typeof note === "string" ? noteNameToMidi(note) : number(note);
}

const placesOf = ({ locations }: Hap["context"]): Range[] =>
  Array.isArray(locations) ? locations.map(({ start, end }: { start: number; end: number }) => ({ from: start, to: end })) : [];

/** Null for what makes no sound: a signal, a bare number. */
export function noteOf(hap: Hap, part: string | null, muted: boolean): Note | null {
  const { value, whole, context } = hap;
  if (!whole || !value || typeof value !== "object") return null;
  const controls = value as Record<string, unknown>;
  const name = typeof controls.s === "string" ? controls.s : "triangle";
  const loud = [controls.gain, controls.velocity, controls.postgain].reduce((all: number, v) => all * (number(v) ?? 1), 1);
  return {
    from: Number(whole.begin),
    to: Number(hap.endClipped),
    pitch: pitchOf(controls),
    sound: typeof controls.bank === "string" && controls.bank ? `${controls.bank}_${name}` : name,
    variant: number(controls.n) ?? 0,
    gain: Math.max(0, loud),
    part,
    muted,
    places: placesOf(context),
    controls,
    context,
  };
}

/** It goes to a MIDI instrument, or whatever else the code hands it to, and makes no sound here. */
export const elsewhere = ({ context }: Pick<Hap, "context">): boolean => !!context.onSchedule && !!context.dominantSchedule;

/** Where the note says which part it came through. */
export const PART = "studioPart";
/** So that a note can be told from the parts beside it: what `.p()` is given, on every note that comes through. */
export const through = (pattern: Pattern, id: string): Pattern => pattern.withContext((context) => ({ ...context, [PART]: id }));

const byTime = (a: Note, b: Note) => a.from - b.from || (a.pitch ?? 0) - (b.pitch ?? 0);

/** What the player's transport says of itself when it asks. Whoever reads asks the same way, and hears what will be played. */
export const PLAYS = "cyclist";

/** Asks a pattern for what begins between two cycles, a little at a time: one of thousands of notes shows itself before all of them are there. */
function begun(pattern: Pattern, from: number, to: number, tempi: readonly Tempo[], read: (hap: Hap) => Note | null, stop: (count: number) => boolean): Notes {
  const notes: Note[] = [];
  let at = from, step = 1 / 16;
  while (at < to) {
    // Up to the next whole cycle at most, where most patterns have a seam of their own.
    const now = tempi.findLast((it) => it.at <= at) ?? tempi[0]!, change = tempi.find((it) => it.at > at)?.at ?? to;
    const next = Math.min(to, Math.floor(at) + 1, at + step, change);
    let haps: Hap[];
    try {
      haps = pattern.queryArc(at, next, { _cps: now.cps, cyclist: PLAYS, propagateExceptions: true });
    } catch (error) {
      return { notes, until: at, problem: error instanceof Error ? error.message : String(error) };
    }
    for (const hap of haps) {
      const note = hap.hasOnset() ? read(hap) : null;
      if (note) notes.push(note);
    }
    at = next;
    if (at < to && stop(notes.length)) return { notes, until: at, problem: null };
    step = haps.length < 250 ? step * 4 : 1 / 16;
  }
  return { notes, until: to, problem: null };
}

/** Where the pattern itself says how fast it goes. */
export const changesIn = (pattern: Pattern, from: number, to: number): Tempo[] => pattern.queryArc(from, to).flatMap((hap): Tempo[] => {
  const value = hap.value && typeof hap.value === "object" ? number((hap.value as Record<string, unknown>).cps) : null;
  return value !== null && value > 0 && hap.hasOnset() ? [{ at: Number(hap.whole!.begin), cps: value }] : [];
});
/** What that makes of a piece, from here on. */
export function tempiFrom({ cps }: Pick<Piece, "cps">, changes: readonly Tempo[], from: number, fallback = DEFAULT_CPS): Tempo[] {
  const found: Tempo[] = [{ at: from, cps: cps ?? fallback }];
  for (const change of [...changes].sort((a, b) => a.at - b.at)) {
    const last = found.at(-1)!;
    if (change.at <= last.at) last.cps = change.cps;
    else if (change.cps !== last.cps) found.push({ ...change });
  }
  return found;
}

export function pieceOf({ code, cps, parts, pattern }: { code: string; cps: number | null; parts: readonly Part[]; pattern: Pattern }): Piece {
  return {
    code,
    cps,
    parts,
    pattern,
    notes(from, to, { muted = false, most = Infinity, ms = Infinity, cps: playing = DEFAULT_CPS }: Ask = {}) {
      const tempi = typeof playing === "number" ? [{ at: from, cps: cps ?? playing }] : playing;
      const stopAt = performance.now() + ms, stop = (count: number) => count > most || performance.now() > stopAt;
      const read = begun(pattern, from, to, tempi, (hap) => noteOf(hap, (hap.context[PART] as string | undefined) ?? null, false), stop);
      if (muted) {
        for (const part of parts) {
          if (!part.muted) continue;
          const more = begun(part.pattern, from, read.until, tempi, (hap) => noteOf(hap, part.id, true), (count) => stop(read.notes.length + count));
          read.notes.push(...more.notes);
          read.until = Math.min(read.until, more.until);
          read.problem ??= more.problem;
        }
        read.notes = read.notes.filter((note) => note.from < read.until);
      }
      read.notes.sort(byTime);
      return read;
    },
    // A tempo in the pattern holds until the next one, so what came before `from` counts.
    tempo: (from, to, fallback) => tempiFrom({ cps }, changesIn(pattern, 0, to), from, fallback),
  };
}

/** The same piece at another tempo than its code sets, as when somebody has pressed "faster" since it ran. */
export const atTempo = (piece: Piece, cps: number): Piece => (piece.cps === null || piece.cps === cps ? piece : pieceOf({ ...piece, cps }));
