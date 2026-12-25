// The gallery (src/strudel-gallery.ts): complete pieces the guide hands to a
// model as worked examples. Every one must evaluate cleanly, produce events,
// run its frame/event callbacks without throwing, use only registered sounds —
// and show the stage runtime, not the plumbing it replaced.
import { describe, expect, it } from "vitest";
import { GALLERY_IDS, STRUDEL_GALLERY, galleryIndex } from "../src/strudel-gallery";
import { STRUDEL_STYLES } from "../src/strudel-styles";
import { validateStrudelInProcess, type StrudelValidation } from "../src/shared/strudel-validate-core";
import { evalStrudel, queryHaps, setupStrudel } from "../src/shared/strudel-eval";

const validated = new Map<string, Promise<StrudelValidation>>();
function validateCached(id: string, code: string): Promise<StrudelValidation> {
  const key = `${id}\0${code}`;
  let pending = validated.get(key);
  if (!pending) {
    pending = validateStrudelInProcess(code, { timeoutMs: 20_000 });
    validated.set(key, pending);
  }
  return pending;
}

/** Hand-built plumbing the stage runtime replaced (cycle/onFrame/onTap/say). */
const REPLACED_PLUMBING = [
  "requestAnimationFrame",
  "speechSynthesis",
  "getTime",
  "H(signal",
  "addEventListener('pointerdown'",
];

describe("gallery pieces", () => {
  it.each(STRUDEL_GALLERY.map((p) => [p.id, p] as const))(
    "%s evaluates, sounds, and its callbacks run",
    async (_id, piece) => {
      const result = await validateCached(piece.id, piece.code);
      expect(result.error, piece.id).toBeUndefined();
      expect(result.ok).toBe(true);
      expect(result.eventsPerCycle).toBeGreaterThan(0);
      // An onFrame/onEvent callback that throws on the validator's test frame.
      expect(result.warnings).toBeUndefined();
      expect(result.unregistered ?? []).toEqual([]);
    },
  );

  it.each(STRUDEL_GALLERY.map((p) => [p.id, p] as const))(
    "%s uses the stage runtime, not the plumbing it replaced",
    (_id, piece) => {
      for (const needle of REPLACED_PLUMBING) {
        expect(piece.code.includes(needle), `${piece.id} still contains ${needle}`).toBe(false);
      }
    },
  );

  it("the modernised pieces actually use the primitives", () => {
    const byId = Object.fromEntries(STRUDEL_GALLERY.map((p) => [p.id, p.code]));
    expect(byId["first-light"]).toMatch(/onFrame\(frame\)/);
    expect(byId["first-light"]).toMatch(/onEvent\(hook,/);
    expect(byId["duet"]).toMatch(/say\(line, \{ voice: VOICE \}\)/);
    expect(byId["duet"]).toMatch(/onTap\(tp =>/);
    expect(byId["duet"]).toMatch(/tp\.next\(16\)/);
    expect(byId["petri-dish"]).toMatch(/onTap\(tp =>/);
    expect(byId["lossy-terminal"]).toMatch(/onFrame\(draw\)/);
  });

  // The chords were held, took the first step of the pump, and nobody heard them.
  it.each([["first-light", 16], ["lossy-terminal", 16]])("the chords of %s move with the pump", async (id, bar) => {
    const { piece, error } = await evalStrudel(STRUDEL_GALLERY.find((p) => p.id === id)!.code);
    if (!piece) throw error;
    const { notes } = piece.notes(bar, bar + 1, { most: 1000, ms: 5000 }), pumped = notes.filter((n) => n.sound === "supersaw" && n.controls.velocity !== undefined);
    expect(new Set(pumped.map((n) => n.pitch)).size).toBeGreaterThan(3);
    expect(new Set(pumped.map((n) => n.controls.gain))).toEqual(new Set(id === "first-light" ? [0.15, 0.95] : [0.1, 0.9]));
  });

  /** Two Decks is a mixer with both decks open: two kicks and two basses are there for somebody to take one away. */
  const MEANT: Record<string, RegExp> = { "two-decks": /two basses in one place|two kicks fall together|a phone or a laptop cannot play it/ };
  it.each([...STRUDEL_GALLERY, ...STRUDEL_STYLES].map(({ id, code }) => [id, code] as const))("our own reader finds nothing likely to go wrong in %s", async (id, code) => {
    const { reading = "" } = await validateCached(id, code), lines = reading.split("\n"), from = lines.indexOf("Likely to go wrong when somebody listens:");
    const found = from < 0 ? [] : lines.slice(from + 1, lines.indexOf("Who plays:"));
    expect(found.filter((line) => !MEANT[id]?.test(line))).toEqual([]);
  });

  // A single-quoted mask string is NOT parsed as mini-notation in every
  // evaluator — the first draft played every line in every bar. Pin the bars.
  it("DUET speaks each line on its own bar of the 32-bar loop, and only there", async () => {
    await setupStrudel();
    const duet = STRUDEL_GALLERY.find((p) => p.id === "duet")!.code;
    const { pattern, error } = await evalStrudel(duet);
    expect(error).toBeUndefined();
    const bars = new Set<number>();
    for (const hap of queryHaps(pattern!, 64).haps as any[]) {
      const s = hap.value?.s;
      if (typeof s === "string" && s.startsWith("say_") && hap.hasOnset()) bars.add(Number(hap.whole.begin));
    }
    expect([...bars].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 20, 28, 30, 32, 33, 34, 35, 52, 60, 62]);
  });

  it("ids and the index agree", () => {
    expect(STRUDEL_GALLERY.map((p) => p.id)).toEqual([...GALLERY_IDS]);
    const index = galleryIndex();
    // Each stands on one shelf, and once.
    for (const id of GALLERY_IDS) expect(index.split(`(id: ${id},`)).toHaveLength(2);
    expect(index.match(/^For: /gm)).toHaveLength(GALLERY_IDS.length);
    expect(index).toContain('get-strudel-guide({ topic: "gallery", piece: "<id>" })');
  });
});

describe("get-strudel-guide serves the gallery", () => {
  it("lists the pieces in topic 'gallery' and hands back one piece's full code with `piece`", async () => {
    const { buildStrudelGuideResult } = await import("../src/shared/tool-defs");
    const index = buildStrudelGuideResult({ topic: "gallery" }).content[0] as { text: string };
    expect(index.text).toContain('piece: "first-light"');
    const duet = buildStrudelGuideResult({ topic: "gallery", piece: "duet" }).content[0] as { text: string };
    expect(duet.text).toContain("# DUET");
    expect(duet.text).toContain("say(");
    expect(duet.text).toContain("onTap(");
  });
});
