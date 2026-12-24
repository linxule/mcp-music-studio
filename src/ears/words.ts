/** @file The reading in words, for a model that wrote the pattern and cannot hear it. */
import type { Why } from "../sealed/crossing.js";
import { held, ours, quoted, say, theirs } from "../shared/theirs.js";
import { fault, faultsOf, type Fault } from "./faults.js";
import { calling, fullness, movesOf, onsets, sectionsOf, usualBar, type Heard, type Move, type Part, type PartNote, type Span } from "./hear.js";
import { chordsOf, keyOf, keysInTurn, pitchName, type Key } from "./tune.js";

const list = (words: readonly string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0] ?? "");
const plural = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const round = (x: number) => (Math.abs(x) >= 1e6 ? "over a million" : Math.abs(x) >= 1000 ? Number(x.toPrecision(2)) : Math.abs(x) >= 100 ? Math.round(x) : Number(x.toPrecision(2)));
const seconds = (s: number) => (s < 10 ? `${round(s)} s` : s < 90 ? `${Math.round(s)} s` : `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`);
/** Bars as people count them, from 1. */
const span = ({ from, to }: Span) => (to - from === 1 ? `${from + 1}` : `${from + 1}-${to}`);

// ------------------------------------------------------------------- rhythm

const on = (places: readonly number[], n: number) => places.every((x) => Math.abs(x * n - Math.round(x * n)) < 0.04);
const grid = (places: readonly number[], n: number, group: number) => {
  const hit = new Set(places.map((x) => Math.round(x * n) % n));
  return Array.from({ length: n }, (_, i) => (i && i % group === 0 ? " " : "") + (hit.has(i) ? "x" : ".")).join("");
};

/** What it would be without its swing, which holds back every second note of a pair, and each by as much. */
function unswung(places: readonly number[]): { places: number[]; by: number } | null {
  // On a grid of 12 a shuffled 16th is a triplet, which is the plainer word.
  for (const pairs of on(places, 12) ? [4] : [4, 8]) {
    const within = places.map((x) => { const at = x * pairs + 1e-6; return { pair: Math.floor(at), by: Math.max(0, at - Math.floor(at) - 1e-6) }; });
    const second = within.filter(({ by }) => by > 0.02), by = second[0]?.by ?? 0;
    if (second.length && by > 0.52 && by < 0.7 && second.every((x) => Math.abs(x.by - by) < 0.02)) return { places: within.map((x) => (x.pair + (x.by > 0.02 ? 0.5 : 0)) / pairs), by };
  }
  return null;
}

/** Where in the bar something is struck: as a drummer would say it if there is a word for it, as steps if not. */
export function rhythm(places: readonly number[], beats = 4): string {
  if (!places.length) return "";
  if (beats === 3 && on(places, 12)) {
    const steps = places.map((x) => Math.round(x * 12)), every = (by: number) => steps.length === 12 / by && steps.every((s, i) => s === i * by);
    if (every(1)) return "16ths";
    if (every(2)) return "8ths";
    if (every(4)) return "every beat";
    return steps.every((s) => s % 4 === 0) ? `${steps.length > 1 ? "beats" : "beat"} ${list(steps.map((s) => `${s / 4 + 1}`))}` : `[${grid(places, 12, 4)}]`;
  }
  if (beats !== 4 && beats !== 3 && on(places, beats)) {
    const steps = places.map((x) => Math.round(x * beats) + 1);
    return steps.length === beats ? `all ${beats} steps` : `${steps.length > 1 ? "steps" : "step"} ${list(steps.map(String))} of ${beats}`;
  }
  if (on(places, 16)) {
    const steps = places.map((x) => Math.round(x * 16)), every = (from: number, by: number) => steps.length === 16 / by && steps.every((s, i) => s === from + i * by);
    if (every(0, 1)) return "16ths";
    if (every(0, 2)) return "8ths";
    if (every(2, 4)) return "off-beats";
    if (every(0, 4)) return "every beat";
    if (steps.every((s) => s % 4 === 0)) return steps.length === 1 ? `beat ${steps[0]! / 4 + 1}` : `beats ${list(steps.map((s) => `${s / 4 + 1}`))}`;
    return `[${grid(places, 16, 4)}]`;
  }
  const straight = unswung(places);
  if (straight) return `${rhythm(straight.places)}, ${straight.by > 0.64 ? "shuffled" : "swung"}`;
  if (on(places, 12)) return places.length === 12 ? "triplet 8ths" : `[${grid(places, 12, 3)}] (triplets)`;
  if (on(places, 24)) return `[${grid(places, 24, 6)}] (triplets)`;
  const odd = [5, 7, 9, 10, 14, 20].find((n) => places.every((x) => Math.abs(x * n - Math.round(x * n)) < 0.01));
  if (odd) return `${places.length} a bar, on a grid of ${odd}`;
  // Off the grid by a little: played, and not wrong.
  if (places.every((x) => Math.abs(x * 16 - Math.round(x * 16)) < 0.42)) return `${rhythm(places.map((x) => Math.round(x * 16) / 16))}, loose`;
  return on(places, 32) ? `${places.length} a bar, on 32nds` : `${places.length} a bar`;
}

