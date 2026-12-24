export const DEFAULT_INSTRUMENT = "Acoustic Grand Piano";
export const DEFAULT_STYLE = "";

// =============================================================================
// General MIDI instruments
// =============================================================================
//
// All 128 GM melodic programs. This used to be a 30-name shortlist while the
// tool description called it "the full list" and get-music-guide's 'instruments'
// topic printed the whole GM table — so `instrument: "Banjo"` matched nothing
// and silently played a grand piano. The `%%MIDI program N` escape hatch always
// covered every program; only the friendly-name lookup was short.
//
// Names are the GM spellings, EXCEPT where an older key here or the guide
// already spells one differently (`Electric Piano` for 4, `String Ensemble` for
// 48, `Drawbar Organ` for 16 which the guide calls "Hammond Organ"). Those older
// spellings stay canonical so existing tool calls and the widget's saved
// selection keep working; the GM spelling is reachable through INSTRUMENT_ALIASES.
// The Lead/Pad families use the descriptor-first spelling the guide uses
// ("Square Lead", not "Lead 1 (square)").
export const INSTRUMENTS: Record<string, number> = {
  // Piano (0-7)
  "Acoustic Grand Piano": 0,
  "Bright Acoustic Piano": 1,
  "Electric Grand Piano": 2,
  "Honky-tonk Piano": 3,
  "Electric Piano": 4,
  "Electric Piano 2": 5,
  "Harpsichord": 6,
  "Clavinet": 7,
  // Chromatic percussion (8-15)
  "Celesta": 8,
  "Glockenspiel": 9,
  "Music Box": 10,
  "Vibraphone": 11,
  "Marimba": 12,
  "Xylophone": 13,
  "Tubular Bells": 14,
  "Dulcimer": 15,
  // Organ (16-23)
  "Drawbar Organ": 16,
  "Percussive Organ": 17,
  "Rock Organ": 18,
  "Church Organ": 19,
  "Reed Organ": 20,
  "Accordion": 21,
  "Harmonica": 22,
  "Tango Accordion": 23,
  // Guitar (24-31)
  "Acoustic Guitar (Nylon)": 24,
  "Acoustic Guitar (Steel)": 25,
  "Electric Guitar (Jazz)": 26,
  "Electric Guitar (Clean)": 27,
  "Electric Guitar (Muted)": 28,
  "Overdriven Guitar": 29,
  "Distortion Guitar": 30,
  "Guitar Harmonics": 31,
  // Bass (32-39)
  "Acoustic Bass": 32,
  "Electric Bass (Finger)": 33,
  "Electric Bass (Pick)": 34,
  "Fretless Bass": 35,
  "Slap Bass 1": 36,
  "Slap Bass 2": 37,
  "Synth Bass 1": 38,
  "Synth Bass 2": 39,
  // Strings (40-47)
  "Violin": 40,
  "Viola": 41,
  "Cello": 42,
  "Contrabass": 43,
  "Tremolo Strings": 44,
  "Pizzicato Strings": 45,
  "Orchestral Harp": 46,
  "Timpani": 47,
  // Ensemble (48-55)
  "String Ensemble": 48,
  "String Ensemble 2": 49,
  "Synth Strings 1": 50,
  "Synth Strings 2": 51,
  "Choir Aahs": 52,
  "Voice Oohs": 53,
  "Synth Choir": 54,
  "Orchestra Hit": 55,
  // Brass (56-63)
  "Trumpet": 56,
  "Trombone": 57,
  "Tuba": 58,
  "Muted Trumpet": 59,
  "French Horn": 60,
  "Brass Section": 61,
  "Synth Brass 1": 62,
  "Synth Brass 2": 63,
  // Reed (64-71)
  "Soprano Sax": 64,
  "Alto Sax": 65,
  "Tenor Sax": 66,
  "Baritone Sax": 67,
  "Oboe": 68,
  "English Horn": 69,
  "Bassoon": 70,
  "Clarinet": 71,
  // Pipe (72-79)
  "Piccolo": 72,
  "Flute": 73,
  "Recorder": 74,
  "Pan Flute": 75,
  "Blown Bottle": 76,
  "Shakuhachi": 77,
  "Whistle": 78,
  "Ocarina": 79,
  // Synth lead (80-87)
  "Square Lead": 80,
  "Sawtooth Lead": 81,
  "Calliope Lead": 82,
  "Chiff Lead": 83,
  "Charang Lead": 84,
  "Voice Lead": 85,
  "Fifths Lead": 86,
  "Bass + Lead": 87,
  // Synth pad (88-95)
  "New Age Pad": 88,
  "Warm Pad": 89,
  "Polysynth Pad": 90,
  "Choir Pad": 91,
  "Bowed Pad": 92,
  "Metallic Pad": 93,
  "Halo Pad": 94,
  "Sweep Pad": 95,
  // Synth effects (96-103)
  "Rain (FX)": 96,
  "Soundtrack (FX)": 97,
  "Crystal (FX)": 98,
  "Atmosphere (FX)": 99,
  "Brightness (FX)": 100,
  "Goblins (FX)": 101,
  "Echoes (FX)": 102,
  "Sci-Fi (FX)": 103,
  // Ethnic (104-111)
  "Sitar": 104,
  "Banjo": 105,
  "Shamisen": 106,
  "Koto": 107,
  "Kalimba": 108,
  "Bagpipe": 109,
  "Fiddle": 110,
  "Shanai": 111,
  // Percussive (112-119)
  "Tinkle Bell": 112,
  "Agogo": 113,
  "Steel Drums": 114,
  "Woodblock": 115,
  "Taiko Drum": 116,
  "Melodic Tom": 117,
  "Synth Drum": 118,
  "Reverse Cymbal": 119,
  // Sound effects (120-127)
  "Guitar Fret Noise": 120,
  "Breath Noise": 121,
  "Seashore": 122,
  "Bird Tweet": 123,
  "Telephone Ring": 124,
  "Helicopter": 125,
  "Applause": 126,
  "Gunshot": 127,
};

