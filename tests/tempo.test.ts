import { describe, expect, it } from "vitest";
import { bpmToCps, injectTempo, tempoAfter, type TempoPolicy } from "../src/shared/tempo";

import CASES from "./fixtures/tempo-cases.json";

interface Case {
  id: string;
  code: string;
  bpm: number;
  result: "transform" | "insert" | "reject" | "leave";
}

/** The reference transform's outcomes mapped onto our policy names. */
const POLICY_FOR: Record<Case["result"], TempoPolicy> = {
  transform: "replaced",
  insert: "inserted",
  reject: "inserted-ambiguous",
  leave: "unchanged-ambiguous",
};

function parensBalanced(code: string): boolean {
  let depth = 0;
  for (const c of code) {
    if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

/**
 * Real JavaScript parsing, via the engine. `new Function(body)` compiles `body`
 * as a function body, so top-level `await` is a syntax error there even though
 * it is legal in a Strudel pattern — those inputs are skipped explicitly.
 */
function parses(code: string): boolean {
  try {
    // eslint-disable-next-line no-new-func
    new Function(code);
    return true;
  } catch {
    return false;
  }
}

function hasTopLevelAwait(code: string): boolean {
  return /\bawait\b/.test(code);
}

describe("bpmToCps", () => {
  it("converts bpm to cycles per second at 4 quarter notes per cycle", () => {
    expect(bpmToCps(120)).toBe(0.5);
    expect(bpmToCps(90)).toBe(0.375);
  });

  it("honours a custom quarterNotesPerCycle", () => {
    expect(bpmToCps(120, 2)).toBe(1);
    expect(bpmToCps(120, 8)).toBe(0.25);
  });

  it("rounds to 4 decimal places", () => {
    // 100/60/4 = 0.41666… -> 0.4167
    expect(bpmToCps(100)).toBe(0.4167);
    expect(bpmToCps(140)).toBe(0.5833);
  });
});

describe("injectTempo — reference case list", () => {
  it.each(CASES as Case[])("$id: $result", ({ code, bpm, result }) => {
    const out = injectTempo(code, bpm);
    expect(out.policy).toBe(POLICY_FOR[result]);
    expect(parensBalanced(out.code)).toBe(true);
    expect(out.cps).toBe(bpmToCps(bpm));

    if (result === "leave") expect(out.code).toBe(code);
    if (result === "insert" || result === "reject") {
      const line = `setcps(${bpmToCps(bpm)});\n`;
      expect(out.code).toContain(line);
      expect(out.code.replace(line, "")).toBe(code);
    }
  });
});

describe("injectTempo — every output is still parseable JavaScript", () => {
  const extras: string[] = [
    '(() => note("c3"))()',
    '["bd", "hh"].forEach((s) => sound(s))',
    '"use strict";\n(function () { return note("c3"); })()',
    'if (false)\n  setcps(0.25);\nnote("c3")',
    'if (a) { note("c3") } else setcps(0.25);\nnote("e3")',
    'let x;\nx =\n  setcps(0.5);\nnote("c3")',
    'foo: setcps(0.5);\nnote("c3")',
    '/* tempo */\nsetcps(0.9)\nnote("c3")',
    'const setcps = (x) => x;\nsetcps(0.5);\nnote("c3")',
    'const { setcps } = globalThis;\nsetcps(0.5);\nnote("c3")',
    'setcps(120 / (60 * 4))\nnote("c3")',
    'stack(setcps(0.5), note("c3"))',
    'const t = `${setcps(0.5)}`; note("c3")',
    'clock.setcps(0.5); note("c3")',
    'note("c3")',
    "",
  ];
  const parseableSources = [...(CASES as Case[]).map((c) => c.code), ...extras]
    .filter((code) => !hasTopLevelAwait(code) && parses(code))
    .map((code, index) => [index, code.length > 48 ? `${code.slice(0, 48)}…` : code, code] as const);

  it.each(parseableSources)("#%i output parses whenever input did: %s", (_idx, _label, code) => {
    expect(parses(injectTempo(code, 120).code)).toBe(true);
  });

  it("keeps the semantics of a leading IIFE (the ASI trap in the audit)", () => {
    // Without the terminating `;` this became `setcps(0.5)(() => …)()`.
    const out = injectTempo('(() => note("c3"))()', 120);
    expect(out.policy).toBe("inserted");
    expect(out.code).toBe('setcps(0.5);\n(() => note("c3"))()');
    expect(parses(out.code)).toBe(true);
    expect(parses('setcps(0.5)\n(() => note("c3"))()')).toBe(true);
    // …and it parsed only because it meant something else: one statement,
    // a call on setcps's return value. The semicolon form is two statements.
    expect(out.code.split(";\n").length).toBe(2);
  });

  it("keeps a leading array literal from becoming an index expression", () => {
    const out = injectTempo('["bd", "hh"].forEach((s) => sound(s))', 120);
    expect(out.code.startsWith("setcps(0.5);\n[")).toBe(true);
    expect(parses(out.code)).toBe(true);
  });
});

describe("injectTempo — replacement", () => {
  it("replaces a nested-paren argument without corrupting parens", () => {
    const out = injectTempo("setcps(120 / (60 * 4))\nnote(\"c3 e3 g3\")", 120);
    expect(out.policy).toBe("replaced");
    expect(out.code).toBe("setcps(0.5)\nnote(\"c3 e3 g3\")");
    // The old regex produced `setcps(0.5))` — a syntax error.
    expect(out.code).not.toContain("setcps(0.5))");
  });

  it("replaces a plain numeric argument", () => {
    const out = injectTempo('setcps(0.75)\nsound("bd hh")', 120);
    expect(out.policy).toBe("replaced");
    expect(out.code).toBe('setcps(0.5)\nsound("bd hh")');
  });

  it("preserves surrounding whitespace and trailing code exactly", () => {
    const out = injectTempo('setcps( 0.75 ) // tempo\nsound("bd")', 120);
    expect(out.policy).toBe("replaced");
    expect(out.code).toBe('setcps( 0.5 ) // tempo\nsound("bd")');
  });

  it("converts to cycles per minute for setcpm", () => {
    // 90 bpm / 4 quarter notes per cycle = 22.5 cycles per minute
    const out = injectTempo('setcpm(30)\nnote("c3")', 90);
    expect(out.policy).toBe("replaced");
    expect(out.code).toBe('setcpm(22.5)\nnote("c3")');
  });

  it("uses quarterNotesPerCycle for both units", () => {
    expect(injectTempo("setcps(1)", 120, 2).code).toBe("setcps(1)");
    expect(injectTempo("setcps(9)", 120, 2).code).toBe("setcps(1)");
    expect(injectTempo("setcpm(9)", 120, 2).code).toBe("setcpm(60)");
  });

  it("replaces a setter that follows other top-level statements", () => {
    const out = injectTempo('await initHydra()\nsetcps(0.9)\nnote("c3")', 120);
    expect(out.policy).toBe("replaced");
    expect(out.code).toBe('await initHydra()\nsetcps(0.5)\nnote("c3")');
  });

  it("replaces a setter that follows a block comment", () => {
    expect(injectTempo('/* tempo */\nsetcps(0.9)\nnote("c3")', 120).code).toBe(
      '/* tempo */\nsetcps(0.5)\nnote("c3")',
    );
    expect(injectTempo('note("c3")\n/* tempo */ setcps(0.9)', 120).code).toBe(
      'note("c3")\n/* tempo */ setcps(0.5)',
    );
  });

  it("rounds the injected value to 4 decimals", () => {
    expect(injectTempo("setcps(1)", 100).code).toBe("setcps(0.4167)");
    expect(injectTempo("", 100).code).toBe("setcps(0.4167);\n");
  });
});

describe("injectTempo — lexical look-alikes are ignored", () => {
  it.each([
    ["// line comment", '// setcps(999)\nnote("c3")'],
    ["/* block */ comment", '/* setcps(999)\n   more */\nnote("c3")'],
    ["string literal", 'const label = "setcps(999)";\nnote("c3")'],
    ["template literal text", 'const label = `setcps(999)`;\nnote("c3")'],
    ["regex literal", 'const r = /setcps\\(999\\)/;\nnote("c3")'],
  ])("ignores setcps inside a %s", (_label, code) => {
    const out = injectTempo(code, 90);
    expect(out.policy).toBe("inserted");
    expect(out.code).toBe(`setcps(0.375);\n${code}`);
  });

  it("is not confused by a URL inside a string (// is not a comment there)", () => {
    const code =
      "samples('https://raw.githubusercontent.com/x/y/main/strudel.json')\nsetcps(0.9)\nnote(\"c3\")";
    const out = injectTempo(code, 120);
    expect(out.policy).toBe("replaced");
    expect(out.code).toContain("https://raw.githubusercontent.com/x/y/main/strudel.json");
    expect(out.code).toContain("setcps(0.5)");
  });

  it("is not confused by division elsewhere in the pattern", () => {
    const out = injectTempo('note("c3").gain(1 / 2)\nsetcps(0.9)', 120);
    expect(out.policy).toBe("replaced");
    expect(out.code).toBe('note("c3").gain(1 / 2)\nsetcps(0.5)');
  });
});

describe("injectTempo — conditional setters are never replaced (S2)", () => {
  it.each([
    ["an if header on its own line", 'if (false)\n  setcps(0.25);\nnote("c3")'],
    ["a while header on its own line", 'while (false)\n  setcps(0.25);\nnote("c3")'],
    ["a for header on its own line", 'for (const x of [])\n  setcps(0.25);\nnote("c3")'],
    ["a for await header on its own line", 'for await (const x of [])\n  setcps(0.25);\nnote("c3")'],
    ["an else branch", 'if (a) { note("c3") } else setcps(0.25);\nnote("e3")'],
    ["an assignment broken over two lines", 'let x;\nx =\n  setcps(0.5);\nnote("c3")'],
    ["a labelled statement", 'foo: setcps(0.5);\nnote("c3")'],
    ["an arrow body broken over two lines", 'const f = () =>\n  setcps(0.5);\nnote("c3")'],
    ["a trailing comma continuation", 'stack(\n  note("c3"),\n  setcps(0.5)\n)'],
  ])("prepends instead of rewriting for %s", (_label, code) => {
    const out = injectTempo(code, 120);
    expect(out.policy).toBe("inserted-ambiguous");
    expect(out.code).toBe(`setcps(0.5);\n${code}`);
  });

  it("still replaces a setter whose preceding ) closes a plain call", () => {
    const out = injectTempo('note("c3")\nsetcps(0.9)', 120);
    expect(out.policy).toBe("replaced");
    expect(out.code).toBe('note("c3")\nsetcps(0.5)');
  });

  it("still replaces a setter after a closing brace", () => {
    const out = injectTempo('const o = { a: 1 }\nsetcps(0.9)\nnote("c3")', 120);
    expect(out.policy).toBe("replaced");
    expect(out.code).toBe('const o = { a: 1 }\nsetcps(0.5)\nnote("c3")');
  });
});

describe("injectTempo — shadowed and aliased setters are left alone (S1)", () => {
  it.each([
    ["a const shadow", 'const setcps = x => x; setcps(0.5); note("c3")'],
    ["a let shadow", 'let setcps = (x) => x;\nsetcps(0.5);\nnote("c3")'],
    ["a var shadow", 'var setcps = 1;\nnote("c3")'],
    ["a function shadow", 'function setcps(x) { return x; }\nsetcps(0.5);\nnote("c3")'],
    ["an alias", 'const tempo = setcps; note("c3")'],
    ["a destructured binding", 'const { setcps } = globalThis;\nsetcps(0.5);\nnote("c3")'],
    ["a parameter named setcps", 'const f = (setcps) => setcps(0.5); note("c3")'],
    ["a bare reference", 'window.tempo = setcps;\nnote("c3")'],
  ])("returns the code unchanged for %s", (_label, code) => {
    const out = injectTempo(code, 90);
    expect(out.policy).toBe("unchanged-ambiguous");
    expect(out.code).toBe(code);
    expect(out.cps).toBe(0.375);
  });

  it("does not prepend into a const setcps temporal dead zone", () => {
    const code = 'const setcps = (x) => x;\nnote("c3")';
    const out = injectTempo(code, 120);
    expect(out.code).toBe(code);
    // `note` is supplied as a parameter so only the TDZ can throw.
    const run = (source: string) => new Function("note", source)(() => undefined);
    // The old behaviour produced this: it parses, then throws at runtime.
    const oldBehaviour = `setcps(0.5)\n${code}`;
    expect(parses(oldBehaviour)).toBe(true);
    expect(() => run(oldBehaviour)).toThrow(ReferenceError);
    expect(() => run(out.code)).not.toThrow();
  });
});

describe("injectTempo — ambiguity is never rewritten in place", () => {
  it.each([
    ["multiple top-level setters", 'setcps(0.5); setcps(0.6); note("c3")'],
    ["a setter nested in a function body", 'function later(){setcps(0.5)}; note("c3")'],
    ["a setter nested in a call", 'stack(setcps(0.5), note("c3"))'],
    ["a setter nested in an arrow body", 'const f = () => setcps(0.5); note("c3")'],
    ["a setter nested in an array literal", '[setcps(0.5)]; note("c3")'],
    ["an effectful argument", 'setcps(getTempo()); note("c3")'],
    ["a member call", 'clock.setcps(0.5); note("c3")'],
    ["a setter inside a template expression", 'const t = `${setcps(0.5)}`; note("c3")'],
    ["a setter mid-expression", 'const x = setcps(0.5); note("c3")'],
    ["an argument with a string", "setcps('0.5'); note(\"c3\")"],
  ])("prepends instead of rewriting for %s", (_label, code) => {
    const out = injectTempo(code, 90);
    expect(out.policy).toBe("inserted-ambiguous");
    expect(out.code).toBe(`setcps(0.375);\n${code}`);
  });

  it("leaves code alone that does not parse, and keeps the bpm for when it does", () => {
    const code = 'setcps(0.5 ; note("c3")', { policy, left, ...out } = injectTempo(code, 90);
    expect([policy, out.code, left]).toEqual(["unchanged-ambiguous", code, { code, cps: 0.375 }]);
    expect(tempoAfter('note("c3")', left)?.cps).toBe(0.375);
  });
});

describe("injectTempo — insertion", () => {
  it.each([
    'note("c3")',
    '"bd hh".split(" ")',
    "(() => note('c3'))()",
    "[note('c3')][0]",
    "'use strict';\nnote('c3')",
    "'use strict'\n.trim();\nnote(\"c3\")",
    "// about this piece\nnote('c3')",
  ])("goes on the first line, a statement of its own, before %j", (code) => {
    const out = injectTempo(code, 120);
    expect(out).toEqual({ code: `setcps(0.5);\n${code}`, policy: "inserted", cps: 0.5, left: null });
    expect(parses(out.code)).toBe(true);
  });
});

describe("injectTempo — guards", () => {
  it("returns the code untouched when bpm is missing or non-positive", () => {
    const code = 'setcps(0.9)\nnote("c3")';
    for (const bpm of [0, -1, Number.NaN, undefined as unknown as number]) {
      const out = injectTempo(code, bpm);
      expect(out.code).toBe(code);
      expect(out.policy).toBe("unchanged-ambiguous");
    }
  });

  it("falls back to 4 quarter notes per cycle for a bad divisor", () => {
    expect(injectTempo("setcps(9)", 120, 0).code).toBe("setcps(0.5)");
    expect(injectTempo("setcps(9)", 120, Number.NaN).code).toBe("setcps(0.5)");
  });

  it("always returns balanced parens", () => {
    const samples = [
      'setcps(120 / (60 * 4))\nnote("c3")',
      'setcps(getTempo()); note("c3")',
      '// setcps(1)\nnote("c3")',
      'stack(setcps(0.5), note("c3"))',
      "",
    ];
    for (const code of samples) {
      expect(parensBalanced(injectTempo(code, 110).code)).toBe(true);
    }
  });
});

describe("tempoAfter — a bpm the code could not carry, once somebody has changed the code", () => {
  const OWN = 'const setcps = (x) => x\ns("bd*4")';
  const ALIAS = 'const t = setcps\nt(0.7)\ns("bd*4")';
  it.each([
    ["nothing changed", OWN, OWN, 0.375],
    ["nothing but the line ends", OWN, `${OWN.replace("\n", "\r\n")}\n`, 0.375],
    ["a note", OWN, OWN.replace("bd", "hh"), 0.375],
    ["the setcps of its own is gone, and no tempo given", OWN, 's("hh*4")', 0.375],
    ["a call to the piece's own setcps, which sets nothing", OWN, OWN.replace("s(", "setcps(0.7)\ns("), 0.375],
    ["a tempo in a comment", OWN, `// setcps(0.7)\n${OWN}`, 0.375],
    ["a real setcps", OWN, 'setcps(0.7)\ns("bd*4")', null],
    ["a real setcpm beside it", OWN, `setcpm(42)\n${OWN}`, null],
    ["one by way of globalThis", OWN, `globalThis.setcps(0.7)\n${OWN}`, null],
    ["a note, beside a tempo that was there already", ALIAS, ALIAS.replace("bd", "hh"), 0.375],
    ["the number in that tempo", ALIAS, ALIAS.replace("0.7", "0.9"), null],
    ["that tempo is gone", ALIAS, ALIAS.replace("t(0.7)\n", ""), 0.375],
    ["the order of two tempos, of which the last counts", `${ALIAS}\nsetcps(0.9)`, `setcps(0.9)\n${ALIAS}`, null],
    ["a tempo that is worked out", ALIAS, ALIAS.replace("t(0.7)", "const k = 0.9\nt(k)"), null],
    ["the setter handed on", ALIAS, `${ALIAS}\n;[0.9].forEach(setcps)`, null],
  ])("%s", (_what, sent, now, cps) => {
    const { left } = injectTempo(sent, 90);
    expect(tempoAfter(now, left)?.cps ?? null).toBe(cps);
  });

  it("has nothing to add when the code carries the bpm, or there was none", () => {
    for (const code of ['s("bd")', "setcps(0.7)", "if (x) setcps(0.7)"]) expect(injectTempo(code, 90).left).toBeNull();
    expect(injectTempo(OWN, Number.NaN).left).toBeNull();
    expect(tempoAfter("setcps(0.7)", null)).toBeNull();
  });

  it("names the bpm that was asked for", () => {
    for (const bpm of [90, 100, 128.5]) expect(tempoAfter(OWN, injectTempo(OWN, bpm).left)!.note).toMatch(new RegExp(`^${bpm} bpm, as asked`));
  });
});
