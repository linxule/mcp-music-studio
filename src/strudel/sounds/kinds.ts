/**
 * @file What a person would call each sound that the player knows.
 *
 * The first word is what we say; those after it are what somebody may ask for. A word that stands
 * for many of them ("metal", "bells", "drum") finds them all.
 */

import { homeOf, THINGS } from "./shelf.js";
import { STROKES } from "./strokes.js";

/** The endings of a drum machine's sounds: `RolandTR808_bd`. The kit that has no bank uses them too. */
const DRUMS: Record<string, string> = {
  bd: "kick, bass drum, kick drum, drum",
  sd: "snare, snare drum, drum",
  hh: "closed hat, hi-hat, hihat, hat, closed hihat, closed hi-hat, cymbal, metal",
  oh: "open hat, hat, hi-hat, hihat, open hihat, open hi-hat, cymbal, metal",
  cp: "clap, handclap, hands",
  rim: "rimshot, rim, side stick, sidestick, cross stick, wood",
  lt: "low tom, floor tom, tom, drum",
  mt: "middle tom, mid tom, tom, drum",
  ht: "high tom, tom, drum",
  cr: "crash, cymbal, metal", sp: "splash, cymbal, metal",
  rd: "ride, cymbal, metal",
  cb: "cowbell, bell, metal",
  sh: "shaker, maracas, cabasa",
  tb: "tambourine, jingle",
  perc: "percussion, drum, hit",
  misc: "odd sound, percussion, hit",
  fx: "effect, noise",
  brk: "break, breakbeat, loop, drum loop",
};

