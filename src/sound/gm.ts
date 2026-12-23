/** The folder each General MIDI program's samples are in, in the soundfonts we use. 128 is the drum kit. */
/** Not one of the 128 programs: the kit on General MIDI's channel 10. */
export const DRUMS = 128;
/** The lowest and highest key with a drum on it, in every kit we use. */
export const KIT = [28, 87] as const;
/** The General MIDI drums, from key 35. */
export const DRUM_NAMES = `
  acoustic-bass-drum bass-drum-1 side-stick acoustic-snare hand-clap electric-snare low-floor-tom closed-hi-hat high-floor-tom pedal-hi-hat
  low-tom open-hi-hat low-mid-tom hi-mid-tom crash-cymbal-1 high-tom ride-cymbal-1 chinese-cymbal ride-bell tambourine splash-cymbal cowbell
  crash-cymbal-2 vibraslap ride-cymbal-2 hi-bongo low-bongo mute-hi-conga open-hi-conga low-conga high-timbale low-timbale high-agogo low-agogo
  cabasa maracas short-whistle long-whistle short-guiro long-guiro claves hi-wood-block low-wood-block mute-cuica open-cuica mute-triangle open-triangle
`.trim().split(/\s+/);

export const GM_FOLDERS = `
  acoustic_grand_piano bright_acoustic_piano electric_grand_piano honkytonk_piano electric_piano_1 electric_piano_2 harpsichord clavinet
  celesta glockenspiel music_box vibraphone marimba xylophone tubular_bells dulcimer
  drawbar_organ percussive_organ rock_organ church_organ reed_organ accordion harmonica tango_accordion
  acoustic_guitar_nylon acoustic_guitar_steel electric_guitar_jazz electric_guitar_clean electric_guitar_muted overdriven_guitar distortion_guitar guitar_harmonics
  acoustic_bass electric_bass_finger electric_bass_pick fretless_bass slap_bass_1 slap_bass_2 synth_bass_1 synth_bass_2
  violin viola cello contrabass tremolo_strings pizzicato_strings orchestral_harp timpani
  string_ensemble_1 string_ensemble_2 synth_strings_1 synth_strings_2 choir_aahs voice_oohs synth_choir orchestra_hit
  trumpet trombone tuba muted_trumpet french_horn brass_section synth_brass_1 synth_brass_2
  soprano_sax alto_sax tenor_sax baritone_sax oboe english_horn bassoon clarinet
  piccolo flute recorder pan_flute blown_bottle shakuhachi whistle ocarina
  lead_1_square lead_2_sawtooth lead_3_calliope lead_4_chiff lead_5_charang lead_6_voice lead_7_fifths lead_8_bass_lead
  pad_1_new_age pad_2_warm pad_3_polysynth pad_4_choir pad_5_bowed pad_6_metallic pad_7_halo pad_8_sweep
  fx_1_rain fx_2_soundtrack fx_3_crystal fx_4_atmosphere fx_5_brightness fx_6_goblins fx_7_echoes fx_8_scifi
  sitar banjo shamisen koto kalimba bagpipe fiddle shanai
  tinkle_bell agogo steel_drums woodblock taiko_drum melodic_tom synth_drum reverse_cymbal
  guitar_fret_noise breath_noise seashore bird_tweet telephone_ring helicopter applause gunshot
  percussion
`.trim().split(/\s+/);

const NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
/** Every bank has one recording per semitone between these. */
export const [LOWEST, HIGHEST] = [21, 108];

export const sampleName = (pitch: number) => `${NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
