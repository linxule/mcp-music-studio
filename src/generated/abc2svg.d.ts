/** One symbol in a voice. Only the fields src/score/ reads. */
export interface AbcSymbol {
  type: number;
  next?: AbcSymbol;
  extra?: AbcSymbol;
  time: number;
  /** Absent on symbols that take no time, such as `P:`. */
  dur?: number;
  dur_orig?: number;
  istart: number;
  iend: number;
  /** Where it was put on its line. */
  x?: number;
  /** `acc`: the accidental written in front of it. 1 sharp, -1 flat, 3 natural. */
  notes?: { pit: number; acc?: number | number[]; midi: number; tie_ty?: number; a_dd?: { name: string }[] }[];
  a_dd?: { name: string }[];
  a_gch?: { type: string; text: string }[];
  a_ly?: ({ t: string } | undefined)[];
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
}
export interface AbcVoice {
  v: number;
  id: string;
  nm?: string;
  sym?: AbcSymbol;
  /** The voice that what follows a `&` in this one goes to. */
  voice_down?: AbcVoice;
  meter: { wmeasure: number; a_meter?: { top: string; bot?: string }[] };
  clef?: { clef_type: string };
  /** While reading: the accidentals so far in this bar by pitch, and the key by letter. */
  acc?: number[];
  ckey?: { k_map?: ArrayLike<number> };
}
export interface AbcUser {
  img_out?(svg: string): void;
  errbld?(severity: string, text: string, file?: string, offset?: number): void;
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
  voice_adj(staffChange?: boolean): void;
  get_voice_tb(): AbcVoice[];
  get_curvoice(): AbcVoice | undefined;
  get_cur_sy(): { voices: ({ st: number; second?: boolean } | undefined)[] };
  get_parse(): { istart: number };
  /** While a line is being drawn: add markup to it, a point in its units, a height in its units. */
  out_svg(markup: string): void;
  out_sxsy(x: number, between: string, y: number): void;
  ah(height: number): number;
}
export const abc2svg: { version: string };
