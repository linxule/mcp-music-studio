/**
 * @file What there is to say about a pattern: whether it runs, what it plays, and what in it is
 * silent. The code itself runs elsewhere, behind the seal (src/sealed/seal.ts). What comes from there is
 * data, and all the words are made here.
 *
 * What this certifies: the code parses, every name resolves, the pattern produces events, and the
 * sounds it names are there. What it does not: how it sounds.
 */
import { isOwnName } from "../core/own-name.js";
import { hear, type Readable } from "../ears/hear.js";
import { missing } from "../ears/sounds.js";
import { lostSteps } from "../ears/steps.js";
import { describe } from "../ears/words.js";
import { nameBySound, PAGE } from "../lanes/lanes.js";
import { beatsSaid } from "../strudel/count.js";
import { ENDLESS, NOT_IN_TIME, type StrudelValidation, type ValidateOptions } from "../shared/strudel-validation-types.js";
import { eachNode, readJs, type Node as JsNode } from "../shared/js.js";
import { inNotation } from "../shared/notation-slips.js";
import { oneLine, quoted } from "../shared/theirs.js";
import { SPAN_CEILING } from "../shared/span-ceiling.js";
import { MOST_NOTES, MOST_SOUNDS, type Ask, type Asked, type Ran, type Stretch, type Thrown, type Why } from "./crossing.js";

/** The pattern once it has run. */
export interface Player {
  /** `stopped`: it had to be, and nothing of this stretch came. */
  stretch(ask: Ask): Stretch & { stopped?: Why };
  /** The milliseconds that reading is counted in. */
  now(): number;
}

/** How long reading may take once the pattern is known to run. A piece that takes longer is read as far as it goes. */
export const READING_MS = 1500;
const IDLE_SUM = /Can't do arithmetic on control pattern/;
const UNKNOWN_CHORD = /unknown chord "([^"]+)"/;
/** Strudel logs what goes wrong in a query, and plays silence. */
const LOGGED_ERROR = /^\[[^\]]+\]\s*error:\s*(.+)$/;

const warned = ({ from, said, of }: Ran["warnings"][number]): string =>
  from === "score" ? `score(${quoted(of, 40)}): ${quoted(said)}`
  : from === "remember" ? `remember: a merge failed, so this piece's state changes were skipped: ${quoted(said)}`
  : `${from} callback threw on a test frame: ${quoted(said)}`;

