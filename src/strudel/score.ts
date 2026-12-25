/**
 * @file `await score('quartet', …ABC…)`: sheet music as a sound of a pattern, played by the instruments of
 * the sheet player. A bar is a cycle, so `s("quartet").loopAt(8)`, `.slice()` and `.chop()` are on the beat.
 *
 * It is not one recording that is bent to another tempo, for we have the notes: it is played again at the
 * tempo that is asked for, at its own pitch. `{ cps }` holds it to one tempo, and then it can be bent like a tape.
 */
import { Apart } from "../page/apart.js";
import { render } from "../sound/render.js";
import type { Loads, Samples } from "../sound/samples.js";
import type { Cue, Instrument, Note, Pattern, Piece } from "./engine.js";
import type { Shaping } from "./instruments.js";
import { recordedName } from "./instrument-names.js";
import { askedOf, factsOf, type Plan, type ScoreFacts, type ScoreOptions, type ScoreWishes } from "./score-facts.js";
import { loudness } from "./sounds/prepare.js";
import { recording, type Take } from "./sounds/recording.js";

export interface ScoresOptions {
  samples: Loads & Pick<Samples, "ahead" | "folder">;
  shaping: Shaping;
  register(name: string, instrument: Instrument): void;
  /** Whether Strudel, or we, have a sound of that name. */
  has(name: string): boolean;
  /** The reader of notation, as a script (src/generated/score-js.ts). */
  script(): Promise<string>;
  /** For the listener: a score that cannot be played after all. */
  problem(message: string): void;
  /** How fast it goes, and which pieces play or wait for their bar: they need their scores, whatever code has run since. */
  now?(): { cps: number; pieces: readonly Piece[] };
}

const SAMPLE_RATE = 48_000;
/** Of the loudest fifth of a second, as other sounds have it. */
const LOUDNESS = -14, PEAK = 0.97;
/** This much faster or slower than it was written, it is played again. Beyond that it is only bent. */
const FURTHEST = 3;
/** Memory for the scores that are not in use any more. */
const MOST_BYTES = 96_000_000;
/** A note must be handed over this long before it is due. */
const HAND_OVER = 0.02;
/** How far a piece is asked which players it needs, and at what tempo. */
const LOOK_AHEAD = 32;

interface Read { plan: Plan; key: string; room: boolean; cps?: number }
/** A score, or one of its players, under the name it has in the code. */
interface Named { read: Read; voices: readonly number[] | null; takes?: string[]; /** What the name meant until then. */ before?: Named | undefined }
interface Rendered extends Take { /** Seconds of the bars; what comes after them rings on. */ round: number }

export class Scores {
  private readonly reader: Apart<{ abc: string; wishes: ScoreWishes }, Plan>;
  private readonly read = new Map<string, Promise<Read>>();
  private readonly named = new Map<string, Named>();
  /** `at`: the tempi of the notes that it was asked for. */
  private readonly takes = new Map<string, { take: Rendered | null; coming: Promise<Rendered>; at: Set<number> }>();
  /** The names that a piece has: what its code has read, and what it plays that was read before. */
  private readonly has = new WeakMap<Pattern, Map<string, Named>>();
  /** Of the last code that came to its end. */
  private last: Piece | null = null;

  constructor(private readonly o: ScoresOptions) { this.reader = new Apart(o.script, "planScore"); }

  /**
   * A code begins to run: `score` is what it calls, and what that reads is its own. What plays goes on with the names as they are.
   * `end`: here is its piece, or there was a mistake in it (null). What its hands and timers read later holds at once.
   */
  begin() {
    const reads = new Map<string, Named>();
    let over = false;
    return {
      score: (name: unknown, tune: unknown, options?: ScoreOptions) => this.reading(name, tune, options, (id, it) => { reads.set(id, it); if (over) this.know(id, it); }),
      end: (piece: Piece | null) => { over = true; if (piece) this.has.set(piece.pattern, reads); },
    };
  }

  private async reading(name: unknown, tune: unknown, options: ScoreOptions | undefined, found: (id: string, it: Named) => void): Promise<ScoreFacts> {
    const { id, abc, wishes, cps, room } = askedOf(name, tune, options, (id) => !this.named.has(id) && this.o.has(id)), key = JSON.stringify([abc, wishes, cps, room]);
    let reading = this.read.get(key);
    if (!reading) {
      reading = this.reader.ask({ abc, wishes }).then((plan) => ({ plan, key, room, ...(cps ? { cps } : {}) }));
      this.read.set(key, reading);
      reading.catch(() => this.read.delete(key));
    }
    const read = await reading.catch((error: Error) => { throw new Error(`score("${id}"): ${error.message}`); }), facts = factsOf(id, read.plan);
    found(id, { read, voices: null });
    facts.parts.forEach((part, i) => found(part, { read, voices: read.plan.parts[i]!.voices }));
    return facts;
  }

