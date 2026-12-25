/**
 * @file Finding a sound by words, and by what it is like: "a dusty kick", "darker than this one".
 *
 * Words for the kind of thing come from kinds.ts, words for its character from what was measured of
 * it, compared with others of its kind: a short gong is longer than a long clap. Nobody listened.
 * What is rare says more than what many are: in "conga percussion" it is the conga that counts.
 * No network and no page: the server uses this as well as the player.
 */
import index from "./index.json" with { type: "json" };
import { kindOf, kindsOf, PLAIN } from "./kinds.js";
import { MEASURE_LENGTH, unpack, type Measures } from "./measures.js";
import { aboutOf, drumsOf, KITS, makerOf } from "./shelf.js";
import { sourceOf, type SourceId } from "./sources.js";

/**
 * `[name, source, measures]`, eleven characters for each variant. Of what is played by notes also the lowest and
 * highest it has (two numbers for all variants, or two for each), and what its notes are like together:
 * semitones above what is written, decibels between its loudest and its softest note, and the cents that one is out of tune.
 * Of a General MIDI name also a letter for each variant: from which soundfont it is.
 */
type Row = [name: string, source: SourceId, measures: string, range?: number[], notes?: [shift: number, uneven: number, sour: number] | 0, fonts?: string];

export interface Found {
  /** For `s()`: `RolandTR808_bd:3`. */
  write: string;
  /** What a person would call it. */
  kind: string;
  /** What sets it apart from others of its kind: "deep", "short". */
  words: string[];
  /** Until it has died away, 5 for five and more; Infinity when it lasts as long as its note. */
  seconds: number;
  /** MIDI number it has by itself; null for a noise, and for an instrument, which has the one that is written. */
  pitch: number | null;
  /** Where the middle of what is heard lies, in Hz. */
  bright: number;
  /** LUFS at a gain of 1. Most lie between -20 and -8; under -35 nobody hears it beside others. */
  loud: number;
  /** Kilobytes to be fetched before its first note sounds: 1 or nothing at all for what is computed, 20 for a drum, a thousand and more for some of VCSL. */
  kilobytes: number;
  /** For an instrument: the lowest and highest note it has a recording for, as they are written. Beyond them it is the nearest one, bent; at strudel.cc a soundfont (`gm_`) is silent there. */
  range: [low: number, high: number] | null;
  /** So many semitones above what is written does it sound: 12 for much of VCSL. */
  shift: number;
  /** Decibels between its loudest and its softest note, where that is more than 12; else 0. */
  uneven: number;
  /** So many cents is one of its notes out of tune, where that is more than 20; else 0. */
  sour: number;
  source: SourceId;
  /** Somebody who could has said that it may be used. */
  licensed: boolean;
  /** Chosen by us: shelf.ts. */
  shelf: boolean;
  /** What we say of it, if it is: how it sounds and what is to be known to play it. */
  about: string | null;
}

/** `peer`: what its place in a kit is called, by which its character is judged: a conga among low toms, if it stands for one. */
interface Entry { row: Row; variant: number; of: number; kinds: string[]; peer: string; m: Measures }

/** An old sampler and a room both leave something behind when a kick is over. Of our own we know which it was. */
const known = (name: string, m: Measures): Measures => (makerOf(name) ? { ...m, ...(name.startsWith("dust_") ? { grain: 0, top: 500 } : { grain: -99, top: 20_000 }) } : m);

let all: Entry[] | undefined;
const entries = (): Entry[] => (all ??= (index as unknown as Row[]).flatMap((row) => {
  const place = kindOf(row[0]);
  if (!place) return [];
  const of = row[2].length / MEASURE_LENGTH;
  return Array.from({ length: of }, (_, variant) => ({ row, variant, of, kinds: kindsOf(row[0], variant)!, peer: place[0]!, m: known(row[0], unpack(row[2].slice(variant * MEASURE_LENGTH, (variant + 1) * MEASURE_LENGTH))) }));
}));

// ------------------------------------------------------------- character

