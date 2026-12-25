import { describe, expect, it } from "vitest";
import { STRUDEL_STYLES } from "../src/strudel-styles";
import { validateStrudelCode } from "../src/shared/strudel-validate";
import { validateStrudelInProcess } from "../src/shared/strudel-validate-core";
import { slower } from "./soon";

/**
 * The server now runs Strudel code before answering, so a text-only client
 * (Claude Code, a CLI, the worker reached from a terminal) gets a real report
 * instead of "nothing has played yet". These tests pin what that report says.
 *
 * The genre-template pass is the load-bearing one: every template we hand an
 * agent must come back `ok` with every sound registered. If the validator ever
 * gets stricter than the guides it will fail here, not in a user's terminal.
 */

describe("genre templates validate", () => {
  it.each(STRUDEL_STYLES.map((s) => [s.id, s.code] as const))(
    "%s evaluates with every sound registered",
    async (_heading, code) => {
      const v = await validateStrudelCode(code);
      expect(v.error?.message, `validating:\n${code}`).toBeUndefined();
      expect(v.ok).toBe(true);
      expect(v.unregistered, `validating:\n${code}`).toEqual([]);
      expect(v.eventsPerCycle).toBeGreaterThan(0);
    },
  );
});

describe("what the report says", () => {
  it("reports layers, events, sounds and notes for a stacked pattern", async () => {
    const v = await validateStrudelCode(
      'stack(s("bd*4"), s("~ cp ~ cp"), note("c3 e3 g3").s("gm_piano"))',
    );
    expect(v.ok).toBe(true);
    expect(v.layers).toBe(3);
    expect(v.sounds).toEqual(["bd", "cp", "gm_piano"]);
    expect(v.unregistered).toEqual([]);
    expect(v.usesNotes).toBe(true);
    // 4 kicks + 2 claps + 3 piano notes per cycle.
    expect(v.eventsPerCycle).toBe(9);
  });

  it("omits `layers` when stack() was never called", async () => {
    const v = await validateStrudelCode('s("bd sd")');
    expect(v.ok).toBe(true);
    expect(v.layers).toBeUndefined();
    expect(v.usesNotes).toBe(false);
  });

  it("reads cps out of setcps(120/60/4)", async () => {
    const v = await validateStrudelCode('setcps(120/60/4)\ns("bd*4")');
    expect(v.ok).toBe(true);
    expect(v.cps).toBe(0.5);
  });

  it("reads cps out of setcpm(), which is per minute", async () => {
    const v = await validateStrudelCode('setcpm(30)\ns("bd*4")');
    expect(v.ok).toBe(true);
    expect(v.cps).toBe(0.5);
  });

  it("records draw methods as visuals", async () => {
    const v = await validateStrudelCode('s("bd sd").pianoroll()');
    expect(v.ok).toBe(true);
    expect(v.visuals).toEqual(["pianoroll"]);
  });

  // Each of these plays in the widget; the
  // validator used to report them as "failed to evaluate — nothing will play".
  it.each([
    ['note("c e g").s("sawtooth").tscope()', "tscope"],
    ['note("c e g").s("sawtooth").fscope()', "fscope"],
    ['note("c e g").s("sawtooth")._pianoroll()', "_pianoroll"],
    ['s("bd sd")._scope()', "_scope"],
    ['s("bd sd")._punchcard()', "_punchcard"],
  ])("accepts the widget's draw method in %s", async (code, visual) => {
    const v = await validateStrudelCode(code);
    expect(v.ok).toBe(true);
    expect(v.visuals).toEqual([visual]);
  });

  it("accepts slider(), evaluating it at its starting value", async () => {
    const v = await validateStrudelCode(
      'note("c e g").s("sawtooth").lpf(slider(800, 200, 4000))',
    );
    expect(v.ok).toBe(true);
    expect(v.eventsPerCycle).toBe(3);
  });

  it("records initHydra as a Hydra background", async () => {
    const v = await validateStrudelCode(
      'await initHydra()\nosc(10, 0.1, 1.2).kaleid(5).out()\ns("bd*4, hh*8")',
    );
    expect(v.ok).toBe(true);
    expect(v.usesHydra).toBe(true);
  });

  it("keeps a bank-qualified sound registered when the bank exists", async () => {
    const v = await validateStrudelCode('s("~ cp ~ cp").bank("RolandTR909")');
    expect(v.ok).toBe(true);
    expect(v.unregistered).toEqual([]);
  });

  it("flags a bank that no drum machine matches", async () => {
    const v = await validateStrudelCode('s("bd sd").bank("NotARealMachine")');
    expect(v.ok).toBe(true);
    expect(v.unregistered).toEqual(["NotARealMachine:bd", "NotARealMachine:sd"]);
  });
});