  /** The code has run, and this is its piece. If it has a score in it: all that it plays of it is here, and from then on its names mean what it has read. */
  async ready(piece: Piece, cps: number, signal?: AbortSignal): Promise<void> {
    const mine = this.has.get(piece.pattern) ?? new Map<string, Named>();
    this.last = piece;
    if (!this.named.size && !mine.size) return;
    const { notes } = piece.notes(0, LOOK_AHEAD, { most: 2000, ms: 200, cps }), asked = new Map<string, Promise<unknown>>();
    for (const note of notes) {
      const it = mine.get(note.sound) ?? this.named.get(note.sound);
      if (!it) continue;
      mine.set(note.sound, it);
      const cue = cueOf(note, piece.cps ?? cps), key = keyOf(it, lasts(it, cue));
      if (!asked.has(key)) asked.set(key, this.take(it, cue).catch((error: Error) => this.o.problem(`${note.sound} cannot be played: ${error.message}`)));
    }
    await Promise.all(asked.values());
    // Withdrawn, or overtaken by another code: nobody will hear it, and what plays keeps its names.
    for (const [name, it] of mine) if ((!signal?.aborted && this.last === piece) || !this.named.has(name)) this.know(name, it);
    this.forget();
  }

  /** Nobody hears it for now. What the last code has a name for stays: to play a minute of music again takes seconds, and its bar does not wait. */
  rest(): void {
    for (const it of this.named.values()) it.before = undefined;
    this.forget(0);
    this.reader.rest();
  }

  private know(name: string, it: Named): void {
    const was = this.named.get(name);
    this.named.set(name, { ...it, before: was && keyOf(was) === keyOf(it) ? was.before : was });
    if (was) return;
    const instrument = (find: (cue: Cue) => Rendered) => recording(find, this.o.shaping);
    this.o.register(name, {
      takes: () => { const now = this.named.get(name)!; return (now.takes ??= this.players(now)); },
      load: (cue) => { const now = this.named.get(name)!; return this.take(now, cue); },
      play: async (cue, context, others) => {
        const now = this.named.get(name)!, instead = this.nearest(now, cue), coming = this.take(now, cue).then((take) => ({ take, seconds: lasts(now, cue) }), () => null);
        // A rendering waits; the beat does not, and until its own is there it plays the nearest there was when it was asked, bent to fit.
        const late = context instanceof OfflineAudioContext ? [] : [new Promise<null>((done) => setTimeout(done, Math.max(0, 1000 * (cue.atSeconds - context.currentTime - HAND_OVER)), null))];
        const it = (await Promise.race([coming, ...late])) ?? instead ?? (await coming);
        return it && instrument(() => it.take).play(fitted(cue, it.take, it.seconds), context, others);
      },
    });
  }

  /** Whom one hears in it: a real instrument for each note that has one, and the bank of the sheet player for the others. */
  private players({ read: { plan }, voices }: Named): string[] {
    return [...new Set(plan.sounds.filter((s) => !voices || voices.includes(s.voice)).map((s) => {
      const folder = this.o.samples.folder(s.program, s.pitch, s);
      return folder === null ? recordedName(s.program, s.plucked)! : `${folder}@fluid`;
    }))];
  }

  private take(it: Named, cue: Cue): Promise<Rendered> {
    const seconds = lasts(it, cue), key = keyOf(it, seconds), known = this.takes.get(key);
    if (known) {
      // The last one used is the last to go.
      this.takes.delete(key);
      this.takes.set(key, known);
      known.at.add(cue.cps);
      return known.coming;
    }
    const entry = { take: null as Rendered | null, coming: played(it, seconds, this.o.samples), at: new Set([cue.cps]) };
    this.takes.set(key, entry);
    entry.coming.then((take) => { entry.take = take; this.forget(); }, () => this.takes.delete(key));
    return entry.coming;
  }

