import variant from "@jitl/quickjs-wasmfile-release-sync";
import fc from "fast-check";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Ran, Stretch } from "../src/sealed/crossing";
import { Stopped } from "../src/sealed/crossing";
import { playInProcess } from "../src/shared/strudel-validate-core";
import { Seal } from "../src/sealed/seal";
import { STRUDEL_GALLERY } from "../src/strudel-gallery";
import { STRUDEL_GUIDES } from "../src/strudel-guide";
import { STRUDEL_STYLES } from "../src/strudel-styles";
import { budgetRuns } from "./budget";
import { extractBlocks, parses } from "./guide-blocks";

const LONG = 1e9;
let seal: Seal;
beforeAll(async () => {
  const beside = (name: string) => readFileSync(new URL(`../dist/${name}`, import.meta.url));
  seal = await Seal.load({ variant, wasm: new WebAssembly.Module(beside("quickjs.wasm")), script: beside("sealed.txt").toString("utf8") });
});

type Heard = { ran: Ran; stretches: Stretch[] };
const STRETCHES = [[0, 4], [21, 22]].map(([from, to]) => ({ from: from!, to: to!, most: 20_000, ms: LONG }));
async function open(code: string): Promise<Heard> {
  const { ran, stretch } = await playInProcess({ code, cycles: 4 });
  return { ran, stretches: ran.error || ran.lost || ran.expands !== null ? [] : STRETCHES.map(stretch) };
}
/** Sines and powers differ in their last digit from one JavaScript to the next, and errors in their words. */
const near = (x: unknown): unknown => JSON.parse(JSON.stringify(x, (key, value) => (key === "logs" ? undefined : typeof value === "number" ? Number(value.toPrecision(9)) + 0 : key === "message" && value ? "an error" : value)));
async function same(code: string, says: string): Promise<Heard> {
  const plain = await open(code), ran = seal.play({ code, cycles: 4 }, LONG);
  const stretches = plain.stretches.length ? STRETCHES.map((ask) => seal.stretch(ask, LONG)) : [];
  expect(near({ ran, stretches }), says).toEqual(near(plain));
  // Strudel says the same thing once a second, and here the pattern before may have said it. Behind the seal none has been before.
  if (plain.ran.logs.length) expect(ran.logs.length, says).toBeGreaterThan(0);
  return plain;
}

const notesOf = ({ stretches }: Heard) => stretches.flatMap((s) => s.parts.flatMap((p) => p.notes));
/** Found by chance on 24 December: over a hundred bars in the time of one, and each of them full. */
const TOO_MUCH = 'stack(s("bd*4 , hh*8").n("[0,4] 1!2").slow(0.1).fast(1.3333).speed(2).ply(2).slow(0.1), n("[0,4] 0.5 0.5 2(3,8)").scale("C:minor").s("piano"), s("bd*4 , hh*8").n("<0 4 7>").segment(1.3333).nudge(.013))';