/**
 * Alternate spellings that resolve to a canonical INSTRUMENTS key.
 *
 * These are names the GM spec or get-music-guide's 'instruments' topic uses for
 * a program whose key here is spelled differently — an agent reading the guide
 * must not get a silent piano.
 */
export const INSTRUMENT_ALIASES: Record<string, string> = {
  "electric piano 1": "Electric Piano",
  "string ensemble 1": "String Ensemble",
  "hammond organ": "Drawbar Organ",
  "honky tonk piano": "Honky-tonk Piano",
  "steel drum": "Steel Drums",
  "slap bass": "Slap Bass 1",
  "guitar harmonic": "Guitar Harmonics",
  "saxophone": "Alto Sax",
  "strings": "String Ensemble",
  "string section": "String Ensemble",
  "string orchestra": "String Ensemble",
  "double bass": "Contrabass",
  "upright bass": "Acoustic Bass",
  "horn": "French Horn",
  "organ": "Church Organ",
  "choir": "Choir Aahs",
};
/** Asked for as an instrument, these are a part of their own: `%%MIDI channel 10`. */
const DRUMS_ASKED = /^(?:the )?(?:drums?|drum ?(?:kit|set)|percussion|beat)$/;

export const STYLE_NAMES = [
  "rock",
  "jazz",
  "bossa",
  "waltz",
  "march",
  "reggae",
  "folk",
  "classical",
] as const;

export type StyleName = (typeof STYLE_NAMES)[number];

export interface MusicToolInput {
  abcNotation?: string;
  title?: string;
  instrument?: string;
  style?: string;
  tempo?: number;
  swing?: number;
  drumIntro?: number;
  transpose?: number;
}

// =============================================================================
// Swing: how much of the beat its first half gets, in percent
// =============================================================================

/** Even halves. Anything at or below this is straight. */
export const SWING_STRAIGHT = 50;
/** A dotted eighth and a sixteenth: as far as swing goes. */
export const SWING_MAX = 75;

/** `undefined` for no swing at all, which an older `0` means too; more than the most is the most. */
export function normalizeSwing(swing: number | undefined): number | undefined {
  if (swing === undefined || !Number.isFinite(swing)) return undefined;
  if (swing <= SWING_STRAIGHT) return undefined;
  return Math.min(swing, SWING_MAX);
}

// =============================================================================
// Drum intro
// =============================================================================

