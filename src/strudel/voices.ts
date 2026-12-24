/**
 * @file What sounds, so that it can end before its time: all of it when the music stops, and when a piece takes over
 * what the old one would go on holding and the new one does not.
 */
import type { Note } from "./notes.js";
import type { Said } from "./past.js";

/** An orbit, where notes come together. */
export interface Place { summingNode: AudioNode }
interface Voice {
  out: GainNode;
  /** None: somebody plays it by hand, and ends it. */
  note: Note | undefined;
  /** Where it is heard. */
  place: Place | undefined;
  /** And how it gets there, if that is not where it began, and since when. */
  way: GainNode | null;
  since: number;
  /** Where its room and its echo are, if it has any: where it began. */
  sends: Place | undefined;
  from: number;
  /** Where the note itself ends. It may ring on: with its release, or a recording to its end. */
  to: number;
  /** Whether anything of it is still to be heard. */
  rings(): boolean;
  stop?(at: number): void;
}
type Made = Pick<Voice, "out" | "from" | "to" | "rings" | "stop">;
/** Where a piece took over, for how long after that a note of the one before may last, which it holds as well, and where those are now. */
interface Bar { at: number; most: number; holds(note: Note): Note | undefined; begun(note: Note): Note; placeOf(note: Note, before: Place): Place }

/** Short enough for a stop, long enough not to click. */
export const FADE_SECONDS = 0.03;
/** For what is let go while other music plays. */
const LET_GO_SECONDS = 0.4;
/** Where a piece is changed, what ends within so many cycles ends as it is written: a chord that is cut leaves a hole until the next one begins. */
const AS_WRITTEN_CYCLES = 4;
/** No note is given this long before it sounds. */
const LATEST_SECONDS = 60;

const round = (x: number) => Math.round(x * 1e6);
/** The same note in another version of the piece, however loud and through whatever effects. */
const keyOf = ({ from, to, sound, variant, pitch }: Note): string => [round(from), round(to), sound, variant, pitch].join();
/** The very same. Its filter does not count, for that is its orbit's. */
const isSame = ({ controls: { djf: _, ...a } }: Note, { controls: { djf: __, ...b } }: Note): boolean => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([name, value]) => value === (b as typeof a)[name]);

export class Voices {
  private all = new Set<Voice>();
  private bars: Bar[] = [];
  private notes = new WeakMap<object, { note: Note; place: Place | undefined }>();

  constructor(private readonly context: BaseAudioContext) { kept.set(context, this); }

  /** `value` is what superdough is given for this note. */
  expect(value: object, note: Note, place: Place | undefined): void { this.notes.set(value, { note, place }); }

  add(value: object, made: Made): void {
    const { note, place } = this.notes.get(value) ?? {}, sends = Number(note?.controls.room) > 0 || Number(note?.controls.delay) > 0 ? place : undefined;
    const it: Voice = { ...made, note, place, way: null, since: 0, sends };
    for (const other of this.all) if (!other.rings()) this.all.delete(other);
    this.all.add(it);
    // Its sound may have taken until now to come.
    for (const bar of this.bars) this.pass(it, bar);
  }

  /** From `at` on, on the clock of the sound, a piece plays that has said this by then. After `another` nothing goes on that this one does not hold as well. */
  change({ held, begun }: Pick<Said, "held" | "begun">, at: number, cps: number, another: boolean, placeOf: Bar["placeOf"]): void {
    const same = new Map(held.map((note) => [keyOf(note), note])), bar = { at, most: another ? -Infinity : AS_WRITTEN_CYCLES / cps, holds: (note: Note) => same.get(keyOf(note)), begun, placeOf };
    this.bars = [...this.bars.filter((other) => other.at > this.context.currentTime - LATEST_SECONDS), bar];
    for (const voice of this.all) this.pass(voice, bar);
  }
  private pass(voice: Voice, { at, most, holds, begun, placeOf }: Bar): void {
    const { note, place, out: { gain } } = voice, now = note && holds(note);
    if (!note || voice.from >= at || !voice.rings()) return;
    if (now) {
      // The new piece has it, and so it is heard as that has it. With other effects it goes on as it was: nobody knows how loud it would be there.
      const to = place && isSame(note, begun(now)) ? placeOf(note, place) : place;
      if (place && to && to !== place) this.move(voice, note, place, to, at);
      return;
    }
    if (voice.to <= at + most) return;
    const from = Math.max(at, this.context.currentTime);
    gain.setValueAtTime(gain.value, from);
    gain.linearRampToValueAtTime(0, from + LET_GO_SECONDS);
    this.end(voice, from + LET_GO_SECONDS);
  }
  private move(voice: Voice, { controls: { dry = 1 } }: Note, place: Place, to: Place, at: number): void {
    const { context } = this, from = Math.max(at, context.currentTime), full = Number(dry);
    const turned = (gain: AudioParam, before: number, after: number) => void gain.setValueAtTime(before, from).linearRampToValueAtTime(after, from + FADE_SECONDS);
    const way = new GainNode(context, { gain: 0 });
    voice.out.connect(way).connect(to.summingNode);
    turned(way.gain, 0, full);
    // Two codes may take over at the same moment, or almost: it goes on from where it has got to by then, and that may be nowhere.
    if (voice.way) voice.way.gain.cancelScheduledValues(from).linearRampToValueAtTime(full * Math.min(1, (from - voice.since) / FADE_SECONDS), from).linearRampToValueAtTime(0, from + FADE_SECONDS);
    else {
      // Where it began there is nothing to turn down, so as much is taken away.
      const less = new GainNode(context, { gain: 0 });
      voice.out.connect(less).connect(place.summingNode);
      turned(less.gain, 0, -full);
    }
    Object.assign(voice, { way, since: from, place: to });
  }
  /** Whether a voice is still to be heard there, or in the room or the echo that it has there. Where one is that somebody plays by hand nobody knows: anywhere, if it began before then. */
  ringIn(place: Place, before: number): boolean { return [...this.all].some((voice) => (voice.note ? voice.place === place || voice.sends === place : voice.from < before) && voice.rings()); }
  private end(voice: Voice, at: number): void {
    this.all.delete(voice);
    try { voice.stop?.(at); } catch { /* It has never begun, or has ended. */ }
  }

  /** What sounds has been faded out by then, and need not go on unheard. */
  endAll(at: number): void {
    for (const voice of this.all) this.end(voice, at);
    this.bars = [];
  }
}

const kept = new WeakMap<BaseAudioContext, Voices>();
/** Superdough has made a voice. Nobody asks for those of a rendering. */
export const voice = (context: BaseAudioContext, value: object, made: Made): void => kept.get(context)?.add(value, made);
