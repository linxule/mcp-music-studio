/**
 * @file search-music-docs: answers from Strudel's own reference, in the version the player has, and
 * from our guides. Nothing is fetched.
 *
 * Pure, and only for the servers: the reference must not end up in a widget.
 */
import others from "../shared/data/strudel-names.json" with { type: "json" };
import reference from "../shared/data/strudel-reference.json" with { type: "json" };
import { STRUDEL_GUIDES } from "../strudel-guide.js";
import { IREAL_VOICING_SUFFIXES } from "../shared/harmony.js";
import { missing, octavesOf } from "../ears/sounds.js";
import { findSounds } from "../strudel/sounds/find.js";
import { ASKED, HOW_TO } from "../shared/strudel-asked.js";
import { listed, quoted, theirs } from "../shared/theirs.js";

interface Entry {
  name: string;
  also?: string[];
  says?: string;
  takes?: string[][];
  keys?: string[][];
  examples?: string[];
  tags?: string[];
  not?: string;
}

/** Enough to be about what was asked, when nothing else is. */
const LEAST = 3;

interface Doc {
  kind: "function" | "how-to" | "guide";
  /** What it is called, in lower case: asked for by name, it comes first. */
  names: string[];
  /** Words, and how much each says about what this is. */
  words: Map<string, number>;
  length: number;
  text: string;
  /** Seldom what is meant: who asks here asks about music, and what is drawn, filmed and jammed uses many of the same words. Nor what does nothing here. */
  beside?: boolean;
}

/** What Strudel documents and this player has no sound or device for. */
const NOT_HERE: Record<string, string> = {
  superdirt: "Does nothing in this player: only SuperDirt, the sound engine of TidalCycles, has it.",
  osc: "Does nothing in this player: it sends to other programs over OSC.",
  motion: "Not in this player. For a phone's tilt see get-strudel-guide, topic 'interactive'.",
  midi: "Needs a MIDI device and a browser that gives the page access to it; a chat may not.",
};

const NOISE = new Set("a an and are as at be by can do does for from get give how i if in into is it its make me my need not of on one or over please should so some strudel that the their them then there this to use used using want way what when which with without you your pattern patterns function functions each one two another other several same play plays playing played write put set change make makes making thing things something work works exist argument arguments parameter parameters syntax mean meaning different".split(" "));

/** One form for `chords`, `chord`; `swung` stays: how people say things is in strudel-asked.ts. */
const stem = (word: string) => word.length < 4 ? word : word.replace(/ies$/, "y").replace(/(?<=[aeiouy].*)(?:ing|ed|es|s|ly|er)$/, "").replace(/(.)\1$/, "$1").replace(/e$/, "");

