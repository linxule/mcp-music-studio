/**
 * What somebody played becomes code that plays it: Strudel itself is asked what the text means, and the
 * answer is held against the notes that went in.
 */
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { inTime, written, type Struck } from "../../src/pattern/played";
import { noteOf } from "../../src/strudel/piece";
import { run } from "../helpers/lanes";

const LONG = 120_000;
/** What a loose hand meant is a judgement, right nearly always: always the same parts, so that a rare miss does not come and go. */
const SAME = { seed: 20261223 };
beforeAll(async () => { await run('s("bd")'); }, LONG);

const KEYS = ["c4", "eb4", "g4", "bb3"], DRUMS = ["bd", "sd", "hh"];
/** Notes on a grid, as whole steps from the beginning of a bar somewhere in the piece. */
const part = (words: string[], most = 14) => fc.record({
  steps: fc.constantFrom(4, 8, 12, 16),
  first: fc.nat(6),
  notes: fc.uniqueArray(fc.record({ word: fc.constantFrom(...words), at: fc.nat(31), for: fc.integer({ min: 1, max: 9 }) }), { minLength: 1, maxLength: most, selector: (n) => `${n.word} ${n.at}` }),
}).map(({ steps, first, notes }) => {
  // One key is not pressed again while it is down.
  const all = notes.sort((a, b) => a.at - b.at).map((n) => ({ ...n, for: Math.min(n.for, ...notes.filter((m) => m.word === n.word && m.at > n.at).map((m) => m.at - n.at)) }));
  return { steps, struck: all.map((n): Struck => ({ word: n.word, from: first + n.at / steps, to: first + (n.at + n.for) / steps })) };
});

const near = (x: number) => Math.round(x * 5000) / 5000;
const swung = (t: { swing: number; steps: number; shift: number }) => `${t.swing ? `.swingBy(${t.swing}, ${t.steps / 2})` : ""}${t.shift ? `.late(${t.shift})` : ""}`;
/** With nothing on the beat, or little, one cannot tell late from swung. */
const onBeats = (struck: readonly Struck[]) => struck.filter((s) => near(s.from * 4) % 1 === 0).length;
/** What the text plays between the first of `struck` and the last, both counted in. */
async function plays(text: string, held: boolean, struck: readonly Struck[], swing = ""): Promise<string[]> {
  const { pattern } = await run(`${held ? "note" : "s"}("${text}")${held ? ".s('triangle')" : ""}${swing}`);
  const from = Math.min(...struck.map((s) => s.from)), to = Math.max(...struck.map((s) => s.from));
  return pattern.queryArc(Math.floor(from), Math.floor(to) + 1)
    .filter((h: any) => h.hasOnset()).map((h: any) => ({ n: noteOf(h, null, false)!, word: h.value.note ?? h.value.s }))
    .filter(({ n }: any) => n.from > from - 1e-4 && n.from < to + 1e-4)
    .map(({ n, word }: any) => `${near(n.from)} ${word}${held ? ` ${near(n.to - n.from)}` : ""}`).sort();
}

