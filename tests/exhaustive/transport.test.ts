// Quantized swaps, run through every short sequence of swaps, playing and interruptions on the real transport.
// The expected music is a plain list of the swaps asked for: at any moment the newest one whose bar has come.
import { expect, it } from "vitest";
import type { Piece } from "../../src/strudel/engine";
import { Transport } from "../../src/strudel/transport";
import { everySequence, LONG } from "./every";

const steps: { name: string; bars?: number; play?: number; frozen?: number; withdraw?: true; now?: true }[] = [
  { name: "swap at the next bar", bars: 1 },
  { name: "swap in 3 bars", bars: 3 },
  { name: "swap at once", now: true },
  { name: "take the last swap back", withdraw: true },
  { name: "play half a bar", play: 0.5 },
  { name: "play 2 bars", play: 2 },
  { name: "the page stands still for 2 bars", frozen: 2 },
];

it("every note comes from the newest swap whose bar has come and hears that swap's state; every swap is told once what became of it: every sequence of up to 5", LONG, () => {
  for (const sequence of everySequence(steps, 5)) {
    const why = sequence.map((s) => s.name).join(", ");
    let now = 1, tick = () => {}, frozenFrom = Infinity;
    const landed: number[] = [], givenUp: number[] = [], heard: [cycle: number, value: string][] = [];
    const transport = new Transport({
      now: () => now,
      onNote: (hap) => heard.push([Number(hap.whole!.begin), hap.value as string]),
      setInterval: (f) => { tick = f; },
      clearInterval: () => {},
    });
    /** Four notes a bar, each saying whose it is and whose state it heard. A bar is a second. */
    const piece = (id: number) => ({
      pattern: {
        queryArc(from: number, to: number) {
          const notes = [];
          for (let i = Math.ceil(from * 4); i / 4 < to; i++) notes.push({ whole: { begin: i / 4 }, part: { begin: i / 4 }, value: `${id} with state ${landed.at(-1)}`, context: {}, hasOnset: () => true });
          return notes;
        },
      },
      cps: 1,
    }) as unknown as Piece;
    const swaps: { bar: number; takeBack: () => void }[] = [];
    const swap = (at?: number) => {
      const id = swaps.length, bar = at ?? transport.asked() ?? 0;
      // Whoever waits for that bar or a later one is not heard any more.
      for (const other of swaps) if (other.bar >= bar && !(at === undefined && landed.includes(swaps.indexOf(other)))) other.bar = Infinity;
      swaps.push({ bar, takeBack: () => {} });
      swaps[id]!.takeBack = transport.play(piece(id), { at, onArrive: () => landed.push(id), onGivenUp: () => givenUp.push(id) });
    };
    const pass = (seconds: number) => { for (let t = 0; t < seconds * 10; t++) { now += 0.1; tick(); } };
    swap();
    for (const step of [...sequence, { name: "and on", play: 4 }]) {
      if (step.bars) swap(Math.floor(transport.asked()!) + step.bars);
      else if (step.now) swap();
      else if (step.withdraw) {
        const last = swaps.at(-1)!;
        if (last.bar > transport.asked()!) last.bar = Infinity;
        last.takeBack();
      } else if (step.play) pass(step.play);
      else {
        frozenFrom = Math.min(frozenFrom, transport.asked()!);
        now += step.frozen!;
        tick();
      }
    }
    const owner = (t: number) => swaps.findLastIndex((s) => s.bar <= t);
    expect(heard, why).toEqual(heard.map(([cycle]) => [cycle, `${owner(cycle)} with state ${owner(cycle)}`]));
    // Each note once, in order, and none missing before the page first stood still.
    const cycles = heard.map(([cycle]) => cycle);
    expect(cycles, why).toEqual([...new Set(cycles)].sort((a, b) => a - b));
    expect(cycles.filter((c) => c < frozenFrom), why).toEqual(Array.from({ length: Math.ceil(Math.min(frozenFrom, transport.asked()!) * 4 - 1e-6) }, (_, i) => i / 4));
    expect([...landed, ...givenUp].sort((a, b) => a - b), why).toEqual(swaps.map((_, i) => i));
    expect(givenUp.every((id) => swaps[id]!.bar === Infinity), why).toBe(true);
  }
});
