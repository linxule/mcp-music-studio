/**
 * @file The shelf: kits, instruments, places and rooms chosen by us, to reach for first. Each begins
 * at once, is as loud as others of its kind and on the note it is asked for.
 *
 * The files stand at an address of ours, in the form that Strudel reads: strudel.json there is the
 * same list with one recording for each sound, so a pattern that uses them plays at strudel.cc too, after
 * `samples('https://music-studio.linxule.com/sounds/1/strudel.json')`. What our player does with the
 * others is in playing.ts. How they were cut: scripts/sounds/.
 */
import { noteNameToMidi } from "../../shared/hap-number.js";
import { DEFAULT_SHARE_ORIGIN } from "../../shared/share-url.js";
import files from "./shelf.json" with { type: "json" };
import type { SourceId } from "./sources.js";
import { whoseIs } from "./whose.js";

/** The number goes up when a file changes: browsers keep them for a year. */
export const SHELF_URL = `${DEFAULT_SHARE_ORIGIN}/sounds/1/`;

/**
 * The ways a sound is played, `:0`, `:1` and so on; an instrument has them note by note. Each is a
 * file, or several: `trio/sd-0-3x2.flac` stands for three layers from soft to loud with two takes
 * of each, `trio/sd-0-11.flac` to `trio/sd-0-32.flac`.
 */
export const shelf: Readonly<Record<string, string[] | Record<string, string[]>>> = files;

/** The files behind one of them: layers from soft to loud, each with its takes. */
export function takesOf(written: string): string[][] {
  const [, before, layers, takes, ending] = /^(.*-)(\d)x(\d)(\.\w+)$/.exec(written) ?? [];
  if (!before) return [[written]];
  return Array.from({ length: Number(layers) }, (_, layer) => Array.from({ length: Number(takes) }, (_, take) => `${before}${layer + 1}${take + 1}${ending}`));
}

/** For who can only play one: the first take of the loudest layer, which an ordinary hit is. */
export const plain = (own: (typeof shelf)[string]): string[] | Record<string, string[]> => {
  const one = (ways: readonly string[]) => ways.map((written) => takesOf(written).at(-1)![0]!);
  return Array.isArray(own) ? one(own) : Object.fromEntries(Object.entries(own).map(([note, ways]) => [note, one(ways)]));
};

/** For `samples()`: each sound with its files, or an instrument with the files of each note. */
export const shelfSounds: Readonly<Record<string, string[] | Record<string, string[]>>> = Object.fromEntries(Object.entries(shelf).map(([name, own]) => [name, plain(own)]));

export const midiOf = (note: string): number => noteNameToMidi(note)!;

export interface Kit {
  /** For `.bank()`. */
  name: string;
  /** How it sounds, in a few words. */
  words: string;
  /** What it is good for. */
  suits: string;
  /** What people call a machine of this kind: who asks for an "808" finds it. */
  like: readonly string[];
  /** The music it is looked for with, the nearest first, and what else one may call it. */
  asked: string;
}