const NAMED: Record<string, string> = {
  // VCSL
  ballwhistle: "referee's whistle, whistle", trainwhistle: "train whistle, whistle", siren: "siren, effect",
  bassdrum1: "concert bass drum, bass drum, kick, drum", bassdrum2: "big bass drum, bass drum, kick, drum", bongo: "bongo, hand drum, drum", conga: "conga, hand drum, drum",
  darbuka: "darbuka, hand drum, drum", framedrum: "frame drum, hand drum, drum", cajon: "cajon, hand drum, box, wood, drum",
  snare_modern: "snare, snare drum, drum", snare_hi: "high snare, snare, drum", snare_low: "low snare, snare, drum", snare_rim: "snare rimshot, rimshot, rim, snare",
  timpani: "timpani, kettledrum, drum", timpani_roll: "timpani roll, roll, drum", timpani2: "timpani, kettledrum, drum",
  tom_mallet: "tom with a mallet, tom, drum", tom_stick: "tom, drum", tom_rim: "tom rim, rim, tom", tom2_mallet: "tom with a mallet, tom, drum", tom2_stick: "tom, drum", tom2_rim: "tom rim, rim, tom",
  recorder_alto_stacc: "short alto recorder, recorder, flute, wind", recorder_alto_vib: "alto recorder, recorder, flute, wind", recorder_alto_sus: "alto recorder, recorder, flute, wind",
  recorder_bass_stacc: "short bass recorder, recorder, flute, wind", recorder_bass_vib: "bass recorder, recorder, flute, wind", recorder_bass_sus: "bass recorder, recorder, flute, wind",
  recorder_soprano_stacc: "short soprano recorder, recorder, flute, wind", recorder_soprano_sus: "soprano recorder, recorder, flute, wind",
  recorder_tenor_stacc: "short tenor recorder, recorder, flute, wind", recorder_tenor_vib: "tenor recorder, recorder, flute, wind", recorder_tenor_sus: "tenor recorder, recorder, flute, wind",
  ocarina_small_stacc: "short small ocarina, ocarina, flute, wind", ocarina_small: "small ocarina, ocarina, flute, wind", ocarina: "ocarina, flute, wind", ocarina_vib: "ocarina with vibrato, ocarina, flute, wind",
  pipeorgan_loud_pedal: "loud organ pedal, church organ, organ, bass", pipeorgan_loud: "loud pipe organ, church organ, organ", pipeorgan_quiet_pedal: "quiet organ pedal, church organ, organ, bass", pipeorgan_quiet: "quiet pipe organ, church organ, organ",
  organ_4inch: "small renaissance organ, renaissance organ, organ", organ_8inch: "renaissance organ, organ", organ_full: "full renaissance organ, renaissance organ, organ",
  harmonica: "harmonica, mouth organ, reed, wind", harmonica_soft: "soft harmonica, harmonica, reed, wind", harmonica_vib: "harmonica with vibrato, harmonica, reed, wind",
  super64: "chromatic harmonica, harmonica, reed, wind", super64_acc: "accented chromatic harmonica, harmonica, reed, wind", super64_vib: "chromatic harmonica with vibrato, harmonica, reed, wind",
  didgeridoo: "didgeridoo, drone, wind",
  saxello: "saxello, soprano sax, saxophone, sax, wind", saxello_stacc: "short saxello, soprano sax, saxophone, sax, wind", saxello_vib: "saxello with vibrato, soprano sax, saxophone, sax, wind",
  sax: "tenor sax, saxophone, sax, wind", sax_stacc: "short tenor sax, saxophone, sax, wind", sax_vib: "tenor sax with vibrato, saxophone, sax, wind",
  harp: "concert harp, harp, plucked, strings", folkharp: "folk harp, harp, plucked, strings", strumstick: "strumstick, dulcimer, plucked, strings",
  dantranh: "dan tranh, Vietnamese zither, zither, guzheng, koto, plucked, strings", dantranh_tremolo: "dan tranh tremolo, Vietnamese zither, zither, tremolo, strings", dantranh_vibrato: "dan tranh with vibrato, Vietnamese zither, zither, koto, plucked, strings",
  kawai: "grand piano, piano, keys", steinway: "Steinway grand piano, grand piano, piano, keys", piano: "grand piano, piano, keys",
  psaltery_pluck: "plucked psaltery, psaltery, zither, plucked, strings", psaltery_spiccato: "short bowed psaltery, psaltery, strings", psaltery_bow: "bowed psaltery, psaltery, bowed, strings",
  clavisynth: "synthetic clavinet, clavinet, keys", fmpiano: "FM electric piano, electric piano, epiano, rhodes, keys", piano1: "synthetic piano, electric piano, epiano, keys",
  wineglass: "wine glass, glass, bell", wineglass_slow: "slowly rubbed wine glass, wine glass, glass, pad",
  agogo: "agogo, cowbell, bell, metal", anvil: "anvil, metal, hit", brakedrum: "brake drum, metal, hit", balafon_hard: "hard balafon, balafon, wood, mallets", balafon_soft: "soft balafon, balafon, wood, mallets", balafon: "balafon, wood, mallets",
  belltree: "bell tree, bells, chimes, metal", cabasa: "cabasa, shaker", clap: "clap, handclap, hands", clash: "clash cymbals, cymbal, crash, metal", clash2: "clash cymbals, cymbal, crash, metal",
  clave: "claves, clave, wood", cowbell: "cowbell, bell, metal", fingercymbal: "finger cymbals, cymbal, bell, metal", flexatone: "flexatone, metal, effect",
  gong: "gong, tam-tam, metal", gong2: "gong, tam-tam, metal", guiro: "guiro, scrape, wood", glockenspiel: "glockenspiel, bells, mallets, metal", handbells: "hand bells, bells, metal", handchimes: "hand chimes, chimes, bells, metal",
  hihat: "hi-hat, hat, hihat, cymbal, metal",
  kalimba: "Kenyan kalimba, kalimba, thumb piano, mbira, plucked", kalimba2: "Tanzanian kalimba, kalimba, thumb piano, mbira, plucked", kalimba3: "Zimbabwean mbira, kalimba, thumb piano, mbira, plucked", kalimba4: "Zimbabwean mbira, kalimba, thumb piano, mbira, plucked", kalimba5: "Mozambican mbira, kalimba, thumb piano, mbira, plucked",
  marimba: "marimba, wood, mallets", marktrees: "mark tree, chimes, bells, metal", oceandrum: "ocean drum, sea, waves, noise", ratchet: "ratchet, scrape, wood",
  shaker_large: "large shaker, shaker", shaker_small: "small shaker, shaker", slapstick: "slapstick, whip, clap, wood", sleighbells: "sleigh bells, bells, jingle, metal", slitdrum: "slit drum, wood, drum",
  sus_cymbal: "suspended cymbal, cymbal, crash, metal", sus_cymbal2: "suspended cymbal, cymbal, crash, metal", tambourine: "tambourine, jingle", tambourine2: "tambourine, jingle", triangles: "triangle, bell, metal",
  tubularbells: "tubular bells, church bells, bells, metal", tubularbells2: "tubular bells, church bells, bells, metal",
  vibraphone: "vibraphone, vibes, mallets, metal", vibraphone_soft: "soft vibraphone, vibraphone, vibes, mallets, metal", vibraphone_bowed: "bowed vibraphone, vibraphone, bowed, pad, metal",
  vibraslap: "vibraslap, rattle, wood", woodblock: "woodblock, wood",
  xylophone_hard_pp: "soft xylophone, xylophone, wood, mallets", xylophone_hard_ff: "loud xylophone, xylophone, wood, mallets", xylophone_medium_ff: "loud xylophone, xylophone, wood, mallets", xylophone_medium_pp: "soft xylophone, xylophone, wood, mallets", xylophone_soft_pp: "soft xylophone, xylophone, wood, mallets", xylophone_soft_ff: "loud xylophone, xylophone, wood, mallets",
  // Dirt-Samples, as far as the player lists them
  casio: "Casio keyboard, keys, toy", crow: "crow, bird, animal, nature", insect: "insect, cricket, animal, nature", wind: "wind, weather, noise, nature", jazz: "jazz drum hit, drum, hit", metal: "metal hit, metal, hit", east: "taiko and other eastern drums, taiko, drum", space: "space sound, effect, sci-fi", numbers: "spoken number, voice, speech, counting",
  // Mridangam, by its strokes
  ...Object.fromEntries(["gumki", "ka", "nam", "ta", "ki", "dhin", "na", "chaapu", "dhum", "ardha", "thom", "dhi", "tha"].map((stroke) => [stroke, `mridangam stroke "${stroke}", mridangam, Indian drum, tabla, hand drum, drum`])),
  // The one sound that the list of drum machines gives no ending
  OberheimDMX_: "timbale, percussion, drum",
  // Made as they sound
  sine: "sine wave, sine, sub, pure tone, wave", triangle: "triangle wave, soft synth, wave, synth", square: "square wave, chiptune, 8-bit, wave, synth", sawtooth: "sawtooth wave, saw, wave, synth",
  supersaw: "supersaw, trance lead, saw, lead, synth", pulse: "pulse wave, wave, synth", sbd: "synthesised kick, kick, bass drum, drum", bytebeat: "bytebeat, glitch, 8-bit", white: "white noise, noise", pink: "pink noise, noise", brown: "brown noise, noise, rumble", crackle: "crackle, vinyl, dust, noise",
  zzfx: "game effect, chiptune, 8-bit, effect", z_sine: "game sine, chiptune, 8-bit, synth", z_sawtooth: "game saw, chiptune, 8-bit, synth", z_triangle: "game triangle, chiptune, 8-bit, synth", z_square: "game square, chiptune, 8-bit, synth", z_tan: "game tan, chiptune, 8-bit, synth", z_noise: "game noise, chiptune, 8-bit, noise",
  // Recorded for the sheet music
  violin: "violin, fiddle, bowed, strings", viola: "viola, bowed, strings", cello: "cello, bowed, strings", contrabass: "double bass, contrabass, bowed, bass, strings",
  violin_pizz: "plucked violin, pizzicato, violin, plucked, strings", viola_pizz: "plucked viola, pizzicato, viola, plucked, strings", cello_pizz: "plucked cello, pizzicato, cello, plucked, strings",
  contrabass_pizz: "plucked double bass, upright bass, double bass, pizzicato, bass, strings", upright_bass: "upright bass, double bass, plucked, jazz bass, bass", strings: "string section, orchestra, ensemble, bowed, strings", pizzicato: "plucked string section, pizzicato, plucked, strings",
  flute: "flute, wind", oboe: "oboe, reed, wind", clarinet: "clarinet, reed, wind", bassoon: "bassoon, reed, wind", soprano_sax: "soprano sax, saxophone, sax, wind", alto_sax: "alto sax, saxophone, sax, wind",
  trumpet: "trumpet, brass", horn: "French horn, horn, brass", trombone: "trombone, brass", tuba: "tuba, brass, bass", guitar: "classical guitar, acoustic guitar, guitar, plucked, strings", xylophone: "xylophone, wood, mallets",
};

