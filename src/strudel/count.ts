/** @file How a pattern is counted: which metre its cycles are, how many bars to each, and where it comes round. */
import type { Metre } from "./bar.js";
import type { Note, Tempo } from "./notes.js";

export interface Count extends Metre {
  /** Bars to a cycle; a half where one bar takes two cycles. */
  bars: number;
}

/** Quarter notes to a cycle. */
export const quartersOf = ({ top, bottom, bars }: Count): number => (4 * top * bars) / bottom;
export const beatsPerMinute = (count: Count, { cps }: Pick<Tempo, "cps">): number => 60 * cps * quartersOf(count);

const FOUR: Count = { top: 4, bottom: 4, bars: 1 };
/** By how many quarter notes a cycle has. */
const METRES: Record<string, Count> = {
  "0.5": { ...FOUR, bars: 1 / 8 }, "1": { ...FOUR, bars: 1 / 4 }, "1.5": { top: 3, bottom: 8, bars: 1 }, "2": { top: 2, bottom: 4, bars: 1 }, "2.5": { top: 5, bottom: 8, bars: 1 },
  "3": { top: 3, bottom: 4, bars: 1 }, "3.5": { top: 7, bottom: 8, bars: 1 }, "4": FOUR, "4.5": { top: 9, bottom: 8, bars: 1 }, "5": { top: 5, bottom: 4, bars: 1 },
  "6": { top: 6, bottom: 4, bars: 1 }, "7": { top: 7, bottom: 4, bars: 1 }, "8": { ...FOUR, bars: 2 }, "12": { ...FOUR, bars: 3 }, "16": { ...FOUR, bars: 4 }, "32": { ...FOUR, bars: 8 },
};

/** `setcps(96/60/4)` says that a cycle has four beats, `setcpm(90/3)` that it has three. Null when the code gives a bare number. */
export function beatsSaid(code: string): number | null {
  const bare = code.replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1|\/\*[^]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const [, unit, said] = /(?:\bset|\.)(cps|cpm)\s*\(((?:[^()]|\([^()]*\))*)\)/.exec(bare) ?? [];
  if (!said) return null;
  const by = (unit === "cpm" ? /\/\s*(\d+(?:\.\d+)?)\s*$/ : /\/\s*60\s*\/\s*(\d+(?:\.\d+)?)\s*$/).exec(said) ?? /\/\s*\(\s*(?:60\s*\*\s*)?(\d+(?:\.\d+)?)(?:\s*\*\s*60)?\s*\)\s*$/.exec(said);
  if (by) return Number(by[1]);
  return unit === "cps" && /\/\s*240\s*$/.test(said) ? 4 : null;
}
/** A metre written beside the tempo, or on a line of its own: `setcps(120/60/3) // 6/8`. */
const metreSaid = (code: string): Metre | null => {
  const said = /^[ \t]*(?:setcp[sm]\s*\(.*\)[ \t]*;?[ \t]*)?\/\/[ \t]*(\d{1,2})\/(2|4|8|16)\b/m.exec(code);
  return said && { top: Number(said[1]), bottom: Number(said[2]) };
};

type Timed = Pick<Note, "from" | "to"> & Partial<Pick<Note, "sound">>;
const onGrid = (x: number) => Math.abs(x - Math.round(x)) < 1e-6;
const part = (notes: readonly Timed[], fits: (n: Timed) => boolean) => notes.filter(fits).length / (notes.length || 1);

/** The beats that only this way of counting has. All of them have the first, and four shares its third with six eighths. */
const OWN: Record<number, readonly number[]> = { 4: [1 / 4, 3 / 4], 3: [1 / 3, 2 / 3], 5: [1, 2, 3, 4].map((k) => k / 5), 3.5: [1, 2, 3, 4, 5, 6].map((k) => k / 7) };

/**
 * How the author counts, if the code says so, and otherwise as one hears it: by a part that plays just the beats, as a
 * kick does; or by which beats are struck most often; or, if that settles nothing, by how most of the notes come out
 * even. What goes on inside a beat must not decide: a shuffle over four beats comes out even in three as well.
 */
export function countOf(code: string, notes: readonly Timed[]): Count {
  const said = metreSaid(code), beats = beatsSaid(code);
  if (said) {
    const bars = beats ? beats / ((4 * said.top) / said.bottom) : 1;
    if (onGrid(bars) || onGrid(1 / bars)) return { ...said, bars };
  }
  const even = (q: number) => part(notes, ({ from }) => onGrid(from * q * 4)), fits = (q: number) => part(notes, ({ from }) => onGrid(from * q * 4) || onGrid(from * q * 3));
  const struck = (q: number) => OWN[q]!.reduce((sum, at) => sum + notes.filter(({ from }) => onGrid(from - at)).length, 0) / OWN[q]!.length;
  const sounds = [...new Set(notes.map((n) => n.sound))].map((sound) => notes.filter((n) => n.sound === sound)), beatsIn = (q: number) => (q % 1 ? 2 * q : q);
  const keeps = (q: number) => sounds.filter((all) => all.every(({ from }) => onGrid(from * beatsIn(q))) && OWN[q]!.some((at) => all.some(({ from }) => onGrid(from - at)))).length;
  // A kick on one and three is no beat of three. (On two and five of six it is: then the eighths have settled it.)
  const halves = sounds.some((all) => all.every(({ from }) => onGrid(from * 2)) && all.some(({ from }) => onGrid(from)) && all.some(({ from }) => !onGrid(from)));
  const better = (q: number, than: number) => Math.sign(keeps(q) - keeps(than)) || Math.sign(struck(q) - struck(than)) || (!halves && !keeps(than) && even(q) > even(than) + 0.3 ? 1 : -1);
  const quarters = beats && METRES[beats] ? beats : [3, 5, 3.5].reduce((best, q) => (fits(q) > 0.85 && better(q, best) > 0 ? q : best), 4);
  // Three quarters are two dotted ones as well: whichever has fewer notes held over its beats.
  if (quarters === 3) {
    const over = (beat: number) => part(notes, ({ from, to }) => { const next = (Math.floor(from / beat + 1e-6) + 1) * beat; return next < to - 1e-6 && !onGrid(from / beat); });
    const [three, two] = [over(1 / 3), over(1 / 2)];
    const starts = (at: number) => part(notes, ({ from }) => onGrid(from - at));
    if (two < three && starts(1 / 2) > 0) return { top: 6, bottom: 8, bars: 1 };
  }
  if (quarters === 6 && part(notes, ({ from }) => onGrid(from * 4)) > part(notes, ({ from }) => onGrid(from * 6))) return { top: 12, bottom: 8, bars: 1 };
  return METRES[quarters]!;
}

/** The furthest that is looked for the end of a loop, in cycles. */
export const FURTHEST = 64;

/** After how many cycles the music is where it began, if it is within what was read. */
export function loopOf(notes: readonly Pick<Note, "from" | "to" | "pitch" | "sound" | "gain">[], read = FURTHEST): number | null {
  const near = (x: number) => Math.round(x * 1e6);
  const cycles = Array.from({ length: read }, (): string[] => []);
  for (const { from, to, pitch, sound, gain } of notes) cycles[Math.floor(from + 1e-9)]?.push([near(from - Math.floor(from + 1e-9)), near(to - from), pitch === null ? "" : near(pitch), sound, near(gain)].join());
  const whole = cycles.map((notes) => notes.sort().join(" "));
  for (let length = 1; length <= read / 2; length++) if (whole.every((cycle, i) => i < length || cycle === whole[i - length])) return length;
  return null;
}
