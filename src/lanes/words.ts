/** @file A sound's name in a word, and who in the band plays it. */
import { GM_PROGRAM_SOUNDS } from "../shared/gm-sounds";
import { DRUMS } from "../sound/gm";
import { labelOf, shortName } from "../stage/labels";
import { instrumentNamed } from "../strudel/instrument-names";

export interface Word {
  word: string;
  /** Who plays it: a General MIDI program, 128 for the kit, null for what nobody can be drawn with. */
  program: number | null;
  /** On the kit: the drum's General MIDI key. */
  key?: number;
  /** On the kit: struck with the tip, and written with a cross. */
  cross?: boolean;
}

/** From the top of the staff to its foot, as a drummer's part is written. */
const KIT: [is: RegExp, word: string, key: number, cross?: boolean][] = [
  [/^(cr|crash|clash2?|sus_cymbal2?)$/, "crash", 49, true],
  [/^(rd|ride)$/, "ride", 51, true],
  [/^oh$/, "open hat", 46, true],
  [/^(hh|hihat|hat)$/, "hat", 42, true],
  [/^(sh|shaker(_.*)?|cabasa|maracas)$/, "shaker", 70, true],
  [/^(tb|tambourine\d?|sleighbells)$/, "tamb", 54, true],
  [/^triangles$/, "triangle", 81, true],
  [/^(cb|cowbell)$/, "cowbell", 56, true],
  [/^(agogo)$/, "agogo", 67, true],
  [/^(woodblock|clave|slitdrum)$/, "block", 76, true],
  [/^(perc|guiro|vibraslap|ratchet|slapstick|anvil|brakedrum|strumstick)$/, "perc", 76, true],
  [/^(cp|clap)$/, "clap", 39, true],
  [/^(rim|.*_rim)$/, "rim", 37, true],
  [/^(sd|sn|snare|snare_(hi|low|modern))$/, "snare", 38],
  [/^(ht|tom_(stick|mallet))$/, "high tom", 50],
  [/^(mt|tom2_(stick|mallet))$/, "mid tom", 47],
  [/^(bongo|conga|darbuka|framedrum)$/, "hand drum", 47],
  [/^lt$/, "low tom", 41],
  [/^(s?bd|kick|bassdrum\d|cajon)$/, "kick", 36],
];
export const KIT_ORDER = KIT.map(([, word]) => word);

/** Recorded instruments that are not named after General MIDI. */
const RECORDED: [is: RegExp, word: string, program: number][] = [
  [/^(piano1?|steinway|kawai)$/, "piano", 0],
  [/^fmpiano$/, "piano", 4],
  [/^glockenspiel$/, "glock", 9],
  [/^vibraphone/, "vibes", 11],
  [/^(marimba|balafon)/, "marimba", 12],
  [/^xylophone/, "xylophone", 13],
  [/^(tubularbells|handbells|handchimes)/, "bells", 14],
  [/^psaltery/, "psaltery", 15],
  [/^(organ|pipeorgan)/, "organ", 19],
  [/^harmonica/, "harmonica", 22],
  [/^(harp|folkharp)$/, "harp", 46],
  [/^timpani/, "timpani", 47],
  [/^sax/, "sax", 65],
  [/^(recorder|super64)/, "recorder", 74],
  [/^ocarina/, "ocarina", 79],
  [/^dantranh/, "dan tranh", 107],
  [/^kalimba/, "kalimba", 108],
];
const SYNTHS: [is: RegExp, word: string, program: number][] = [
  [/^(square|sqr|z_square|pulse)$/, "square", 80],
  [/^(sawtooth|saw|z_sawtooth)$/, "saw", 81],
  [/^supersaw$/, "supersaw", 81],
  [/^(triangle|tri|z_triangle)$/, "triangle", 82],
  [/^(sine|sin|z_sine|z_tan)$/, "sine", 82],
];
/** Shorter than their instrument is called elsewhere: the margin is narrow. */
const SHORT: Record<string, string> = { vibraphone: "vibes", glockenspiel: "glock", "steel drums": "steel" };
const NOISE = /^(white|pink|brown|crackle|z_noise)$/;

const programs = new Map<string, number>();
GM_PROGRAM_SOUNDS.forEach((name, program) => { if (!programs.has(name)) programs.set(name, program); });

const seen = new Map<string, Word>();

/** `gm_epiano1`, `RolandTR909_bd`, `sawtooth`. `pitched`: it is played at a pitch, so a sound nobody knows is still a keyboard's. */
export function wordFor(sound: string, pitched: boolean): Word {
  const id = `${sound}\n${pitched}`;
  let word = seen.get(id);
  if (!word) seen.set(id, (word = find(sound, pitched)));
  return word;
}

function find(sound: string, pitched: boolean): Word {
  if (sound.startsWith("say_")) return { word: "voice", program: null };
  if (NOISE.test(sound)) return { word: "noise", program: null };
  const program = instrumentNamed(sound)?.program ?? programs.get(sound);
  if (program !== undefined) {
    const long = shortName(labelOf(program)).toLowerCase();
    return { word: SHORT[long] ?? long, program };
  }
  const plain = [sound, sound.replace(/^[^_]+_/, "")];
  for (const name of plain) for (const [is, word, key, cross] of KIT) if (is.test(name)) return { word, program: DRUMS, key, ...(cross && { cross }) };
  for (const [is, word, program] of [...RECORDED, ...SYNTHS]) if (is.test(sound)) return { word, program };
  return { word: sound.replace(/^(?:gm|[A-Z][A-Za-z]*\d*)_(?=.)/, "").replaceAll("_", " ").trim() || sound, program: pitched ? 81 : null };
}
