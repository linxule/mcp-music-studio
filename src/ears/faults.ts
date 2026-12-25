/**
 * @file What is likely to go wrong when somebody listens, and only that. Two kinds: what the sound
 * engine does with these numbers, which is known, and what ears make of them, which is a guess and
 * says so. A loop that never changes is not here: it may be meant. Thresholds were set on patterns
 * that sound good (tests/ears-faults.test.ts holds them to it).
 */
import strudelSounds from "../shared/data/strudel-sounds.json" with { type: "json" };
import { isOwnName } from "../core/own-name.js";
import { wordFor } from "../lanes/words.js";
import { instrumentNamed, INSTRUMENT_SOUNDS, STUDIO_BANK } from "../strudel/instrument-names.js";
import { louderThan } from "../strudel/sounds/find.js";
import { both, foreign, joined, ours, Said, say } from "../shared/theirs.js";
import type { Heard, Part, PartNote } from "./hear.js";
import { isOurs, loudnessOf } from "./sounds.js";
import { isHeard, pitchName, type Key } from "./tune.js";

export interface Fault { kind: string; message: string }
/** The only way to make one: what is not ours in it is in quotes (src/shared/theirs.ts). */
export const fault = (kind: string, message: Said): Fault => ({ kind, message: message.text });
type Name = (part: Part) => Said;

