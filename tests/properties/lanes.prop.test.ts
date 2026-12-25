/**
 * Every note of a pattern is in exactly one lane; the lane is under the words that make it; what
 * is lit is what sounds; and a part silenced in the code is silent, and nothing else is changed.
 *
 * Programs are written here as people write them, with the truth known beforehand: each part
 * has a sound nobody else has (`p3`), and the generator knows which names lead to it.
 */
import { met } from "../helpers/met";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { litAt, PAGE, type Lane } from "../../src/lanes/lanes";
import { muteEdit } from "../../src/lanes/mute";
import { Band } from "../../src/lanes/band";
import { momentAt } from "../../src/stage/stage-model";
import { noteOf as read } from "../../src/strudel/piece";
import { run } from "../helpers/lanes";

const noteOf = (hap: any) => read(hap, null, false);

/** What a part can look like. Some have no characters of their own that Strudel knows of. */
const PARTS: ((id: string) => string)[] = [
  (id) => `s("${id}*2")`,
  (id) => `note("c e").s('${id}')`,
  (id) => `s('${id}')`,
  (id) => `note(SHARED).s('${id}').velocity(DUCK)`,
  (id) => `note("<c4 [e4 g4]>")\n  .s("${id}") // stack(this, "is a comment")\n  .gain(0.5)`,
  (id) => `s('${id}').struct("x ~ <x ~> x").pan(sine)`,
  (id) => `voice('${id}', "c4 ~ e4")`,
  (id) => `note(60).s('${id}').off(1/8, (x) => x.add(note(7)))`,
  (id) => `s('${id}').fast("<1 3>") /* "${id}" stack( */ .gain("1 0")`,
  (id) => `note("c2").slow(6).s('${id}')`,
  (id) => `s('${id}').struct("<~ ~ [~ ~ x ~]>").clip(0.5)`,
];
const HAS_NO_CHARACTERS = 2, ONLY_SHARED = 3;

type Tree = { part: number; hoist: boolean } | { join: "stack" | "arrange" | "cat"; lines: boolean; of: Tree[]; hoist: boolean; after: string; spread: boolean };
const tree: fc.Arbitrary<Tree> = fc.letrec<{ tree: Tree; join: Tree; part: Tree }>((tie) => ({
  tree: fc.oneof({ maxDepth: 3, withCrossShrink: true }, tie("part"), tie("join")),
  part: fc.record({ part: fc.nat(PARTS.length - 1), hoist: fc.boolean() }),
  join: fc.record({
    join: fc.constantFrom("stack", "stack", "stack", "arrange", "cat"), lines: fc.boolean(), of: fc.array(tie("tree"), { minLength: 1, maxLength: 4 }),
    hoist: fc.boolean(), after: fc.constantFrom("", ".room(.2)", `.mask("<1 1>")`), spread: fc.boolean(),
  }),
})).tree;
const program = fc.record({
  labels: fc.boolean(), all: fc.constantFrom("", "", `all((x) => x.room(0.1))`, `all((x) => x.add(note("0")))`),
  roots: fc.array(fc.record({ tree, name: fc.constantFrom("$", "$", "$", "drums", "Lead") }), { minLength: 1, maxLength: 4 }),
});

interface Written { code: string; /** For each sound, the words that lead to it: its own text, and every name on the way. */ ways: Map<string, string[]> }
function write(p: { labels: boolean; all: string; roots: { tree: Tree; name: string }[] }): Written {
  const before: string[] = [], ways = new Map<string, string[]>();
  let parts = 0, names = 0;
  const put = (t: Tree, way: string[]): string => {
    let text: string;
    if ("part" in t) {
      const id = `p${++parts}`;
      text = PARTS[t.part]!(id);
      ways.set(id, [...way, text, ...(text.startsWith("voice(") ? ["voice"] : [])]);
      way = ways.get(id)!;
    } else {
      const mine: string[] = [];
      const name = t.hoist ? `k${++names}` : null;
      const args = t.of.map((child) => put(child, name ? [...way, name] : way));
      if (t.spread && t.join === "stack") { const id = `p${++parts}`; const own = `...[1, 2].map((n) => s('${id}').late(n / 8))`; ways.set(id, [...way, ...(name ? [name] : []), own]); args.splice(1, 0, own); }
      mine.push(...args.map((a, i) => (t.join === "arrange" ? `[${1 + (i % 2)}, ${a}]` : a)));
      text = t.lines ? `${t.join}(\n  ${mine.join(",\n  ")},\n)${t.after}` : `${t.join}(${mine.join(", ")})${t.after}`;
      if (!name) return text;
      before.push(`const ${name} = ${text}`);
      return name;
    }
    if (!t.hoist) return text;
    const name = `k${++names}`;
    before.push(`const ${name} = ${text}`);
    way.push(name);
    return name;
  };
  const seen = new Map<string, number>();
  const last = (p.labels ? p.roots : p.roots.slice(0, 1)).map(({ tree: t, name }) => {
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    const label = name === "$" || !n ? name : `${name}${n}`;
    return p.labels ? `${label}: ${put(t, [])}` : put(t, []);
  });
  return { ways, code: [`const SHARED = "<c4 e4>"`, `const DUCK = "[0.4 1]*2"`, "const voice = (sound, line) => note(line).s(sound)", ...before, p.all, ...last].filter(Boolean).join("\n") };
}

