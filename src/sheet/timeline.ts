/** @file Which written notes are sounding at a moment, and what stretch of the music a choice of notes covers. */
import { compare, toNumber } from "../score/ratio.js";
import type { Head } from "../score/perform.js";
import type { Score } from "../score/read.js";
import type { Loop } from "../sound/player.js";

export function headsAt(heads: readonly Head[], t: number): Set<number> {
  const on = new Set<number>();
  for (const h of heads) {
    if (h.from > t) break;
    if (t < h.to && !h.rest) on.add(h.id);
  }
  return on;
}

/**
 * What is heard when a choice of notes goes round: from its first note as it is written, until all of it has
 * been played, repeats and endings and all. Of several such times the shortest, so that nothing is heard twice
 * for nothing; and where the whole comes more than once, the latest that has begun by `near`, or else the first.
 */
export function stretchOf(heads: readonly Head[], chosen: ReadonlySet<number>, { voices }: Score, near = -Infinity): Loop | null {
  const mine = heads.filter((h) => chosen.has(h.id));
  if (!mine.length) return null;
  const all = new Set(mine.map((h) => h.id));
  const written = new Map(voices.flatMap((v) => v.notes).filter((n) => all.has(n.id)).map((n) => [n.id, toNumber(n.at)]));
  const first = Math.min(...written.values());
  const span = (from: number, to: number): Loop => ({ from: mine[from]!.from, to: Math.max(...mine.slice(from, to + 1).map((h) => h.to)) });
  const times: Loop[] = [], count = new Map<number, number>();
  let [left, begun] = [0, -1];
  for (const [right, { id }] of mine.entries()) {
    count.set(id, (count.get(id) ?? 0) + 1);
    if (count.size < all.size) continue;
    // What comes again later need not be heard now.
    for (let n = count.get(mine[left]!.id)!; n > 1; n = count.get(mine[left]!.id)!) count.set(mine[left++]!.id, n - 1);
    const begins = mine.findLastIndex((h, i) => i <= left && written.get(h.id) === first);
    if (begins > begun) times.push(span((begun = begins), right));
  }
  return times.findLast((t) => t.from <= near) ?? times[0] ?? span(0, mine.length - 1);
}

/** The bars as they are played, counted from 0 as they are written, with the moment each begins. */
export function barsPlayed(heads: readonly Head[], { voices }: Score): { at: number; bar: number }[] {
  const barOf = new Map(voices.flatMap((v) => v.notes.map((n) => [n.id, n.bar])));
  const [here, before] = [new Set<number>(), new Set<number>()];
  const played: { at: number; bar: number }[] = [];
  for (const { id, from } of heads) {
    const bar = barOf.get(id);
    if (bar === undefined) continue;
    const now = played.at(-1)?.bar ?? -1;
    // It is another bar, unless a voice is only late in the one before it; and the same one again, if a note of it is.
    if (bar > now || (bar < now ? before : here).has(id)) {
      played.push({ at: from, bar });
      here.clear();
    }
    here.add(id);
    before.add(id);
  }
  return played;
}

/** The four bars somebody would practise who is in this one: from a multiple of four, not counting an upbeat. */
export function fourAround({ voices }: Score, bar: number): readonly [number, number] {
  const bars = voices[0]!.bars;
  const last = Math.max(...voices.map((v) => v.bars.length)) - 1;
  const [first] = bars;
  const upbeat = first?.meter && compare(first.length, first.meter) < 0 ? 1 : 0;
  const from = Math.max(0, Math.floor((bar - upbeat) / 4)) * 4 + upbeat;
  return [bar < upbeat ? 0 : from, Math.min(from + 3, last)];
}

/** Every note in these bars. */
export const notesOf = (score: Score, [from, to]: readonly [number, number]): Set<number> =>
  new Set(score.voices.flatMap((v) => v.notes).filter((n) => n.bar >= from && n.bar <= to).map((n) => n.id));