/** More than a few bars of count-in is tedious. */
export const DRUM_INTRO_MAX = 8;

/** Bars of count-in, whole ones. */
export function normalizeDrumIntro(bars: number | undefined): number | undefined {
  if (bars === undefined || !Number.isFinite(bars)) return undefined;
  const whole = Math.trunc(bars);
  if (whole <= 0) return undefined;
  return Math.min(whole, DRUM_INTRO_MAX);
}

// =============================================================================
// Sound fonts: one recording per semitone per instrument, at
// <url><instrument>-mp3/<note>.mp3 (src/sound/samples.ts)
// =============================================================================
//
// A bank must have a `percussion-mp3/` folder, or the drums are silent. The three
// below are paulrosen's mirrors, checked to have it and every instrument here. The
// gleitz mirror has the same samples and no percussion, so it is not offered.

export interface SoundFontOption {
  /** Human label for the widget's Sound selector. */
  label: string;
  /** With its trailing slash. */
  url: string;
  /** The banks are recorded at different levels; this evens them out. */
  volumeMultiplier: number;
  /** Real instruments first, where there are recordings of them (src/sound/recorded.ts). */
  recorded?: boolean;
}

export const SOUNDFONT_NAMES = ["default", "musyngkite", "dry"] as const;

export type SoundFontName = (typeof SOUNDFONT_NAMES)[number];

export const DEFAULT_SOUNDFONT: SoundFontName = "default";

const SOUNDFONT_HOST = "https://paulrosen.github.io/midi-js-soundfonts";

export const SOUNDFONTS: Record<SoundFontName, SoundFontOption> = {
  default: {
    label: "Real instruments, else FluidR3",
    url: `${SOUNDFONT_HOST}/FluidR3_GM/`,
    volumeMultiplier: 3.0,
    recorded: true,
  },
  // More dynamic, and larger files.
  musyngkite: {
    label: "MusyngKite (fuller)",
    url: `${SOUNDFONT_HOST}/MusyngKite/`,
    volumeMultiplier: 3.0,
  },
  // Smallest and quickest to load.
  dry: {
    label: "Dry (lightweight)",
    url: `${SOUNDFONT_HOST}/abcjs/`,
    volumeMultiplier: 0.4,
  },
};

export function isSoundFontName(name: string): name is SoundFontName {
  return Object.hasOwn(SOUNDFONTS, name);
}

export interface InvocationSettings {
  /** Canonical INSTRUMENTS key actually used. */
  instrument: string;
  style: string;
  /** What the caller asked for, when they asked for anything. */
  requestedInstrument?: string;
  /** Set when the resolved instrument is not what was requested. */
  warning?: string;
}

export interface PreparedToolInput extends InvocationSettings {
  abcNotation?: string;
  /** Semitones. */
  transpose: number;
  swing?: number;
  /** Bars. */
  countIn?: number;
}

export function isStyleName(style: string): style is StyleName {
  return (STYLE_NAMES as readonly string[]).includes(style);
}

/**
 * Resolve a caller-supplied instrument name to a canonical INSTRUMENTS key.
 *
 * Three passes, each preferring the LOWEST GM program number among its hits so
 * the answer is deterministic and explainable ("the first GM program that
 * matches"):
 *
 *   1. exact, case-insensitive — including INSTRUMENT_ALIASES.
 *   2. whole word or prefix — "sax" → Soprano Sax (64, the first of the four),
 *      "slap bass" → Slap Bass 1 (36), "piano" → Acoustic Grand Piano (0).
 *   3. plain substring — the last resort, e.g. "harp" → Harpsichord (6).
 *
 * Returns `undefined` when nothing matches, so callers can say so out loud
 * rather than playing a grand piano and pretending it was asked for.
 */