  /** Of the tune that a name means, or else of what it meant before. */
  private nearest(it: Named, cue: Cue): { take: Rendered; seconds: number } | null {
    const seconds = lasts(it, cue), off = ({ round }: Rendered) => Math.abs(Math.log(round / seconds)), [take] = this.here(it).map(([, { take }]) => take!).sort((a, b) => off(a) - off(b));
    return take ? { take, seconds } : it.before ? this.nearest(it.before, cue) : null;
  }
  private here(it: Named) { const start = keyOf(it); return [...this.takes].filter(([key, { take }]) => take && key.startsWith(start)); }

  /** Room for others, by what nobody needs any more. Also when another piece has arrived, or the music has stopped. */
  forget(most = MOST_BYTES): void {
    const bytes = ({ take }: { take: Rendered | null }) => (take ? take.buffer.length * take.buffer.numberOfChannels * 4 : 0), now = this.o.now?.();
    const pieces = [...(this.last ? [this.last] : []), ...(now?.pieces ?? [])], inUse = new Set<string>();
    // Whoever tries ten tempi does not need ten recordings. But one stays until there is another: at the tempo that is asked for, or of the tune that the name means now.
    const tempi = [now?.cps, ...pieces.map(({ cps }) => cps)], keep = (it: Named): void => {
      const here = this.here(it), right = here.filter(([, { at }]) => tempi.some((cps) => at.has(cps!)));
      if (!here.length) return it.before && keep(it.before);
      for (const [key] of right.length ? right : here.slice(-1)) inUse.add(key);
    };
    for (const { pattern } of pieces) for (const [name, it] of this.has.get(pattern) ?? []) keep(it), keep(this.named.get(name) ?? it);
    let all = [...this.takes.values()].reduce((sum, it) => sum + bytes(it), 0);
    for (const [key, it] of this.takes) {
      if (all <= most) return;
      if (!it.take || inUse.has(key)) continue;
      this.takes.delete(key);
      all -= bytes(it);
    }
  }
}

const keyOf = ({ read, voices }: Named, seconds?: number) => `${read.key} ${voices?.join() ?? "all"} ${seconds === undefined ? "" : seconds.toFixed(3)}`;
const cueOf = (note: Note, cps: number): Cue => ({ atSeconds: 0, seconds: (note.to - note.from) / cps, pitch: note.pitch, variant: note.variant, cps, controls: note.controls });

/** For how long this note wants all of it to last. */
function lasts({ read: { plan, cps: own } }: Named, { controls: { unit, speed }, cps }: Cue): number {
  if (own) return plan.bars / own;
  // `.loopAt(8)` says so itself: `speed` is then how much of the whole a second is.
  const wanted = unit === "c" && Number(speed) ? 1 / Math.abs(Number(speed)) : plan.bars / cps, pace = plan.round / wanted;
  return pace > FURTHEST || pace < 1 / FURTHEST ? plan.round : wanted;
}

/** The same cue for a recording that goes on after its bars, where `begin` and `end` are shares of the bars. */
function fitted(cue: Cue, { buffer, round }: Rendered, seconds: number): Cue {
  const { controls } = cue, share = round / buffer.duration, number = (key: string, otherwise: number) => (controls[key] === undefined ? otherwise : Number(controls[key]));
  const speed = number("speed", 1), [begin, end] = [number("begin", 0), number("end", 1)];
  // Backwards, what rings on would come first.
  const at = (x: number) => (speed < 0 ? 1 - share + x * share : x * share);
  return { ...cue, controls: { ...controls, begin: at(begin), end: end >= 1 && speed >= 0 ? 1 : at(end), speed: controls.unit === "c" ? speed * share : (speed * round) / seconds } };
}

/** All of it, or some of its players, each on the chair that it has among the others, so that its bars last that long. */
async function played({ read: { plan, room }, voices }: Named, seconds: number, samples: ScoresOptions["samples"]): Promise<Rendered> {
  const rate = plan.round / seconds, muted = new Set(voices ? plan.sounds.map((s) => s.voice).filter((v) => !voices.includes(v)) : []);
  const sound = await render(plan, samples, { rate, muted, room, sampleRate: SAMPLE_RATE, limit: false });
  const channels = [0, 1].map((c) => sound.getChannelData(c));
  const peak = channels.reduce((most, channel) => channel.reduce((top, v) => Math.max(top, Math.abs(v)), most), 0);
  const gain = Math.min(PEAK / (peak || 1), 10 ** ((LOUDNESS - loudness({ channels, rate: SAMPLE_RATE })) / 20));
  for (const channel of channels) for (let i = 0; i < channel.length; i++) channel[i]! *= gain;
  return { buffer: sound, pitch: null, round: seconds };
}