/** What General MIDI calls something in its own way. The rest is named by its name: `gm_tenor_sax`. */
const GM: Record<string, string> = {
  piano: "piano, grand piano, keys", epiano1: "electric piano, epiano, rhodes, wurlitzer, keys", epiano2: "FM electric piano, electric piano, epiano, dx7, keys", harpsichord: "harpsichord, keys, plucked", clavinet: "clavinet, funk, keys", celesta: "celesta, bells, keys", glockenspiel: "glockenspiel, bells, mallets, metal",
  music_box: "music box, bells, toy", vibraphone: "vibraphone, vibes, mallets, metal", marimba: "marimba, wood, mallets", xylophone: "xylophone, wood, mallets", tubular_bells: "tubular bells, church bells, bells, metal", dulcimer: "hammered dulcimer, dulcimer, santur, strings",
  drawbar_organ: "Hammond organ, organ, drawbar organ, keys", percussive_organ: "percussive organ, organ, keys", rock_organ: "rock organ, organ, Leslie, keys", church_organ: "church organ, pipe organ, organ", reed_organ: "harmonium, reed organ, organ", accordion: "accordion, squeezebox, reed", harmonica: "harmonica, mouth organ, reed, wind", bandoneon: "bandoneon, tango accordion, accordion, reed",
  acoustic_guitar_nylon: "nylon guitar, classical guitar, acoustic guitar, guitar, plucked", acoustic_guitar_steel: "steel-string guitar, steel guitar, acoustic guitar, folk guitar, guitar, plucked", electric_guitar_jazz: "jazz guitar, electric guitar, guitar, plucked", electric_guitar_clean: "clean electric guitar, electric guitar, guitar, plucked", electric_guitar_muted: "muted guitar, electric guitar, palm mute, guitar, plucked",
  overdriven_guitar: "overdriven guitar, rock guitar, electric guitar, guitar", distortion_guitar: "distorted guitar, metal guitar, electric guitar, guitar", guitar_harmonics: "guitar harmonics, guitar, bells",
  acoustic_bass: "acoustic bass, upright bass, double bass, bass", electric_bass_finger: "fingered electric bass, electric bass, bass guitar, bass", electric_bass_pick: "picked electric bass, electric bass, bass guitar, bass", fretless_bass: "fretless bass, electric bass, bass", slap_bass_1: "slap bass, funk bass, electric bass, bass", slap_bass_2: "slap bass, funk bass, electric bass, bass", synth_bass_1: "synth bass, acid bass, bass, synth", synth_bass_2: "synth bass, bass, synth",
  violin: "violin, bowed, strings", viola: "viola, bowed, strings", cello: "cello, bowed, strings", contrabass: "bowed double bass, double bass, contrabass, bowed, bass, strings", tremolo_strings: "tremolo strings, tremolo, bowed, strings", pizzicato_strings: "pizzicato strings, pizzicato, plucked, strings", orchestral_harp: "harp, plucked, strings", timpani: "timpani, kettledrum, drum",
  string_ensemble_1: "string section, orchestra, ensemble, bowed, strings", string_ensemble_2: "slow string section, orchestra, ensemble, bowed, strings, pad", synth_strings_1: "synth strings, strings, pad, synth", synth_strings_2: "slow synth strings, strings, pad, synth", choir_aahs: "choir singing ah, choir, voices, voice", voice_oohs: "voices singing ooh, choir, voices, voice", synth_choir: "synth choir, choir, voices, voice, synth", orchestra_hit: "orchestra hit, stab, hit, orchestra",
  trumpet: "trumpet, brass", trombone: "trombone, brass", tuba: "tuba, brass, bass", muted_trumpet: "muted trumpet, trumpet, brass", french_horn: "French horn, horn, brass", brass_section: "brass section, brass, horns, stab", synth_brass_1: "synth brass, brass, synth", synth_brass_2: "soft synth brass, synth brass, brass, synth, pad",
  soprano_sax: "soprano sax, saxophone, sax, wind", alto_sax: "alto sax, saxophone, sax, wind", tenor_sax: "tenor sax, saxophone, sax, wind", baritone_sax: "baritone sax, saxophone, sax, wind", oboe: "oboe, reed, wind", english_horn: "English horn, cor anglais, oboe, reed, wind", bassoon: "bassoon, reed, wind", clarinet: "clarinet, reed, wind",
  piccolo: "piccolo, flute, wind", flute: "flute, wind", recorder: "recorder, flute, wind", pan_flute: "pan flute, flute, wind", blown_bottle: "blown bottle, bottle, flute, wind", shakuhachi: "shakuhachi, 尺八, Japanese flute, flute, wind", whistle: "whistle, wind", ocarina: "ocarina, flute, wind",
  lead_1_square: "square lead, chiptune, lead, synth", lead_2_sawtooth: "saw lead, lead, synth", lead_3_calliope: "calliope lead, steam organ, lead, synth", lead_4_chiff: "chiff lead, lead, synth", lead_5_charang: "charang lead, guitar-like lead, lead, synth", lead_6_voice: "voice lead, voice, lead, synth", lead_7_fifths: "lead in fifths, fifths, lead, synth", lead_8_bass_lead: "bass and lead, lead, bass, synth",
  pad_new_age: "new age pad, pad, synth", pad_warm: "warm pad, pad, synth", pad_poly: "polysynth pad, polysynth, pad, synth", pad_choir: "choir pad, choir, pad, voice, synth", pad_bowed: "bowed glass pad, glass, pad, synth", pad_metallic: "metallic pad, metal, pad, synth", pad_halo: "halo pad, pad, synth", pad_sweep: "sweeping pad, sweep, pad, synth",
  fx_rain: "ice rain, rain, pad, effect", fx_soundtrack: "soundtrack pad, film, pad, effect", fx_crystal: "crystal, bells, pad, effect", fx_atmosphere: "atmosphere, plucked pad, pad, effect", fx_brightness: "brightness, pad, effect", fx_goblins: "goblins, pad, effect", fx_echoes: "echo drops, echo, pad, effect", fx_sci_fi: "sci-fi, space, pad, effect",
  sitar: "sitar, सितार, Indian, plucked, strings", banjo: "banjo, plucked, strings", shamisen: "shamisen, 三味線, Japanese, pipa, lute, plucked, strings", koto: "koto, 箏, Japanese zither, zither, guzheng, plucked, strings", kalimba: "kalimba, thumb piano, mbira, plucked", bagpipe: "bagpipes, bagpipe, drone, reed, wind", fiddle: "fiddle, violin, bowed, strings", shanai: "shehnai, shanai, Indian oboe, reed, wind",
  tinkle_bell: "tinkling bell, bell, bells, metal", agogo: "agogo, bell, metal", steel_drums: "steel drum, steelpan, mallets, metal", woodblock: "woodblock, wood", taiko_drum: "taiko, 太鼓, Japanese drum, drum", melodic_tom: "tuned tom, tom, drum", synth_drum: "synth drum, syndrum, tom, drum, synth", reverse_cymbal: "reversed cymbal, cymbal, riser, effect",
  guitar_fret_noise: "guitar fret noise, scrape, effect, noise", breath_noise: "breath, noise, effect", seashore: "seashore, sea, waves, nature, noise", bird_tweet: "birdsong, bird, animal, nature", telephone: "telephone ring, telephone, bell, effect", helicopter: "helicopter, machine, effect, noise", applause: "applause, crowd, audience, noise", gunshot: "gunshot, shot, hit, noise, effect",
};