/** A beat keeps its balance when it changes from one to another. Where layersOf() says so, a soft hit is another recording. */
export const KITS: readonly Kit[] = [
  {
    name: "boom", like: ["808", "tr808"], asked: "hip hop, trap, rap, drill, electro, miami bass, phonk, footwork, cloud rap, r b, slow jam, dancehall, baile funk, eighties, drum machine, electronic", suits: "hip-hop, trap, electro, slow and spacious music",
    words: "our 808, computed from its circuits: a deep round kick on G (bd:1 short, bd:3 ringing for seconds, bd:4 in the red), a snare half tone and half noise, thin metal, the cowbell",
  },
  { name: "punch", like: ["909", "tr909"], asked: "techno, house, trance, edm, rave, acid, club, dance, hardcore, gabber, disco, electro, minimal, drum and bass, dnb, synthwave, industrial techno, eurodance, drum machine, electronic", words: "hard, forward and a little dirty, with bright grainy cymbals; bd:4 is the most distorted", suits: "house, techno, anything that has to drive" },
  { name: "tin", like: ["cr78"], asked: "bossa nova, bossa, dub, lounge, indie pop, bedroom pop, reggae, synth pop, new wave, krautrock, cha cha, lullaby, easy listening, seventies, retro, rhythm box, drum machine", words: "small, dry and polite, a rhythm box beside a home organ; with tambourine and guiro", suits: "bossa, dub, quiet songs, indie pop" },
  { name: "dust", like: ["sp1200", "mpc"], asked: "lo-fi, lofi hip hop, boom bap, trip hop, downtempo, chill, chillhop, jazz rap, vaporwave, hip hop, jungle, drum and bass, old school, soul, beats, sampler, dusty", words: "dull, grainy and warm: the other three through an old sampler in a small room", suits: "lo-fi, boom bap, anything that should sound found and not made" },
  { name: "trio", like: [], asked: "jazz, acoustic, live, real drums, drummer, swing, bebop, reggae, soul, ballad, singer songwriter, folk, country, gospel, neo soul, motown, r b, funk, waltz, blues, bossa nova", words: "a jazz drummer with sticks in a club-sized room, light and open; sd:1 rimshot, sd:2 a buzz, sd:3 a flam, hh:1 the foot, rd:1 the bell, rd:2 a flat ride", suits: "jazz, soul, singer-songwriters, anything that breathes" },
  { name: "garage", like: [], asked: "rock, blues, indie, punk, metal, heavy metal, grunge, hard rock, garage rock, alternative, shoegaze, ska, funk, country, pop, acoustic, live, real drums, drummer", words: "big, old and loud, a 24-inch kick and rusty cymbals; sd:1 rimshot, sd:2 brush, cr:1 a china", suits: "rock, blues, indie" },
  { name: "hands", like: [], asked: "latin, salsa, samba, rumba, cumbia, son, afro cuban, flamenco, arabic, arab, middle eastern, belly dance, african, afrobeat, merengue, world, unplugged, folk, percussion, hand percussion, hand drums, acoustic", words: "a circle of people: cajón for kick and snare, congas for the toms, claves, castanets, maracas, egg shaker, tambourine; perc:0 to :2 a darbuka (doom, tak, pa), :3 :4 bongos, :5 a stopped conga", suits: "Latin and Arab rhythms, unplugged songs, a second layer over any other kit" },
  { name: "opera", like: [], asked: "beijing opera, peking opera, chinese, china, asian, opera, drama, theatre, cinematic, gongs", words: "Beijing opera: the big gong falling in pitch (bd), the sharp drum (sd), the small gong rising (hh, louder as perc:0), cymbals (cr, oh)", suits: "drama, accelerations, single strokes in silence" },
  { name: "junk", like: [], asked: "industrial, trash, trash can, garbage, scrap, found sound, found objects, junkyard, street, bucket, stomp, experimental, metal", words: "a yard at night: dumpsters, trash cans, rails, tin cans, a grill, bottles", suits: "industrial, Tom Waits, percussion that is not drums" },
  { name: "sun", like: [], asked: "glitch, idm, science fiction, sci fi, space, solar, nasa, experimental, electro, minimal, ambient", words: "made of the solar wind as spacecraft measured it: short dry kick, ticks, hiss, explosions; perc:0 a zap, perc:2 a whistler", suits: "glitch, electro, science" },
];

export interface Thing {
  /** What it is called, first what one would say. */
  say: string;
  /** How it sounds, and what is to be known to play it. */
  words: string;
}

