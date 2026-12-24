/**
 * @file Where a line of the author's ABC turns over when it is wider than the page.
 *
 * The engine takes one line after another, each to the bar nearest an even share, and
 * so leaves a bar by itself at the end. Here all the turns are chosen together, as TeX
 * does for a paragraph: the choice whose lines are least stretched and least squeezed.
 */

/** The music from one place where a line may end to the next. */
export interface Piece {
  /** Its width as the engine would like it, and the least it can do with. */
  nice: number;
  least: number;
  /** What the piece after it already needs on this line. */
  edge: number;
  /** What a line that starts with it takes over from the one before: a repeat sign, or the number of an ending. */
  opens?: { nice: number; least: number };
  /** What starting a line with it breaks: nothing, a bar, or a beam or tuplet too. */
  breaks: 0 | 1 | 2;
}

/** How much more than its width a line may hold before it looks cramped. */
const SQUEEZE = 0.25;
/** Rather a cramped line than a bar in two, and rather that than a beam in two. */
const CRAMPED = 1;
const BREAKING = [0, 2, 6] as const;
/** A bar stretched out by itself looks emptier than two on a line as loose. */
const ALONE = 2;

/** What it costs to set music this wide on a line of `width`; Infinity when it does not go on it. */
export function cost(nice: number, least: number, width: number, breaks: Piece["breaks"], alone: boolean): number {
  if (least >= width) return Infinity;
  const broken = BREAKING[breaks];
  if (nice <= width) return broken + ((width - nice) / width) ** 2 * (alone ? ALONE : 1);
  const over = (nice - width) / width;
  return broken + (over <= SQUEEZE ? over ** 2 : CRAMPED + over);
}

/** The pieces that start a new line, for lines of `width`, the first of them `first` wide. Null if one of them fits on no line. */
export function turns(pieces: readonly Piece[], width: number, first = width): number[] | null {
  // best[i]: the pieces from i on, set as well as they can be.
  const best: { cost: number; next: number }[] = Array(pieces.length + 1);
  best[pieces.length] = { cost: 0, next: pieces.length };
  for (let i = pieces.length - 1; i >= 0; i--) {
    best[i] = { cost: Infinity, next: i + 1 };
    const line = i ? width : first;
    let [nice, least, bars] = [pieces[i]!.opens?.nice ?? 0, pieces[i]!.opens?.least ?? 0, 0];
    for (let next = i + 1; next <= pieces.length && least < line; next++) {
      const piece = pieces[next - 1]!;
      nice += piece.nice;
      least += piece.least;
      if (next === i + 1 || !piece.breaks) bars += 1;
      const all = cost(nice, least + piece.edge, line, pieces[i]!.breaks, bars === 1) + best[next]!.cost;
      if (all < best[i]!.cost) best[i] = { cost: all, next };
    }
  }
  if (best[0]!.cost === Infinity) return null;
  const starts: number[] = [];
  for (let i = best[0]!.next; i < pieces.length; i = best[i]!.next) starts.push(i);
  return starts;
}