describe("what was played", () => {
  it("in time is written exactly, note by note, in the bars where it was played", async () => {
    let clean = 0;
    await fc.assert(fc.asyncProperty(part(KEYS), async ({ struck }) => {
      const t = inTime(struck, 0.5)!;
      if (t.slips) return;
      clean++;
      const all = await plays(written(t, true), true, struck, swung(t)), place = (s: Struck) => Math.round(((s.from - t.shift + t.bars) % t.bars) * 1e6) / 1e6;
      // A note can last to the end of the loop, or until its key is pressed again, and no longer.
      const long = (s: Struck) => Math.min(Math.max(1, Math.round((s.to - s.from) * t.steps)) / t.steps, t.bars - place(s), ...struck.filter((o) => o.word === s.word && place(o) > place(s)).map((o) => place(o) - place(s)));
      // Played twice, once longer than the other time: it has one length now.
      if (t.swing || struck.some((s) => struck.some((o) => o !== s && o.word === s.word && place(o) === place(s)))) expect(all.map((a) => a.replace(/ \S+$/, ""))).toEqual(struck.map((s) => `${near(s.from)} ${s.word}`).sort());
      else expect(all, written(t, true)).toEqual(struck.map((s) => `${near(s.from)} ${s.word} ${near(long(s))}`).sort());
    }), { numRuns: 300 });
    expect(clean).toBeGreaterThan(200);
  }, LONG);

  it("on drums too, where only the strokes count", async () => {
    await fc.assert(fc.asyncProperty(part(DRUMS, 20), async ({ struck }) => {
      const t = inTime(struck, 0.5)!;
      if (t.slips) return;
      expect(await plays(written(t, false), false, struck, swung(t)), written(t, false)).toEqual(struck.map((s) => `${near(s.from)} ${s.word}`).sort());
    }), { numRuns: 300 });
  }, LONG);

  it("round after round is one round, and a slip in one of three does not stay", () => {
    fc.assert(fc.property(part(KEYS, 10), fc.integer({ min: 2, max: 3 }), fc.nat(), ({ steps, struck }, rounds, slip) => {
      const once = inTime(struck, 0.5)!, many = Array.from({ length: rounds }, (_, i) => struck.map((s) => ({ ...s, from: s.from + i * once.bars, to: s.to + i * once.bars }))).flat();
      // Swung eighths can be written as triplets as well, and more of them tip the scale.
      fc.pre(steps !== 12 && onBeats(struck) >= 3 && once.slips === 0 && once.bars <= 2 && struck.every((s) => s.to <= Math.floor(struck[0]!.from) + 2) && struck.length > 5);
      expect(written(inTime(many, 0.5)!, true)).toBe(written(once, true));
      if (rounds < 3) return;
      const missing = struck.length + (slip % struck.length);
      expect(written(inTime(many.filter((_, i) => i !== missing), 0.5)!, true), `without ${missing}, ${steps} steps`).toBe(written(once, true));
    }), { numRuns: 300, ...SAME });
  }, LONG);

  it("and played again as it is written, is written the same", async () => {
    await fc.assert(fc.asyncProperty(part(KEYS), async ({ struck }) => {
      const t = inTime(struck, 0.5)!, code = `note("${written(t, true)}")${swung(t)}`;
      const again = (await run(code)).pattern.queryArc(8, 8 + t.bars).filter((h: any) => h.hasOnset()).map((h: any) => ({ word: h.value.note, from: h.whole.begin.valueOf(), to: h.whole.end.valueOf() }));
      const second = inTime([...again, ...again.map((s: Struck) => ({ ...s, from: s.from + t.bars, to: s.to + t.bars }))], 0.5)!;
      const heard = async (c: string) => (await run(c)).pattern.queryArc(0, 8).filter((h: any) => h.hasOnset()).map((h: any) => `${near(h.whole.begin.valueOf())} ${h.value.note}`).sort();
      expect(await heard(`note("${written(second, true)}")${swung(second)}`), `${code} became ${written(second, true)}`).toEqual(await heard(code));
    }), { numRuns: 200 });
  }, LONG);
});

describe("a long note", () => {
  const word = (i: number) => KEYS[i % KEYS.length]!;
  it("keeps its length, in whichever bar one begins", async () => {
    let shifted = 0;
    // A phrase of one to four bars that ends in a note of one to four.
    await fc.assert(fc.asyncProperty(fc.uniqueArray(fc.nat(15), { maxLength: 6 }), fc.integer({ min: 1, max: 4 }), fc.nat(15), async (places, long, bar) => {
      const last = Math.max(-1, ...places) + 1, struck = [...places.sort((a, b) => a - b).map((at, i): Struck => ({ word: word(i), from: bar + at / 4, to: bar + (at + 1) / 4 })), { word: "g5", from: bar + last / 4, to: bar + last / 4 + long }];
      const t = inTime(struck, 0.5)!, notes = (await run(`note("${written(t, true)}")${swung(t)}.s('triangle')`)).pattern.queryArc(Math.floor(bar + last / 4), Math.floor(bar + last / 4) + 1);
      const it = notes.filter((h: any) => h.hasOnset() && h.value.note === "g5").map((h: any) => [near(h.whole.begin.valueOf()), near(h.duration.valueOf())]);
      expect(it, `${written(t, true)}${swung(t)}`).toEqual([[near(bar + last / 4), long]]);
      if (t.shift) shifted++;
    }), { numRuns: 200 });
    expect(shifted).toBeGreaterThan(0);
  }, LONG);
});