/** `"C/E"` slows C down by E, and all that Strudel says of it is "Invalid argument". */
const SLASH_CHORD = /(?<![\w#])([A-G][b#]?[\w^+#-]{0,8})\/([A-G][b#]?)(?![\w(])/;
function explained(message: string, code: string): string {
  // String by string, and each of them once: a pattern may be as long as it is allowed to be, and all of it chords.
  const strings = message === "Invalid argument" ? readJs(code).notCode.filter(({ from }) => /["`]/.test(code.slice(Math.max(0, from - 1), from + 1))) : [];
  const [, chord, bass] = strings.flatMap(({ from, to }) => [SLASH_CHORD.exec(code.slice(from, to)) ?? []]).find((it) => it.length) ?? [];
  return chord ? `Invalid argument: in a pattern / means slower, so ${chord}/${bass} is no chord there. Write ${chord}, and its bass as a note of its own: note('${bass!.toLowerCase()}2')` : message;
}
const inWords = ({ name, message }: Thrown): string => (!message ? "it threw something without a word" : name && name !== "Error" && !message.startsWith(name) ? `${name}: ${message}` : message);

const wrong = (message: string): StrudelValidation => ({ ok: false, error: { message, ours: true } });
const unread = (why: string): StrudelValidation => ({ ok: true, unread: why });
/** How it ended, when that was not for the pattern to say. What only this reader has too little of is no mistake of the piece. */
export const ended = (why: Why): StrudelValidation => ({
  work: () => wrong(ENDLESS),
  time: () => unread(NOT_IN_TIME),
  waits: () => wrong("it waits for something that never comes: an await at the top level that nothing ends"),
  memory: () => unread("it needs more memory than a pattern gets here. If nothing in it grows without end, it may well play"),
  deep: () => unread("it is nested too deep: calls or brackets inside one another"),
  broken: () => unread("the reader could not go on with it"),
})[why]();
const grouped = (n: number) => (n < 1e15 ? String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ",") : "far too many");

const changed = (what: string) => unread(`it replaces ${quoted(what, 80)}, a part of the language itself, and such a piece is not read here`);

type AstNode = JsNode & Record<string, unknown>;

/** Sound names defined inline in `samples({ mine: ..., 'my_door': ... })`, lowercased. Conservative: dynamic keys are skipped. */
function inlineSampleNames(code: string): Set<string> {
  const defined = new Set<string>();
  const { program } = readJs(code);
  if (!program) return defined;
  eachNode(program, (raw) => {
    const node = raw as AstNode;
    if (node.type !== "CallExpression") return;
    const callee = node.callee as AstNode | undefined;
    if (callee?.type !== "Identifier" || callee.name !== "samples") return;
    const first = (node.arguments as AstNode[] | undefined)?.[0];
    if (first?.type !== "ObjectExpression") return;
    for (const prop of (first.properties as AstNode[] | undefined) ?? []) {
      if (prop.type !== "Property" || prop.computed) continue;
      const key = prop.key as AstNode | undefined;
      if (key?.type === "Identifier" && typeof key.name === "string") defined.add(key.name.toLowerCase());
      else if (key?.type === "Literal" && typeof key.value === "string") defined.add(key.value.toLowerCase());
    }
  });
  return defined;
}

/** One plain line for own sounds that live on the listener's device (not carried inline via `samples()`). */
function ownSoundsNote(used: ReadonlySet<string>, inline?: ReadonlySet<string>): string | null {
  const device = [...used].filter((name) => !inline?.has(name));
  if (!device.length) return null;
  const shown = device.slice(0, 3), each = device.length >= 3 ? 22 : device.length === 2 ? 32 : 40;
  const names = shown.map((name) => quoted(name, each));
  const list = device.length > 3 ? `${names.join(", ")}, …` : names.length === 3 ? `${names[0]}, ${names[1]} and ${names[2]}` : names.join(" and ");
  return device.length === 1
    ? `${list} is a sound on the listener's device — their own recording plays there; anywhere else a plain knock or tone stands in.`
    : `${list} are sounds on the listener's device — their own recordings play there; anywhere else a plain knock or tone stands in.`;
}

const CYCLES = 4;
export const asked = (code: string, { cycles = CYCLES, tempo }: ValidateOptions): Asked => ({ code, cycles, ...(tempo?.going ? { going: tempo.going } : {}) });

/** All at once and without waiting for anything: on the Worker the next pattern would come in between. */
export function tell(ran: Ran, player: Player, code: string, { cycles = CYCLES, tempo }: ValidateOptions): StrudelValidation {
  const about: Partial<StrudelValidation> = {
    ...(ran.warnings.length ? { warnings: [...new Set(ran.warnings.map(warned))] } : {}),
    ...(ran.layers > 0 ? { layers: ran.layers } : {}),
    ...(ran.cps !== null ? { cps: ran.cps } : {}),
    ...(ran.usesHydra ? { usesHydra: true } : {}),
    ...(ran.visuals.length ? { visuals: ran.visuals } : {}),
    ...(ran.sampleUrls.length ? { sampleUrls: ran.sampleUrls } : {}),
    ...(ran.missed ? { missed: ran.missed } : {}),
  };
  if (ran.changed) return { ...changed(ran.changed), ...about };
  if (ran.expands !== null) return { ...wrong(`it asks for ${grouped(ran.expands)} cycles at once, and no more than ${grouped(SPAN_CEILING)} are read: look at .fast() and at the numbers behind *`), ...about };
  const said = ran.error ?? ran.lost;
  // Missing here, and there in the player: what went wrong after that says nothing about the piece.
  if (said && ran.missed) return { ...unread(`it uses ${quoted(ran.missed, 60)}, which a browser has and this reader has not, and here that ended in ${quoted(inWords(said))}`), ...about };
  if (ran.error) {
    const mini = inNotation(ran.error.message, code), { line, column } = mini ?? ran.error;
    return { ok: false, error: { message: mini?.message ?? explained(inWords(ran.error), code), ...(line !== null ? { line, ...(column !== null ? { column } : {}) } : {}) }, ...about };
  }
  // It threw when it was asked; or it was logged, and nothing plays.
  const failure = (ran.lost && inWords(ran.lost)) ?? ran.logs.flatMap((line) => LOGGED_ERROR.exec(line.trim())?.[1] ?? [])[0];
  if (failure) return { ok: false, error: { message: inNotation(failure, code)?.message ?? explained(failure, code) }, ...about };

  const sounds = new Set<string>(), unregistered = new Set<string>(), instead: Record<string, string> = {}, own = new Set(ran.own), ownSounds = new Set<string>(), met = new Set<string>();
  /** Each name once: of a sound that comes in late only the reading knows. */
  const meet = (s: string, bank: string | null) => {
    const name = bank ? `${bank}:${s}` : s, key = `${bank ?? ""}:${s}`;
    // Code can name a hundred thousand sounds in a line. Nobody reads more of them than this.
    if (sounds.size < MOST_SOUNDS) sounds.add(oneLine(name, 80));
    if (!bank && isOwnName(s) && !own.has(s) && ownSounds.size < MOST_SOUNDS) ownSounds.add(s.toLowerCase());
    if (met.has(key) || own.has(s) || unregistered.size >= MOST_SOUNDS) return;
    met.add(key);
    const not = missing(s, bank ?? undefined);
    if (!not) return;
    unregistered.add(not.sound);
    if (not.instead) instead[not.sound] = not.instead;
  };
  for (const { s, bank } of ran.sounds) meet(s, bank);

  let turned: string | null = null;
  const struck = new Set<number>(), logs = [...ran.logs];
  const parts: Readable["parts"] = (from, to, { most = MOST_NOTES, ms = READING_MS }) => {
    const { until, problem, stopped = null, parts, struck: more, logs: said, changed: now } = player.stretch({ from, to, most, ms });
    turned ??= now;
    more.forEach((at) => struck.add(at));
    logs.push(...said);
    for (const { notes } of parts) for (const { controls: { s, bank } } of notes) if (typeof s === "string") meet(s, typeof bank === "string" ? bank : null);
    // Called as on the page: by the author's word for it, or by what it plays first.
    const first = (notes: Stretch["parts"][number]["notes"]) => notes.filter((n) => Math.floor(n.from / PAGE) === Math.floor(notes[0]!.from / PAGE));
    return { until, problem, stopped, parts: parts.map(({ id, named, from, to, notes }) => ({ id, name: named ?? (notes.length ? nameBySound(first(notes)) : ""), silent: false, notes, place: { name: named, from, to } })) };
  };
  const heard = hear({ parts }, { cps: tempo?.fixed ?? ran.cps ?? ran.pace, ms: READING_MS, now: () => player.now(), beats: tempo?.fixed === undefined ? beatsSaid(code) : null });
  if (turned) return { ...changed(turned), ...about };
  const { text: baseReading } = describe(heard, lostSteps(code, ran.words, [{ places: [...struck].map((from) => ({ from, to: from })) }], heard.bars));
  const ownNote = ownSoundsNote(ownSounds, ran.sampleUrls.length ? inlineSampleNames(code) : undefined);
  const reading = [baseReading, ownNote].filter(Boolean).join("\n");

  const unknownChords = [...new Set(logs.flatMap((line) => UNKNOWN_CHORD.exec(line)?.[1] ?? []))].slice(0, MOST_SOUNDS);
  return {
    ok: true,
    ...(reading ? { reading } : {}),
    ...(unknownChords.length ? { unknownChords } : {}),
    ...(logs.some((line) => IDLE_SUM.test(line)) ? { idleSum: true } : {}),
    eventsPerCycle: Math.round((ran.onsets / cycles) * 10) / 10,
    sounds: [...sounds].sort(),
    // samples() registers names we cannot see from here, so anything "unknown" may well be one of them: unverifiable, not wrong.
    ...(ran.sampleUrls.length ? {} : { unregistered: [...unregistered].sort(), ...(Object.keys(instead).length ? { instead } : {}) }),
    usesNotes: ran.usesNotes,
    ...about,
  };
}