type Trait = "seconds" | "attack" | "bright" | "low" | "tone" | "pitch" | "loud" | "dust";
/** Each on a scale on which equal steps sound about equal. */
const TRAITS: Record<Trait, (m: Measures, kinds: readonly string[]) => number | null> = {
  seconds: (m) => Math.log2(Math.min(m.seconds, 8)), attack: (m) => Math.log2(m.attack), bright: (m) => Math.log2(m.bright), low: (m) => m.low,
  tone: (m) => m.tone, pitch: (m) => m.pitch, loud: (m) => m.loud / 6,
  // Old samplers. Of a kick they left the room and the hiss, where a circuit makes a pure tone: that tells 9 in 10 of them apart in the machines whose
  // making is known. Of everything else they cut the top off, which tells 3 in 4.
  dust: (m, kinds) => (kinds.includes("kick") ? m.grain / 10 : -Math.log2(m.top)),
};
/** One of those steps, for telling how far two sounds are apart. */
const STEP: Record<Trait, number> = { seconds: 1, attack: 2, bright: 0.5, low: 0.3, tone: 0.35, pitch: 7, loud: 2, dust: 1 };

type Wish = Partial<Record<Trait, number>>;
const CHARACTER: Record<string, Wish> = {};
const say = (words: string, wish: Wish) => { for (const word of words.split(" ")) CHARACTER[word] = wish; };
say("dark dull muffled mellow warm round", { bright: -1 });
say("bright crisp sharp brilliant sparkling shiny glassy airy", { bright: 1 });
say("short tight dry choked damped clipped staccato quick", { seconds: -1 });
say("long ringing sustained lingering resonant sustaining", { seconds: 1 });
say("soft gentle slow swelling", { attack: 1, bright: -0.5 });
say("hard snappy clicky percussive", { attack: -1, bright: 0.5 });
say("punchy", { attack: -1, low: 0.7, seconds: -0.3 });
say("deep boomy booming sub heavy fat big huge", { low: 1, bright: -0.5, pitch: -0.5 });
say("thin light small tiny", { low: -1, bright: 0.3 });
say("noisy hissy breathy", { tone: -1 });
say("clear tonal pitched musical pure", { tone: 1 });
say("dusty lofi old vintage gritty crunchy worn", { dust: 1, bright: -0.2 });
say("clean modern", { dust: -1 });
say("high", { pitch: 1, bright: 0.5 });
say("low", { pitch: -1, bright: -0.5 });
say("loud", { loud: 1 });
say("quiet", { loud: -1 });

/** "darker", "punchier", "bigger", "looser": the word itself, and that it was a comparison. */
function character(word: string): { wish: Wish; compared: boolean } | null {
  if (Object.hasOwn(CHARACTER, word)) return { wish: CHARACTER[word]!, compared: false };
  if (!word.endsWith("er")) return null;
  const stem = word.slice(0, -2);
  const plain = [stem, `${stem}e`, stem.replace(/i$/, "y"), stem.replace(/(.)\1$/, "$1")].find((it) => Object.hasOwn(CHARACTER, it));
  return plain ? { wish: CHARACTER[plain]!, compared: true } : null;
}

/** Where a value stands among others, 0 to 1; what has none stands in the middle. */
function ranks(among: readonly Entry[]) {
  const sorted = Object.fromEntries(Object.entries(TRAITS).map(([trait, of]) => [trait, among.map((e) => of(e.m, e.kinds)).filter((v) => v !== null).sort((a, b) => a - b)])) as Record<Trait, number[]>;
  return (trait: Trait, { m, kinds }: Entry): number => {
    const value = TRAITS[trait](m, kinds), all = sorted[trait];
    if (value === null || all.length < 2) return 0.5;
    let below = 0, high = all.length;
    while (below < high) { const at = (below + high) >> 1; if (all[at]! < value) below = at + 1; else high = at; }
    let upTo = below;
    while (upTo < all.length && all[upTo] === value) upTo++;
    return (below + upTo) / 2 / all.length;
  };
}

let everything: ReturnType<typeof ranks> | undefined;
const peers = new Map<string, ReturnType<typeof ranks>>();
/** Among its own kind, or among everything when there are too few of them to compare. */
function among(kind: string): ReturnType<typeof ranks> {
  let own = peers.get(kind);
  if (!own) {
    const same = entries().filter((e) => e.peer === kind);
    peers.set(kind, (own = same.length < 8 ? (everything ??= ranks(entries())) : ranks(same)));
  }
  return own;
}

