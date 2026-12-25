/**
 * @file Single canonical General MIDI 0–127 melodic program catalog (+ 128 drum kit).
 *
 * Pure leaf module: zero external, Node, Worker, or DOM imports.
 *
 * Three tables previously maintained their own 128-entry lists:
 *   - `displayName`: human-readable instrument names (preserving historical spellings
 *     like "Electric Piano", "Drawbar Organ", "String Ensemble", and descriptor-first
 *     Lead/Pad captions so saved widget selections and tool calls never break).
 *   - `soundfontSlug`: paulrosen midi-js-soundfonts `<slug>-mp3/` folder names.
 *   - `strudelSound`: Strudel's `gm_*` soundfont identifiers, including all 24 custom
 *     Strudel spellings (`gm_piano` for 0–3, `gm_epiano1`/`2`, `gm_bandoneon`,
 *     unnumbered `gm_pad_*` / `gm_fx_*`, `gm_pad_poly`, `gm_fx_sci_fi`, `gm_telephone`).
 */

export interface GmProgramEntry {
  readonly program: number;
  readonly displayName: string;
  readonly soundfontSlug: string;
  readonly strudelSound: string;
}

export const GM_CATALOG: readonly GmProgramEntry[] = [
  // Piano (0–7)
  { program: 0, displayName: "Acoustic Grand Piano", soundfontSlug: "acoustic_grand_piano", strudelSound: "gm_piano" },
  { program: 1, displayName: "Bright Acoustic Piano", soundfontSlug: "bright_acoustic_piano", strudelSound: "gm_piano" },
  { program: 2, displayName: "Electric Grand Piano", soundfontSlug: "electric_grand_piano", strudelSound: "gm_piano" },
  { program: 3, displayName: "Honky-tonk Piano", soundfontSlug: "honkytonk_piano", strudelSound: "gm_piano" },
  { program: 4, displayName: "Electric Piano", soundfontSlug: "electric_piano_1", strudelSound: "gm_epiano1" },
  { program: 5, displayName: "Electric Piano 2", soundfontSlug: "electric_piano_2", strudelSound: "gm_epiano2" },
  { program: 6, displayName: "Harpsichord", soundfontSlug: "harpsichord", strudelSound: "gm_harpsichord" },
  { program: 7, displayName: "Clavinet", soundfontSlug: "clavinet", strudelSound: "gm_clavinet" },
  // Chromatic percussion (8–15)
  { program: 8, displayName: "Celesta", soundfontSlug: "celesta", strudelSound: "gm_celesta" },
  { program: 9, displayName: "Glockenspiel", soundfontSlug: "glockenspiel", strudelSound: "gm_glockenspiel" },
  { program: 10, displayName: "Music Box", soundfontSlug: "music_box", strudelSound: "gm_music_box" },
  { program: 11, displayName: "Vibraphone", soundfontSlug: "vibraphone", strudelSound: "gm_vibraphone" },
  { program: 12, displayName: "Marimba", soundfontSlug: "marimba", strudelSound: "gm_marimba" },
  { program: 13, displayName: "Xylophone", soundfontSlug: "xylophone", strudelSound: "gm_xylophone" },
  { program: 14, displayName: "Tubular Bells", soundfontSlug: "tubular_bells", strudelSound: "gm_tubular_bells" },
  { program: 15, displayName: "Dulcimer", soundfontSlug: "dulcimer", strudelSound: "gm_dulcimer" },
  // Organ (16–23)
  { program: 16, displayName: "Drawbar Organ", soundfontSlug: "drawbar_organ", strudelSound: "gm_drawbar_organ" },
  { program: 17, displayName: "Percussive Organ", soundfontSlug: "percussive_organ", strudelSound: "gm_percussive_organ" },
  { program: 18, displayName: "Rock Organ", soundfontSlug: "rock_organ", strudelSound: "gm_rock_organ" },
  { program: 19, displayName: "Church Organ", soundfontSlug: "church_organ", strudelSound: "gm_church_organ" },
  { program: 20, displayName: "Reed Organ", soundfontSlug: "reed_organ", strudelSound: "gm_reed_organ" },
  { program: 21, displayName: "Accordion", soundfontSlug: "accordion", strudelSound: "gm_accordion" },
  { program: 22, displayName: "Harmonica", soundfontSlug: "harmonica", strudelSound: "gm_harmonica" },
  { program: 23, displayName: "Tango Accordion", soundfontSlug: "tango_accordion", strudelSound: "gm_bandoneon" },
  // Guitar (24–31)
  { program: 24, displayName: "Acoustic Guitar (Nylon)", soundfontSlug: "acoustic_guitar_nylon", strudelSound: "gm_acoustic_guitar_nylon" },
  { program: 25, displayName: "Acoustic Guitar (Steel)", soundfontSlug: "acoustic_guitar_steel", strudelSound: "gm_acoustic_guitar_steel" },
  { program: 26, displayName: "Electric Guitar (Jazz)", soundfontSlug: "electric_guitar_jazz", strudelSound: "gm_electric_guitar_jazz" },
  { program: 27, displayName: "Electric Guitar (Clean)", soundfontSlug: "electric_guitar_clean", strudelSound: "gm_electric_guitar_clean" },
  { program: 28, displayName: "Electric Guitar (Muted)", soundfontSlug: "electric_guitar_muted", strudelSound: "gm_electric_guitar_muted" },
  { program: 29, displayName: "Overdriven Guitar", soundfontSlug: "overdriven_guitar", strudelSound: "gm_overdriven_guitar" },
  { program: 30, displayName: "Distortion Guitar", soundfontSlug: "distortion_guitar", strudelSound: "gm_distortion_guitar" },
  { program: 31, displayName: "Guitar Harmonics", soundfontSlug: "guitar_harmonics", strudelSound: "gm_guitar_harmonics" },
  // Bass (32–39)
  { program: 32, displayName: "Acoustic Bass", soundfontSlug: "acoustic_bass", strudelSound: "gm_acoustic_bass" },
  { program: 33, displayName: "Electric Bass (Finger)", soundfontSlug: "electric_bass_finger", strudelSound: "gm_electric_bass_finger" },
  { program: 34, displayName: "Electric Bass (Pick)", soundfontSlug: "electric_bass_pick", strudelSound: "gm_electric_bass_pick" },
  { program: 35, displayName: "Fretless Bass", soundfontSlug: "fretless_bass", strudelSound: "gm_fretless_bass" },
  { program: 36, displayName: "Slap Bass 1", soundfontSlug: "slap_bass_1", strudelSound: "gm_slap_bass_1" },
  { program: 37, displayName: "Slap Bass 2", soundfontSlug: "slap_bass_2", strudelSound: "gm_slap_bass_2" },
  { program: 38, displayName: "Synth Bass 1", soundfontSlug: "synth_bass_1", strudelSound: "gm_synth_bass_1" },
  { program: 39, displayName: "Synth Bass 2", soundfontSlug: "synth_bass_2", strudelSound: "gm_synth_bass_2" },
  // Strings (40–47)
  { program: 40, displayName: "Violin", soundfontSlug: "violin", strudelSound: "gm_violin" },
  { program: 41, displayName: "Viola", soundfontSlug: "viola", strudelSound: "gm_viola" },
  { program: 42, displayName: "Cello", soundfontSlug: "cello", strudelSound: "gm_cello" },
  { program: 43, displayName: "Contrabass", soundfontSlug: "contrabass", strudelSound: "gm_contrabass" },
  { program: 44, displayName: "Tremolo Strings", soundfontSlug: "tremolo_strings", strudelSound: "gm_tremolo_strings" },
  { program: 45, displayName: "Pizzicato Strings", soundfontSlug: "pizzicato_strings", strudelSound: "gm_pizzicato_strings" },
  { program: 46, displayName: "Orchestral Harp", soundfontSlug: "orchestral_harp", strudelSound: "gm_orchestral_harp" },
  { program: 47, displayName: "Timpani", soundfontSlug: "timpani", strudelSound: "gm_timpani" },
  // Ensemble (48–55)
  { program: 48, displayName: "String Ensemble", soundfontSlug: "string_ensemble_1", strudelSound: "gm_string_ensemble_1" },
  { program: 49, displayName: "String Ensemble 2", soundfontSlug: "string_ensemble_2", strudelSound: "gm_string_ensemble_2" },
  { program: 50, displayName: "Synth Strings 1", soundfontSlug: "synth_strings_1", strudelSound: "gm_synth_strings_1" },
  { program: 51, displayName: "Synth Strings 2", soundfontSlug: "synth_strings_2", strudelSound: "gm_synth_strings_2" },
  { program: 52, displayName: "Choir Aahs", soundfontSlug: "choir_aahs", strudelSound: "gm_choir_aahs" },
  { program: 53, displayName: "Voice Oohs", soundfontSlug: "voice_oohs", strudelSound: "gm_voice_oohs" },
  { program: 54, displayName: "Synth Choir", soundfontSlug: "synth_choir", strudelSound: "gm_synth_choir" },
  { program: 55, displayName: "Orchestra Hit", soundfontSlug: "orchestra_hit", strudelSound: "gm_orchestra_hit" },
  // Brass (56–63)
  { program: 56, displayName: "Trumpet", soundfontSlug: "trumpet", strudelSound: "gm_trumpet" },
  { program: 57, displayName: "Trombone", soundfontSlug: "trombone", strudelSound: "gm_trombone" },
  { program: 58, displayName: "Tuba", soundfontSlug: "tuba", strudelSound: "gm_tuba" },
  { program: 59, displayName: "Muted Trumpet", soundfontSlug: "muted_trumpet", strudelSound: "gm_muted_trumpet" },
  { program: 60, displayName: "French Horn", soundfontSlug: "french_horn", strudelSound: "gm_french_horn" },
  { program: 61, displayName: "Brass Section", soundfontSlug: "brass_section", strudelSound: "gm_brass_section" },
  { program: 62, displayName: "Synth Brass 1", soundfontSlug: "synth_brass_1", strudelSound: "gm_synth_brass_1" },
  { program: 63, displayName: "Synth Brass 2", soundfontSlug: "synth_brass_2", strudelSound: "gm_synth_brass_2" },
  // Reed (64–71)
  { program: 64, displayName: "Soprano Sax", soundfontSlug: "soprano_sax", strudelSound: "gm_soprano_sax" },
  { program: 65, displayName: "Alto Sax", soundfontSlug: "alto_sax", strudelSound: "gm_alto_sax" },
  { program: 66, displayName: "Tenor Sax", soundfontSlug: "tenor_sax", strudelSound: "gm_tenor_sax" },
  { program: 67, displayName: "Baritone Sax", soundfontSlug: "baritone_sax", strudelSound: "gm_baritone_sax" },
  { program: 68, displayName: "Oboe", soundfontSlug: "oboe", strudelSound: "gm_oboe" },
  { program: 69, displayName: "English Horn", soundfontSlug: "english_horn", strudelSound: "gm_english_horn" },
  { program: 70, displayName: "Bassoon", soundfontSlug: "bassoon", strudelSound: "gm_bassoon" },
  { program: 71, displayName: "Clarinet", soundfontSlug: "clarinet", strudelSound: "gm_clarinet" },
  // Pipe (72–79)
  { program: 72, displayName: "Piccolo", soundfontSlug: "piccolo", strudelSound: "gm_piccolo" },
  { program: 73, displayName: "Flute", soundfontSlug: "flute", strudelSound: "gm_flute" },
  { program: 74, displayName: "Recorder", soundfontSlug: "recorder", strudelSound: "gm_recorder" },
  { program: 75, displayName: "Pan Flute", soundfontSlug: "pan_flute", strudelSound: "gm_pan_flute" },
  { program: 76, displayName: "Blown Bottle", soundfontSlug: "blown_bottle", strudelSound: "gm_blown_bottle" },
  { program: 77, displayName: "Shakuhachi", soundfontSlug: "shakuhachi", strudelSound: "gm_shakuhachi" },
  { program: 78, displayName: "Whistle", soundfontSlug: "whistle", strudelSound: "gm_whistle" },
  { program: 79, displayName: "Ocarina", soundfontSlug: "ocarina", strudelSound: "gm_ocarina" },
  // Synth lead (80–87)
  { program: 80, displayName: "Square Lead", soundfontSlug: "lead_1_square", strudelSound: "gm_lead_1_square" },
  { program: 81, displayName: "Sawtooth Lead", soundfontSlug: "lead_2_sawtooth", strudelSound: "gm_lead_2_sawtooth" },
  { program: 82, displayName: "Calliope Lead", soundfontSlug: "lead_3_calliope", strudelSound: "gm_lead_3_calliope" },
  { program: 83, displayName: "Chiff Lead", soundfontSlug: "lead_4_chiff", strudelSound: "gm_lead_4_chiff" },
  { program: 84, displayName: "Charang Lead", soundfontSlug: "lead_5_charang", strudelSound: "gm_lead_5_charang" },
  { program: 85, displayName: "Voice Lead", soundfontSlug: "lead_6_voice", strudelSound: "gm_lead_6_voice" },
  { program: 86, displayName: "Fifths Lead", soundfontSlug: "lead_7_fifths", strudelSound: "gm_lead_7_fifths" },
  { program: 87, displayName: "Bass + Lead", soundfontSlug: "lead_8_bass_lead", strudelSound: "gm_lead_8_bass_lead" },
  // Synth pad (88–95)
  { program: 88, displayName: "New Age Pad", soundfontSlug: "pad_1_new_age", strudelSound: "gm_pad_new_age" },
  { program: 89, displayName: "Warm Pad", soundfontSlug: "pad_2_warm", strudelSound: "gm_pad_warm" },
  { program: 90, displayName: "Polysynth Pad", soundfontSlug: "pad_3_polysynth", strudelSound: "gm_pad_poly" },
  { program: 91, displayName: "Choir Pad", soundfontSlug: "pad_4_choir", strudelSound: "gm_pad_choir" },
  { program: 92, displayName: "Bowed Pad", soundfontSlug: "pad_5_bowed", strudelSound: "gm_pad_bowed" },
  { program: 93, displayName: "Metallic Pad", soundfontSlug: "pad_6_metallic", strudelSound: "gm_pad_metallic" },
  { program: 94, displayName: "Halo Pad", soundfontSlug: "pad_7_halo", strudelSound: "gm_pad_halo" },
  { program: 95, displayName: "Sweep Pad", soundfontSlug: "pad_8_sweep", strudelSound: "gm_pad_sweep" },
  // Synth effects (96–103)
  { program: 96, displayName: "Rain (FX)", soundfontSlug: "fx_1_rain", strudelSound: "gm_fx_rain" },
  { program: 97, displayName: "Soundtrack (FX)", soundfontSlug: "fx_2_soundtrack", strudelSound: "gm_fx_soundtrack" },
  { program: 98, displayName: "Crystal (FX)", soundfontSlug: "fx_3_crystal", strudelSound: "gm_fx_crystal" },
  { program: 99, displayName: "Atmosphere (FX)", soundfontSlug: "fx_4_atmosphere", strudelSound: "gm_fx_atmosphere" },
  { program: 100, displayName: "Brightness (FX)", soundfontSlug: "fx_5_brightness", strudelSound: "gm_fx_brightness" },
  { program: 101, displayName: "Goblins (FX)", soundfontSlug: "fx_6_goblins", strudelSound: "gm_fx_goblins" },
  { program: 102, displayName: "Echoes (FX)", soundfontSlug: "fx_7_echoes", strudelSound: "gm_fx_echoes" },
  { program: 103, displayName: "Sci-Fi (FX)", soundfontSlug: "fx_8_scifi", strudelSound: "gm_fx_sci_fi" },
  // Ethnic (104–111)
  { program: 104, displayName: "Sitar", soundfontSlug: "sitar", strudelSound: "gm_sitar" },
  { program: 105, displayName: "Banjo", soundfontSlug: "banjo", strudelSound: "gm_banjo" },
  { program: 106, displayName: "Shamisen", soundfontSlug: "shamisen", strudelSound: "gm_shamisen" },
  { program: 107, displayName: "Koto", soundfontSlug: "koto", strudelSound: "gm_koto" },
  { program: 108, displayName: "Kalimba", soundfontSlug: "kalimba", strudelSound: "gm_kalimba" },
  { program: 109, displayName: "Bagpipe", soundfontSlug: "bagpipe", strudelSound: "gm_bagpipe" },
  { program: 110, displayName: "Fiddle", soundfontSlug: "fiddle", strudelSound: "gm_fiddle" },
  { program: 111, displayName: "Shanai", soundfontSlug: "shanai", strudelSound: "gm_shanai" },
  // Percussive (112–119)
  { program: 112, displayName: "Tinkle Bell", soundfontSlug: "tinkle_bell", strudelSound: "gm_tinkle_bell" },
  { program: 113, displayName: "Agogo", soundfontSlug: "agogo", strudelSound: "gm_agogo" },
  { program: 114, displayName: "Steel Drums", soundfontSlug: "steel_drums", strudelSound: "gm_steel_drums" },
  { program: 115, displayName: "Woodblock", soundfontSlug: "woodblock", strudelSound: "gm_woodblock" },
  { program: 116, displayName: "Taiko Drum", soundfontSlug: "taiko_drum", strudelSound: "gm_taiko_drum" },
  { program: 117, displayName: "Melodic Tom", soundfontSlug: "melodic_tom", strudelSound: "gm_melodic_tom" },
  { program: 118, displayName: "Synth Drum", soundfontSlug: "synth_drum", strudelSound: "gm_synth_drum" },
  { program: 119, displayName: "Reverse Cymbal", soundfontSlug: "reverse_cymbal", strudelSound: "gm_reverse_cymbal" },
  // Sound effects (120–127)
  { program: 120, displayName: "Guitar Fret Noise", soundfontSlug: "guitar_fret_noise", strudelSound: "gm_guitar_fret_noise" },
  { program: 121, displayName: "Breath Noise", soundfontSlug: "breath_noise", strudelSound: "gm_breath_noise" },
  { program: 122, displayName: "Seashore", soundfontSlug: "seashore", strudelSound: "gm_seashore" },
  { program: 123, displayName: "Bird Tweet", soundfontSlug: "bird_tweet", strudelSound: "gm_bird_tweet" },
  { program: 124, displayName: "Telephone Ring", soundfontSlug: "telephone_ring", strudelSound: "gm_telephone" },
  { program: 125, displayName: "Helicopter", soundfontSlug: "helicopter", strudelSound: "gm_helicopter" },
  { program: 126, displayName: "Applause", soundfontSlug: "applause", strudelSound: "gm_applause" },
  { program: 127, displayName: "Gunshot", soundfontSlug: "gunshot", strudelSound: "gm_gunshot" },
];