const SYNTHS = new Set(strudelSounds.synths as string[]);
const hertz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
const show = (x: number): number => (Math.abs(x) >= 100 ? Math.round(x) : Math.abs(x) < 0.001 ? 0 : Number(x.toPrecision(2)));
/** The name of a sound: plain when it is from our own table, and in quotes when the listener or the piece named it. */
export const sounds = (name: string): Said => (isOurs(name) && !isOwnName(name) ? ours(name) : foreign(name, 40));
const tone = (pitch: number, key: Key | null): Said => ours(pitchName(pitch, key));
const num = (n: PartNote, key: string): number | null => { const v = n.controls[key]; return typeof v === "number" && Number.isFinite(v) ? v : null; };
const share = <T>(all: readonly T[], is: (x: T) => boolean) => (all.length ? all.filter(is).length / all.length : 0);
const middle = (xs: readonly number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const bar = (n: PartNote) => Math.floor(n.from + 1e-9);
const barsSaid = (bars: Iterable<number>) => { const b = [...new Set(bars)].sort((x, y) => x - y).map((x) => x + 1); return ours(b.length > 4 ? `bars ${b.slice(0, 4).join(", ")} and on` : b.length > 1 ? `bars ${b.slice(0, -1).join(", ")} and ${b.at(-1)}` : `bar ${b[0]}`); };

/** A recording plays to its own end, whatever the note says, unless it is told otherwise. */
const heldByNote = (n: PartNote) => SYNTHS.has(n.sound) || instrumentNamed(n.sound) !== null || n.sound.startsWith("gm_") || ["clip", "release", "loop"].some((k) => n.controls[k] !== undefined);

/** Seconds that a note sounds before it lets go: a pluck is over before its note is. */
function sounding(n: PartNote, cps: number): number {
  const seconds = (n.to - n.from) / cps, decay = num(n, "decay");
  return decay !== null && num(n, "sustain") === null ? Math.min(seconds, (num(n, "attack") ?? 0) + decay) : seconds;
}

/** The filter is so far under the note that next to nothing comes through. */
function muffled({ parts }: Heard, _key: Key | null, name: Name): Fault[] {
  return parts.flatMap((part) => {
    const under = part.notes.filter((n) => {
      const cutoff = num(n, "cutoff");
      // Something else moves it, and how far is not known. At a depth of 0 nothing does.
      if (cutoff === null || ["lfo", "env", "bmod"].some((k) => n.controls[k] !== undefined) || (["lprate", "lpsync"].some((k) => n.controls[k] !== undefined) && num(n, "lpdepth") !== 0) || (num(n, "lpdepth") ?? 0) > 0) return false;
      const open = cutoff * 2 ** Math.max(0, num(n, "lpenv") ?? 0);
      // Of a drum or a break we know no pitch, but nothing in it lies under 30 Hz.
      return open < (n.pitch === null ? 30 : hertz(n.pitch) / 2);
    });
    if (under.length < part.notes.length / 2) return [];
    const n = under[0]!;
    if (n.pitch === null) return [fault("muffled", say`${name(part)}: silent. Its lpf lets through what is under ${show(num(n, "cutoff")!)} Hz, and there is nothing.`)];
    return [fault("muffled", say`${name(part)}: next to silent. Its lpf at ${show(num(n, "cutoff")!)} is far below its own notes (${tone(n.pitch!, null)} is ${show(hertz(n.pitch!))} Hz).`)];
  });
}

/** Hiss and crackle lie under the music, and are meant to. */
const AIR = new Set(["white", "pink", "brown", "crackle"]);
const INAUDIBLE = 30, SOFT = 15;
/** More than this is no advice: a recording that needs it is the wrong one. */
const MOST_GAIN = 4;

/** Decibels of a note by what was measured of its sound; null where nothing was. Filters and envelopes only take away from it; what adds to it is not measured. */
function level(n: PartNote): number | null {
  if (["distort", "shape", "compressor", "resonance", "drive"].some((key) => n.controls[key] !== undefined)) return null;
  const loud = loudnessOf(n.sound), gain = ["gain", "velocity", "postgain"].reduce((all, key) => all * (num(n, key) ?? 1), 1);
  return loud !== null && gain > 0 ? loud + 20 * Math.log10(gain) : null;
}

/** Some libraries are recorded 30 dB under the others: a marimba plays, and nobody hears it. */
function drowned({ parts }: Heard, _key: Key | null, name: Name): Fault[] {
  const plain = (n: PartNote) => n.sound.replace(/:.*/, "");
  // A kit is judged drum by drum: its hat does not hide behind its kick.
  const voices = parts.flatMap((part) => {
    const by = new Map<string, PartNote[]>();
    for (const n of part.notes) { const key = part.kit ? plain(n) : ""; by.set(key, [...(by.get(key) ?? []), n]); }
    return [...by.values()].map((notes) => {
      const loudest = new Map<number, number>();
      for (const n of notes) { const l = level(n); if (l !== null) loudest.set(bar(n), Math.max(loudest.get(bar(n)) ?? -Infinity, l)); }
      return { part, notes, loudest, several: by.size > 1 };
    });
  });
  return voices.flatMap((voice) => {
    if (voice.notes.every((n) => AIR.has(n.sound)) || voice.notes.some((n) => level(n) === null)) return [];
    // Where nobody else is so much louder, it is heard.
    const least = Math.min(...[...voice.loudest].map(([at, l]) => Math.max(...voices.map((other) => (other === voice ? -Infinity : other.loudest.get(at) ?? -Infinity))) - l));
    if (!(least >= INAUDIBLE) || !Number.isFinite(least)) return [];
    const n = voice.notes.reduce((a, b) => (level(b)! > level(a)! ? b : a)), sound = plain(n), quiet = loudnessOf(n.sound)! < -24;
    const better = quiet && INSTRUMENT_SOUNDS.includes(`${STUDIO_BANK}_${sound}`) && !instrumentNamed(sound);
    const gain = (num(n, "gain") ?? 1) * 10 ** ((least - SOFT) / 20), other = quiet && !better ? louderThan(n.sound) : null;
    return [fault("drowned", say`${name(voice.part)}${voice.several ? say`, its ${sounds(sound)}` : ""}: nobody will hear it. ${quiet ? say`${sounds(sound)} is a quiet recording, and at` : "At"} this gain it lies about ${Math.round(least)} dB under what plays with it. ${better ? say`.bank("${STUDIO_BANK}") has one at the level of the others.` : gain <= MOST_GAIN ? say`A gain of ${show(gain)} would make it soft and heard${other ? say`; ${ours(other.write)} is a louder one` : ""}.` : other ? say`Take ${ours(other.write)}, which is a louder one.` : "Turn the others down, or take another sound."}`)];
  });
}

function slowAttack({ parts, cps }: Heard, _key: Key | null, name: Name): Fault[] {
  return parts.flatMap((part) => {
    const notes = part.notes.filter((n) => num(n, "attack") !== null && heldByNote(n));
    if (notes.length < part.notes.length / 2) return [];
    const reached = middle(notes.map((n) => (n.to - n.from) / cps / Math.max(0.001, num(n, "attack")!)));
    if (reached >= 0.4) return [];
    const [attack, length] = [middle(notes.map((n) => num(n, "attack")!)), middle(notes.map((n) => (n.to - n.from) / cps))];
    return [fault("attack", say`${name(part)}: never gets up to its level. It takes ${show(attack)} s to rise (attack) and its notes last ${show(length)} s, so it stays at about ${Math.round(reached * 100)}%.`)];
  });
}

interface Pair { a: PartNote; b: PartNote; seconds: number }
/** Notes that sound together, of the pairs that `asks` lets through. */
function together(notes: readonly { n: PartNote; part: Part }[], cps: number, asks: (a: { n: PartNote; part: Part }, b: { n: PartNote; part: Part }) => boolean): (Pair & { of: [Part, Part] })[] {
  const sorted = [...notes].sort((a, b) => a.n.from - b.n.from), out: (Pair & { of: [Part, Part] })[] = [];
  let open: typeof sorted = [];
  for (const x of sorted) {
    open = open.filter((o) => o.n.from + sounding(o.n, cps) * cps > x.n.from + 1e-6);
    for (const o of open) {
      if (!asks(o, x)) continue;
      const seconds = Math.min(o.n.from / cps + sounding(o.n, cps), x.n.from / cps + sounding(x.n, cps)) - x.n.from / cps;
      if (seconds > 0) out.push({ a: o.n, b: x.n, seconds, of: [o.part, x.part] });
    }
    // Thousands of notes at once are a texture, and nobody asks which two rub.
    if (open.length < 64) open.push(x);
  }
  return out;
}

const pitched = (parts: readonly Part[]) => parts.filter((p) => p.tuned).flatMap((part) => part.notes.flatMap((n) => (n.pitch === null ? [] : [{ n, part }])));

/** The lowest note under which an interval turns to mud, by semitones; an arranger's table, taken three semitones lower. */
const LOWEST = [0, 49, 48, 45, 43, 43, 44];

function mud({ parts, bars, cps }: Heard, key: Key | null, name: Name): Fault[] {
  // Of a note under its own .hpf() only the overtones are left, and they are not low.
  const low = pitched(parts).filter(({ n }) => n.pitch! < 55 && sounding(n, cps) > 0.12 && !((num(n, "hcutoff") ?? 0) > 2 * hertz(n.pitch!)));
  const pairs = together(low, cps, ({ n: a }, { n: b }) => { // Less than a semitone apart they are one tone that beats, as a gong does, and no chord.
    const far = Math.abs(a.pitch! - b.pitch!), by = far < 0.95 ? 0 : Math.round(far); return by > 0 && by < 7 && Math.min(a.pitch!, b.pitch!) < LOWEST[by]!; });
  const seconds = pairs.reduce((sum, p) => sum + p.seconds, 0);
  if (!pairs.length || seconds < 0.08 * (bars / cps)) return [];
  const worst = pairs.reduce((a, b) => (b.seconds > a.seconds ? b : a)), names = [...new Set(worst.of)].map(name);
  const notes = both([worst.a, worst.b].sort((x, y) => x.pitch! - y.pitch!).map((n) => tone(n.pitch!, key)));
  return [fault("mud", names.length > 1
    ? say`${both(names)} are two basses in one place: ${notes} sound together, and so close and so low that they blur. Keep one of them down there.`
    : say`${names[0]}: ${notes} together are too low to be told apart; down there a chord blurs. An octave up, or only the root and the fifth.`)];
}

function rub({ parts, cps }: Heard, key: Key | null, name: Name): Fault[] {
  const pairs = together(pitched(parts), cps, (a, b) => a.part !== b.part && Math.min(a.n.gain, b.n.gain) > 0.05 && [1, 13, 25].includes(Math.abs(Math.round((a.n.pitch! - b.n.pitch!) * 2) / 2)) && sounding(a.n, cps) > 0.25 && sounding(b.n, cps) > 0.25);
  const by = new Map<string, { parts: [Part, Part]; pairs: Pair[]; seconds: number }>();
  for (const p of pairs) {
    if (p.seconds < 0.25) continue;
    const id = p.of.map((x) => x.id).sort().join("\n"), it = by.get(id);
    if (it) it.pairs.push(p), (it.seconds += p.seconds);
    else by.set(id, { parts: p.of, pairs: [p], seconds: p.seconds });
  }
  const all = pitched(parts), chroma = (n: PartNote) => ((Math.round(n.pitch!) % 12) + 12) % 12;
  /** G7 with a flat ninth has the same two notes, and is a chord: its third says so. */
  const flatNinth = ({ a, b }: Pair) => { const [low, high] = a.pitch! < b.pitch! ? [a, b] : [b, a], third = (chroma(low) + 4) % 12; return high.pitch! - low.pitch! > 2 && all.some(({ n }) => chroma(n) === third && n.from < b.from + 0.05 && n.to > b.from + 0.05); };
  const worst = [...by.values()].map((x) => { const pairs = x.pairs.filter((p) => !flatNinth(p)); return { ...x, pairs, seconds: pairs.reduce((sum, p) => sum + p.seconds, 0) }; }).sort((a, b) => b.seconds - a.seconds)[0];
  if (!worst?.pairs.length) return [];
  const total = Math.min(...worst.parts.map((part) => part.notes.reduce((sum, n) => sum + sounding(n, cps), 0)));
  if (worst.seconds < 0.4 || worst.seconds < 0.08 * total) return [];
  const { a, b, seconds } = worst.pairs.reduce((x, y) => (y.seconds > x.seconds ? y : x));
  return [fault("rub", say`${both(worst.parts.map(name))} may rub: ${tone(a.pitch!, key)} against ${tone(b.pitch!, key)}, a semitone apart for ${show(seconds)} s (${barsSaid(worst.pairs.map((p) => bar(p.b)))}). A guess: it can be the point.`)];
}

function tooFast({ parts, bars, cps }: Heard): Fault[] {
  const kicks = parts.reduce((sum, p) => sum + p.notes.filter((n) => p.kit && wordFor(n.sound, false).word === "kick").length, 0);
  // Four to the floor at 300 BPM, the fastest that play-live-pattern takes, are 5.
  if (cps < 0.95 || (kicks / bars) * cps < 5.05) return [];
  return [fault("tempo", say`The kick comes ${show((kicks / bars) * cps)} times a second. A cycle is a whole bar here, so 120 BPM is setcps(120/60/4), not setcps(120/60).`)];
}

const orbitOf = (n: PartNote) => String(n.controls.orbit ?? 1);

/** The delay belongs to the orbit. What two parts ask of one orbit is given to each in turn. (Rooms ring on side by side: src/strudel/rooms.ts.) */
function shared({ parts, bars, cps }: Heard, _key: Key | null, name: Name): Fault[] {
  const out: Fault[] = [], orbits = new Map<string, { n: PartNote; part: Part }[]>();
  for (const part of parts) for (const n of part.notes) orbits.get(orbitOf(n))?.push({ n, part }) ?? orbits.set(orbitOf(n), [{ n, part }]);
  for (const [, list] of orbits) {
    list.sort((a, b) => a.n.from - b.n.from);
    const wants = (is: (n: PartNote) => boolean, keys: readonly string[], value: (n: PartNote, k: string) => unknown) => {
      const now: Record<string, unknown> = {}, who = new Map<Part, Said>();
      let changes = -1;
      for (const { n, part } of list) {
        if (!is(n)) continue;
        // A feedback of .5 or .55 is the same wish.
        const differs = (a: unknown, b: unknown) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) > (Math.abs(a) < 1 ? 0.08 * Math.abs(a) + 0.01 : 0) : a !== b);
        const changed = keys.filter((k) => value(n, k) !== undefined && differs(value(n, k), now[k]));
        if (changed.length) changes++;
        for (const k of changed) now[k] = value(n, k);
        const own = keys.flatMap((k) => (value(n, k) === undefined ? [] : [say`${ours(k)} ${typeof value(n, k) === "number" ? show(value(n, k) as number) : foreign(value(n, k), 16)}`]));
        if (own.length && !who.has(part)) who.set(part, joined(own, " "));
      }
      return { changes, who };
    };
    const time = (n: PartNote) => num(n, "delaytime") ?? (num(n, "delaysync") ?? 3 / 16) / cps;
    const echo = wants((n) => (num(n, "delay") ?? 0) > 0, ["delaytime", "delayfeedback"], (n, k) => (k === "delaytime" ? Number(time(n).toFixed(3)) : num(n, k) ?? 0.5));
    if (echo.changes > bars / 2 && echo.who.size > 1) out.push(fault("echo", say`One delay, ${echo.who.size} wishes: ${both([...echo.who].map(([p, own]) => say`${name(p)} (${own})`))} share an orbit, so each note resets it for the other. Give each its own .orbit(n).`));
  }
  return out;
}

