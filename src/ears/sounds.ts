/** @file Whether the player has a sound of this name, and which one was probably meant. */
import { isOwnName } from "../core/own-name.js";
import strudelSounds from "../shared/data/strudel-sounds.json" with { type: "json" };
import { TTS_SAMPLE_PREFIX } from "../shared/tts.js";
import { INSTRUMENT_SOUNDS, STUDIO_BANK } from "../strudel/instrument-names.js";
import { aboutSound, soundsLike } from "../strudel/sounds/find.js";
import { drumsOf, KITS, shelfSounds } from "../strudel/sounds/shelf.js";

const { samples, gm, synths, drumBanks } = strudelSounds as unknown as Record<"samples" | "gm" | "synths" | "drumBanks", string[]>;
/** Strudel looks sounds up without regard to capitals. */
const known = new Map([...samples, ...gm, ...synths, ...INSTRUMENT_SOUNDS, ...Object.keys(shelfSounds)].map((name) => [name.toLowerCase(), name]));
const banks = new Map([...drumBanks, ...KITS.map((k) => k.name)].map((name) => [name.toLowerCase(), name]));
/** What each bank has. The short names (`TR909`) come from a list that is only fetched by the player: they are read by how the long ones end. */
const kits = new Map(KITS.map((k) => [k.name, Object.keys(drumsOf(k.name))]));
for (const name of samples) { const at = /^[A-Z0-9][A-Za-z0-9]*(?=_)/.exec(name)?.[0].toLowerCase(); if (at && banks.has(at)) kits.set(at, [...(kits.get(at) ?? []), name.slice(at.length + 1).toLowerCase()]); }
const kitOf = (bank: string): string[] | undefined => { const ends = [...kits.keys()].filter((k) => k.endsWith(bank)); return kits.get(bank) ?? (ends.length === 1 ? kits.get(ends[0]!) : undefined); };

/** What people and models call things that Strudel calls something else. */
const MEANT: Record<string, string> = {
  kick: "bd", drum: "bd", bass_drum: "bd", bassdrum: "bd", snare: "sd", sn: "sd", hat: "hh", closedhat: "hh", ch: "hh", openhat: "oh", openhh: "oh",
  rimshot: "rim", rs: "rim", crash: "cr", ride: "rd", tom: "mt", lowtom: "lt", hightom: "ht", shaker: "sh", perc: "rim", noise: "white",
  bass: "darkbass", double_bass: "upright_bass", french_horn: "horn", sax: "alto_sax", saxophone: "alto_sax", pad: "gm_pad_warm", epiano: "rhodes", organ: "comboorgan", handpan: "hang", steeldrum: "gm_steel_drums", steel_drum: "gm_steel_drums", harpsi: "gm_harpsichord",
  pluck: "gm_pizzicato_strings", bell: "gm_tubular_bells", bells: "gm_tubular_bells", superpiano: "piano", supersquare: "square", gm_electric_piano_1: "gm_epiano1", gm_electric_piano_2: "gm_epiano2",
  "808": "boom_bd", "808bd": "boom_bd", "808bass": "boom_bass", "909": "punch_bd", arpy: "gm_kalimba", amen: "drumloop",
};

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length]!;
}

/** `far`: how many letters may be others. */
function nearest(name: string, among: Iterable<string>, far = Math.min(3, Math.ceil(name.length / 4))): string | undefined {
  let best: string | undefined, least = far + 1;
  for (const other of among) {
    if (Math.abs(other.length - name.length) >= least) continue;
    const d = distance(name, other);
    if (d < least) (best = other), (least = d);
  }
  return best;
}

/** What was measured of a sound; null where nobody did. Its name may be anything that a pattern says, and that is no sound of ours. */
const measured = (sound: string) => {
  const about = /^[\w:.#-]+$/.test(sound) ? aboutSound(sound) : null;
  // A hundredth of a second of nothing: its file was not there when it was measured. That is not known, and not silent.
  return about && about.loud < -60 && about.seconds <= 0.02 ? null : about;
};

/** Decibels at a gain of 1. */
export const loudnessOf = (sound: string): number | null => measured(sound)?.loud ?? null;

/**
 * Semitones that it sounds above what is written, whole octaves. In VCSL's files middle C is often called C3, and Strudel
 * reads C4. An organ whose lowest stop is measured an octave down still plays the note that is written.
 */
export function octavesOf(sound: string): number {
  const about = measured(sound);
  return about?.source === "vcsl" && (about.shift === 12 || about.shift === 24) ? about.shift : 0;
}

export interface Missing { sound: string; /** What to write in its place. */ instead?: string }

/** Whether the player has it, for a sound's full name. Quicker than to ask what was meant. */
export const isOurs = (s: string): boolean => known.has(s.toLowerCase()) || isOwnName(s) || s.startsWith(TTS_SAMPLE_PREFIX) || ["-", "~", "_"].includes(s);

/** Null when the player has it. */
export function missing(s: string, bank?: string): Missing | null {
  const name = s.toLowerCase();
  if (s.startsWith(TTS_SAMPLE_PREFIX) || ["-", "~", "_"].includes(s)) return null;
  if (bank) {
    const sound = `${bank}:${s}`, id = bank.toLowerCase();
    if (id === STUDIO_BANK) return known.has(`${id}_${name}`) ? null : { sound, instead: `one of its own: ${INSTRUMENT_SOUNDS.filter((it) => it.startsWith(id)).map((it) => it.slice(id.length + 1)).join(" ")}` };
    if (!banks.has(id)) { const like = nearest(id, banks.keys()); return { sound, ...(like && { instead: `.bank('${banks.get(like)}')` }) }; }
    const has = kitOf(id), meant = MEANT[name];
    if (!has || has.includes(name)) return null;
    return { sound, instead: meant && has.includes(meant) ? meant : `one of its own: ${has.join(" ")}` };
  }
  if (known.has(name) || isOwnName(s)) return null;
  // A slip of the finger first, then what the name says, and only then what merely looks like it.
  const like = MEANT[name] ?? (known.has(`gm_${name}`) ? `gm_${name}` : undefined) ?? (name.length > 4 ? nearest(name, known.keys(), 1) : undefined);
  if (like) return { sound: s, instead: known.get(like) ?? like };
  const near = soundsLike(s), other = near.length ? null : nearest(name, known.keys(), Math.min(3, Math.floor(name.length / 5)));
  return { sound: s, ...(near.length ? { instead: near.length > 1 ? `${near.slice(0, -1).join(", ")} or ${near.at(-1)}` : near[0]! } : other ? { instead: known.get(other) ?? other } : {}) };
}