describe("the hand", () => {
  /** Enough notes to hear a beat in. */
  const enough = part(KEYS, 14).filter(({ steps, struck }) => struck.length >= 6 && steps <= 12 && onBeats(struck) >= 3);

  it("may be late, all of it, and a little off, each note: one hears the same", () => {
    fc.assert(fc.property(enough, fc.integer({ min: -25, max: 25 }), fc.array(fc.integer({ min: -8, max: 8 }), { minLength: 40, maxLength: 40 }), ({ struck }, late, off) => {
      const by = (i: number) => ((late + off[i % off.length]!) / 1000) * 0.5;
      const loose = struck.map((s, i) => ({ word: s.word, from: s.from + by(i), to: s.to + by(i + 20) }));
      const meant = inTime(struck, 0.5)!, t = inTime(loose, 0.5)!;
      const heard = ({ notes, steps, swing, bars }: typeof t) => [bars, notes.map((n) => [n.word, (n.at + (n.at % 2) * swing) / steps] as const).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))] as const;
      const [a, b] = [heard(t), heard(meant)];
      expect([a[0], a[1].map(([word]) => word)], written(t, true)).toEqual([b[0], b[1].map(([word]) => word)]);
      a[1].forEach(([, at], i) => expect(Math.abs(at - b[1][i]![1]) / 0.5, written(t, true)).toBeLessThan(0.012));
      expect(Math.abs(t.late * 1000 - late)).toBeLessThanOrEqual(8.5);
    }), { numRuns: 500, ...SAME });
  }, LONG);

  it("may swing: the notes stay plain, and how much is said once", async () => {
    await fc.assert(fc.asyncProperty(fc.constantFrom(0.2, 0.25, 1 / 3), fc.constantFrom(8, 16), fc.array(fc.constantFrom(...KEYS), { minLength: 16, maxLength: 16 }), fc.integer({ min: -15, max: 15 }), async (swing, steps, words, late) => {
      const second = 1 / (steps * 0.5), exact = words.map((word, i): Struck => ({ word, from: (i + (i % 2) * swing) / steps, to: (i + 1) / steps }));
      const t = inTime(exact.map((s) => ({ ...s, from: s.from + (late / 1000) * 0.5, to: s.to + (late / 1000) * 0.5 })), 0.5)!;
      expect(t.steps).toBe(steps);
      expect(Math.abs(t.swing - swing) * second).toBeLessThan(0.008);
      if (t.slips) return;
      const heard = await plays(written({ ...t }, true), true, exact, `.swingBy(${swing}, ${steps / 2})`);
      expect(heard.map((h) => h.split(" ").slice(0, 2).join(" "))).toEqual(exact.map((s) => `${near(s.from)} ${s.word}`).sort());
    }), { numRuns: 60, ...SAME });
  }, LONG);

  it("strikes a quick note before another, and it is no chord; fingers that roll into one are", () => {
    const off = fc.array(fc.integer({ min: -8, max: 8 }), { minLength: 8, maxLength: 8 });
    fc.assert(fc.property(fc.constantFrom(70, 84, 100, 120), off, (bpm, hand) => {
      const beat = 60 / bpm, cps = bpm / 240, play = (all: [string, number, number][]) => inTime(all.map(([word, at, long], i): Struck => { const from = 4 + (at + hand[i]! / 1000) * cps; return { word, from, to: from + long * cps }; }).sort((a, b) => a.from - b.from), cps)!;
      const grace = play([["c4", 0, beat * 0.8], ["eb4", beat - 0.07, 0.06], ["e4", beat, beat * 0.8], ["g4", 2 * beat, beat * 0.8]]), at = (word: string) => grace.notes.find((n) => n.word === word)!.at;
      expect(at("eb4"), written(grace, true)).toBeLessThan(at("e4"));
      const rolled = play([0, 2].flatMap((k) => ["c4", "e4", "g4"].map((word, i): [string, number, number] => [word, k * beat + i * 0.025, beat * 1.6])));
      expect(written(rolled, true)).toBe("[c4,e4,g4]*2");
    }), { numRuns: 300, ...SAME });
  }, LONG);

  it("plays triplets, and they are not a swing", () => {
    const t = inTime([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => ({ word: KEYS[i % 3]!, from: i / 12, to: (i + 1) / 12 })), 0.5)!;
    expect([t.steps, t.swing]).toEqual([12, 0]);
  });
});

describe("the text", () => {
  const say = (steps: number, list: [string, number, number?][], held = true) => written(inTime(list.map(([word, at, long = 1]) => ({ word, from: at / steps, to: (at + long) / steps })), 0.5)!, held);
  it("is what one would write by hand", () => {
    expect(say(4, [["c4", 0], ["e4", 1], ["g4", 2], ["c5", 3]])).toBe("c4 e4 g4 c5");
    expect(say(8, [["c2", 0, 3], ["c2", 3, 3], ["g2", 6, 2]])).toBe("c2@3 c2@3 g2@2");
    expect(say(4, [["c4", 0, 4], ["eb4", 0, 4], ["ab3", 4, 4], ["c4", 4, 4]])).toBe("<[c4,eb4] [ab3,c4]>");
    expect(say(8, [["c4", 0, 6], ["d4", 6, 6], ["g3", 12, 4]])).toBe("[c4@3 d4@3 g3@2]/2");
    expect(say(4, [["c3", 0, 8], ["g3", 0, 8]])).toBe("[c3,g3]/2");
    expect(say(8, [["c3", 0, 8], ["e4", 0, 2], ["g4", 2, 2], ["c5", 4, 4]])).toBe("c3, e4 g4 c5@2");
    expect(say(16, [["bd", 0], ["bd", 10], ["sd", 4], ["sd", 12], ...Array.from({ length: 8 }, (_, i): [string, number] => ["hh", i * 2])], false)).toBe("bd ~ [~ bd] ~, hh*8, ~ sd ~ sd");
  });
});