// --------------------------------------------------------------- one part

/** `same every bar`, `a 4-bar loop`: how much of it there is before it comes back. */
function returns(part: Part, bars: number, loop: number | null): string {
  const active = part.active.filter(Boolean).length;
  if (active === 1) return `once, in bar ${part.active.indexOf(true) + 1}`;
  // `<~ f#2 ~ ~>`: one bar of four, all through what was read. Twice is no rule yet, unless everything comes round with it.
  const on = part.active.flatMap((is, bar) => (is ? [bar] : [])), every = on[1]! - on[0]!;
  if (part.different === 1 && every > 1 && (on.length > 2 || (loop && loop % every === 0)) && on[0]! < every && on.every((bar, i) => bar === on[0]! + i * every) && on.at(-1)! + every >= bars) return `bar ${on[0]! + 1} of every ${every}`;
  // Its rests inside the stretch where it plays; the form tells of the others.
  const rests = part.spans.flatMap((s) => Array.from({ length: s.to - s.from }, (_, i) => s.from + i)).filter((b) => !part.active[b]), there = part.spans.reduce((n, s) => n + s.to - s.from, 0);
  if (part.different === 1) return rests.length ? `one bar, which rests in ${rests.length} of ${there}` : "same every bar";
  if (part.loop && part.loop > 1) return `${part.loop}-bar loop`;
  if (part.different >= active) return active > 2 ? "no two bars alike" : `${part.different} bars`;
  return `${part.different} different bars${active < bars ? "" : ` in ${bars}`}`;
}

const move = (m: Move) => `${m.control} ${round(m.low)}-${round(m.high)}${m.bars ? ` over ${plural(m.bars, "bar")}` : ""}`;
const moving = (part: Part, bars: number) => movesOf(part, bars).map(move);

/** The drums in a part, each with its place in the bar: `kick every beat, clap beats 2 and 4`. */
function struck(part: Part, beats: number): string {
  const usual = usualBar(part), by = new Map<string, PartNote[]>();
  for (const n of usual) { const word = calling(n); by.get(word)?.push(n) ?? by.set(word, [n]); }
  const rare = part.words.filter((w) => !by.has(w));
  return [...by].map(([word, notes]) => `${word} ${rhythm(onsets(notes), beats)}`).slice(0, 8).join(", ") + (rare.length ? `, now and then ${list(rare.slice(0, 6))}` : "");
}