export function findInstrument(name: string): string | undefined {
  const query = name.trim().toLowerCase();
  if (query.length === 0) return undefined;

  if (Object.hasOwn(INSTRUMENTS, name)) return name;

  const byProgram = (a: string, b: string) => INSTRUMENTS[a]! - INSTRUMENTS[b]!;
  const keys = Object.keys(INSTRUMENTS);

  const exact = keys.filter((k) => k.toLowerCase() === query).sort(byProgram);
  if (exact.length > 0) return exact[0];

  const alias = Object.hasOwn(INSTRUMENT_ALIASES, query)
    ? INSTRUMENT_ALIASES[query]
    : undefined;
  if (alias) return alias;

  if (DRUMS_ASKED.test(query)) return undefined;
  if (/saxophone/.test(query)) return findInstrument(query.replace("saxophone", "sax"));

  // A harp is the Orchestral Harp before it is the beginning of a harpsichord, and several of them
  // are played by the same recording. "sax" is an Alto Sax, "harpsi" at last a harpsichord.
  for (const word of new Set([query, query.replace(/(?<=[^s])s$/, "")])) {
    const whole = new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`);
    const found = keys.filter((k) => whole.test(k.toLowerCase())).sort(byProgram);
    if (found.length > 0) return found[0];
  }
  const worded = keys.filter((k) => k.toLowerCase().startsWith(query)).sort(byProgram);
  if (worded.length > 0) return worded[0];

  const loose = keys.filter((k) => k.toLowerCase().includes(query)).sort(byProgram);
  return loose[0];
}

/** What a General MIDI program is called here. Each of the 128 has one name. */
export const instrumentNamed = (program: number): string => Object.keys(INSTRUMENTS).find((name) => INSTRUMENTS[name] === program)!;

export function resolveInvocationSettings(
  input: Pick<MusicToolInput, "instrument" | "style">,
): InvocationSettings {
  const requested = input.instrument?.trim();
  const matchedInstrument = requested ? findInstrument(requested) : undefined;
  const instrument = matchedInstrument ?? DEFAULT_INSTRUMENT;

  // Only speak up when the caller asked for something we did not give them.
  // An exact hit (case aside) is silent; a fuzzy hit and a miss are both worth
  // saying, because both used to look identical from outside.
  const warning =
    requested && requested.toLowerCase() !== instrument.toLowerCase()
      ? matchedInstrument
        ? `Instrument "${requested}" matched "${instrument}" (GM program ${INSTRUMENTS[instrument] ?? 0}).`
        : DRUMS_ASKED.test(requested.toLowerCase()) ? `Drums are a voice of their own, not the instrument of a melody — using ${DEFAULT_INSTRUMENT}. A style brings a drummer; for a part of your own see get-music-guide, topic "drums".`
        : `Unknown instrument "${requested}" — using ${DEFAULT_INSTRUMENT}. ` +
          `Use get-music-guide with topic "instruments" for the GM list, or %%MIDI program N in the ABC.`
      : undefined;

  return {
    instrument,
    style: input.style && isStyleName(input.style) ? input.style : DEFAULT_STYLE,
    ...(requested ? { requestedInstrument: requested } : {}),
    ...(warning ? { warning } : {}),
  };
}

/**
 * Replace or insert the Q: tempo header. (`shared/tempo.ts` has its counterpart for
 * Strudel's `setcps`.)
 */
export function injectTempoHeader(
  abc: string,
  options: Pick<MusicToolInput, "tempo">,
): string {
  if (options.tempo === undefined) return abc;

  const nextAbc = abc.replace(/^Q:[^\n]*\n?/m, "");
  const injection = `Q:1/4=${options.tempo}`;

  if (/(K:[^\n]*\n)/m.test(nextAbc)) {
    return nextAbc.replace(/(K:[^\n]*\n)/m, `$1${injection}\n`);
  }

  // With no K: the header has not ended yet, and a line above X: belongs to no tune.
  if (/^[ \t]*X:/m.test(nextAbc)) return nextAbc.replace(/^([ \t]*X:.*)$/m, `$1\n${injection}`);
  return `${injection}\n${nextAbc}`;
}

/** A tool call's arguments, resolved and within bounds. */
export function prepareToolInput(input: MusicToolInput): PreparedToolInput {
  const swing = normalizeSwing(input.swing);
  const countIn = normalizeDrumIntro(input.drumIntro);
  return {
    ...resolveInvocationSettings(input),
    ...(input.abcNotation ? { abcNotation: injectTempoHeader(input.abcNotation, input) } : {}),
    transpose: input.transpose ?? 0, ...(swing ? { swing } : {}), ...(countIn ? { countIn } : {}),
  };
}