const heard = (lanes: readonly Lane[]) => lanes.flatMap((l) => (l.silent ? [] : l.notes)).filter((n) => n.gain > 0).map((n) => `${n.sound} ${n.pitch} ${n.from.toFixed(4)} ${n.to.toFixed(4)}`).sort();

// A shared machine may be slow; that says nothing about the lanes.
describe("lanes", { timeout: 60_000 }, () => {
  it("hold every note once, under the words that make it", async () => {
    const met = { constants: 0, noCharacters: 0, onlyShared: 0, oneLine: 0, spread: 0, labels: 0, deep: 0, sections: 0 };
    await fc.assert(fc.asyncProperty(program, async (p) => {
      const { code, ways } = write(p);
      const { pattern, reading } = await run(code);
      for (const from of [0, 4]) {
        const { lanes } = reading.page(from);
        const all = pattern.queryArc(from, from + PAGE).filter((h: any) => h.hasOnset()).map(noteOf).filter(Boolean);
        expect(lanes.flatMap((l) => l.notes.filter((n) => n.from >= from)).map((n) => `${n.sound} ${n.pitch} ${n.from}`).sort(), code).toEqual(all.map((n: any) => `${n.sound} ${n.pitch} ${n.from}`).sort());
        for (const lane of lanes) {
          const own = code.slice(lane.from, lane.to);
          for (const sound of new Set(lane.notes.map((n) => n.sound))) {
            const way = ways.get(sound)!;
            expect(way.some((word) => (/^(k\d+|voice)$/.test(word) ? new RegExp(`\\b${word}\\b`).test(own) : own.includes(word))), `${sound} under ${own}\n\n${code}`).toBe(true);
          }
          if (/\bk\d+\b/.test(own)) met.constants++;
          if (new Set(lane.notes.map((n) => n.sound)).size > 1) met.oneLine++;
        }
      }
      const visit = (t: Tree, depth: number): void => {
        if ("part" in t) { if (t.part === HAS_NO_CHARACTERS) met.noCharacters++; if (t.part === ONLY_SHARED) met.onlyShared++; return; }
        if (t.spread && t.join === "stack") met.spread++;
        if (t.join === "arrange") met.sections++;
        if (depth > 1) met.deep++;
        t.of.forEach((c) => visit(c, depth + 1));
      };
      p.roots.forEach((r) => visit(r.tree, 0));
      if (p.labels) met.labels++;
    }), { numRuns: 250 });
    for (const [what, times] of Object.entries(met)) expect(times, what).toBeGreaterThan(30);
  });

  it("parts that stand on lines of their own are never put together", async () => {
    let apart = 0;
    await fc.assert(fc.asyncProperty(fc.array(fc.nat(PARTS.length - 1), { minLength: 2, maxLength: 5 }), fc.constantFrom("labels", "stack", "constants", "inside"), async (kinds, how) => {
      const texts = kinds.map((k, i) => PARTS[k]!(`p${i + 1}`)), name = (i: number) => `k${i + 1}`;
      const code = `const SHARED = "<c4 e4>"\nconst DUCK = "[0.4 1]*2"\nconst voice = (sound, line) => note(line).s(sound)\n` + {
        labels: texts.map((t) => `$: ${t}`).join("\n"),
        stack: `stack(\n  ${texts.join(",\n  ")}\n)`,
        constants: `${texts.map((t, i) => `const ${name(i)} = ${t}`).join("\n")}\nstack(${texts.map((_, i) => name(i)).join(", ")}).room(.1)`,
        inside: `const song = arrange([4, stack(\n  ${texts.join(",\n  ")}\n).lpf(900)])\nsong`,
      }[how];
      const { lanes } = (await run(code)).reading.page(0);
      expect(lanes.map((l) => [...new Set(l.notes.map((n) => n.sound))]), code).toEqual(texts.map((_, i) => [`p${i + 1}`]));
      lanes.forEach((l, i) => expect(code.slice(l.from, l.to)).toContain(texts[i]!));
      apart += lanes.length;
    }), { numRuns: 120 });
    met({ apart });
  });

  it("are the parts that a file or an answer is made from, by the same names", async () => {
    let silent = 0, later = 0;
    await fc.assert(fc.asyncProperty(program, fc.nat(20), async (p, which) => {
      let { code } = write(p);
      const first = (await run(code)).reading, lanes = first.page(0).lanes, lane = lanes[which % (lanes.length || 1)], edit = lane && muteEdit(first.code, lane);
      if (edit && which % 2) code = code.slice(0, edit.from) + edit.insert + code.slice(edit.to);
      const { reading, again } = await run(code), pages = [0, 4, 8].map((at) => reading.page(at));
      const { parts, until } = again().parts(0, 12);
      expect(until).toBe(12);
      const told = (id: string, name: string, quiet: boolean, notes: Lane["notes"]) => `${id} ${name} ${quiet}: ${notes.map((n) => `${n.sound} ${n.pitch} ${n.from}`).sort().join(", ")}`;
      const shown = new Map(pages.flatMap((page) => page.lanes.map((l) => [l.id, l] as const)));
      expect(parts.map((q) => told(q.id, q.name, q.silent, q.notes)), code).toEqual([...shown.values()].sort((a, b) => a.to - b.to || a.from - b.from).map((l) =>
        told(l.id, l.name, l.silent, pages.flatMap((page) => page.lanes.filter((o) => o.id === l.id).flatMap((o) => o.notes.filter((n) => n.from >= page.from))))));
      silent += parts.filter((q) => q.silent && q.notes.length).length;
      later += parts.filter((q) => q.notes.length && q.notes[0]!.from >= PAGE).length;
    }), { numRuns: 150 });
    met({ silent, later });
  });

  it("light what sounds, on the page and on the Stage", async () => {
    let lit = 0, dark = 0, held = 0;
    await fc.assert(fc.asyncProperty(program, fc.array(fc.double({ min: 0, max: 11.99, noNaN: true }), { minLength: 6, maxLength: 6 }), async (p, moments) => {
      const { code } = write(p);
      const { pattern, reading } = await run(code);
      const band = new Band();
      // And in the middle of the longest silence, if there is one: at random one seldom hits it.
      const ends = pattern.queryArc(0, 4).filter((h: any) => h.hasOnset()).map(noteOf).filter((n): n is NonNullable<ReturnType<typeof noteOf>> => n !== null).sort((a, b) => a.from - b.from);
      let [until, gap, quiet] = [0, 0.1, -1];
      for (const n of [...ends, { from: 4, to: 4 }]) {
        if (n.from - until > gap) [gap, quiet] = [n.from - until, (n.from + until) / 2];
        until = Math.max(until, n.to, n.from + 1 / 24);
      }
      for (const t of quiet < 0 ? moments : [...moments, quiet]) {
        const { lanes } = reading.page(t);
        // Asked afresh, over all that could still be sounding; the shortest notes stay lit a little longer than they last.
        const sounding = pattern.queryArc(0, t + 1e-6).filter((h: any) => h.hasOnset()).map(noteOf).filter((n: any) => n && n.gain > 0 && n.from <= t && t < Math.max(n.to, n.from + 1 / 24));
        const shown = lanes.flatMap((l) => litAt(l.notes, t));
        expect(shown.map((n) => `${n.sound} ${n.pitch} ${n.from}`).sort(), `${t}\n${code}`).toEqual(sounding.map((n: any) => `${n.sound} ${n.pitch} ${n.from}`).sort());
        const players = band.players(lanes, 2), on = players.flatMap((q) => momentAt(q, t * 2).on);
        const drawn = shown.filter((n) => n.pitch !== null).map((n) => Math.round(n.pitch!)).sort();
        expect(on.sort().filter((x) => drawn.includes(x)).length, `${t}\n${code}`).toBeGreaterThanOrEqual(new Set(drawn).size);
        shown.length ? (lit += shown.length) : dark++;
        if (shown.some((n) => n.from < Math.floor(t))) held++;
      }
    }), { numRuns: 120 });
    met({ lit });
    met({ dark, held });
  });

  it("a part silenced in the code is silent, the others play on, and a second press puts the code back", async () => {
    const met = { label: 0, const: 0, argument: 0, expression: 0, none: 0 };
    await fc.assert(fc.asyncProperty(program, fc.nat(20), async (p, which) => {
      const { code } = write(p);
      const first = await run(code), before = first.reading.page(0).lanes;
      if (!before.length) return;
      const lane = before[which % before.length]!, edit = muteEdit(first.reading.code, lane);
      if (!edit) return void met.none++;
      const quiet = code.slice(0, edit.from) + edit.insert + code.slice(edit.to);
      const second = await run(quiet), after = second.reading.page(0).lanes;
      const others = (lanes: readonly Lane[]) => heard(lanes.filter((l) => l.id !== lane.id));
      expect(heard(after.filter((l) => l.id === lane.id)), quiet).toEqual([]);
      expect(others(after), quiet).toEqual(others(before));
      const there = after.find((l) => l.id === lane.id);
      if (there) {
        expect(there.silent, quiet).toBe(true);
        const back = muteEdit(second.reading.code, there)!;
        expect(quiet.slice(0, back.from) + back.insert + quiet.slice(back.to)).toBe(code);
      }
      met[lane.place.kind]++;
    }), { numRuns: 200 });
    for (const [what, times] of Object.entries(met)) if (what !== "none") expect(times, what).toBeGreaterThan(8);
  });
});
