/** @file What Strudel calls the General MIDI instruments. Its own file, so that a widget can have the names without the converter. */

/**
 * GM program number → Strudel soundfont name, indexed by program (0–127).
 *
 * ABC's `%%MIDI program 73` and Strudel's `gm_flute` name the same instrument;
 * without this table a flute part converted to a piano with nothing said about
 * it. The names are Strudel's own spellings — several differ from the GM
 * caption (program 0 is `gm_piano`, not `gm_acoustic_grand_piano`; 4 is
 * `gm_epiano1`; 23 is `gm_bandoneon`) — and a test checks every one of them
 * against the pinned REPL bundle's sound list.
 */
export const GM_PROGRAM_SOUNDS: readonly string[] = [
  // 0–7 piano
  "gm_piano", "gm_piano" /* gm_bright_acoustic_piano is not in the REPL bundle */, "gm_piano" /* gm_electric_grand_piano is not in the REPL bundle */, "gm_piano" /* gm_honky_tonk_piano is not in the REPL bundle */,
  "gm_epiano1", "gm_epiano2", "gm_harpsichord", "gm_clavinet",
  // 8–15 chromatic percussion
  "gm_celesta", "gm_glockenspiel", "gm_music_box", "gm_vibraphone",
  "gm_marimba", "gm_xylophone", "gm_tubular_bells", "gm_dulcimer",
  // 16–23 organ
  "gm_drawbar_organ", "gm_percussive_organ", "gm_rock_organ", "gm_church_organ",
  "gm_reed_organ", "gm_accordion", "gm_harmonica", "gm_bandoneon",
  // 24–31 guitar
  "gm_acoustic_guitar_nylon", "gm_acoustic_guitar_steel", "gm_electric_guitar_jazz",
  "gm_electric_guitar_clean", "gm_electric_guitar_muted", "gm_overdriven_guitar",
  "gm_distortion_guitar", "gm_guitar_harmonics",
  // 32–39 bass
  "gm_acoustic_bass", "gm_electric_bass_finger", "gm_electric_bass_pick", "gm_fretless_bass",
  "gm_slap_bass_1", "gm_slap_bass_2", "gm_synth_bass_1", "gm_synth_bass_2",
  // 40–47 strings
  "gm_violin", "gm_viola", "gm_cello", "gm_contrabass",
  "gm_tremolo_strings", "gm_pizzicato_strings", "gm_orchestral_harp", "gm_timpani",
  // 48–55 ensemble
  "gm_string_ensemble_1", "gm_string_ensemble_2", "gm_synth_strings_1", "gm_synth_strings_2",
  "gm_choir_aahs", "gm_voice_oohs", "gm_synth_choir", "gm_orchestra_hit",
  // 56–63 brass
  "gm_trumpet", "gm_trombone", "gm_tuba", "gm_muted_trumpet",
  "gm_french_horn", "gm_brass_section", "gm_synth_brass_1", "gm_synth_brass_2",
  // 64–71 reed
  "gm_soprano_sax", "gm_alto_sax", "gm_tenor_sax", "gm_baritone_sax",
  "gm_oboe", "gm_english_horn", "gm_bassoon", "gm_clarinet",
  // 72–79 pipe
  "gm_piccolo", "gm_flute", "gm_recorder", "gm_pan_flute",
  "gm_blown_bottle", "gm_shakuhachi", "gm_whistle", "gm_ocarina",
  // 80–87 synth lead
  "gm_lead_1_square", "gm_lead_2_sawtooth", "gm_lead_3_calliope", "gm_lead_4_chiff",
  "gm_lead_5_charang", "gm_lead_6_voice", "gm_lead_7_fifths", "gm_lead_8_bass_lead",
  // 88–95 synth pad
  "gm_pad_new_age", "gm_pad_warm", "gm_pad_poly", "gm_pad_choir",
  "gm_pad_bowed", "gm_pad_metallic", "gm_pad_halo", "gm_pad_sweep",
  // 96–103 synth effects
  "gm_fx_rain", "gm_fx_soundtrack", "gm_fx_crystal", "gm_fx_atmosphere",
  "gm_fx_brightness", "gm_fx_goblins", "gm_fx_echoes", "gm_fx_sci_fi",
  // 104–111 ethnic
  "gm_sitar", "gm_banjo", "gm_shamisen", "gm_koto",
  "gm_kalimba", "gm_bagpipe", "gm_fiddle", "gm_shanai",
  // 112–119 percussive
  "gm_tinkle_bell", "gm_agogo", "gm_steel_drums", "gm_woodblock",
  "gm_taiko_drum", "gm_melodic_tom", "gm_synth_drum", "gm_reverse_cymbal",
  // 120–127 sound effects
  "gm_guitar_fret_noise", "gm_breath_noise", "gm_seashore", "gm_bird_tweet",
  "gm_telephone", "gm_helicopter", "gm_applause", "gm_gunshot",
];