/** `swingBy` is `swingby`, `swing` and `by`. */
function wordsOf(text: string): string[] {
  const out: string[] = [];
  for (const [word] of text.matchAll(/[\p{L}\p{N}_#]+/gu)) {
    const parts = word.split(/_|(?<=[a-z])(?=[A-Z])/);
    for (const part of parts.length > 1 ? [word, ...parts] : parts) {
      const lower = part.toLowerCase();
      if (lower && !NOISE.has(lower)) out.push(stem(lower));
    }
  }
  return out;
}

function docOf(kind: Doc["kind"], names: string[], text: string, fields: [text: string, weight: number][]): Doc {
  const words = new Map<string, number>();
  let length = 0;
  for (const [field, weight] of fields) {
    const some = wordsOf(field);
    length += some.length;
    for (const word of some) words.set(word, (words.get(word) ?? 0) + weight);
  }
  return { kind, names: names.map((n) => n.toLowerCase()), words, length, text };
}

/** What is one for each channel, and says nothing of it. */
const PER_ORBIT = new Set(["delay", "delaytime", "delaysync", "delayfeedback", "djf"]), ROOMS = new Set(["room", "roomsize", "roomfade", "roomlp", "roomdim", "iresponse", "irspeed", "irbegin"]);
const ORBIT_NOTE = "An orbit has one of these for all the parts on it. A part that wants other settings than the rest needs a channel of its own: .orbit(2).";
const ROOM_NOTE = "Each room rings on beside the others. At strudel.cc an orbit has one, and a new size cuts the old one off: a piece for there gives each room its own .orbit(2).";

const MOST_EXAMPLES = 2, MOST_SECTION = 1400;

function functionDoc(e: Entry): Doc {
  const { name, also = [], says = "", takes = [], keys = [], examples = [], not } = e;
  const lines = [`## .${name}(${takes.map(([of]) => of).join(", ")})${also.length ? `, also ${also.join(", ")}` : ""}`.replace(" .(", " (")];
  if (not) lines.push(NOT_HERE[not]!);
  if (says) lines.push(says.replace(/\{@link (?:\w+#)?(\w+)\}/g, "$1"));
  if (PER_ORBIT.has(name)) lines.push(ORBIT_NOTE);
  if (ROOMS.has(name)) lines.push(ROOM_NOTE);
  lines.push(...takes.filter(([, about]) => about).map(([of, about]) => `- ${of}: ${about}`));
  if (keys.length) lines.push(`Settings: ${keys.map(([of, about]) => `${of}${about ? ` (${about})` : ""}`).join("; ")}`);
  // The shortest ones show the thing itself.
  const shown = [...examples].sort((a, b) => a.length - b.length).slice(0, MOST_EXAMPLES);
  if (!not) lines.push(...shown.map((code) => `\`\`\`\n${code}\n\`\`\``));
  return { beside: Boolean(not), ...docOf("function", [name, ...also], lines.join("\n"), [
    [name, 6], [also.join(" "), 5], [ASKED[name] ?? "", 5], [e.tags?.join(" ") ?? "", 1], [says, 2], [[...takes, ...keys].flat().join(" "), 1], [examples.join(" "), 0.3],
  ]) };
}

const BESIDE = new Set(["stage", "film", "interactive", "debugging", "hydra", "visuals"]);

/** The guides, cut at their headings. A section under a heading of its own says which topic it is from. */
function* sections(): Generator<Doc> {
  for (const [topic, guide] of Object.entries(STRUDEL_GUIDES)) {
    if (topic === "gallery") continue;
    const [title = "", ...rest] = guide.split(/^(?=## )/m);
    for (const part of [title, ...rest]) {
      const [heading = "", ...body] = part.trim().split("\n"), text = body.join("\n").trim();
      if (text.length < 40) continue;
      const cut = text.length > MOST_SECTION ? `${text.slice(0, text.lastIndexOf("\n", MOST_SECTION))}\n[...]` : text;
      yield { beside: BESIDE.has(topic), ...docOf("guide", [], `## From get-strudel-guide, topic '${topic}': ${heading.replace(/^#+ /, "")}\n${cut}`, [[heading, 4], [topic, 2], [text, topic === "sounds" ? 3 : 1]]) };
    }
  }
}

let index: { docs: Doc[]; found: Map<string, number>; usual: number } | undefined;
function theIndex() {
  if (index) return index;
  const docs = [
    ...(reference.entries as Entry[]).map(functionDoc),
    ...HOW_TO.map(({ asked, says, code }) => docOf("how-to", [], `## ${says}${code ? `\n\`\`\`\n${code}\n\`\`\`` : ""}`, [[asked, 5], [says, 2], [code ?? "", 0.3]])),
    docOf("how-to", [], `## Every chord name that .voicing() knows\nAny other is silent. After the root (C, F#, Bb): nothing or M for major, and ${[...IREAL_VOICING_SUFFIXES].filter((s) => s && s !== "M" && !s.startsWith("-") && !s.includes("^")).join(" ")}, with a major seventh ${[...IREAL_VOICING_SUFFIXES].filter((s) => s.includes("^") && !s.startsWith("-")).join(" ")}. Not maj7 but ^7, not dim but o, not sus4 but sus, not C/E: write the bass as a part of its own.`, [["chord symbol symbols names supported known list spelling half diminished silent unknown sound maj7 dim sus4 slash", 5]]),
    ...sections(),
  ];
  const found = new Map<string, number>();
  for (const { words } of docs) for (const word of words.keys()) found.set(word, (found.get(word) ?? 0) + 1);
  return (index = { docs, found, usual: docs.reduce((n, d) => n + d.length, 0) / docs.length });
}

/** Best first. BM25, with a word in a name worth more than one in an example. */
export function rank(query: string): { doc: Doc; score: number; named: boolean }[] {
  const { docs, found, usual } = theIndex(), asked = [...new Set(wordsOf(query))];
  const said = new Set(query.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []);
  const called = new Set((query.match(/\.[A-Za-z]\w*|\b[a-z]\w*(?=\()|\b[a-z]+[A-Z]\w*/g) ?? []).map((n) => n.replace(".", "").toLowerCase()));
  // `struct vs mask`, `the chunk function`, `delay delaytime delayfeedback`: names too, though they look like words.
  const about = /\bvs\b|\beffects?\b|\bfunctions?\b|\bparameters?\b|\barguments?\b|\bsyntax\b/i.test(query);
  // `say(`, `onFrame(`: they work and have no entry, so the text that shows how they are called comes first.
  const shown = [...called].filter((n) => OTHERS.has(n)).map((n) => new RegExp(`\\b${n}\\(`, "i"));
  const scored = docs.map((doc) => {
    let score = shown.some((call) => call.test(doc.text)) ? 12 : 0;
    for (const word of asked) {
      const weight = doc.words.get(word);
      if (!weight) continue;
      const rare = Math.log(1 + (docs.length - found.get(word)! + 0.5) / (found.get(word)! + 0.5));
      score += (rare * weight * 2.2) / (weight + 1.2 * (0.6 + (0.4 * doc.length) / usual));
    }
    const says = doc.names.some((n) => said.has(n) && !NOISE.has(n)), named = doc.names.some((n) => called.has(n)) || (says && (about || said.size === 1));
    return { doc, score: score * (says ? 1.25 : 1) * (doc.beside ? 0.7 : 1), named };
  });
  return scored.filter(({ score, named }) => score > 0 || named).sort((a, b) => Number(b.named) - Number(a.named) || b.score - a.score);
}

const OTHERS = new Set(others.map((n) => n.toLowerCase()));
const NAMES = new Set([...(reference.entries as Entry[]).flatMap((e) => [e.name, ...(e.also ?? [])]), ...others].map((n) => n.toLowerCase()));
/** `acidenv is not defined`, `.wobble(4)`: names that nothing in the player has. */
function strangers(query: string): string[] {
  const said = [...query.matchAll(/(?:\.|\b)([A-Za-z][A-Za-z0-9]{2,})(?=\(| is not (?:defined|a function))/g)].map(([, name]) => name!);
  return [...new Set(said)].filter((name) => !NAMES.has(name.toLowerCase()) && !JAVASCRIPT.has(name));
}
const JAVASCRIPT = new Set("Math map filter forEach log console floor round random document window const function stack setcps samples note sound".split(" "));

const NOTES = ["c", "c#", "d", "eb", "e", "f", "f#", "g", "ab", "a", "bb", "b"];
const noteName = (midi: number) => `${NOTES[Math.round(midi) % 12]}${Math.floor(Math.round(midi) / 12) - 1}`;

/** What one does to a sound. `mute` asks how, though a trumpet of that name is there; `muted trumpet` and `a mute sound` ask for one. */
const DOES = /\b(?:effects?|rolls?|chop\w*|slic\w+|cut\w*|revers(?:e|ing)|mut(?:e|ing)|staccato|legato|louder|softer|quieter|slower|faster|distort(?:ion)?|overdrive|tremolo|vibrato|echo(?:es)?|delay|reverb|pan(?:ning)?|filter|leslie|chorus|phaser|flanger|swing|how)\b/i;
/** A question about the music, though a sound is in it: `why does the bass sound muddy`. */
const WHY = /\b(?:why|how|does|do|is|are|too|muddy|mud|boomy|harsh|fix|make)\b/i;

/** `a dusty kick`, `harpsichord sound`: the question is for a sound, when nearly every word of it is about one. */
function soundsFor(query: string, isFunction: boolean): string | null {
  const { kits, sounds: all, unread, named } = findSounds(query, { most: 7 }), forOne = /\b(?:sounds?|samples?|instruments?|kits?|noises?)\b/i.test(query);
  // The break of 1969 has an owner; we name loops of our own.
  const sounds = all.filter((s) => s.write !== "brk").slice(0, 6);
  if ((!sounds.length && !kits.length) || WHY.test(query) || (DOES.test(query) && !/\bsounds?\b|\binstruments?\b/i.test(query))) return null;
  // `808` and `latin percussion` are understood to the last word.
  if (!unread.length && isFunction) return null;
  // `sad saxophone`: the one we know is meant, and the other word says how it should sound. Not in `arpeggiate piano`: that is something to do.
  const doing = unread.some((word) => wordsOf(word).some((w) => theIndex().docs.some((doc) => doc.names.length && doc.words.has(w))));
  if (unread.length && !((named.length || kits.length) && !doing && (unread.length === 1 || (forOne && unread.length === 2)) && wordsOf(query).length <= 5)) return null;
  const told = new Set(kits.map(({ words }) => words)), about = (words: string | null) => { if (!words || told.has(words)) return ""; told.add(words); return `. ${words.replace(/^./, (c) => c.toUpperCase())}`; };
  const lines = sounds.map((s) => `- s("${s.write}")  ${[s.kind, ...s.words, ...(s.range ? [`${noteName(s.range[0])} to ${noteName(s.range[1])}`] : Number.isFinite(s.seconds) ? [`${s.seconds.toFixed(1)} s`] : []), ...(octavesOf(s.write) ? [`plays ${octavesOf(s.write) === 12 ? "an octave" : "two octaves"} above what you write`] : []), `${Math.round(s.loud)} dB`].join(", ")}${about(s.about)}`);
  const lost = unread.length ? ` ${listed(unread)} said nothing about a sound.` : "";
  const sets = kits.map(({ write, words, suits, drums, licensed }) => `- ${write}  ${words ? `${words.replace(/^./, (c) => c.toUpperCase())}. For ${suits}` : `the old machine: ${drums.join(" ")}`}${licensed ? "" : ". Nobody has said that its samples may be used"}`);
  return [
    ...(sets.length ? [`## Kits that fit, best first\nFor s("bd sd hh ...").bank("..."); ours answer to every drum, each as loud as in the others.${lines.length ? "" : lost}\n${sets.join("\n")}`] : []),
    ...(lines.length ? [`## Sounds that fit, best first\nMeasured, not listened to; loudness at a gain of 1, where a plain bd has -10 dB and +6 dB is twice the gain.${lost}\n${lines.join("\n")}`] : []),
  ].join("\n\n");
}

/** Pages of strudel.cc that explain at length, as its table of contents had them on 23 December 2026, and what they are asked for. For a model that can read the web. */
const PAGES: readonly (readonly [title: string, path: string, about: string])[] = [
  ["First Sounds", "workshop/first-sounds", "begin start beginner drums rhythm sound tutorial workshop"], ["First Notes", "workshop/first-notes", "notes melody numbers letters scale beginner"],
  ["First Effects", "workshop/first-effects", "effects filter vowel gain envelope beginner"], ["Pattern Effects", "workshop/pattern-effects", "rev jux add ply off"],
  ["Samples", "learn/samples", "samples sampler load import own file github url freesound shabda pitched"], ["Synths", "learn/synths", "synth oscillator waveform noise additive fm wavetable zzfx vibrato"],
  ["Audio Effects", "learn/effects", "effect filter envelope reverb delay distortion compressor phaser panning orbit sidechain duck dynamics"], ["MIDI & OSC", "learn/input-output", "midi osc mqtt hardware synthesizer daw ableton clock cc controller output"],
  ["Input Devices", "learn/input-devices", "gamepad keyboard midi input controller"], ["Device Motion", "learn/devicemotion", "phone tilt motion accelerometer gyroscope"],
  ["Mini-Notation", "learn/mini-notation", "mini notation brackets angle rest elongation euclid polymeter syntax string"], ["Visual Feedback", "learn/visual-feedback", "visual pianoroll scope spiral punchcard highlight color draw"], ["Hydra", "learn/hydra", "hydra shader video visual background"],
  ["Creating Patterns", "learn/factories", "cat seq stack arrange polymeter silence create"], ["Time Modifiers", "learn/time-modifiers", "slow fast early late euclid rev iter ply segment swing cpm tempo"], ["Signals", "learn/signals", "signal sine saw perlin rand mouse continuous lfo"],
  ["Random Modifiers", "learn/random-modifiers", "random choose degrade sometimes chance probability seed"], ["Conditional Modifiers", "learn/conditional-modifiers", "when every lastof chunk mask struct reset pick condition"], ["Accumulation", "learn/accumulation", "superimpose layer off echo stut"],
  ["Tonal Functions", "learn/tonal", "chord voicing scale transpose root key harmony"], ["Stepwise Functions", "learn/stepwise", "stepwise pace timecat expand contract tour zip"], ["Xenharmonic Functions", "learn/xen", "tuning xenharmonic microtonal edo cents ratio"],
  ["Pitch", "understand/pitch", "pitch frequency hertz octave cents"], ["Cycles", "understand/cycles", "cycle cps cpm bpm tempo metre bar time signature"], ["Voicings", "understand/voicings", "voicing voice leading dictionary chord"], ["Pattern Alignment", "technical-manual/alignment", "alignment add squeeze reset restart keep mix combine"],
  ["Coding syntax", "learn/code", "syntax javascript function comment variable quote error"], ["Recipes", "recipes/recipes", "recipe arpeggio breakbeat wavetable chop example how"], ["Strudel vs Tidal", "learn/strudel-vs-tidal", "tidal tidalcycles haskell superdirt difference"], ["FAQ", "learn/faq", "question licence record export help offline"],
];

/** Where strudel.cc itself says most about it. */
function nearestPage(query: string): string {
  const said = wordsOf(query), score = (about: string) => { const own = new Set(wordsOf(about)); return said.filter((w) => own.has(w)).length; };
  const [best] = [...PAGES].map((page) => ({ page, n: score(`${page[0]} ${page[2]}`) })).sort((a, b) => b.n - a.n);
  const [title, path] = best && best.n ? best.page : ["Recipes", "recipes/recipes"];
  return `The nearest page of Strudel's own site: ${title}, https://strudel.cc/${path}/`;
}

const MOST_CHARS = 3600, MOST_RESULTS = 6, ENOUGH = 0.45;

export function searchStrudel(query: string): string {
  const ranked = rank(query), sounds = soundsFor(query, Boolean(ranked[0]?.named)), best = Math.max(0, ...ranked.map((r) => r.score));
  if (best < LEAST && !ranked[0]?.named) {
    if (sounds) return sounds;
    // One word may be the name of a sound, as from another player.
    const name = /^\s*([\w-]{3,40})\s*$/.exec(query)?.[1], near = name && missing(name)?.instead;
    if (near) return `The player has no sound called ${quoted(name, 40)}. Near it: ${near}. For others ask by what they are like ("dusty kick"), or read get-strudel-guide, topic 'sounds'.`;
    return `Nothing in Strudel's reference or our guides is about ${quoted(query, 100)}. Ask in English for a function (duckorbit) or for what it should do (sidechain the bass to the kick), or read a topic of get-strudel-guide: 'patterns', 'effects', 'sounds', 'mini-notation'. ${nearestPage(query)}`;
  }
  const out: string[] = strangers(query).slice(0, 3).map((name) => `${theirs(name, 40)} is not in the reference of Strudel ${reference.strudelReplVersion}: perhaps somebody's own function from another piece, made with register(). What comes nearest:`);
  if (sounds) out.push(sounds);
  let length = sounds?.length ?? 0;
  for (const { doc, score, named } of ranked.slice(0, 20)) {
    if (out.length === MOST_RESULTS) break;
    if (!named && score < best * ENOUGH) break;
    if (length && length + doc.text.length > MOST_CHARS) continue;
    out.push(doc.text);
    length += doc.text.length;
  }
  return out.join("\n\n");
}

export const STRUDEL_REFERENCE_VERSION = reference.strudelReplVersion;