function echoOffGrid({ parts, cps }: Heard, _key: Key | null, name: Name): Fault[] {
  if (!parts.some((p) => p.kit && p.words.some((w) => ["kick", "snare", "hat"].includes(w)))) return [];
  return parts.flatMap((part) => {
    const synced = part.notes.find((x) => (num(x, "delay") ?? 0) >= 0.2 && (num(x, "delaysync") ?? 0) / cps > 1.001 && num(x, "delaytime") === null);
    if (synced) return [fault("echo", say`${name(part)}: its echo should take ${show(num(synced, "delaysync")! / cps)} s at this tempo, and the delay ends at 1 s, so it falls beside the beat. Half as much .delaysync() fits.`)];
    const n = part.notes.find((x) => (num(x, "delay") ?? 0) >= 0.2 && num(x, "delaytime") !== null);
    if (!n) return [];
    const wanted = num(n, "delaytime")!, time = Math.min(1, wanted);
    if (wanted > 1) return [fault("echo", say`${name(part)}: delaytime ${show(wanted)} is in seconds and stops at 1. .delaysync(3/16) counts in bars.`)];
    const off = Math.min(...[16, 12].map((grid) => Math.abs(time * cps * grid - Math.round(time * cps * grid)) / grid / cps));
    if (off < 0.025 || (num(n, "delayfeedback") ?? 0.5) < 0.2) return [];
    return [fault("echo", say`${name(part)}: its echo comes after ${show(time)} s, ${Math.round(off * 1000)} ms beside the beat's grid at this tempo. .delaysync(3/16) in place of .delaytime() keeps it in time.`)];
  });
}