/** For each bar of `before` where it is in `after`: the bars that nobody touched, and between two of those, one for one. */
function barsKept(before: Score, after: Score): Map<number, number> {
  const [old, now] = [before, after].map((score) => Array.from({ length: barsIn(score) }, (_, i) =>
    score.voices.map(({ bars }) => { const text = bars[i]?.text; return text ? score.abc.slice(text.start, text.end).trim() : ""; }).join("\n"))) as [string[], string[]];
  const shorter = Math.min(old.length, now.length);
  let [head, tail] = [0, 0];
  while (head < shorter && old[head] === now[head]) head++;
  while (tail < shorter - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  // In what is left: the longest row of bars that both have, in this order.
  const [m, n] = [old.length - tail, now.length - tail];
  const same = Array.from({ length: m - head + 1 }, () => new Uint16Array(n - head + 1));
  for (let i = m - 1; i >= head; i--) for (let j = n - 1; j >= head; j--)
    same[i - head]![j - head] = old[i] === now[j] ? same[i - head + 1]![j - head + 1]! + 1 : Math.max(same[i - head + 1]![j - head]!, same[i - head]![j - head + 1]!);
  const kept = new Map<number, number>();
  let [i, j] = [head, head], [from, to] = [head, head];
  /** Bars that were rewritten are still those bars. */
  const rewritten = () => { for (; from < i && to < j; from++, to++) kept.set(from, to); [from, to] = [i + 1, j + 1]; };
  for (let k = 0; k < head; k++) kept.set(k, k);
  while (i < m && j < n) {
    if (old[i] === now[j]) { rewritten(); kept.set(i++, j++); }
    else if (same[i - head + 1]![j - head]! >= same[i - head]![j - head + 1]!) i++;
    else j++;
  }
  [i, j] = [m, n];
  rewritten();
  for (let k = 0; k < tail; k++) kept.set(m + k, n + k);
  return kept;
}
const barsIn = ({ voices }: Score) => Math.max(0, ...voices.map((v) => v.bars.length));

/**
 * Notes are named by where they stand in the ABC. After an edit, the same music under its new names: whole bars are
 * still whole bars, with whatever has been written into them; and of part of a bar, what was not rewritten.
 */
export function renamed(ids: ReadonlySet<number>, before: Score, after: Score): Set<number> {
  const passage = passageOf(before, ids);
  if (!passage) return new Set();
  const kept = barsKept(before, after);
  const chosen = before.voices.map((v) => v.notes.filter((n) => ids.has(n.id)));
  if (passage.whole) {
    const bars = [...kept].flatMap(([was, is]) => (was >= passage.bars[0] && was <= passage.bars[1] ? [is] : []));
    const everybody = chosen.every((notes) => notes.length);
    return new Set(after.voices.filter((_, v) => everybody || chosen[v]?.length).flatMap((v) => v.notes).filter((n) => n.bar >= Math.min(...bars) && n.bar <= Math.max(...bars)).map((n) => n.id));
  }
  return new Set(chosen.flatMap((notes, v) => notes.flatMap(({ id, bar }) => {
    const [was, is] = [before.voices[before.voices[v]!.over ?? v]?.bars[bar]?.text, after.voices[after.voices[v]?.over ?? v]?.bars[kept.get(bar) ?? -1]?.text];
    if (!was || !is) return [];
    const at = moved(id - was.start, before.abc.slice(was.start, was.end), after.abc.slice(is.start, is.end));
    return at === null ? [] : after.voices[v]!.notes.filter(({ span }) => span.start <= is.start + at && is.start + at < span.end).map((n) => n.id);
  })));
}
/**
 * A text that was changed in one place: so much at its beginning is as it was, and so much at its end.
 * When one of two ":" went, the text alone cannot say which. The `caret` can: it stands behind what was written.
 */
function unchanged(before: string, after: string, caret = after.length): [head: number, tail: number] {
  const shorter = Math.min(before.length, after.length);
  let [head, tail] = [0, 0];
  while (head < shorter && before[head] === after[head]) head++;
  while (tail < shorter - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const behind = after.length - caret;
  return head + tail === shorter && behind > tail && behind <= shorter && before.endsWith(after.slice(caret)) ? [shorter - behind, behind] : [head, tail];
}
/** Tells where the beginning or the end of a stretch of text is now. What was written at its end is in it. */
export function moving(before: string, after: string, caret?: number): (at: number, end: boolean) => number {
  const [head, tail] = unchanged(before, after, caret);
  return (at, end) => {
    if (end ? at < head : at <= head) return at;
    return at >= before.length - tail ? at + after.length - before.length : end ? after.length - tail : head;
  };
}
/** Where a letter is after the text around it was changed in one place. */
function moved(at: number, before: string, after: string): number | null {
  const [head, tail] = unchanged(before, after);
  if (at < head) return at;
  if (at >= before.length - tail) return at + after.length - before.length;
  return head < after.length - tail ? Math.min(at, after.length - tail - 1) : null;
}

/** The notes written by the ABC between two offsets. */
export const notesIn = (score: Score, from: number, to: number): Set<number> =>
  new Set(score.voices.flatMap((v) => v.notes).filter((n) => n.span.start < to && n.span.end > from).map((n) => n.id));

export interface Passage {
  /** The first and the last bar it touches, counted from 0. */
  bars: readonly [number, number];
  /** It is these bars, and not part of one. */
  whole: boolean;
  notes: Set<number>;
}
/** What a choice of notes is, as somebody who practises would say it. One note stands for its bar. */
export function passageOf(score: Score, chosen: ReadonlySet<number>): Passage | null {
  const notes = score.voices.flatMap((v) => v.notes);
  const picked = notes.filter((n) => chosen.has(n.id));
  if (!picked.length) return null;
  const bars = [Math.min(...picked.map((n) => n.bar)), Math.max(...picked.map((n) => n.bar))] as const;
  const inside = notes.filter((n) => n.bar >= bars[0] && n.bar <= bars[1]);
  const voices = new Set(picked.map((n) => n.voice));
  const whole = picked.length === 1 || inside.every((n) => !voices.has(n.voice) || chosen.has(n.id));
  return { bars, whole, notes: new Set((whole ? inside : picked).map((n) => n.id)) };
}