const OUTER = 0.2;
function wordsFor(e: Entry): string[] {
  const { m } = e, rank = among(e.peer);
  // Struck so softly that there is nothing to say of it.
  if (m.loud < SILENT) return ["as good as silent"];
  const low = (trait: Trait) => rank(trait, e) < OUTER, high = (trait: Trait) => rank(trait, e) > 1 - OUTER;
  return [
    m.loud < HEARD && "hardly audible",
    low("bright") ? "dark" : high("bright") && "bright",
    m.seconds !== Infinity && (low("seconds") ? "short" : high("seconds") && "long"),
    m.low > 0.5 && high("low") && "deep",
    m.tone < 0.6 && high("dust") && !high("bright") && "dusty",
    m.attack > 30 && high("attack") && "slow to speak",
    m.tone > 0.8 && high("tone") ? "clearly pitched" : m.tone < 0.3 && low("tone") && "noisy",
  ].filter((word) => word !== false);
}

/** Under this it is lost beside anything else. */
const HEARD = -35;
const SILENT = -60;

const FONTS: Record<string, SourceId> = { f: "fluid", g: "generaluser" };
/** Whose it is: of a General MIDI name each variant may be from another soundfont. */
const sourceFor = ({ row, variant }: Entry): SourceId => FONTS[row[5]?.[variant] ?? ""] ?? row[1];

const shown = (e: Entry): Found => {
  const [name, , , range, notes] = e.row, source = sourceFor(e), [shift, uneven, sour] = notes || [0, 0, 0], at = range && range.length > 2 ? 2 * e.variant : 0;
  return {
    write: e.of > 1 ? `${name}:${e.variant}` : name, kind: e.kinds[0]!, words: wordsFor(e), seconds: e.m.seconds,
    pitch: range ? null : e.m.pitch, bright: e.m.bright, loud: e.m.loud, kilobytes: Math.round(e.m.kilobytes), range: range ? [range[at]!, range[at + 1]!] : null,
    // Other variants are other recordings, of which one note was heard; that note stands at 60.
    ...(e.variant ? { shift: range && e.m.pitch !== null ? Math.round(e.m.pitch - 60) : 0, uneven: 0, sour: 0 } : { shift, uneven, sour }),
    source: makerOf(name) ?? source, licensed: sourceOf(source).licence !== null, shelf: source === "shelf", about: aboutOf(name),
  };
};

// ----------------------------------------------------------------- names

let named: Map<string, Entry[]> | undefined;
const byName = () => {
  if (!named) {
    named = new Map();
    for (const e of entries()) { const key = e.row[0].toLowerCase(); named.set(key, [...(named.get(key) ?? []), e]); }
  }
  return named;
};

function entryOf(write: string): Entry | null {
  const [, name, number] = /^(.*?)(?::(-?\d+))?$/.exec(write.trim().toLowerCase())!;
  let found = byName().get(name!);
  if (!found && name!.includes("_")) {
    // `TR909_bd`: the short name of a bank is how its long one ends.
    const ends = [...byName().keys()].filter((key) => key.endsWith(name!));
    if (ends.length === 1) found = byName().get(ends[0]!);
  }
  if (!found) return null;
  // Strudel begins again after the last.
  const at = Number(number ?? 0) % found.length;
  return found[at < 0 ? at + found.length : at]!;
}

/** What is known of the sound that `s()` would play: its bank and an underscore before the name, a colon and a number behind it. */
export function aboutSound(write: string): Found | null {
  const entry = entryOf(write);
  return entry && shown(entry);
}

/**
 * For a sound that nobody would hear beside others: one of the same kind that is heard, the nearest in character;
 * null for one that is loud enough, and where there is no other. Much of what VCSL has was struck softly:
 * `s("framedrum")` plays a peak of -56 dB.
 */
export function louderThan(write: string): Found | null {
  const entry = entryOf(write);
  if (!entry || entry.m.loud >= HEARD) return null;
  const heard = entries().filter((e) => e.m.loud > HEARD + 5 && e.peer === entry.peer);
  const near = heard.map((e) => ({ e, far: apart(e.m, entry.m, new Set()) - (e.row === entry.row ? 2 : sourceOf(sourceFor(e)).licence ? 0.5 : 0) })).sort((a, b) => a.far - b.far)[0];
  return near ? shown(near.e) : null;
}