describe("a pattern behind the seal", () => {
  it("plays what it plays in Strudel: the gallery, the styles, every example of the guides", async () => {
    const guides = Object.entries(STRUDEL_GUIDES).flatMap(([topic, text]) => extractBlocks(topic, text).filter((block) => parses(block.code)).map((block) => [`${topic}, line ${block.line}`, block.code] as const));
    const all = [...STRUDEL_GALLERY.map((p) => [p.id, p.code] as const), ...STRUDEL_STYLES.map((s) => [s.id, s.code] as const), ...guides];
    let notes = 0;
    // Strudel hands out a long note in as many pieces as it lasts bars, and this one counts them.
    const counted = [2, 3, 0.75].flatMap((slow) => ["", ".early(.3)", ".late(1/7)"].map((moved) => `n("0 1 2").slow(${slow})${moved}.gain(.5).room(.2).withHaps((all) => all.map((x) => x.withValue((v) => ({ ...v, orbit: all.length })))).fast(5)`));
    for (const [name, code] of [...all, ...counted.map((code) => [code, code] as const)]) notes += (await same(code, name)).stretches.flatMap((s) => s.parts.flatMap((p) => p.notes)).length;
    expect(all.length).toBeGreaterThan(120);
    expect(notes).toBeGreaterThan(5000);
  }, 240_000);

  it("plays what it plays in Strudel, however it is put together", async () => {
    const step = fc.constantFrom("0", "2", "4", "7", "~", "[0 3]", "[2 ~ 5]", "<0 4 7>", "3*2", "5@3", "1!2", "[0,4]", "2(3,8)", "6?", "<1 [2 3]>/2", "4*<1 2 3>", "{0 1 2}%4", "0.5", ".33");
    const row = fc.array(step, { minLength: 1, maxLength: 5 }).map((all) => all.join(" "));
    const number = fc.oneof(fc.constantFrom("0", ".5", ".3", "1", "2", "3", "0.25", "1.75", "-1", "sine", "rand", "saw.range(.2, .9)", "perlin.slow(3)"), row.map((x) => `"${x}"`));
    const time = fc.constantFrom("2", "3", "1.5", ".75", "0.1", "1.3333", "7", "<2 3>", "4/3").map((x) => (/[<]/.test(x) ? `"${x}"` : x));
    const call = fc.oneof(
      number.chain((x) => fc.constantFrom("gain", "lpf", "room", "pan", "velocity", "clip", "release", "speed", "begin").map((name) => `.${name}(${x})`)),
      time.chain((x) => fc.constantFrom("fast", "slow", "early", "late", "ply", "segment", "euclidish").map((name) => (name === "euclidish" ? `.euclid(3, 8)` : `.${name}(${x})`))),
      fc.constantFrom(".rev()", ".palindrome()", ".jux(rev)", ".off(1/8, x => x.add(note(7)))", ".every(3, x => x.fast(2))", ".struct(\"1 0 1 1\")", ".mask(\"<1 0>/2\")", ".sometimes(x => x.speed(2))", ".chunk(4, x => x.gain(.2))", ".swingBy(1/3, 4)", ".iter(4)", ".superimpose(x => x.add(note(12)).late(.1))", ".echo(3, 1/6, .5)", ".compress(.25, .75)", ".zoom(.1, .6)", ".linger(.25)", ".loopAt(2)", ".chop(3)", ".slice(4, \"0 2\")", ".degradeBy(.4)", ".nudge(.013)", ".set(room(.2))", ".lpf(tri.slow(4).range(200, 900))"),
    );
    const voice = fc.tuple(fc.constantFrom((x: string) => `note("${x}".add(48)).s("sawtooth")`, (x: string) => `n("${x}").scale("C:minor").s("piano")`, (x: string) => `s("bd*4 , hh*8").n("${x}")`, (x: string) => `n("${x}").chord("<Cm7 F7 Bb^7>").voicing()`), row, fc.array(call, { maxLength: 5 })).map(([make, x, calls]) => make(x) + calls.join(""));
    const code = fc.oneof(voice, fc.array(voice, { minLength: 2, maxLength: 3 }).chain((all) => fc.constantFrom(`stack(${all.join(", ")})`, `cat(${all.join(", ")})`, `arrange(${all.map((x, i) => `[${i + 1}, ${x}]`).join(", ")})`, all.map((x) => `$: ${x}`).join("\n"))));
    const met = { notes: 0, errors: 0, over: 0, full: 0 };
    await fc.assert(fc.asyncProperty(code, async (code) => {
      const { ran, stretches } = await same(code, code).catch(async (stopped) => {
        // Four times faster on top of each other is more than the memory holds, and the seal says so. Only then may it.
        if (!(stopped instanceof Stopped) || stopped.why !== "memory") throw stopped;
        const plain = await open(code);
        expect(notesOf(plain).length, code).toBeGreaterThan(10_000);
        met.full++;
        return plain;
      }), notes = notesOf({ ran, stretches });
      if (ran.error || ran.lost || ran.expands !== null) met.errors++;
      met.notes += notes.length;
      // Where the short way for plain values does not hold.
      met.over += notes.filter((n) => Math.floor(n.to - 1e-9) > Math.floor(n.from)).length;
    }), { numRuns: budgetRuns(400, 40), examples: [[TOO_MUCH]] });
    expect(met.full).toBeGreaterThan(0);
    expect(met.full).toBeLessThan(8);
    expect(met.notes).toBeGreaterThan(10_000);
    expect(met.over).toBeGreaterThan(budgetRuns(200, 26));
    expect(met.errors).toBeLessThan(100);
  }, 240_000);
});
