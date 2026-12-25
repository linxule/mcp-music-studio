/**
 * @file Looks at a pattern that has run (runs.ts) and writes down what it plays, as data. On the server
 * this stands in a world of its own inside QuickJS, with a JSON, an Array and a Math of its own. What it
 * looks at is the pattern's, so three things hold here, and tests/sealed-changed.test.ts holds them to it:
 *
 *   - it does not touch anything of theirs itself, neither a field nor a method nor by going through a
 *     list. `looks` does, which is of the pattern's world (runs.ts says why);
 *   - nothing of ours is handed over, but numbers and the names of fields;
 *   - what is taken is a number, a word or a switch, one at a time.
 *
 * It cannot make a pattern honest. Whoever wants to can find out that it is asked by a reader, and play
 * something else then. But then it lies about its own notes, and in quotes.
 */
import { WAY, type Trace } from "../lanes/parts.js";
import { Reading } from "../lanes/lanes.js";
import { CHORD, chordIn, VOICED } from "../strudel/chord-names.js";
import type { Hap, Note, Pattern } from "../strudel/notes.js";
import { PART, pieceOf } from "../strudel/piece.js";
import { LONGEST, MOST_CONTROLS, MOST_LINES, MOST_SOUNDS, type Ask, type Asked, type Ran, type Thrown, type Warning } from "./crossing.js";
import type { Held, Looks, Ways } from "./runs.js";

/* eslint-disable @typescript-eslint/no-explicit-any -- theirs */
const MOST_WORDS = 20_000, MOST_PLACES = 256;

const word = (x: unknown, most: number): string => (typeof x === "string" ? x.slice(0, most) : "");
const finite = <T>(x: number | null, otherwise: T): number | T => (x !== null && Number.isFinite(x) ? x : otherwise);
const yes = () => true, no = () => false;

/** Everything here is made of `looks` and of nothing else. */
function eyes(looks: Looks) {
  const { get } = looks;
  /** The first `most` of a list of theirs, each as `each` makes it. */
  function some<T>(list: any, most: number, each: (x: any) => T): T[] {
    const out: T[] = [], length = list ? Math.min(looks.length(list) || 0, most) : 0;
    for (let i = 0; i < length; i++) out.push(each(get(list, i)));
    return out;
  }
  const number = (x: any): number => (typeof x === "number" ? x : typeof x === "symbol" || typeof x === "bigint" ? NaN : looks.number(x));
  const text = (x: any, most: number): string => word(typeof x === "string" ? x : typeof x === "symbol" ? "a symbol" : looks.text(x), most);

  /** What JSON has no word for says what it is as text; what is not data at all only that it is there. */
  function plain(value: any): unknown {
    if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
    if (typeof value === "string") return value.slice(0, 400);
    if (typeof value === "boolean" || value === null) return value;
    if (typeof value !== "object") return {};
    if (Array.isArray(value)) return some(value, 16, (x) => (typeof x === "object" && x !== null ? text(x, 400) : plain(x)));
    const said = looks.counted(value);
    return typeof said === "string" ? word(said, 400) : {};
  }
  function controls(value: any): Record<string, unknown> {
    const out: Record<string, unknown> = {}, names = looks.names(value), length = Math.min(names.length, MOST_CONTROLS);
    for (let i = 0; i < length; i++) { const name = names[i]!, it = get(value, name); if (it !== undefined) out[name] = plain(it); }
    return out;
  }
  function context(it: any): Record<string, unknown> {
    if (!it) return {};
    const out: Record<string, unknown> = { locations: some(get(it, "locations"), MOST_PLACES, (x) => ({ start: number(get(x, "start")), end: number(get(x, "end")) })) };
    const part = get(it, PART), way = get(it, WAY), chord = get(it, CHORD);
    if (typeof part === "string") out[PART] = word(part, 200);
    if (way) out[WAY] = some(way, 64, (step) => { const run = get(step, "run"); return run === undefined ? { call: number(get(step, "call")), arg: number(get(step, "arg")) } : { run: number(run) }; });
    if (typeof chord === "string") { const voiced = get(it, VOICED); out[CHORD] = word(chord, 40), (out[VOICED] = typeof voiced === "number" ? voiced : text(voiced, 12)); }
    return out;
  }
  const nowhere = { begin: 0, end: 0 };
  function take(hap: any): Hap {
    const it = looks.hap(hap), value = it[0], begins = it[1] === true, from = it[2], its = value !== null && typeof value === "object" ? controls(value) : value === undefined || typeof value === "function" ? undefined : plain(value);
    if (typeof from !== "number") return { part: nowhere, endClipped: 0, value: its, context: {}, hasOnset: begins ? yes : no };
    return { whole: { begin: from, end: 0 }, part: nowhere, endClipped: it[3], value: its, context: context(it[4]), hasOnset: yes };
  }

  /** The parser says where; the engine that runs it puts that into its message. */
  function thrown(error: any): Thrown {
    const known = error !== null && (typeof error === "object" || typeof error === "function"), message = known ? get(error, "message") : undefined, loc = known ? get(error, "loc") : undefined;
    const said = typeof message === "string" ? word(message, 2000) : error === null ? "" : text(error, 2000), at = /\((\d+):(\d+)\)\s*$/.exec(said);
    const line = loc ? get(loc, "line") : undefined, column = loc ? get(loc, "column") : undefined;
    return {
      name: known ? word(get(error, "name"), 60) : "", message: said,
      line: typeof line === "number" ? line : at ? Number(at[1]) : null,
      column: typeof line === "number" ? (typeof column === "number" ? column : null) : at ? Number(at[2]) : null,
    };
  }
  return { get, some, number, take, thrown };
}

