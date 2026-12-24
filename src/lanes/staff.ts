/** @file A lane drawn as a staff: strokes at their height for what has a pitch, a line of dots and crosses for each sound that has none. */
import type { Note } from "../strudel/engine";
import type { Lane } from "./lanes";
import { litAt, PAGE } from "./lit";
import { wordFor } from "./words";

const SVG = "http://www.w3.org/2000/svg";
const LINE = 11;
/** Room at the left of a bar for the note on its first beat, which would stand on the bar line. */
const INSET = 5;

const n = (x: number) => +x.toFixed(1);

/** Where everything is, for a lane and a width. */
export function plan({ rows, range }: Pick<Lane, "rows" | "range">, tall: number) {
  const pitched = range ? tall : 0, first = pitched + (range && rows.length ? LINE : 6);
  const height = rows.length ? first + (rows.length - 1) * LINE + 6 : pitched;
  const [low, high] = range ?? [0, 0];
  const y = ({ pitch, sound }: Pick<Note, "pitch" | "sound">) => (pitch === null ? first + Math.max(0, rows.indexOf(sound)) * LINE : high === low ? pitched / 2 : pitched - 5 - ((pitch - low) / (high - low)) * (pitched - 10));
  const lines = [...(range ? [0.5, pitched - 0.5] : []), ...rows.map((_, i) => first + i * LINE)];
  return { height, y, lines };
}

export class Staff {
  readonly el = document.createElementNS(SVG, "svg");
  private readonly paths = Object.fromEntries(["lines", "bars", "held", "drum", "cross", "lit-held", "lit-drum", "lit-cross"].map((name) => {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("class", name.replace("-", " "));
    this.el.append(path);
    return [name, path];
  }));
  private lit = "";

  constructor() {
    this.el.setAttribute("class", "staff");
    this.el.setAttribute("aria-hidden", "true");
  }

  /** Four cycles from `from`, `wide` px. Returns its height. */
  draw(lane: Lane, from: number, wide: number, tall: number): number {
    const { height, lines } = plan(lane, tall), top = lines[0]!, foot = lines.at(-1)!;
    this.el.setAttribute("width", String(wide));
    this.el.setAttribute("height", String(height));
    this.el.setAttribute("viewBox", `0 0 ${wide} ${height}`);
    this.set("lines", lines.map((y) => `M0 ${y}H${wide}`).join(""));
    // On one line there is no staff to cross: the bars are short strokes over it.
    const [up, down] = lines.length > 1 ? [top, foot] : [top - 5, foot + 5];
    this.set("bars", Array.from({ length: PAGE }, (_, i) => `M${n(((i + 1) / PAGE) * (wide - 1) + 0.5)} ${up}V${down}`).join(""));
    this.write("", lane, lane.notes, from, wide, tall);
    this.lit = " ";
    this.light(lane, null, from, wide, tall);
    return height;
  }

  /** What sounds at `cycle`; null for nothing. */
  light(lane: Lane, cycle: number | null, from: number, wide: number, tall: number): void {
    const lit = cycle === null || lane.silent ? [] : litAt(lane.notes, cycle);
    const key = lit.map((x) => `${x.from} ${x.pitch ?? x.sound}`).join();
    if (key === this.lit) return;
    this.lit = key;
    this.write("lit-", lane, lit, from, wide, tall);
  }

  private write(which: "" | "lit-", lane: Lane, notes: readonly Note[], from: number, wide: number, tall: number): void {
    const { y } = plan(lane, tall), x = (cycle: number) => ((cycle - from) / PAGE) * (wide - 1) + 0.5;
    const d = { held: "", drum: "", cross: "" };
    for (const note of notes) {
      const at = n(y(note)), start = x(Math.max(note.from, from)) + INSET;
      if (note.pitch !== null) d.held += `M${n(note.from < from ? 0 : start - 2)} ${at}H${n(Math.max(start + 1.5, Math.min(wide, x(note.to) - 1)))}`;
      else if (note.from < from) continue;
      else if (wordFor(note.sound, false).cross) d.cross += `M${n(start - 2.4)} ${n(at - 2.4)}l4.8 4.8m0 -4.8l-4.8 4.8`;
      else d.drum += `M${n(start - 2.6)} ${at}a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0`;
    }
    for (const kind of ["held", "drum", "cross"] as const) this.set(which + kind, d[kind]);
  }

  private set(name: string, d: string): void { this.paths[name]!.setAttribute("d", d); }
}