function duck({ parts }: Heard, _key: Key | null, name: Name): Fault[] {
  const there = new Map<string, Part[]>();
  for (const p of parts) for (const o of new Set(p.notes.map(orbitOf))) there.get(o)?.push(p) ?? there.set(o, [p]);
  return parts.flatMap((part) => {
    const n = part.notes.find((x) => x.controls.duckorbit !== undefined);
    if (!n) return [];
    const targets = [n.controls.duckorbit].flat().map(String), missing = targets.find((t) => !there.has(t));
    if (missing !== undefined) return [fault("duck", say`${name(part)} ducks orbit ${foreign(missing, 12)}, and nobody plays there: put .orbit(${foreign(missing, 12)}) on what should give way.`)];
    if (targets.includes(orbitOf(n)) && (num(n, "postgain") ?? 1) > 0) return [fault("duck", say`${name(part)} ducks orbit ${foreign(orbitOf(n), 12)}, which it plays on itself: it turns itself down with the rest. Put what should give way on another .orbit().`)];
    return [];
  });
}

/** Too low for the speakers most people listen on, with no overtones to hear it by. */
function onlySub({ parts }: Heard, key: Key | null, name: Name): Fault[] {
  const chroma = (n: PartNote) => ((Math.round(n.pitch!) % 12) + 12) % 12;
  return parts.flatMap((part) => {
    const notes = part.notes.filter((n) => n.pitch !== null);
    if (!part.tuned || !notes.length) return [];
    const bare = (n: PartNote) => hertz(n.pitch!) < 62 && !["distort", "shape", "fmi", "crush", "penv", "coarse"].some((k) => num(n, k)) && (/^(sine|sin|z_sine)$/.test(n.sound) || (num(n, "cutoff") ?? Infinity) * 2 ** Math.max(0, num(n, "lpenv") ?? 0) < 110);
    if (share(notes, bare) < 0.6) return [];
    // With the same notes in an instrument that has overtones, it is a sub, and does its work.
    const above = new Set(parts.filter((p) => p !== part && p.tuned).flatMap((p) => p.notes.filter((n) => n.pitch! < 64 && !bare(n)).map((n) => `${Math.round(n.from * 16)} ${chroma(n)}`)));
    if (share(notes, (n) => above.has(`${Math.round(n.from * 16)} ${chroma(n)}`)) > 0.5) return [];
    const low = Math.min(...notes.map((n) => n.pitch!)), high = Math.max(...notes.map((n) => n.pitch!));
    return [fault("sub", say`${name(part)}: a phone or a laptop cannot play it. ${low === high ? tone(low, key) : say`${tone(low, key)}-${tone(high, key)}`} is ${show(hertz(low))}${low === high ? "" : say`-${show(hertz(high))}`} Hz with no overtones. An octave up, or a little .distort(), lets it be heard there too.`)];
  });
}

