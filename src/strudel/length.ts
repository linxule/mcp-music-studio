/** @file How long a piece is: its running order, if it has one, or else until all that is regular in it has come round, whatever chance does beside it. */
import type { Reading } from "../lanes/index.js";
import { breathing } from "./breath.js";
import { roundOf } from "./count.js";
import type { Note } from "./notes.js";

export interface Length {
  cycles: number;
  /** It begins again after them, note for note. */
  loops: boolean;
  /** They are all there is of it. */
  whole: boolean;
}

/** Longer than this nobody reads, or waits for, without having asked. */
const ENOUGH = 16;
/** It has to come round twice before one knows, so this is enough for a quarter of an hour. Where a running order says it, it need not be looked for that far. */
const [MOST_CYCLES, SURE_CYCLES] = [1024, 256];
/** The music goes on meanwhile, and so does whoever pressed. */
const MOST_MS = 5000;
/** Strudel's chance is the same again after so many (`timeToIntSeed`). That is no round that anybody meant. */
const CHANCE = 300;

const near = (x: number) => Math.round(x * 1e6);
/** What makes a note, and what is done to it. A file of notes says neither which recording it is, nor most of what is done. */
const NOTES = new Set(["pitch", "variant", "cps"]);
const inNotes = ({ pitch, gain, controls }: Note) => ({ pitch, gain, cps: controls.cps });
const inSound = ({ pitch, gain, variant, controls }: Note) => ({ ...controls, pitch, gain, variant });

/** One voice in the code, and what was true of it in each cycle, in a word. */
interface Voice { when: string[][]; what: Map<string, string[][]> }
/** Notes that begin together come in no order. */
const roundIn = (words: string[][], cycles: number) => roundOf(Array.from({ length: cycles }, (_, i) => words[i]?.sort().join(" ") ?? ""));

/** A running order: how many cycles its author gave it, and which of its parts were heard in each. */
interface Order { cycles: number; parts: Set<number>[] }
/** So many cycles it is, played as written, or slower or faster as a whole. */
function roundOfOrder({ cycles, parts }: Order, read: number): number | null {
  const heard = Array.from({ length: read }, (_, i) => [...(parts[i] ?? [])].sort().join());
  // Where a part is empty, by chance or on purpose, nobody can tell which it is. Two that differ can not both be the same one.
  const fits = (n: number) => {
    let empty = 0;
    return Number.isInteger(n) && n > 0 && heard.every((is, i) => i < n || is === heard[i - n] || ((!is || !heard[i - n]) && ++empty)) && empty <= (n < cycles ? 0 : 0.4 * Math.max(0, read - n));
  };
  return [1 / 4, 1 / 2, 1, 2, 3, 4, 8].map((by) => by * cycles).find(fits) ?? roundOf(heard);
}

const divisor = (a: number, b: number): number => (b ? divisor(b, a % b) : a);
const together = (rounds: readonly number[]) => rounds.reduce((a, b) => (a / divisor(a, b)) * b, 1);

/** How much of a piece to keep when nobody says: all of it, or the first cycles of what never ends. For notes, that is as long as the notes take. */
export async function lengthOf(reading: Pick<Reading, "piece" | "wayOf">, as: "sound" | "notes" = "sound"): Promise<Length> {
  const breath = breathing(), voices = new Map<string, Voice>(), outside = new Map<string, boolean[]>(), orders = new Map<number, Order>(), say = as === "sound" ? inSound : inNotes;
  let cycles = 0;
  for (let spent = 0; cycles < MOST_CYCLES && spent < MOST_MS; cycles++) {
    const began = performance.now(), cycle = cycles, read = reading.piece.notes(cycle, cycle + 1);
    if (read.problem !== null) break;
    for (const note of read.notes) {
      const { voice, order } = reading.wayOf(note), name = `${voice} ${note.sound}`, at = near(note.from - Math.floor(note.from + 1e-9));
      const it = voices.get(name) ?? voices.set(name, { when: [], what: new Map() }).get(name)!;
      if (order) {
        const { parts } = orders.get(order.call) ?? orders.set(order.call, { cycles: order.cycles, parts: [] }).get(order.call)!;
        (parts[cycle] ??= new Set()).add(order.part);
      } else (outside.get(voice) ?? outside.set(voice, []).get(voice)!)[cycle] = true;
      (it.when[cycle] ??= []).push(`${at},${near(note.to - note.from)}`);
      for (const [thing, value] of Object.entries(say(note))) {
        if (typeof value !== "number" && typeof value !== "string") continue;
        const words = it.what.get(thing) ?? it.what.set(thing, []).get(thing)!;
        (words[cycle] ??= []).push(`${at}=${typeof value === "number" ? near(value) : value}`);
      }
    }
    spent += performance.now() - began;
    await breath();
    const longest = Math.max(0, ...[...orders.values()].map((order) => order.cycles));
    if (longest >= ENOUGH && cycles + 1 === Math.max(SURE_CYCLES, 4 * longest) && ![...orders.values()].some((order) => roundOfOrder(order, cycles + 1) === null)) { cycles++; break; }
  }
  const regular = [1], done = [1], come = [1];
  let chance = false;
  /** Whether it comes round, and not only because chance does. */
  const counts = (round: number | null, to: number[]) => { const is = round !== null && round % CHANCE !== 0; if (is) to.push(round); return is; };
  for (const { when, what } of voices.values()) {
    if (!counts(roundIn(when, cycles), regular)) chance = true;
    else for (const [thing, words] of what) chance = !counts(roundIn(words, cycles), NOTES.has(thing) ? regular : done) || chance;
    await breath();
  }
  const forms = [...orders.values()].map((order) => roundOfOrder(order, cycles)), form = Math.max(1, ...forms.map(Number));
  // One that nobody can make out is at least as long as what was read.
  if (forms.includes(null)) return { cycles: Math.max(ENOUGH, cycles), loops: false, whole: false };
  // What stands beside a long one and rests now and then makes it no longer, if it has been heard by its end.
  for (const there of outside.values()) if (form < ENOUGH || there.findIndex(Boolean) >= form) counts(roundOf(Array.from({ length: cycles }, (_, i) => (there[i] ? "there" : ""))), come);

  /** So many whole rounds that the longest of these has been heard. */
  const over = (round: number, all: readonly number[]) => Math.ceil(Math.max(...all) / round) * round;
  // Which part comes when is what its author wrote down: that is the song, though a line in it may have something else the next time round.
  const song = over(form, come), round = together(regular);
  // Without one, the notes come round together. What is done to them is heard once: a filter over nine bars and a pan over 32 meet after 288, and nobody waits for that.
  const all = song >= ENOUGH ? song : over(round, [...done, song]);
  if (chance && all === 1) return { cycles: ENOUGH, loops: false, whole: false };
  return { cycles: all, loops: !chance && [...regular, ...done].every((its) => all % its === 0), whole: true };
}
