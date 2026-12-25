/**
 * @file Single canonical General MIDI 0–127 melodic program catalog (+ 128 drum kit).
 *
 * Pure leaf module: zero external, Node, Worker, or DOM imports.
 *
 * Every melodic program fact lives once in `GM_TABLE` (`slug|Display Name`, or
 * `slug|Display Name|strudelOverride` on the 24 programs where Strudel's `gm_*`
 * identifier differs from `gm_${slug}`). Derived views are wrapped in
 * `@__PURE__` IIFEs so esbuild and Rolldown tree-shake unused projections out
 * of worker and widget bundles.
 */

export interface GmProgramEntry {
  readonly program: number;
  readonly displayName: string;
  readonly soundfontSlug: string;
  readonly strudelSound: string;
}

const GM_TABLE = `acoustic_grand_piano|Acoustic Grand Piano|gm_piano
bright_acoustic_piano|Bright Acoustic Piano|gm_piano
electric_grand_piano|Electric Grand Piano|gm_piano
honkytonk_piano|Honky-tonk Piano|gm_piano
electric_piano_1|Electric Piano|gm_epiano1
electric_piano_2|Electric Piano 2|gm_epiano2
harpsichord|Harpsichord
clavinet|Clavinet
celesta|Celesta
glockenspiel|Glockenspiel
music_box|Music Box
vibraphone|Vibraphone
marimba|Marimba
xylophone|Xylophone
tubular_bells|Tubular Bells
dulcimer|Dulcimer
drawbar_organ|Drawbar Organ
percussive_organ|Percussive Organ
rock_organ|Rock Organ
church_organ|Church Organ
reed_organ|Reed Organ
accordion|Accordion
harmonica|Harmonica
tango_accordion|Tango Accordion|gm_bandoneon
acoustic_guitar_nylon|Acoustic Guitar (Nylon)
acoustic_guitar_steel|Acoustic Guitar (Steel)
electric_guitar_jazz|Electric Guitar (Jazz)
electric_guitar_clean|Electric Guitar (Clean)
electric_guitar_muted|Electric Guitar (Muted)
overdriven_guitar|Overdriven Guitar
distortion_guitar|Distortion Guitar
guitar_harmonics|Guitar Harmonics
acoustic_bass|Acoustic Bass
electric_bass_finger|Electric Bass (Finger)
electric_bass_pick|Electric Bass (Pick)
fretless_bass|Fretless Bass
slap_bass_1|Slap Bass 1
slap_bass_2|Slap Bass 2
synth_bass_1|Synth Bass 1
synth_bass_2|Synth Bass 2
violin|Violin
viola|Viola
cello|Cello
contrabass|Contrabass
tremolo_strings|Tremolo Strings
pizzicato_strings|Pizzicato Strings
orchestral_harp|Orchestral Harp
timpani|Timpani
string_ensemble_1|String Ensemble
string_ensemble_2|String Ensemble 2
synth_strings_1|Synth Strings 1
synth_strings_2|Synth Strings 2
choir_aahs|Choir Aahs
voice_oohs|Voice Oohs
synth_choir|Synth Choir
orchestra_hit|Orchestra Hit
trumpet|Trumpet
trombone|Trombone
tuba|Tuba
muted_trumpet|Muted Trumpet
french_horn|French Horn
brass_section|Brass Section
synth_brass_1|Synth Brass 1
synth_brass_2|Synth Brass 2
soprano_sax|Soprano Sax
alto_sax|Alto Sax
tenor_sax|Tenor Sax
baritone_sax|Baritone Sax
oboe|Oboe
english_horn|English Horn
bassoon|Bassoon
clarinet|Clarinet
piccolo|Piccolo
flute|Flute
recorder|Recorder
pan_flute|Pan Flute
blown_bottle|Blown Bottle
shakuhachi|Shakuhachi
whistle|Whistle
ocarina|Ocarina
lead_1_square|Square Lead
lead_2_sawtooth|Sawtooth Lead
lead_3_calliope|Calliope Lead
lead_4_chiff|Chiff Lead
lead_5_charang|Charang Lead
lead_6_voice|Voice Lead
lead_7_fifths|Fifths Lead
lead_8_bass_lead|Bass + Lead
pad_1_new_age|New Age Pad|gm_pad_new_age
pad_2_warm|Warm Pad|gm_pad_warm
pad_3_polysynth|Polysynth Pad|gm_pad_poly
pad_4_choir|Choir Pad|gm_pad_choir
pad_5_bowed|Bowed Pad|gm_pad_bowed
pad_6_metallic|Metallic Pad|gm_pad_metallic
pad_7_halo|Halo Pad|gm_pad_halo
pad_8_sweep|Sweep Pad|gm_pad_sweep
fx_1_rain|Rain (FX)|gm_fx_rain
fx_2_soundtrack|Soundtrack (FX)|gm_fx_soundtrack
fx_3_crystal|Crystal (FX)|gm_fx_crystal
fx_4_atmosphere|Atmosphere (FX)|gm_fx_atmosphere
fx_5_brightness|Brightness (FX)|gm_fx_brightness
fx_6_goblins|Goblins (FX)|gm_fx_goblins
fx_7_echoes|Echoes (FX)|gm_fx_echoes
fx_8_scifi|Sci-Fi (FX)|gm_fx_sci_fi
sitar|Sitar
banjo|Banjo
shamisen|Shamisen
koto|Koto
kalimba|Kalimba
bagpipe|Bagpipe
fiddle|Fiddle
shanai|Shanai
tinkle_bell|Tinkle Bell
agogo|Agogo
steel_drums|Steel Drums
woodblock|Woodblock
taiko_drum|Taiko Drum
melodic_tom|Melodic Tom
synth_drum|Synth Drum
reverse_cymbal|Reverse Cymbal
guitar_fret_noise|Guitar Fret Noise
breath_noise|Breath Noise
seashore|Seashore
bird_tweet|Bird Tweet
telephone_ring|Telephone Ring|gm_telephone
helicopter|Helicopter
applause|Applause
gunshot|Gunshot`;