function twoKicks({ parts, bars, cps }: Heard, _key: Key | null, name: Name): Fault[] {
  const kicks = parts.filter((p) => p.kit).map((part) => ({ part, at: part.notes.filter((n) => wordFor(n.sound, false).word === "kick").map((n) => n.from / cps) })).filter((k) => k.at.length);
  for (const [i, a] of kicks.entries()) for (const b of kicks.slice(i + 1)) {
    const gap = (t: number) => Math.min(...b.at.map((u) => Math.abs(u - t))), gaps = a.at.length * b.at.length > 4e6 ? [] : a.at.map(gap);
    const flam = gaps.filter((g) => g > 0.004 && g < 0.045).length, same = gaps.filter((g) => g <= 0.004).length;
    if (flam > bars / 4) return [fault("kicks", say`${both([name(a.part), name(b.part)])}: two kicks ${show(1000 * middle(gaps.filter((g) => g > 0.004 && g < 0.045)))} ms apart, which is heard as one that stumbles.`)];
    if (same > bars / 4 && same > Math.min(a.at.length, b.at.length) / 4) return [fault("kicks", say`${both([name(a.part), name(b.part)])}: two kicks fall together ${same >= bars ? "every bar" : say`${same} times in ${bars} bars`}. They add up, or cancel each other in the bass. If it is one layered kick, cut the low end of one with .hpf().`)];
  }
  return [];
}

