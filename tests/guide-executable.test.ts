import { describe, expect, it } from "vitest";
import { STRUDEL_GUIDES } from "../src/strudel-guide";
import { extractBlocks, parses, type GuideBlock } from "./guide-blocks";
import { evalStrudel, queryHaps, setupStrudel } from "./strudel-eval";
import { missing } from "../src/ears/sounds";
import { UNHEARD } from "../src/ears/faults";

const evaluate = evalStrudel;

/**
 * RUN the guide's examples.
 *
 * guide-sounds and guide-scales prove that every NAME the guides use exists.
 * They cannot see an example that parses, resolves every name, and still
 * produces zero events — which is exactly what happens when a Pattern is
 * handed to something that wants a function:
 *
 *   s("~ [~ cp]").sometimes(gain(0.7))   // "e is not a function" at QUERY time
 *
 * That threw inside `queryArc`, so it silenced the whole Minimal Techno
 * template, and nothing in the suite noticed. This file evaluates each example
 * with the real @strudel/core + mini + tonal + transpiler, the ones the
 * player is built with, and asserts it actually produces haps.
 *
 * What this certifies: parsing, name resolution, and event structure/timing.
 * What it does NOT: audio. superdough, @strudel/draw and Hydra are stubbed.
 */

const CYCLES = 8;

/**
 * Names the guides use as fill-in-the-blanks in a reference line
 * (`stack(pat1, pat2)     layer patterns simultaneously`). A block that leans
 * on one is illustrating a signature, not offering a runnable example. Every
 * OTHER undefined name is a real failure, so this list is deliberately closed.
 */
const PLACEHOLDER_NAMES = new Set([
  "pat1",
  "pat2",
  "drums",
  "bass",
  "melody",
  "lead",
  // The stage runtime's reference table: `onFrame(fn)`, `onEvent(pattern, fn)`.
  "fn",
]);

/** Blocks the guide itself marks as needing an explicit samples() load. */
const NEEDS_SAMPLES = "needs samples()";

/**
 * Examples that are correct AND silent. Empty today; if the guides ever teach
 * `hush()` or a deliberate `silence`, name the block here rather than
 * weakening the assertion for everything.
 */
const EXPECTED_SILENT = new Set<string>([]);

type Category = "run" | "fragment" | "setup" | "placeholder";

function categorize(block: GuideBlock): Category {
  // Hydra setup: browser/WebGL side effects, no Strudel pattern of its own.
  if (/\binitHydra\b/.test(block.code)) return "setup";
  if (!parses(block.code)) return "fragment";
  const declared = new Set(
    [...block.code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]),
  );
  for (const name of PLACEHOLDER_NAMES) {
    if (declared.has(name)) continue;
    if (new RegExp(`\\b${name}\\b`).test(block.code)) return "placeholder";
  }
  return "run";
}

const all = Object.entries(STRUDEL_GUIDES).flatMap(([topic, text]) =>
  extractBlocks(topic, text),
);
const categorized = all.map((block) => ({ block, category: categorize(block) }));
const runnable = categorized.filter((c) => c.category === "run").map((c) => c.block);
const label = (b: GuideBlock) => `${b.topic}:${b.line} ${b.heading}`;

type BlockRun = {
  evaluated: Awaited<ReturnType<typeof evaluate>>;
  queried?: ReturnType<typeof queryHaps>;
};
const blockRuns = new WeakMap<GuideBlock, Promise<BlockRun>>();
function runBlock(block: GuideBlock): Promise<BlockRun> {
  let pending = blockRuns.get(block);
  if (!pending) {
    pending = evaluate(block.code).then((evaluated) => ({
      evaluated,
      ...(evaluated.pattern ? { queried: queryHaps(evaluated.pattern, CYCLES) } : {}),
    }));
    blockRuns.set(block, pending);
  }
  return pending;
}

