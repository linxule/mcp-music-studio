/** One symbol in a voice. Only the fields src/score/ reads. */
export interface AbcSymbol {
  type: number;
  next?: AbcSymbol;
  prev?: AbcSymbol;
  /** The next in all voices together. `seqst` is set on the first of those that stand one above the other. */
  ts_next?: AbcSymbol;
  seqst?: boolean;
  extra?: AbcSymbol;
  time: number;
  /** Absent on symbols that take no time, such as `P:`. */
  dur?: number;
  dur_orig?: number;
  istart: number;
  iend: number;
  /** Where it was put on its line. */
  x?: number;
  /** Its width either side; with `seqst`, the least room and the best room before it. */
  wl?: number;
  wr?: number;
  shrink?: number;
  space?: number;
  /** A new line starts here. */
  fmt?: { barsperstaff?: number };
  /** On the bar lines that end a bar. */
  bar_num?: number;
  soln?: boolean | 1;
  beam_st?: boolean;
  beam_end?: boolean;
  in_tuplet?: boolean;
  v?: number;
  /** `acc`: the accidental written in front of it. 1 sharp, -1 flat, 3 natural. */
  /** Of a `y`, a free space. */
  width?: number;
  notes?: { pit: number; acc?: number | number[]; midi: number; tie_ty?: number; a_dd?: { name: string }[] }[];
  a_dd?: { name: string }[];
  a_gch?: { type: string; text: string }[];
  a_ly?: ({ t: string; font: AbcFont } | undefined)[];
  a_meter?: { top: string; bot?: string }[];
  tp?: { p: number; q: number; ro: number }[];
  /** Bars a multi-measure rest stands for. */
  nmeas?: number;
  wmeasure?: number;
  bar_type?: string;
  text?: string;
  tempo?: number;
  tempo_notes?: number[];
  /** The words before the number, or instead of one. */
  tempo_str1?: string;
  tempo_str2?: string;
  /** `[Q:1/4=1/8]`: as long as the note before it was. */
  new_beat?: number;
  /** Read, and not printed. */
  invis?: boolean;
}
/** `cw_tb`: how wide the letters below 128 are; `swfac` times that is pixels. */
export interface AbcFont { size: number; swfac: number; cw_tb: ArrayLike<number> }
export interface AbcVoice {
  v: number;
  id: string;
  /** Written before its first line, and before the others. */
  nm?: string;
  snm?: string;
  sym?: AbcSymbol;
  /** The voice that what follows a `&` in this one goes to. */
  voice_down?: AbcVoice;
  meter: AbcSymbol & { wmeasure: number };
  /** The key it begins in, as it sounds: how many sharps, or below zero how many flats. */
  key?: AbcSymbol & { k_sf?: number };
  clef?: AbcSymbol & { clef_type: string };
  /** While reading: the accidentals so far in this bar by pitch, and the key by letter. */
  acc?: number[];
  /** The accidentals of the notes that are tied over the coming bar line. */
  acc_tie?: number[] | null;
  /** What stands after a `&`. */
  second?: boolean;
  ckey?: AbcSymbol & { k_map?: ArrayLike<number> };
}
/** Which voices stand on which staves, and the system that follows when `%%score` changes it. */
export interface AbcSystem {
  voices: ({ st: number; second?: boolean } | undefined)[];
  staves: ({ flags: number } | undefined)[];
  next?: AbcSystem;
}
export interface AbcUser {
  img_out?(svg: string): void;
  errbld?(severity: string, text: string, file?: string, offset?: number): void;
  /** The engine's messages in other words, looked up before `$1` is filled in. */
  textrans?: Record<string, string | undefined>;
  read_file(name: string): string;
  imagesize?: string;
  get_abcmodel?(first: AbcSymbol, voices: AbcVoice[], names: string[], info: Record<string, string>): void;
  anno_stop?(
    type: string, start: number, stop: number,
    x: number, y: number, w: number, h: number, s?: AbcSymbol,
  ): void;
}
export class Abc {
  constructor(user: AbcUser);
  tosvg(name: string, abc: string): void;
  /** Receives every `%%begin…` block the parser meets. */
  do_begin_end(type: string, option: string, text: string): void;
  /** Receives every `%%` or `I:` line that is not a block. */
  do_pscom(text: string): void;
  /** Runs once the voices are read, before they are sorted into one time order. */
  new_note(...parsed: unknown[]): AbcSymbol | null | undefined;
  /** What stands after `V:1` or `K:C`, word by word, and `octave=` is one of them. */
  set_vp(words: string[]): void;
  voice_adj(staffChange?: boolean): void;
  get_voice_tb(): AbcVoice[];
  get_curvoice(): AbcVoice | undefined;
  get_cur_sy(): AbcSystem;
  set_font(name: string): void;
  /** Width and height of words in the font that is set. */
  strwh(text: string): [number, number];
  /** `pq`: when each tempo was that is on the page already, by its mark. */
  get_parse(): { istart: number; pq?: Record<string, number> };
  get_tsfirst(): AbcSymbol | undefined;
  /** The width between the margins. */
  get_lwidth(): number;
  cfmt(): { maxshrink: number };
  /** Called for every symbol before the music is cut into lines, and again as lines are made. */
  set_width(symbol: AbcSymbol): void;
  /** While a line is being drawn: add markup to it, a point in its units, a height in its units. */
  out_svg(markup: string): void;
  out_sxsy(x: number, between: string, y: number): void;
  ah(height: number): number;
}
/** What all engines share. */
export const abc2svg: { version: string; font_tb: unknown[]; font_st: Record<string, number>; [name: string]: unknown };

/** From here on every loop of the engine together may take so many turns; then it throws. */
export function allow(turns: number): void;
/** What the engine is given to do with so many letters counts, too. */
export function weigh(letters: number): void;