/** Names that Strudel knows and the browser's sound engine does not: SuperDirt's, for people who run one. */
/** Controls that Strudel has and its own sound engine never reads. */
export const UNHEARD: Record<string, string> = Object.fromEntries("accelerate amp chorus fadeTime gate leslie lrate lsize lock degree mtranspose ctranspose stepsPerOctave octaveR overgain overshape panspan pansplay panwidth panorient squiz waveloss expression sustainpedal fshift fshiftnote fshiftphase triode krush kcutoff octer octersub octersubsub ring ringf ringdf xsdelay tsdelay enhance comb scram binshift hbrick lbrick harmonic semitone".split(" ").map((k) => [k, k]));
const INSTEAD: Record<string, string> = { amp: "use .gain()", chorus: "for width, layer .superimpose(x => x.detune(0.1)) or use s('supersaw')", leslie: "use .phaser() or .tremolo()", accelerate: "use .penv() and .pdecay()", squiz: "use .distort() or .crush()", krush: "use .distort()", triode: "use .distort()", ring: "use .fm() with an odd .fmh()", comb: "use a short .delay()", overgain: "use .postgain()" };

function unheard({ parts }: Heard, _key: Key | null, name: Name): Fault[] {
  const found = new Map<string, Part>();
  for (const part of parts) for (const n of part.notes) for (const k of Object.keys(n.controls)) if (Object.hasOwn(UNHEARD, k) && !found.has(k)) found.set(k, part);
  const held: Fault[] = parts.flatMap((part) => {
    const n = part.notes.find((x) => instrumentNamed(x.sound) && ("loop" in x.controls || "loopBegin" in x.controls || "loopEnd" in x.controls));
    return n ? [fault("unheard", say`.loop() on ${name(part)} does nothing: ${sounds(n.sound)} is a recorded player, who holds a note as long as it is written, or lets it die away.`)] : [];
  });
  return held.concat(found.size ? [fault("unheard", say`${both([...found.keys()].map((k) => say`.${ours(k)}()`))} on ${name([...found.values()][0]!)} ${found.size > 1 ? "do" : "does"} nothing in this player: only SuperDirt has ${found.size > 1 ? "them" : "it"}.${joined([...found.keys()].flatMap((k) => (Object.hasOwn(INSTEAD, k) ? [ours(` ${INSTEAD[k]!.replace(/^./, (c) => c.toUpperCase())}.`)] : [])), "")}`)] : []);
}

