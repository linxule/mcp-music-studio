// Quantized swaps, run through every short sequence of swaps, playing and clean-up on real Strudel patterns.
// The expected music is a plain list of the swaps asked for: at any moment the newest one whose bar has come.
import { expect, it } from "vitest";
import { signal, stack } from "@strudel/core";
import { hapStart, isSpliced, settle, spliceAt } from "../../src/shared/splice";
import { everySequence, LONG } from "./every";

const steps = [
  { name: "swap at the next bar", bars: 1 },
  { name: "swap in 2 bars", bars: 2 },
  { name: "swap in 3 bars", bars: 3 },
  { name: "play half a bar", play: 0.5 },
  { name: "play 2 bars", play: 2 },
  { name: "2 bars pass unplayed", skip: 2 },
  { name: "sweep" },
];

it("every note comes from the newest swap whose bar has come and hears that swap's state; a swap never heard lands nothing: every sequence of up to 5", LONG, () => {
  for (const sequence of everySequence(steps, 5)) {
    const why = sequence.map((s) => s.name).join(", ");
    const landed = [0];
    let asked = new Set<number>();
    /** Four notes a bar, each saying whose it is and whose state it heard. */
    const piece = (id: number): any => signal(() => (asked.add(id), `${id} with state ${landed.at(-1)}`)).segment(4);
    let pattern = piece(0);
    let now = 0;
    const swaps: Array<{ id: number; bar: number }> = [{ id: 0, bar: -Infinity }];
    const playing = (t: number) => swaps.findLast((s) => s.bar <= t)!.id;
    for (const step of sequence) {
      if (step.bars) {
        const id = swaps.length;
        const bar = Math.floor(now) + step.bars;
        pattern = spliceAt(pattern, piece(id), bar, stack as any, now, () => void landed.push(id));
        swaps.push({ id, bar });
      } else if (step.play) {
        const notes = pattern.queryArc(now, now + step.play).filter((hap: any) => hap.hasOnset());
        expect(notes.length, why).toBe(step.play * 4);
        for (const hap of notes) {
          const id = playing(hapStart(hap));
          expect(hap.value, `${why}: the note at ${hapStart(hap)}`).toBe(`${id} with state ${id}`);
        }
        now += step.play;
      } else if (step.skip) now += step.skip;
      else pattern = settle(pattern, now);
    }
    // Straight after a swap, with no other one waiting, no pattern older than the one playing is kept.
    if (sequence.at(-1)!.bars && swaps.slice(0, -1).every((s) => s.bar <= now)) {
      asked = new Set();
      pattern.queryArc(now, now + 4);
      expect(Math.min(...asked), why).toBe(playing(now));
    }
    // Once every bar is past: each swap has landed, in order, if it was still the newest when its bar came.
    expect(isSpliced(settle(pattern, now + 3)), why).toBe(false);
    expect(landed, why).toEqual([...new Set([0, ...Array.from({ length: now + 4 }, (_, bar) => playing(bar))])]);
  }
});