function tuned(part: Part, key: Key | null, beats: number): string {
  // As it is written, so that one finds it in the code.
  const pitches = part.notes.flatMap((n) => (n.pitch === null ? [] : [n.pitch - n.up])), usual = usualBar(part), up = part.notes.every((n) => n.up === part.notes[0]!.up) ? part.notes[0]!.up : 0;
  const low = Math.min(...pitches), high = Math.max(...pitches);
  const at = new Map<number, number>();
  for (const n of usual) if (n.pitch !== null) at.set(n.from, (at.get(n.from) ?? 0) + 1);
  const together = Math.max(0, ...at.values());
  const range = !pitches.length ? "" : low === high ? `only ${pitchName(low, key)}` : `${pitchName(low, key)}-${pitchName(high, key)}`;
  const lies = up ? `sounds ${Math.abs(up) === 12 ? "an octave" : "two octaves"} ${up > 0 ? "higher" : "lower"}` : "";
  return [range, lies, together > 2 ? `chords of ${together}` : together === 2 ? "two notes at once" : "", rhythm(onsets(usual), beats)].filter(Boolean).join(", ");
}

/** What it is called by its sound too: `"kick" every beat` needs no second kick. */
const itself = (part: Part): string | undefined => part.words.find((w) => part.name === w || part.name === theirs(w, 32));
/** What it does, without that word in front. */
const withoutItself = (part: Part, says: string): string | null => { const word = itself(part); return word && says.startsWith(`${word} `) ? says.slice(word.length + 1) : null; };

/** `"bass" 2`, and with what plays it: `"bass" 2 (saw)`. The short one is not cut out of the long one: there are brackets in names too. */
function called(part: Part, twins: Map<string, number>): { short: string; long: string } {
  const nth = (twins.get(part.name) ?? 0) + 1;
  twins.set(part.name, nth);
  const short = `${part.name}${nth > 1 ? ` ${nth}` : ""}`, by = part.words.filter((w) => w !== part.name && w !== itself(part));
  return { short, long: part.kit || !by.length ? short : `${short} (${list(by.slice(0, 3))})` };
}

/** How much would be lost if nobody told of it: the bass and the tune first, a hiss last. */
function weights(parts: readonly Part[]): Map<Part, number> {
  const middle = (p: Part) => { const its = p.notes.flatMap((n) => (n.pitch === null ? [] : [n.pitch])).sort((a, b) => a - b); return its[its.length >> 1] ?? 60; };
  const tuned = parts.filter((p) => p.tuned), alone = tuned.filter((p) => new Set(p.notes.map((n) => n.from)).size > p.notes.length * 0.7 && new Set(p.notes.map((n) => n.pitch)).size > 2);
  const lowest = Math.min(...tuned.map(middle)), highest = Math.max(...alone.map(middle));
  return new Map(parts.map((p) => [p, p.words.every((w) => w === "noise") ? 0 : p.tuned ? (middle(p) === lowest || (alone.includes(p) && middle(p) === highest) ? 4 : 2) : p.words.includes("kick") ? 3 : 1]));
}

/** Cycles a second. Outside of this nobody plays, and no number would say anything. */
const PLAYABLE = { from: 1 / 1000, to: 50 };

/** `120 BPM with four beats to it`: by the beats that the notes keep to. */
const tempo = (cps: number, beats: number) => (beats === 4 || beats === 3 ? `${Math.round(cps * 60 * beats)} BPM with ${beats === 4 ? "four" : "three"} beats to it` : `${beats} steps to it, ${Math.round(cps * 60 * beats)} a minute`);

// ---------------------------------------------------------------- the whole

const MOST_PARTS = 10;
const MOST_NAMES = 6;
const MOST_FAULTS = 4;
/** Whatever a pattern contains, a model has read enough by then. The longest of our pieces takes 2,600. */
export const MOST_CHARACTERS = 5000;

export interface Reading { text: string; faults: Fault[] }

/** Why no more was read, when it had to be stopped. Of what has no end there is a line of its own. */
const HALTED: Record<Exclude<Why, "work">, string> = {
  time: "this computer did not get further in time. Either it is busy, or something there goes on without end",
  memory: "it needs more memory than a pattern gets here",
  deep: "it is nested too deep to be read here",
  waits: "the reader could not go on with it",
  broken: "the reader could not go on with it",
};
/** The only reason that is known to be the pattern's own. */
function endless({ stopped }: Heard): Fault[] {
  if (stopped?.why !== "work") return [];
  const { from, to } = stopped, which = to - from === 1 ? say`Bar ${from + 1} never comes: asked for it` : say`Not all of bars ${from + 1}-${to} ever come: asked for them`;
  return [fault("endless", say`${which}, the code goes on without end, or for far too long. The player would hang there.`)];
}