function outOfHearing({ parts }: Heard, key: Key | null, name: Name): Fault[] {
  return parts.flatMap((part) => {
    const notes = part.notes.filter((n) => n.pitch !== null);
    const out = notes.filter((n) => n.pitch! < 21 || n.pitch! > 105);
    if (part.kit || out.length < notes.length / 2 || !out.length) return [];
    const p = out[0]!.pitch!;
    if (!isHeard(p)) return [fault("range", say`${name(part)}: its notes are far too ${p < 60 ? "low" : "high"} for anybody to hear. Is that number a note?`)];
    return [fault("range", say`${name(part)}: ${tone(p, key)} is ${show(hertz(p))} Hz, ${p < 60 ? "too low" : "so high that few hear it as a note"}. Is an octave wrong?`)];
  });
}

/** The player lets go of the oldest beyond 128; a phone gives up long before. */
function tooMany({ parts, cps }: Heard): Fault[] {
  const edges = parts.flatMap((p) => p.notes.flatMap((n) => { const from = n.from / cps; return [[from, 1], [from + (n.to - n.from) / cps + (num(n, "release") ?? 0), -1]] as [number, number][]; })).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let now = 0, most = 0;
  for (const [, by] of edges) most = Math.max(most, (now += by));
  return most > 90 ? [fault("voices", say`Up to ${most} notes ring at once, long releases counted in. The player drops the oldest beyond 128, and a phone crackles long before that.`)] : [];
}

/** `[a b c]` where `[a b c ~]` was meant: three share the time of four. */
function thirds({ parts }: Heard, _key: Key | null, name: Name): Fault[] {
  const near = (x: number, n: number) => Math.abs(x * n - Math.round(x * n)) < 0.02;
  const straight = (n: PartNote) => near(n.from, 32), third = (n: PartNote) => !straight(n) && near(n.from, 48);
  /** All three struck alike is a roll, and meant: `hh*3`. */
  const roll = (n: PartNote, notes: readonly PartNote[]) => [1 / 12, 1 / 24, 1 / 48].some((d) => [[-d, d], [d, 2 * d], [-2 * d, -d]].some((others) => others.every((o) => notes.some((m) => m.sound === n.sound && m.pitch === n.pitch && Math.abs(m.from - n.from - o) < 1e-3))));
  const all = parts.flatMap((p) => p.notes), odd = all.filter(third).length;
  // Music that has triplets has them all over.
  if (!odd || odd > all.length * 0.12 || share(all, straight) < 0.7) return [];
  const inThirds = parts.map(({ notes }) => {
    const its = notes.filter(third), left = its.filter((n) => !roll(n, notes));
    // Who rolls all through the piece rolls here too, and something has cut it short.
    return new Set(left.length * 4 > its.length ? left.map(bar) : []);
  });
  return parts.flatMap((part, i) => {
    // Three at once do not slip: it is a figure they play together.
    const bars = [...inThirds[i]!].filter((at) => inThirds.filter((theirs) => theirs.has(at)).length < 3), played = part.active.filter(Boolean).length;
    if (!bars.length || bars.length > Math.max(1, played / 3)) return [];
    return [fault("thirds", say`${name(part)} goes in thirds in ${barsSaid(bars)}, and everything else in 16ths. If that is not meant: "[a b c]" is three in the time of one step; a rest makes them four, "[a b c ~]".`)];
  });
}