describe("custom and layered visuals validate (they play in the widget)", () => {
  // Each of these was reported "failed to evaluate — nothing will play" while
  // the widget would have run it, which steered the model away from them.
  it.each([
    ["onPaint", `s("bd*4").onPaint((ctx, t, haps) => { ctx.fillRect(0, 0, 10, 10) })`],
    ["an extra canvas layer", `note("c3 e3 g3").s("sawtooth").pianoroll({ ctx: getDrawContext('layer2') })`],
    ["an offscreen canvas fed to Hydra", `const c = document.createElement('canvas')\nawait initHydra()\ns0.init({ src: c })\nsrc(s0).out()\ns("bd")`],
    ["more audio bands than four", `await initHydra()\na.setBins(6)\nosc(10, 0.1, () => a5()).out()\ns("bd hh")`],
    ["draw() with its own id", `s("bd hh").draw((haps, t) => {}, { id: 2 })`],
  ])("%s", async (_name, code) => {
    const v = await validateStrudelCode(code);
    expect(v.error?.message, `validating:\n${code}`).toBeUndefined();
    expect(v.ok).toBe(true);
  });
});

describe("things that are wrong", () => {
  it("reports a syntax error with a line and column", async () => {
    const v = await validateStrudelCode('stack(\n  s("bd*4"),\n  s("hh*8"]\n)');
    expect(v.ok).toBe(false);
    expect(v.error?.message).toMatch(/./);
    expect(v.error?.line).toBe(3);
    expect(typeof v.error?.column).toBe("number");
  });

  it("names a sound prebake() does not register", async () => {
    const v = await validateStrudelCode('s("bd totallyNotASound")');
    expect(v.ok).toBe(true);
    expect(v.unregistered).toEqual(["totallyNotASound"]);
    // ...and does not confuse it with the ones that ARE registered.
    expect(v.sounds).toEqual(["bd", "totallyNotASound"]);
  });

  it("notices a sum that Strudel leaves undone, and only that", async () => {
    expect((await validateStrudelCode('note("c3 e3").add(12)')).idleSum).toBe(true);
    for (const code of ['note("c3 e3").add(note(12))', 'note("0 7".add(48))', 'n("0 2").add(n(2)).scale("C:minor")']) expect((await validateStrudelCode(code)).idleSum, code).toBeUndefined();
  });

  it("withholds `unregistered` once samples() has loaded custom names", async () => {
    // Single quotes: the transpiler turns DOUBLE-quoted strings into
    // mini-notation, which is why the guide insists on '...' for sample URLs.
    const v = await validateStrudelCode(
      "await samples('https://example.com/kit.json')\ns(\"mySample*2\")",
    );
    expect(v.ok).toBe(true);
    expect(v.unregistered).toBeUndefined();
    expect(v.sampleUrls).toEqual(["https://example.com/kit.json"]);
    expect(v.sounds).toEqual(["mySample"]);
  });

  it("catches the double-quoted samples() URL the guide warns about", async () => {
    // `samples("https://...")` mini-parses the URL and dies on the slashes —
    // the exact mistake get-strudel-guide topic 'tips' calls out as WRONG.
    const v = await validateStrudelCode(
      'samples("https://example.com/kit.json")\ns("mySample*2")',
    );
    expect(v.ok).toBe(false);
    expect(v.error?.message).toContain("parse error");
  });

  it("catches a query-time failure Strudel only logs", async () => {
    // A Pattern where a function is required: this parses, resolves every
    // name, and then throws inside queryArc — which Strudel catches and logs
    // rather than rethrowing, so it used to look like a working pattern.
    const v = await validateStrudelCode('s("~ [~ cp]").sometimes(gain(0.7))');
    expect(v.ok).toBe(false);
    expect(v.error?.message).toBeTruthy();
  });

  it("reports an undefined name", async () => {
    const v = await validateStrudelCode('sound("bd").notAMethod()');
    expect(v.ok).toBe(false);
    expect(v.error?.message).toMatch(/notAMethod/);
  });
});