export function describe(heard: Heard, written: readonly Fault[] = []): Reading {
  const { parts, bars, cps, loop, notesLoop, sure, stopped, cut, failed, beats } = heard;
  const HEAD = "Likely to go wrong when somebody listens:";
  if (!(cps >= PLAYABLE.from && cps <= PLAYABLE.to)) return { text: `Nobody could play its tempo: it is far too ${cps > PLAYABLE.to ? "fast" : "slow"}, so it was not read further. setcps() takes cycles a second, and most music has about half a one: setcps(120/60/4).`, faults: [] };
  const why = stopped?.why === "work" ? null : stopped ? HALTED[stopped.why] : cut ? "there is more in it than there was time for" : null;
  if (!parts.length) {
    const faults = [...endless(heard), ...written], ended = failed !== null ? `In bar ${bars + 1} it fails: ${quoted(failed, 160)}.` : why && `${bars ? `Reading stopped after ${plural(bars, "bar")}` : "None of its bars could be read"}: ${why}.`;
    const nobody = heard.down.length ? `Nobody will hear it: all that plays in the ${plural(bars, "bar")} that were read is turned all the way down (${list(heard.down.slice(0, MOST_NAMES))}).` : null;
    return { text: [...(faults.length ? [HEAD, ...faults.map((f) => `- ${f.message}`)] : []), nobody, ended].filter(Boolean).join("\n"), faults };
  }
  const key = heard.ownTuning ? null : keyOf(parts), chords = heard.ownTuning ? null : chordsOf(heard, key), sections = sectionsOf(heard), full = fullness(heard);
  const bar = 1 / cps, lines: string[] = [], twins = new Map<string, number>(), calls = new Map(parts.map((p) => [p, called(p, twins)])), short = (p: Part) => calls.get(p)!.short;
  const weight = weights(parts);
  /** Of a long list the least important are left out, and the others stay in their order. */
  const foremost = (ps: readonly Part[], most: number) => { const kept = new Set([...ps].sort((a, b) => weight.get(b)! - weight.get(a)!).slice(0, most)); return ps.filter((p) => kept.has(p)); };
  const some = (ps: readonly Part[]) => { const said = foremost(ps, ps.length > MOST_NAMES ? MOST_NAMES - 1 : MOST_NAMES).map(short); return ps.length > said.length ? `${said.join(", ")} and ${ps.length - said.length} more` : list(said); };

  lines.push(`Read from its notes over ${plural(bars, "bar")} (1 bar = 1 cycle = ${seconds(bar)}; ${tempo(cps, beats)})${failed !== null ? `, and there it fails: ${quoted(failed, 160)}` : why ? `, where reading stopped: ${why}` : cut ? ", where reading stopped" : ""}:`);
  const faults = [...endless(heard), ...written, ...faultsOf(heard, key, (p) => ours(short(p)))];
  if (faults.length) lines.push(HEAD, ...faults.slice(0, MOST_FAULTS).map((f) => `- ${f.message}`), "Who plays:");
  // The drums that play one bar over and over say so once.
  const steady = parts.filter((p) => p.kit && p.different === 1 && returns(p, bars, loop ?? notesLoop) === "same every bar" && !movesOf(p, bars).length);
  const own = (part: Part) => { const says = struck(part, beats), alone = says.includes(",") ? null : withoutItself(part, says); return alone ? `${short(part)} ${alone}` : `${short(part)}: ${says}`; };
  if (steady.length > 1) lines.push(`- ${steady.map(own).join("; ")}; the same every bar`);
  const rest = parts.filter((p) => steady.length < 2 || !steady.includes(p)), told = foremost(rest, MOST_PARTS);
  for (const part of told) {
    const says = part.kit ? struck(part, beats) : tuned(part, key, beats);
    lines.push(`- ${calls.get(part)!.long}: ${[(part.kit && withoutItself(part, says)) || says, returns(part, bars, loop ?? notesLoop), ...moving(part, bars)].filter(Boolean).join("; ")}`);
  }
  if (rest.length > told.length) lines.push(`- and ${rest.length - told.length} more`);
  if (heard.down.length) lines.push(`Turned all the way down: ${list(heard.down.slice(0, MOST_NAMES))}.`);

  if (heard.ownTuning) lines.push("It has a tuning of its own: many notes lie between the twelve steps, so the names above are the nearest ones.");
  const turns = heard.ownTuning || (key && new Set(key.outside.map((n) => Math.round(n.pitch!) % 12)).size < 2) ? null : keysInTurn(parts, heard.loop ?? bars);
  if (turns) lines.push(`Keys, by the notes: ${turns.map(({ key: k, ...at }, i) => `${k.name} in ${i ? "" : "bars "}${span(at)}`).join(", ")}.`);
  else if (key) {
    const out = [...new Set(key.outside.map((n) => pitchName(n.pitch!, key).replace(/-?\d+$/, "")))];
    lines.push(`Key: ${key.name}${key.or ? ` or ${key.or}` : ""}, by the notes${out.length ? `; outside it ${list(out.slice(0, 4))} (${list([...new Set(key.outside.map((n) => n.name))].slice(0, 3))})` : ""}.`);
  }
  if (chords && chords.names.length > 1) lines.push(`Chords: ${chords.names.slice(0, 8).map((name) => theirs(name, 16)).join(" ")}${chords.names.length > 8 ? " ..." : ""}${chords.every ? `, ${chords.every === 1 ? "one a bar" : chords.every > 1 ? `one every ${round(chords.every)} bars` : `${round(1 / chords.every)} a bar`}` : ""}.`);

  const all = sections.length > 1 ? sections : [];
  if (all.length) {
    let before: Part[] = [];
    const course = all.slice(0, 10).map((s) => {
      const came = s.parts.filter((p) => !before.includes(p)), went = before.filter((p) => !s.parts.includes(p)), moved = came.length + went.length;
      const fresh = !s.changed.length ? "" : s.changed.length < s.parts.length && (!moved || s.changed.length < 3) ? `new notes for ${some(s.changed)}` : moved ? "" : "new notes for all";
      const says = !before.length || !s.parts.length || moved > s.parts.length ? some(s.parts) || "silence" : [came.length ? `+ ${some(came)}` : "", went.length ? `- ${some(went)}` : "", fresh].filter(Boolean).join(", ");
      before = s.parts;
      return `${span(s)} ${says}`;
    });
    lines.push(`Form, by bars: ${course.join(" | ")}${all.length > 10 ? " | ..." : ""}${loop ?? notesLoop ? `; then${sure ? "" : ", as far as it was read,"} again from the start (${seconds((loop ?? notesLoop)! * bar)})` : ""}.`);
  }
  const still = !all.length && parts.length > 1 ? "; nobody comes in or drops out" : "";
  if (all.length && (loop ?? notesLoop)) { /* said with the form */ }
  else if (loop) lines.push(`${sure ? "It all" : "What was read"} comes back after ${plural(loop, "bar")} (${seconds(loop * bar)})${still}.`);
  else if (notesLoop) lines.push(`The notes${sure ? "" : " that were read"} come back after ${plural(notesLoop, "bar")} (${seconds(notesLoop * bar)}); only their sound goes on changing${still}.`);
  else if (!all.length && bars > 1) lines.push(`Nothing comes back exactly within ${plural(bars, "bar")}${still}.`);
  lines.push(`At most ${plural(full.parts, "part")} and ${plural(full.notes, "note")} at once; ${full.perSecond === 1 ? "1 note" : `${round(full.perSecond)} notes`} a second.`);
  return { text: held(lines.filter(Boolean).join("\n"), MOST_CHARACTERS), faults };
}