// --------------------------------------------------------------- finding

/** A set of drums, for `.bank()`. */
export interface FoundKit {
  /** `.bank("trio")` */
  write: string;
  /** How it sounds; null for an old machine, of which only the name is known. */
  words: string | null;
  /** What music it is good for. */
  suits: string | null;
  /** What it answers to: `bd`, `sd` and so on. */
  drums: string[];
  licensed: boolean;
}

export interface Search {
  /** When a kit was asked for, or music and nothing that would be one sound of it. */
  kits: FoundKit[];
  sounds: Found[];
  /** Words that meant nothing here. */
  unread: string[];
  /** What was named, a saxophone or an 808, and not only described. */
  named: string[];
}

export interface SearchOptions {
  /** A sound to begin from, as it is written: found are those like it, changed as the words say. */
  like?: string;
  /** 8 */
  most?: number;
}

const SMALL = new Set("a an the some something sound sounds of with and or but for to me i my is it that this than one very more quite really like kind sort please find need want in on at from sample samples no not without use using make play good nice suitable music style song track beat".split(" "));
/** What says of a thing what it is made of, or as if. By itself it stands for the stuff. */
const STUFF: Record<string, string> = { glassy: "glass", wooden: "wood", woody: "wood", metallic: "metal", tinny: "metal" };
const singular = (word: string) => (word.length > 3 ? word.replace(/(?<=ss|sh|ch|x)es$|(?<!s)s$/, "") : word);
/** Words in any script; "cajón" is "cajon". */
const plain = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase().replace(/lo-?\s?fi\b/g, "lofi").replace(/['’"`]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
const phrase = (kind: string) => plain(kind).map(singular).join(" ");

let phrases: Map<string, number> | undefined;
/** Every way to call something, with how many are called so. */
const vocabulary = () => {
  if (!phrases) {
    phrases = new Map();
    for (const e of entries()) for (const p of new Set(e.kinds.map(phrase))) phrases.set(p, (phrases.get(p) ?? 0) + 1);
  }
  return phrases;
};
const rarity = (kind: string) => Math.log2(1 + entries().length / vocabulary().get(kind)!);

/** How far in front each of the plain ones stands, for a word alone. */
const plainly = new Map(Object.entries(PLAIN).map(([word, names]) => [phrase(word), new Map(names.map((name, i) => [name, 0.8 - 0.15 * i]))]));

/** For each kit the music it is looked for with, the nearest first. */
const MUSIC = new Map(KITS.map(({ name, asked }) => [name, asked.split(", ").map(phrase)]));
const ANY_MUSIC = new Set([...MUSIC.values()].flat());
/** And what we say of it: "rusty", "grainy", "light". */
const OWN_WORDS = new Map(KITS.map(({ name, words, suits }) => [name, new Set(plain(`${words} ${suits}`).filter((word) => word.length > 3))]));
const A_KIT = new Set(["kit", "kits", "drum kit", "drum kits", "drumkit", "drums", "drum set", "drum machine", "drum machines", "bank", "banks"]);

/** `boom` of `boom_bd`; nothing where there is none. */
const bankOf = (key: string) => (key.includes("_") ? key.slice(0, key.lastIndexOf("_")) : "");
/** The machines that others have sampled, by bank, each with its drums. */
let old: Map<string, string[]> | undefined;
const oldMachines = () => (old ??= (index as unknown as Row[]).reduce((all, [name, source]) => (source === "machines" ? all.set(bankOf(name), [...(all.get(bankOf(name)) ?? []), name.slice(name.lastIndexOf("_") + 1)]) : all), new Map<string, string[]>()));
/** Whether a bank is that machine: `RolandTR808` and `boom` are the "808". */
const isMachine = (bank: string, machine: string) => bank.toLowerCase().includes(machine) || KITS.some(({ name, like }) => name === bank && like.includes(machine));
const isOf = (key: string, machine: string) => bankOf(key) !== "" && isMachine(bankOf(key), machine);

function read(text: string) {
  const words = plain(text), kinds: string[] = [], stuffs: string[] = [], music: string[] = [], machines: string[] = [], unread: string[] = [], wishes: { wish: Wish; compared: boolean }[] = [];
  const banks = [...oldMachines().keys(), ...KITS.map(({ name }) => name)];
  /** What is no name: how it is to sound, and what nobody here has heard of. */
  const left: string[] = [];
  let kit = false;
  /** Everything that was said is music, or a machine: then a kit is as good an answer as one sound. */
  let onlyMusic = true;
  for (let i = 0; i < words.length;) {
    let took = 0;
    // The longest name first: "electric piano" before "piano", and "steel drums" before "drums".
    for (let n = Math.min(5, words.length - i); n > 0 && !took; n--) {
      const said = words.slice(i, i + n), p = said.map(singular).join(" ");
      const [isKit, isKind, isMusic] = [A_KIT.has(said.join(" ")), vocabulary().has(p), ANY_MUSIC.has(p)];
      if (isKit) kit = true;
      else if (isKind) { kinds.push(p); if (!isMusic) onlyMusic = false; }
      if (isMusic) { music.push(p); const both = !isKind && n === 1 && character(p); if (both) wishes.push(both); }
      if (isKit || isKind || isMusic) took = n;
    }
    if (took) { i += took; continue; }
    const word = words[i++]!, trait = character(word);
    if (SMALL.has(word)) continue;
    if (Object.hasOwn(STUFF, word)) { stuffs.push(word); continue; }
    left.push(word);
    if (trait) wishes.push(trait);
    else if ((word.length > 2 || /\d/.test(word)) && banks.some((bank) => isMachine(bank, word))) machines.push(word);
    else unread.push(word);
  }
  // "Something glassy" is of glass, "a glassy piano" is as clear as glass.
  if (!kinds.length && !kit) kinds.push(...stuffs.splice(0).map((word) => STUFF[word]!)), (onlyMusic &&= !kinds.length || music.length > 0);
  for (const word of stuffs) { const trait = character(word); if (trait) wishes.push(trait); }
  // "A light kit", "something rusty": what we say of a kit ourselves counts, but only when a kit is what they want, for these words may mean anything.
  const ours = new Set(kit ? left.filter((word) => [...OWN_WORDS.values()].some((own) => own.has(word))) : []);
  return { kinds, stuffs: stuffs.map((word) => STUFF[word]!), music, machines, wishes, ours, unread: unread.filter((word) => !ours.has(word)), kit, onlyMusic: onlyMusic && !unread.length && music.length + machines.length > 0 };
}

/** What in a name says that a synthesiser is meant. Most of these are played with a sawtooth and a filter. */
const SYNTHETIC = /moog|analog|synth|saw|acid|303|reese|wobble|juno|jupiter|prophet|super(?=saw|sq|bass|lead)/;
/** Words for a sound that are the name of no sound here. */
const CALLED: Record<string, string> = { reese: "synth bass", wobble: "synth bass", acid: "acid bass", sub: "sub bass", vox: "voice", vocal: "voice", vocals: "voice", riser: "noise", sweep: "noise" };
const LONGEST_NAME = 40, LEAST = 3;
/** What a name that nobody has is made of: `moogbass` ends in a bass, `synth_lead2` is a lead. The words of it that name a thing, in their order. */
function thingsIn(name: string): string {
  return plain(name.slice(0, LONGEST_NAME).replace(/([a-z])(?=[A-Z])/g, "$1 ").replace(/\d+/g, " ")).slice(0, 5).flatMap((word) => {
    if (Object.hasOwn(CALLED, word)) return [CALLED[word]!];
    const is = (part: string) => part.length >= LEAST && vocabulary().has(singular(part));
    if (is(word) || character(word)) return [word];
    // Two words that are one thing, `kickdrum`; else the longest thing at its end, or at its beginning.
    for (let cut = LEAST; cut <= word.length - LEAST; cut++) if (vocabulary().has(`${word.slice(0, cut)} ${singular(word.slice(cut))}`)) return [word.slice(0, cut), word.slice(cut)];
    for (let cut = 1; cut <= word.length - LEAST; cut++) if (is(word.slice(cut))) return [...(Object.hasOwn(CALLED, word.slice(0, cut)) ? [word.slice(0, cut)] : []), word.slice(cut)];
    for (let cut = word.length - 1; cut >= LEAST; cut--) if (is(word.slice(0, cut))) return [word.slice(0, cut)];
    return [];
  }).join(" ");
}

const near = new Map<string, string[]>();
/** What there is that comes near to a name that nobody has, by what the name is made of: three at most, and none when it says nothing. */
export function soundsLike(name: string): string[] {
  const synthetic = SYNTHETIC.test(name.toLowerCase()), things = thingsIn(name), tune = /\b(?:bass|lead)\b/.test(things), text = synthetic && /\bbass\b/.test(things) && !/(?:synth|acid|sub) bass/.test(things) ? things.replace(/\bbass\b/, "synth bass") : things, key = `${synthetic} ${text}`;
  const known = near.get(key);
  if (known) return known;
  const found = text ? findSounds(text, { most: 8 }).sounds.map(({ write }) => write.replace(/:0$/, "")) : [];
  // One of each: `gm_synth_bass_1:1` and `:3` are the same instrument.
  const names = new Set<string>(), one = found.filter((write) => { const of = write.replace(/:\d+$/, ""), fresh = !names.has(of); names.add(of); return fresh; });
  const all = [...new Set([...(synthetic && (tune || !text) ? ["sawtooth"] : []), ...one])].slice(0, 3);
  if (near.size > 200) near.clear();
  near.set(key, all);
  return all;
}

/** How well each kit of ours suits what was said, for those that do. */
function suited({ music, machines, ours }: Pick<ReturnType<typeof read>, "music" | "machines" | "ours">): Map<string, number> {
  return new Map(KITS.flatMap(({ name }): [string, number][] => {
    const own = MUSIC.get(name)!;
    let much = machines.filter((machine) => isMachine(name, machine)).length * 3 + 0.5 * [...ours].filter((word) => OWN_WORDS.get(name)!.has(word)).length;
    for (const p of music) { const at = own.indexOf(p); if (at >= 0) much += 2 - at / own.length; }
    return much ? [[name, much]] : [];
  }));
}

const GENERAL = ["trio", "punch", "boom", "garage"], MOST_KITS = 3;

function kitsFor(asked: ReturnType<typeof read>, fits: Map<string, number>): FoundKit[] {
  if (!asked.kit && !asked.onlyMusic) return [];
  const best = Math.max(0, ...fits.values()), ours = [...fits].filter(([, much]) => much > 0.4 * best).sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const theirs = asked.machines.length ? [...oldMachines()].filter(([bank]) => asked.machines.every((machine) => isMachine(bank, machine))) : [];
  // Any kit: then four that are far from each other.
  const names = ours.length || theirs.length || asked.kinds.length ? ours.slice(0, MOST_KITS) : GENERAL;
  return [
    ...names.map((name): FoundKit => { const { words, suits } = KITS.find((it) => it.name === name)!; return { write: `.bank("${name}")`, words, suits, drums: Object.keys(drumsOf(name)), licensed: true }; }),
    ...theirs.slice(0, MOST_KITS).map(([bank, drums]): FoundKit => ({ write: `.bank("${bank}")`, words: null, suits: null, drums, licensed: false })),
  ];
}

const TAKEN_APART: Trait[] = ["seconds", "attack", "bright", "low", "tone", "pitch"];
/** How far two sounds are apart, in steps; `but` leaves out what is to change. */
function apart(a: Measures, b: Measures, but: ReadonlySet<Trait>): number {
  let sum = 0, n = 0;
  for (const trait of TAKEN_APART) {
    if (but.has(trait)) continue;
    const [x, y] = [TRAITS[trait](a, []), TRAITS[trait](b, [])];
    if (x === null || y === null) { if (x !== y) (sum += 1), n++; continue; }
    sum += Math.min(4, ((x - y) / STEP[trait]) ** 2);
    n++;
  }
  return Math.sqrt(sum / Math.max(1, n));
}

export function findSounds(text: string, { like, most = 8 }: SearchOptions = {}): Search {
  const asked = read(text), { kinds, stuffs, machines, wishes, unread } = asked, fits = suited(asked);
  // "Metal" is a music and a stuff. Of a sound it says what it is made of.
  const near = suited({ ...asked, music: asked.music.filter((it) => !kinds.includes(it)) }), nearest = Math.max(1, ...near.values());
  const model = like === undefined ? null : entryOf(like), things = [...kinds, ...machines], kits = like === undefined ? kitsFor(asked, fits) : [];
  if (like !== undefined && !model) unread.push(like);
  if (!model && !kinds.length && (asked.kit || (!machines.length && !wishes.length))) return { kits, sounds: [], unread, named: things };

  const wanted = new Map<Trait, number>();
  for (const { wish } of wishes) for (const [trait, much] of Object.entries(wish) as [Trait, number][]) wanted.set(trait, (wanted.get(trait) ?? 0) + much);

  const weights = kinds.map(rarity), whole = weights.reduce((a, b) => a + b, 0);
  // The more of what was asked for it is, the better; what is called so first is meant before what may be called so.
  const kindred = (e: Entry): number => {
    if (!kinds.length) return model ? (e.kinds[0] === model.kinds[0] ? 1 : e.kinds.some((k) => k !== "synth" && model.kinds.includes(k)) ? 0.5 : 0) : 1;
    const own = e.kinds.map(phrase);
    return kinds.reduce((sum, kind, i) => { const found = own.indexOf(kind), at = found > 0 && own[0]!.endsWith(` ${kind}`) ? 0 : found; return sum + (at < 0 ? 0 : weights[i]! * (1 - Math.min(0.3, at * 0.1))); }, 0) / whole;
  };
  let candidates = entries().map((e) => ({ e, kin: kindred(e) })).filter(({ e, kin }) => kin > 0 && e !== model
    && machines.every((machine) => isOf(e.row[0].toLowerCase(), machine)));
  const bestKin = Math.max(...candidates.map(({ kin }) => kin));
  if (kinds.length > 1) candidates = candidates.filter(({ kin }) => kin > bestKin - 0.35);
  if (!candidates.length) return { kits, sounds: [], unread, named: things };

  const rank = ranks(candidates.map(({ e }) => e));
  const changing = new Set(wanted.keys());
  const scored = candidates.map(({ e, kin }) => {
    let score = kin;
    if (model) {
      score -= 0.6 * apart(e.m, model.m, changing);
      for (const [trait, much] of wanted) {
        const [x, y] = [TRAITS[trait](e.m, e.kinds), TRAITS[trait](model.m, model.kinds)];
        const moved = x === null || y === null ? 0 : ((x - y) / STEP[trait]) * Math.sign(much);
        // Clearly more, and not another thing altogether.
        score += Math.abs(much) * (moved < 0.25 ? -1.5 + Math.max(-1, moved) : 0.5 - 0.15 * Math.max(0, moved - 2));
      }
    } else if (wanted.size) {
      let sum = 0, weight = 0;
      for (const [trait, much] of wanted) { const r = rank(trait, e); sum += Math.abs(much) * (much > 0 ? r : 1 - r); weight += Math.abs(much); }
      score += 1.5 * (sum / (weight || 1));
    }
    // From seven decibels above the softest that anybody hears, down to that.
    if (!(wanted.get("loud")! < 0)) score -= Math.min(1, Math.max(0, (HEARD + 7 - e.m.loud) / 7));
    // The ride of the kit that is right for jazz; the snare that is of wood.
    score += (0.6 * (near.get(bankOf(e.row[0])) ?? 0)) / nearest + 0.4 * stuffs.filter((stuff) => e.kinds.includes(stuff)).length;
    const plain = Math.max(0, ...kinds.map((kind) => plainly.get(kind)?.get(e.variant ? `${e.row[0]}:${e.variant}` : e.row[0]) ?? 0));
    return { e, score: score + (plain || (e.row[1] === "shelf" ? 0.3 : sourceOf(sourceFor(e)).licence ? 0.12 : 0)) };
  }).sort((a, b) => b.score - a.score || a.e.variant - b.e.variant);

  // Not eight of the same drum: two at most of one name, unless there is nothing else.
  const taken = new Map<string, number>(), first: Entry[] = [], rest: Entry[] = [];
  for (const { e } of scored) {
    const n = taken.get(e.row[0]) ?? 0;
    taken.set(e.row[0], n + 1);
    (n < 2 ? first : rest).push(e);
    if (first.length >= most) break;
  }
  return { kits, sounds: [...first, ...rest].slice(0, most).map(shown), unread, named: things };
}