/** Not one of the 128 melodic programs: the drum kit on General MIDI channel 10. */
export const GM_DRUMS = 128;

/** Lowest and highest MIDI key with a drum sample in every soundfont kit we use. */
export const GM_KIT = [28, 87] as const;

/** General MIDI standard percussion key names starting from MIDI key 35 (through key 81). */
export const GM_DRUM_NAMES: string[] = [
  "acoustic-bass-drum", "bass-drum-1", "side-stick", "acoustic-snare", "hand-clap",
  "electric-snare", "low-floor-tom", "closed-hi-hat", "high-floor-tom", "pedal-hi-hat",
  "low-tom", "open-hi-hat", "low-mid-tom", "hi-mid-tom", "crash-cymbal-1",
  "high-tom", "ride-cymbal-1", "chinese-cymbal", "ride-bell", "tambourine",
  "splash-cymbal", "cowbell", "crash-cymbal-2", "vibraslap", "ride-cymbal-2",
  "hi-bongo", "low-bongo", "mute-hi-conga", "open-hi-conga", "low-conga",
  "high-timbale", "low-timbale", "high-agogo", "low-agogo", "cabasa",
  "maracas", "short-whistle", "long-whistle", "short-guiro", "long-guiro",
  "claves", "hi-wood-block", "low-wood-block", "mute-cuica", "open-cuica",
  "mute-triangle", "open-triangle",
];

/** Canonical display name → GM program (0–127), derived directly from `GM_CATALOG`. */
export const GM_INSTRUMENTS: Record<string, number> = Object.fromEntries(
  GM_CATALOG.map((entry) => [entry.displayName, entry.program]),
);

/** Soundfont folder slugs indexed by program (0–127) plus index 128 (`"percussion"`). */
export const GM_FOLDERS: string[] = [
  ...GM_CATALOG.map((entry) => entry.soundfontSlug),
  "percussion",
];

/** Strudel `gm_*` soundfont names indexed by GM program (0–127). */
export const GM_PROGRAM_SOUNDS: readonly string[] = GM_CATALOG.map(
  (entry) => entry.strudelSound,
);