/** The same said of several parts is said once. */
function once(faults: readonly Fault[], parts: readonly Part[], name: Name): Fault[] {
  const out: Fault[] = [], names = parts.map((p) => name(p).text).sort((a, b) => b.length - a.length);
  const rest = (m: string) => { const who = names.find((n) => m.startsWith(`${n}:`)); return who ? { who, says: m.slice(who.length) } : null; };
  for (const fault of faults) {
    const { who, says } = rest(fault.message) ?? {};
    const same = says && out.find((f) => f.kind === fault.kind && f.message.endsWith(says));
    if (same) same.message = `${same.message.slice(0, -says.length)}, ${who}${says}`;
    else out.push({ ...fault });
  }
  return out;
}

/** An instrument that is told when to play, and not what. */
function noNote({ parts }: Heard, _key: Key | null, name: Name): Fault[] {
  return parts.flatMap((part) => {
    const mute = part.notes.filter((n) => { const { program } = wordFor(n.sound, true); return n.pitch === null && program !== null && program < 112 && !wordFor(n.sound, false).noteless; });
    if (part.kit || mute.length < part.notes.length / 2) return [];
    // `.as('note:velocity')` in single quotes is one control by that name, and nobody reads it.
    const lost = Object.keys(mute[0]!.controls).filter((k) => /^\w+(:\w+)+$/.test(k)).sort();
    if (lost.length) return [fault("note", say`${name(part)}: the tune is lost, and one and the same pitch is played. Its notes went into a control called ${joined(lost.slice(0, 2).map((k) => foreign(k, 40)), " and another called ")}; in double quotes, .as(${foreign(lost[0], 40)}), they are two.`)];
    if (mute.some((n) => typeof n.controls.note === "object" && n.controls.note !== null)) return [fault("note", say`${name(part)}: the tune is lost, and one and the same pitch is played. There is a note() around what already is notes: chord("Dm").voicing() stands by itself.`)];
    return mute.length > 1 ? [fault("note", say`${name(part)}: is given no note, so it plays one and the same pitch. Name one with note("...") or n("...").scale("...").`)] : [];
  });
}

/** Bass, chords and tune in one octave: nobody can be told from the others. */
function oneOctave({ parts }: Heard, key: Key | null): Fault[] {
  const tuned = parts.filter((p) => p.tuned), pitches = tuned.flatMap((p) => p.notes.flatMap((n) => (n.pitch === null ? [] : [n.pitch])));
  const low = pitches.reduce((a, b) => Math.min(a, b), Infinity), high = pitches.reduce((a, b) => Math.max(a, b), -Infinity);
  const together = tuned.some((p) => p.active.some((on, b) => on && tuned.filter((x) => x.active[b]).length > 2));
  if (tuned.length < 3 || !together || high - low > 12) return [];
  return [fault("octave", say`All ${tuned.length} of them play between ${tone(low, key)} and ${tone(high, key)}: no bass below, nothing above, and one hides the other. Move one down by two octaves, or one up.`)];
}

/** Superdough takes a gain below 0, and turns the wave over. */
function upsideDown({ parts }: Heard, _key: Key | null, name: Name): Fault[] {
  return parts.flatMap((part) => (part.notes.some((n) => ["gain", "velocity", "postgain"].some((k) => (num(n, k) ?? 0) < 0))
    ? [fault("below", say`${name(part)}: a gain below 0 is not silence. It plays the wave upside down, and where the same note plays beside it the two take each other away. Silence is 0.`)] : []));
}

const CHECKS = [noNote, muffled, drowned, unheard, slowAttack, upsideDown, tooFast, duck, shared, mud, twoKicks, onlySub, echoOffGrid, outOfHearing, thirds, oneOctave, rub, tooMany];

/** These know only the twelve steps: gongs in pairs that beat against each other are no mistake. */
const TWELVE = new Set<unknown>([mud, rub]);

/** The surest first. */
export const faultsOf = (heard: Heard, key: Key | null, name: Name): Fault[] => once(CHECKS.filter((check) => !heard.ownTuning || !TWELVE.has(check)).flatMap((check) => check(heard, key, name)), heard.parts, name);