const written = (n: Note) => [n.from, finite(n.to, n.from), finite(n.pitch, null), n.sound, n.variant, n.gain === Infinity ? 1e9 : finite(n.gain, 0), n.controls, chordIn(n.context)];

/** `changed`: what is no longer as it was in the language itself, over there (intact.ts). */
export function reads(ways: Ways, changed: () => string | null = () => null, missed: () => string | null = () => null) {
  const { get, some, number, take, thrown } = eyes(ways.looks);
  let asked: Asked, held: Held, reading: Reading, told: Set<string>;

  /** One of their patterns, as ours can be asked. */
  const theirs = new WeakMap<object, Pattern>();
  const taken = (pattern: Pattern): Pattern => {
    const ours: Pattern = {
      queryArc(from, to, way) {
        if (!way) return some(ways.ask(pattern, from, to, null), Infinity, take);
        try { return some(ways.ask(pattern, from, to, way._cps as number), Infinity, take); } catch (error) {
          // An error of their world is none in this one.
          const { name, message } = thrown(error);
          throw new Error(name && name !== "Error" ? `${name}: ${message}` : message);
        }
      },
      withContext: () => ours,
    };
    theirs.set(ours, pattern);
    return ours;
  };
  /** What was said since the last time, each once. */
  const news = (): string[] => {
    const fresh: string[] = [];
    for (const line of some(get(get(held, "trace"), "logs"), 2000, (x) => word(x, 400))) if (fresh.length < 200 && !told.has(line)) told.add(line), fresh.push(line);
    return fresh;
  };
  const listener = (heard: Trace): Trace => ({
    runs: some(get(heard, "runs"), 1000, (run) => ({ id: word(get(run, "id"), 200), muted: get(run, "muted") === true, pattern: taken(get(run, "pattern")) })),
    calls: some(get(heard, "calls"), 5000, (call) => {
      const hushed = new Map<number, Pattern>();
      Map.prototype.forEach.call(get(call, "hushed"), (pattern, arg) => { if (hushed.size < 1000) hushed.set(number(arg), taken(pattern)); });
      return { name: word(get(call, "name"), 40), args: number(get(call, "args")), hushed };
    }),
    was: (ours) => { const it = ways.was(theirs.get(ours)!); return it ? taken(it) : undefined; },
  });

  const ran = (): Ran => {
    const trace = get(held, "trace"), made = get(held, "piece"), own = (key: string): number | null => { const it = made && get(made, key); return typeof it === "number" ? finite(it, null) : null; };
    const cps = get(trace, "cps"), set = typeof cps === "number" ? finite(cps, null) : null;
    const about = (): Pick<Ran, "cps" | "layers" | "usesHydra" | "visuals" | "sampleUrls" | "warnings" | "logs" | "changed" | "missed"> => ({
      cps: set, layers: number(get(trace, "stackArity")), usesHydra: get(trace, "usesHydra") === true,
      visuals: some(get(trace, "visuals"), MOST_LINES, (x) => word(x, 60)), sampleUrls: some(get(trace, "sampleUrls"), MOST_LINES, (x) => word(x, 400)),
      warnings: some(get(trace, "warnings"), MOST_LINES, (x): Warning => ({ from: word(get(x, "from"), 20) as Warning["from"], said: word(get(x, "said"), 400), of: word(get(x, "of"), 60) })), logs: news(),
      changed: changed(), missed: missed(),
    });
    const nothing = { error: null, lost: null, expands: null, pace: 0.5, onsets: 0, usesNotes: false, sounds: [], own: [], words: [] };
    if (!made) return { ...nothing, error: thrown(get(held, "error")), ...about() };

    const pattern = taken(get(made, "pattern")), piece = pieceOf({ code: asked.code, cps: own("cps"), parts: [], pattern });
    let haps: Hap[] = [], lost: Thrown | null = null;
    try { haps = pattern.queryArc(0, asked.cycles); } catch (error) { lost = thrown(error); }
    const wide = get(trace, "expands"), expands = typeof wide === "number" ? wide : null;
    if (lost || expands !== null) return { ...nothing, lost, expands, ...about() };
    const sounds = new Map<string, Ran["sounds"][number]>(), tunes = new Set<string>();
    Set.prototype.forEach.call(get(trace, "scores"), (name) => { if (tunes.size < 4 * MOST_SOUNDS) tunes.add(word(name, 400)); });
    let onsets = 0, usesNotes = false;
    for (const hap of haps) {
      if (hap.hasOnset()) onsets++;
      const { s, bank, note } = (hap.value ?? {}) as Record<string, unknown>;
      if (note !== undefined) usesNotes = true;
      if (typeof s !== "string" || sounds.size >= 4 * MOST_SOUNDS) continue;
      sounds.set(`${typeof bank === "string" ? bank : ""}:${s}`, { s, bank: typeof bank === "string" ? bank : null });
    }
    reading = new Reading(piece, listener(get(held, "heard")));
    return { ...nothing, pace: set ?? finite(piece.tempo(0, 1, asked.going)[0]!.cps, 0.5), onsets, usesNotes, sounds: [...sounds.values()], own: [...tunes], words: some(get(held, "words"), MOST_WORDS, (x) => [number(get(x, 0)), number(get(x, 1))] as [number, number]), ...about() };
  };

  return {
    /** Before the pattern runs. */
    begin(it: Asked): void { asked = it; told = new Set(); },
    /** Empty as long as there is nothing to look at. */
    answer(): string {
      const it = ways.held();
      if (!it) return "";
      held = it;
      return JSON.stringify(ran());
    },
    stretch({ from, to, most, ms }: Ask): string {
      for (;;) {
        const { parts, until, problem } = reading.parts(from, to, { most, ms }), heard = parts.filter((part) => !part.silent);
        const struck = new Set(heard.flatMap((part) => part.notes.flatMap((n) => n.places.map((place) => place.from))));
        const said = JSON.stringify({
          until, problem: problem === null ? null : word(problem, 400), struck: [...struck], logs: news(), changed: changed(),
          parts: heard.map(({ id, place, notes }) => ({ id, named: place.name, from: place.from, to: place.to, notes: notes.map(written) })),
        });
        if (said.length <= LONGEST || to - from <= 1) return said;
        // More than may go out at once: as many bars of it as fit.
        to = from + Math.ceil((to - from) / 2);
      }
    },
  };
}