describe("strudel guide examples actually run", () => {
  it("finds a substantial corpus of complete examples", () => {
    // A floor, not an exact count: the point is that a change to the extractor
    // (or to the guides) can't silently reduce coverage to nothing.
    expect(runnable.length).toBeGreaterThanOrEqual(50);
  });

  it.each(runnable.map((b) => [label(b), b] as const))(
    "%s produces events",
    async (_name, block) => {
      const {
        evaluated: { pattern, error },
        queried,
      } = await runBlock(block);
      expect(error, `evaluating:\n${block.code}`).toBeUndefined();
      expect(pattern, `evaluating:\n${block.code}`).toBeDefined();

      const { haps, error: queryError } = queried!;
      expect(queryError, `querying:\n${block.code}`).toBeUndefined();

      if (EXPECTED_SILENT.has(label(block))) {
        expect(haps.length).toBe(0);
        return;
      }
      expect(
        haps.length,
        `no events over ${CYCLES} cycles — this example is SILENT:\n${block.code}`,
      ).toBeGreaterThan(0);
    },
  );

  it.each(
    runnable
      .filter((b) => !b.code.includes(NEEDS_SAMPLES))
      .map((b) => [label(b), b] as const),
  )("%s only plays registered sounds", async (_name, block) => {
    const {
      evaluated: { pattern },
      queried,
    } = await runBlock(block);
    if (!pattern || !queried) return; // reported by the previous assertion
    const { haps } = queried;
    const unknown = new Set<string>(), scores = [...block.code.matchAll(/\bscore\('(\w+)'/g)].map(([, name]) => name);
    for (const hap of haps) {
      const s = (hap as any)?.value?.s;
      if (typeof s === "string" && !scores.includes(s) && missing(s, (hap as any).value.bank)) unknown.add(s);
    }
    expect(
      [...unknown],
      `sounds prebake() never registers — superdough throws "sound not found" ` +
        `and the layer is silent:\n${block.code}`,
    ).toEqual([]);
  });
});

describe("calls shown by themselves run too", () => {
  // `.lpq(8)     a whistle at that point`, `.iter(4), .ply(2)`: each is run on a tune. Hydra's chains are not Strudel's.
  const calls = Object.entries(STRUDEL_GUIDES).filter(([topic]) => topic !== "hydra" && topic !== "stage").flatMap(([topic, text]) =>
    text.split("\n").filter((line) => /^\.[a-z]/i.test(line)).flatMap((line) => line.split(/ {2,}/)[0]!.split(/,\s+(?=\.[a-z])/i))
      .map((call) => { let end = call.length; while (end && !(parses(`x${call.slice(0, end)}`) && call[end - 1] === ")")) end--; return call.slice(0, end); })
      .filter(Boolean).map((call) => ({ topic, call })));

  it("finds them", () => expect(calls.length).toBeGreaterThanOrEqual(60));

  it.each(calls.map(({ topic, call }) => [`${topic}: ${call}`, call]))("%s", async (_name, call) => {
    const { pattern, error } = await evaluate(`n("0 2 4 7").scale("C3:minor").s("sawtooth").room(.2)${call}`);
    expect(error).toBeUndefined();
    expect(queryHaps(pattern!, 16).haps.length).toBeGreaterThan(0);
  });
});

describe("what the guides teach is heard", () => {
  it("no control that Strudel has and its sound engine never reads", () => {
    const taught = Object.entries(STRUDEL_GUIDES).flatMap(([topic, text]) =>
      [...text.split("## Does nothing in this player")[0]!.matchAll(/\.([a-z]\w*)\s*\(/gi)].filter(([, name]) => Object.hasOwn(UNHEARD, name!)).map(([call]) => `${topic}: ${call}`));
    expect(taught).toEqual([]);
  });
  it("and what is said to do nothing is one of those", () => {
    const named = [...STRUDEL_GUIDES.effects.split("## Does nothing in this player")[1]!.matchAll(/\.([a-z]\w*)/g)].map(([, name]) => name!);
    expect(named.length).toBeGreaterThan(8);
    expect(named.filter((name) => !Object.hasOwn(UNHEARD, name))).toEqual([]);
  });
});

describe("strudel guide method names exist", () => {
  /**
   * Reference lines like `.euclidInv(hits, steps)  the complement` never reach
   * the executable corpus — nothing about them parses as a runnable example —
   * so a method that upstream simply does not have can sit in the guide
   * forever. (`.euclidInv` was exactly that: plausible, documented, absent.)
   *
   * The `hydra` topic is excluded: its chains are Hydra's API (.kaleid(),
   * .modulateRotate(), .colorama() ...), not Strudel's, and Hydra is a WebGL
   * runtime this suite deliberately does not bring up. (`visuals` — draw
   * methods, presets, theme — is Strudel's own API and IS checked.)
   */
  // `stage` too: its pipelines (RGB split, bloom, datamosh) are Hydra chains,
  // and its canvas code is the 2D context's API.
  const CHECKED = Object.entries(STRUDEL_GUIDES).filter(([topic]) => topic !== "hydra" && topic !== "stage");

  /** Method names the guides name in order to say they do NOT exist. */
  const COUNTEREXAMPLES = new Set([
    "choose", // "There is NO .choose() / .wchoose() / .rand() / .irand()"
    "wchoose",
    "rand",
    "irand",
    "setcps", // tips: WRONG: note("c3 e3").setcps(0.5)
    // Plain JavaScript inside an onPaint painter (visuals), chained on
    // haps.filter(…) — an Array method, not a Pattern one.
    "forEach",
    "map", // patterns: a string of the guitar at a time
  ]);

  const METHOD_CALL = /(?:^|[^\w.$'"])\.([a-zA-Z_$][\w$]*)\s*\(/gm;

  it("every .method() the guides teach is on Pattern", async () => {
    await setupStrudel();
    const proto = (await import("@strudel/core")).Pattern.prototype as object;
    const known = new Set<string>();
    for (let o: object | null = proto; o; o = Object.getPrototypeOf(o)) {
      for (const k of Object.getOwnPropertyNames(o)) known.add(k);
    }
    const missing = new Set<string>();
    for (const [topic, text] of CHECKED) {
      for (const [, name] of text.matchAll(METHOD_CALL)) {
        if (!known.has(name) && !COUNTEREXAMPLES.has(name)) {
          missing.add(`${topic}: .${name}()`);
        }
      }
    }
    expect([...missing].sort()).toEqual([]);
  });
});

describe("strudel guide chord dictionaries exist", () => {
  const text = STRUDEL_GUIDES.advanced;
  const named = new Set([
    ...[...text.matchAll(/\.dict\("([^"]+)"\)/g)].map((m) => m[1]!),
    ...[...text.split("Voicing dictionaries:")[1]!.split(". ")[0]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!),
  ]);
  it("finds them", () => expect(named.size).toBeGreaterThanOrEqual(6));
  it.each([...named])("%s has a voicing", async (name) => {
    const { pattern } = await evalStrudel(`chord("<C C7>").dict('${name}').voicing()`);
    expect(queryHaps(pattern!, 2).haps.length).toBeGreaterThan(0);
  });
});

describe("strudel guide chord symbols resolve", () => {
  /** `voicing("...")` / `.chord("...")` arguments across the guides. */
  const CHORD_CALL = /(?:^|[^\w.])(?:\.)?(?:voicing|chord)\(\s*(["'])([^"'\n]*)\1/g;

  const symbols = new Map<string, string>();
  for (const [topic, text] of Object.entries(STRUDEL_GUIDES)) {
    for (const [, , arg] of text.matchAll(CHORD_CALL)) {
      for (const raw of arg.split(/\s+/)) {
        const sym = raw
          .replace(/[<>[\]{}(),~]/g, "")
          .replace(/[*!/@%][\d.]*/g, "")
          .replace(/\?[\d.]*/g, "")
          .trim();
        if (sym) symbols.set(sym, topic);
      }
    }
  }

  // `Names: C Cm C7 …. Cmaj7, Cmin7, Cdim and Csus4 are not known`, and the endings in "Chords by the book".
  const [known, unknown] = STRUDEL_GUIDES.patterns.split("Names: ")[1]!.split("are not known")[0]!.split(". ");
  for (const [name] of known!.matchAll(/\bC\S*/g)) symbols.set(name, "patterns");
  for (const ending of STRUDEL_GUIDES.advanced.split('Endings that "ireal" knows: ')[1]!.split(". ")[0]!.split(/\s+/)) symbols.set(`C${ending}`, "advanced");
  const holes = unknown!.match(/\bC[a-z]\w*/g)!;
  it.each(holes)("%s is the hole that it is said to be", async (name) => {
    const { pattern } = await evalStrudel(`chord("${name}").voicing()`);
    expect(queryHaps(pattern!, 1).haps).toEqual([]);
  });

  it("finds chord symbols to check", () => {
    expect(symbols.size).toBeGreaterThan(0);
  });

  it.each([...symbols].map(([sym, topic]) => [sym, topic] as const))(
    "%s voices under the default ireal dictionary (%s)",
    async (sym) => {
      await setupStrudel();
      const { pattern, error } = await evalStrudel(`voicing("${sym}")`);
      expect(error).toBeUndefined();
      const { haps } = queryHaps(pattern!, 1);
      expect(
        haps.length,
        `voicing("${sym}") yields NO notes. The default dictionary is "ireal", ` +
          `whose keys are iReal Pro suffixes: major 7th is "^7"/"M7", not "maj7". ` +
          `A symbol it does not know voices to silence with no error.`,
      ).toBeGreaterThan(0);
    },
  );
});