describe("a runaway pattern cannot take the server with it", () => {
  // `s("bd").fast(1e9)` asks for four billion one-cycle spans and kills the
  // process with an out-of-memory abort — measured before the guard existed.
  // Promise.race cannot help (queryArc is synchronous); the span guard in
  // strudel-eval.ts is what actually stops it.
  it.each([
    ['s("bd").fast(1e9)', "fast"],
    ['s("bd*100000")', "replication"],
  ])("survives %s and reports it", async (code) => {
    const started = Date.now();
    const v = await validateStrudelCode(code, { timeoutMs: 3000 });
    const elapsed = Date.now() - started;
    expect(v.ok).toBe(false);
    expect(v.error).toMatchObject({ ours: true, message: expect.stringMatching(/^it asks for [\d,]+ cycles at once/) });
    expect(elapsed).toBeLessThan(3500 * slower());
  });

  it("returns within the timeout for a pattern that is merely slow", async () => {
    const started = Date.now();
    const v = await validateStrudelCode('s("bd").fast(19000)', {
      timeoutMs: 500,
    });
    expect(Date.now() - started).toBeLessThan(1000 * slower());
    // Either it finished under the ceiling or the deadline caught it; both are
    // acceptable, hanging is not.
    expect(typeof v.ok).toBe("boolean");
  });
});

describe("stdout stays clean", () => {
  // main.ts: "a stdio transport's stdout stays pure JSON-RPC". @strudel/core
  // console.log()s on import and on every query-time error, so validation has
  // to capture console.log — otherwise the first play-live-pattern call on a
  // stdio server corrupts the protocol stream.
  it("captures the console.log Strudel writes on a failed query", async () => {
    const written: string[] = [];
    const log = console.log;
    console.log = (...args: unknown[]) => {
      written.push(String(args[0]));
    };
    try {
      await validateStrudelCode('s("~ [~ cp]").sometimes(gain(0.7))');
    } finally {
      console.log = log;
    }
    expect(written).toEqual([]);
  });

  it("restores console.log afterwards", async () => {
    const before = console.log;
    await validateStrudelCode('s("bd sd")');
    expect(console.log).toBe(before);
  });
});

it("the same mistake is told again, however soon it comes", async () => {
  const code = 'n("0.5").chord("Cm7").voicing().add(note(7))', [first, again] = [await validateStrudelCode(code), await validateStrudelCode(code)];
  expect(first.ok).toBe(false);
  expect(again).toEqual(first);
});

it("what is not a function has a name", async () => {
  for (const [code, says] of [['s("bd")\n  .gain(.5)\n  .fsat(2)', "fsat is not a function"], ['const o = {}\no.kick()', "kick is not a function"], ['s("bd").every(3, 5)', "is not a function"]] as const) expect((await validateStrudelCode(code)).error?.message, code).toContain(says);
});