const ALIAS: Record<string, string> = { tri: "triangle", sqr: "square", saw: "sawtooth", sin: "sine" };

const words = (all: string): string[] => all.split(", ");

/** What a word means when it stands alone, "a soft piano", the first one first: the plain thing, before all that is a special kind of it. In tune, loud enough, and played where it is written. */
export const PLAIN: Readonly<Record<string, readonly string[]>> = {
  piano: ["piano", "studio_piano", "steinway"], guitar: ["guitar", "twang"], bass: ["darkbass", "upright_bass", "boom_bass"], strings: ["strings", "violin", "cello"],
  organ: ["gm_church_organ:3", "gm_drawbar_organ:3", "comboorgan"], bells: ["studio_glockenspiel", "tubularbells2"], voice: ["aah", "ooh"], voices: ["aah", "ooh"], sax: ["alto_sax", "soprano_sax"], saxophone: ["alto_sax", "soprano_sax"], harp: ["studio_harp"],
};

/**
 * What a sound is called, its first word the one to say. Null for a name that means nothing to
 * people: `one`, `user`, `bus`, and whatever somebody's own list may hold.
 */
export function kindOf(sound: string): string[] | null {
  const name = sound.replace(/^studio_/, "");
  if (Object.hasOwn(THINGS, sound)) return words(THINGS[sound]!.say);
  if (Object.hasOwn(NAMED, name)) return words(NAMED[name]!);
  if (Object.hasOwn(ALIAS, name)) return kindOf(ALIAS[name]!);
  if (name.startsWith("gm_")) { const gm = GM[name.slice(3)]; return gm ? words(gm) : null; }
  const ending = /^(?:.+_)?([a-z]+)$/.exec(name)?.[1];
  return ending && Object.hasOwn(DRUMS, ending) ? words(DRUMS[ending]!) : null;
}

/** What is played with the hands beside the drums. Who asks for percussion means these as well. */
const BESIDE = /^(?:conga|bongo|darbuka|claves?|shaker|maracas|cabasa|tambourine|castanets|guiro|cowbell|agogo|triangle|woodblock|vibraslap|cajon|frame drum|djembe|slit drum|sleigh bells|finger cymbals|ratchet)$/;

/** What one stroke of it is called: what it is, and behind that what its place in the kit is. */
export function kindsOf(sound: string, variant: number): string[] | null {
  const place = kindOf(sound), stroke = STROKES[homeOf(sound)]?.[variant];
  if (!place) return null;
  const all = [...new Set([...(stroke ? words(stroke) : []), ...place])];
  return !all.includes("percussion") && all.some((word) => BESIDE.test(word)) ? [...all, "percussion"] : all;
}