/** Everything on the shelf that is not a kit. Played by notes, if nothing else is said. */
export const THINGS: Readonly<Record<string, Thing>> = {
  boom_bass: { say: "808 bass, sub bass, synth bass, bass, synth", words: "the 808 kick in tune, C1 to C3; :0 round, :1 warm, also heard on a phone, :2 in the red. It rings: write .cut(1)" },
  darkbass: { say: "electric bass, bass guitar, bass", words: "dark and round, B0 to D4" },
  rhodes: { say: "Rhodes, electric piano, piano, keys", words: "a stage piano: bells when soft, bark when hard" },
  parlour: { say: "honky-tonk piano, saloon piano, ragtime piano, ragtime, old piano, piano, keys", words: "an old player piano, a little out of true" },
  comboorgan: { say: "transistor organ, combo organ, organ, keys", words: "a Polish transistor organ, all stops out: thin, bright, sixties. Held as long as its note" },
  zither: { say: "Hungarian zither, zither, plucked, strings", words: "steel strings, sweet and long, from G4 up" },
  twang: { say: "twang guitar, electric guitar, guitar, plucked, strings", words: "a hollow electric guitar, clean" },
  erhu: { say: "erhu, 二胡, Chinese fiddle, fiddle, bowed, strings", words: "two strings and snakeskin, a voice that nearly speaks, D4 to G#5. Held as long as its note" },
  hang: { say: "hang, handpan, mallets, metal", words: "a hang in D minor, A3 to D5; the notes of its own scale sound best" },
  glasses: { say: "glasses of water, glass, bells", words: "glasses of water, struck, B4 to F6" },
  aah: { say: "voices singing ah, voices, choir, voice", words: "men below, women above, A2 to C6. Held as long as its note" },
  ooh: { say: "voices singing oo, voices, choir, voice", words: "men below, women above, softer than aah, A2 to C6. Held as long as its note" },
  angelpad: { say: "clouds, drone, pad, ambient, synth", words: "five long clouds by Switch Angel, 6 to 15 seconds, all with the notes of C minor" },
  tabla: { say: "tabla, hand drum, drum", words: "eight strokes: :0 to :4 the high drum (na, tin, tun, tuut, tuh), :5 to :7 the low one, :7 sliding" },
  jawharp: { say: "jaw harp, jew's harp, mouth harp, twang", words: "thirteen boings of one player, :0 to :12" },
  mouth: { say: "mouth, mouth pop, lips, whistle, beatbox", words: ":0 to :3 a finger out of a cheek (a kick at .speed(.7)), :4 lips bubbling, :5 a whistle" },
  drumloop: { say: "drum loop, breakbeat, break, loop, drums", words: "two bars each by Eshan Khadaroo, for .loopAt(2) or .slice(16, …): :0 :1 at 100 beats a minute, :2 80, :3 84, :4 110, :5 120" },
  staplegun: { say: "staple gun, tool, workshop, snare", words: "four shots of compressed air into wood; it makes a fine snare" },
  workshop: { say: "workshop, machine, saw, factory, noise", words: "a joinery: :0 a planer, :1 a pendulum saw, :2 a circular saw, :3 a compressor" },
  frogs: { say: "frogs, animal, night, nature", words: "chorus frogs, :1 spadefoot toads, 12 seconds" },
  wolves: { say: "wolves howling, wolves, animal, night, nature", words: "a pack in Yellowstone, 12 seconds" },
  elk: { say: "elk bugling, elk, animal, nature", words: "a call that climbs like a flute and ends in a grunt" },
  solarwind: { say: "solar wind, space, drone, noise", words: "spacecraft data made audible: :0 the hum of the turning sun, :1 a dawn chorus, :2 lion roars, :3 a storm" },
  chapel: { say: "chapel, church, room, reverb", words: "a stone chapel, computed wall by wall, six and a half seconds: .ir('chapel').room(1)" },
  concerthall: { say: "concert hall, hall, room, reverb", words: "a small concert hall in Detmold: .ir('concerthall').room(1)" },
};

/** Sung, bowed, or with a bellows: these last as long as their notes. */
export const HELD: ReadonlySet<string> = new Set(["erhu", "aah", "ooh", "comboorgan"]);
/** The answer of a room to one clap, for `.ir()`; not to be played by itself. */
export const ROOMS: ReadonlySet<string> = new Set(["chapel", "concerthall"]);

const kitOf = (name: string) => (Object.hasOwn(THINGS, name) ? undefined : KITS.find((kit) => name.startsWith(`${kit.name}_`)));
/** A drum under the name of the kit that it lies with: `hands_sh` for the shaker that the `trio` has borrowed. */
export function homeOf(name: string): string {
  const own = kitOf(name) && shelf[name], [, kit, drum] = (Array.isArray(own) && /^(\w+)\/(\w+)-/.exec(own[0]!)) || [];
  return kit ? `${kit}_${drum}` : name;
}
/** What a sound of the shelf is cut from; null for one that is not on it. */
export const makerOf = (name: string): SourceId | null => (Object.hasOwn(shelf, name) ? whoseIs(name) : null);
/** What we say of it; of a drum, what we say of its kit. */
export const aboutOf = (name: string): string | null => (Object.hasOwn(THINGS, name) ? THINGS[name]!.words : (kitOf(name)?.words ?? null));

/** Whether a soft stroke is another recording: of a drum, or of anything that a kit has. */
export const answersToForce = (name: string): boolean => Object.values(shelf[name] ?? {}).flat().some((written) => takesOf(written).length > 1);

/** What a kit has: `bd`, `sd` and so on, with how many ways there are to hit each. */
export function drumsOf(kit: string): Record<string, number> {
  const prefix = `${kit}_`;
  return Object.fromEntries(Object.entries(shelf).filter(([name]) => name.startsWith(prefix) && !Object.hasOwn(THINGS, name)).map(([name, own]) => [name.slice(prefix.length), Object.keys(own).length]));
}
