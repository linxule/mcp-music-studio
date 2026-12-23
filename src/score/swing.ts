/**
 * @file Swing: the second half of each beat comes late, by an exact amount.
 *
 * 50 is straight, 66 is close to triplets, 75 is a dotted pair. Eighths swing in x/4
 * and sixteenths in x/8. Only a note that fills its half-beat moves, so triplets and
 * faster notes keep their own time.
 */
import { add, compare, equal, mul, ratio, sub, type Ratio } from "./ratio.js";
import type { Score, ScoreBar, ScoreNote, ScoreVoice } from "./read.js";

const beatOf = (bar: ScoreBar): Ratio | null => {
  const unit = bar.signature === "C" ? 4 : Number(bar.signature.split("/")[1]);
  return unit === 4 || unit === 8 ? ratio(1, unit) : null;
};
const isMultiple = (a: Ratio, b: Ratio) => (a.n * b.d) % (a.d * b.n) === 0n;

export function swing(score: Score, percent: number): Score {
  const amount = Math.min(75, percent);
  if (!(amount > 50)) return score;
  const stretch = sub(ratio(Math.round(amount * 100), 5000), ratio(1));
  const swung = (voice: ScoreVoice): ScoreVoice => {
    const notes = voice.notes.map((n) => ({ ...n }));
    /** Notes that begin together move together. */
    const onsets: ScoreNote[][] = [];
    for (const note of notes) {
      const last = onsets.at(-1);
      if (last && equal(last[0]!.at, note.at)) last.push(note);
      else onsets.push([note]);
    }
    const starts = onsets.map((o) => o[0]!.at);
    onsets.forEach((group, i) => {
      const bar = voice.bars[group[0]!.bar]!;
      const beat = beatOf(bar);
      if (!beat) return;
      const half = mul(beat, ratio(1, 2));
      // A pickup is counted back from the bar line it leads to.
      const early = bar.index === 0 && bar.meter && compare(bar.length, bar.meter) < 0 ? sub(bar.meter, bar.length) : ratio(0);
      const position = add(sub(starts[i]!, bar.at), early);
      if (!isMultiple(position, half) || isMultiple(position, beat)) return;
      if (i > 0 && compare(starts[i - 1]!, sub(starts[i]!, half)) > 0) return;
      if (i < starts.length - 1 && compare(starts[i + 1]!, add(starts[i]!, half)) < 0) return;
      const delay = mul(half, stretch);
      for (const note of onsets[i - 1] ?? []) if (equal(add(note.at, note.dur), starts[i]!)) note.dur = add(note.dur, delay);
      for (const note of group) {
        note.at = add(note.at, delay);
        note.dur = sub(note.dur, delay);
      }
    });
    return { ...voice, notes };
  };
  return { ...score, voices: score.voices.map(swung), ...(score.countIn ? { countIn: swung(score.countIn) } : {}) };
}