export const GM_CATALOG: readonly GmProgramEntry[] = /* @__PURE__ */ (() =>
  GM_TABLE.split("\n").map((row, program) => {
    const [soundfontSlug = "", displayName = "", strudel] = row.split("|");
    return {
      program,
      displayName,
      soundfontSlug,
      strudelSound: strudel || `gm_${soundfontSlug}`,
    };
  }))();

/** Not one of the 128 melodic programs: the drum kit on General MIDI channel 10. */
export const GM_DRUMS = 128;

/** Lowest and highest MIDI key with a drum sample in every soundfont kit we use. */
export const GM_KIT = [28, 87] as const;

/** General MIDI standard percussion key names starting from MIDI key 35 (through key 81). */
export const GM_DRUM_NAMES: string[] = /* @__PURE__ */ (() =>
  "acoustic-bass-drum|bass-drum-1|side-stick|acoustic-snare|hand-clap|electric-snare|low-floor-tom|closed-hi-hat|high-floor-tom|pedal-hi-hat|low-tom|open-hi-hat|low-mid-tom|hi-mid-tom|crash-cymbal-1|high-tom|ride-cymbal-1|chinese-cymbal|ride-bell|tambourine|splash-cymbal|cowbell|crash-cymbal-2|vibraslap|ride-cymbal-2|hi-bongo|low-bongo|mute-hi-conga|open-hi-conga|low-conga|high-timbale|low-timbale|high-agogo|low-agogo|cabasa|maracas|short-whistle|long-whistle|short-guiro|long-guiro|claves|hi-wood-block|low-wood-block|mute-cuica|open-cuica|mute-triangle|open-triangle".split(
    "|",
  ))();

/** Canonical display name → GM program (0–127), derived directly from `GM_TABLE`. */
export const GM_INSTRUMENTS: Record<string, number> = /* @__PURE__ */ (() =>
  Object.fromEntries(
    GM_TABLE.split("\n").map((row, program) => [row.split("|")[1]!, program]),
  ))();

/** Soundfont folder slugs indexed by program (0–127) plus index 128 (`"percussion"`). */
export const GM_FOLDERS: string[] = /* @__PURE__ */ (() => [
  ...GM_TABLE.split("\n").map((row) => row.split("|")[0]!),
  "percussion",
])();

/** Strudel `gm_*` soundfont names indexed by GM program (0–127). */
export const GM_PROGRAM_SOUNDS: readonly string[] = /* @__PURE__ */ (() =>
  GM_TABLE.split("\n").map((row) => {
    const [slug = "", , strudel] = row.split("|");
    return strudel || `gm_${slug}`;
  }))();