describe("a mistake in mini-notation", () => {
  const wrong = async (code: string) => (await validateStrudelInProcess(code)).error!;
  it.each([
    ['s("bd [sd hh")', `in "bd [sd hh" the "[" is never closed`, 1, 6],
    ['setcps(0.5)\nstack(\n  s("bd*4"),\n  note("c4 e4 g4]").s("piano")\n)', `in "c4 e4 g4]" the "]" closes nothing`, 4, 16],
    ['// a remark with "a bracket (" in it\nnote("<c4 e4")', `in "<c4 e4" the "<" is never closed`, 2, 6],
    ['s("bd(3,8")', `in "bd(3,8" the "(" is never closed`, 1, 5],
    ['s("hh $ sd")', `in "hh $ sd" the "$" does not belong there`, 1, 6],
    ['stack(s("bd*4"), s("hh*"))', `in "hh*" nothing follows the "*"`, 1, 22],
    ['s("bd(3 8)")', `in "bd(3 8)" the "(3 8)" needs a comma between its numbers, as in "bd(3,8)"`, 1, 5],
    ['s("bd*2 sd(3)")', `in "bd*2 sd(3)" the "(3)" needs a comma between its numbers, as in "bd(3,8)"`, 1, 10],
    ['s("bd [] sd")', `in "bd [] sd" nothing stands between "[" and "]"; a rest is "~"`, 1, 6],
    ['s("[bd , ]")', `in "[bd , ]" nothing stands between "," and "]"; a rest is "~"`, 1, 7],
    ['s("bd | sd |")', `in "bd | sd |" nothing follows the "|"`, 1, 11],
    ['stack(s("bd"), s(""))', `one string is empty; a rest is "~"`, 1, 18],
    [`note("c4' e4")`, `in "c4' e4" the "'" does not belong there`, 1, 8],
    ['s("bd=2 sd=3")', `in "bd=2 sd=3" the "=" does not belong there`, 1, 5],
    ['note(`c4 [e4\n g4`)', `in "c4 [e4 g4" the "[" is never closed`, 1, 9],
  ])("%s names the string and the sign", async (code, says, line, column) => {
    expect(await wrong(code)).toEqual({ message: `[mini] parse error: ${says}`, line, column });
  });
  it("of a long string shows the place, and never lists what could have stood there", async () => {
    const long = await wrong(`note("${"c4 e4 g4 ".repeat(40)}[a4 ${"c4 e4 g4 ".repeat(40)}")`);
    expect(long.message).toMatch(/^\[mini\] parse error: in "…[a-g4 ]+\[a4 [a-g4 ]+…" the "\[" is never closed$/);
    expect(long.message.length).toBeLessThan(120);
    // A sign that is right in one string and wrong in another accuses neither.
    expect((await wrong('stack(s("bd/2"), note("c4 / /2"))')).message).toBe('[mini] parse error: a "/" that does not belong where it stands');
    expect((await wrong('samples("https://example.com/x")')).message).toBe('[mini] parse error: in "https://example.com/x" the "/" does not belong there');
    // Put together while it runs: then only the sign is known.
    expect((await wrong("s(mini('bd' + ' $ sd'))")).message).toBe('[mini] parse error: a "$" that does not belong where it stands');
  });
});

describe("a sound that nobody has", () => {
  const later = (bars: number) => `arrange([${bars}, s("bd*4")], [8, stack(s("bd*4"), note("c3").s("moogbass"))])`;
  it.each([0, 1, 4, 8, 16, 32, 64])("is named when it comes in after %i bars", async (bars) => {
    const v = await validateStrudelInProcess(bars ? later(bars) : 'note("c3").s("moogbass")');
    expect(v.unregistered).toEqual(["moogbass"]);
    expect(v.instead?.moogbass).toMatch(/^sawtooth/);
    expect(v.sounds).toContain("moogbass");
  });
  it("is asked for with its bank, late too, and what the code brings along is there", async () => {
    expect((await validateStrudelInProcess('arrange([8, s("bd*4")], [8, s("cb*4").bank("RolandTR909")])')).unregistered).toEqual(["RolandTR909:cb"]);
    expect((await validateStrudelInProcess('arrange([8, s("bd*4")], [8, s("bd*4").bank("RolandTR909")])')).unregistered).toEqual([]);
    const tune = "score('mine', `X:1\nM:4/4\nL:1/4\nK:C\nC D E F|`)";
    expect((await validateStrudelInProcess(`${tune}\narrange([8, s("bd*4")], [8, s("mine")])`)).unregistered).toEqual([]);
    expect((await validateStrudelInProcess("samples('github:tidalcycles/dirt-samples')\n" + later(8))).unregistered).toBeUndefined();
  });
});
