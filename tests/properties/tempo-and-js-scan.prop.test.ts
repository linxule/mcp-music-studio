/**
 * Property-based tests for JS lexical/AST tempo injection, visualization
 * detection, say()/sing() extraction, and visual preset injection.
 *
 * Historical bug-fix commits covered:
 * - 438c25a: shared scanner-based tempo injector replaces regexes
 * - 178fc10: terminate inserted setters and stop rewriting conditional ones
 * - 4ea595d: terminate injected statements so concatenation can't fuse expressions
 * - 42af812: skip string literals, not just comments (viz-detect)
 * - f1b2b2a: ignore block-commented visuals
 * - de491eb: 2D presets silenced the pattern — draw calls go BEFORE it
 * - 9a2e7fb: single-quote the pinned hydra-synth URL in every preset
 * - 0713efd: fallback `a` stub / visuals handholding
 * - 3ab3105 / b674c1e: prerender extractSayLines AST scanning
 */
import { met } from "../helpers/met";
import { parse } from "acorn";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bpmToCps, injectTempo, tempoAfter, type TempoPolicy } from "../../src/shared/tempo";
import { detectViz, stripNonCode } from "../../src/shared/viz-detect";
import { extractSayLines } from "../../src/shared/say-lines";
import {
  applyVisualPreset,
  HYDRA_SYNTH_CDN,
  VISUAL_PRESETS,
} from "../../src/shared/visual-presets";

function parseJs(code: string) {
  return parse(code, {
    ecmaVersion: "latest",
    sourceType: "script",
    allowAwaitOutsideFunction: true,
    allowHashBang: true,
  });
}

const bpmArb = fc.integer({ min: 40, max: 300 });
const qpcArb = fc.constantFrom(2, 3, 4, 6);

const commentOrLiteralDecoy = (idx: number) =>
  fc.constantFrom(
    `// setcps(9)\n`,
    `/* setcps(9) setcpm(90) */\n`,
    `const _s1_${idx} = "setcps(9) / .pianoroll() initHydra()";\n`,
    `const _s2_${idx} = 'setcpm(9) / .scope()';\n`,
    `const _s3_${idx} = \`hello / setcps(9) \${1 + 2} .spectrum()\`;\n`,
    `const _r1_${idx} = /setcps\\(9\\)\\/\\.pianoroll\\(\\)/g;\n`,
    `let _x_${idx} = 10; const _q_${idx} = _x_${idx}++ / 2;\n`,
    `const _a_${idx} = [4]; const _y_${idx} = _a_${idx}[0]-- / 2;\n`,
    `const _o_${idx} = {} / 2;\n`,
    // The setter on the same line: a "/" misread as the start of a regex would swallow it.
    `let _p_${idx} = 10; _p_${idx}++ / 2; `,
    `const _b_${idx} = {} / 2; `,
  );

const PROLOGUES = [
  "",
  '"use strict";\n',
  "'use strict'\n",
  '"use strict"\n// comment after directive\n',
];
const prologueArb = fc.constantFrom(...PROLOGUES);

const TAILS = ['note("c4 e4 g4")', "(() => 1)()", "[1, 2, 3][0]", "`c4`", 's("bd sd")'];
const tailPatternArb = fc.constantFrom(...TAILS);

describe("injectTempo AST & policy properties", () => {
  it("knows a tempo it may write over from one it may not, and always produces valid JS", () => {
    const bodies: [string, TempoPolicy][] = [
      ["setcps(0.5);", "replaced"],
      ["setcps(120 / (60 * 4))\n(() => 1)()", "replaced"],
      ["setcpm(120)\n[1]", "replaced"],
      ["const x = 1; setcps(0.25);", "replaced"],
      ["if (false)\n  setcps(0.25);", "inserted-ambiguous"],
      ["for await (const x of [])\n  setcps(0.25);", "inserted-ambiguous"],
      ["for (let i = 0; i < 1; i++)\n  setcps(0.25);", "inserted-ambiguous"],
      ["const t = () => setcps(0.5);", "inserted-ambiguous"],
      ["const { setcps } = g;", "unchanged-ambiguous"],
      ["function* setcps() { yield 1; }", "unchanged-ambiguous"],
      ["const setcps = 1; note('c4');", "unchanged-ambiguous"],
      ["let setcpm = 2; note('c4');", "unchanged-ambiguous"],
      ["const fn = (setcps) => setcps;", "unchanged-ambiguous"],
      ["obj.setcps(0.5);", "inserted-ambiguous"],
      ["setcps(getTempo());", "inserted-ambiguous"],
      ["setcps(0.5); setcps(0.75);", "inserted-ambiguous"],
      ["`val ${setcps(0.5)}`;", "inserted-ambiguous"],
      ["const a = 1; a++ / 2;\nsetcps(0.5);", "replaced"],
      ["let a = 1; a++ / 2; setcps(0.5); 1 / 2;", "replaced"],
      ["const o = {} / 2; setcps(0.5); 1 / 2;", "replaced"],
      ["const arr = [4]; arr[0]-- / 2;\n(() => 1)()", "inserted"],
      ["const o = {} / 2;\n[1]", "inserted"],
    ];
    const decoys = fc.tuple(commentOrLiteralDecoy(0), commentOrLiteralDecoy(1), fc.integer({ min: 0, max: 2 })).map(([a, b, n]) => [a, b].slice(0, n).join(""));
    for (const prologue of PROLOGUES) for (const [body, policy] of bodies)
      fc.assert(fc.property(decoys, tailPatternArb, bpmArb, qpcArb, (decoy, tail, bpm, qpc) => {
        const code = `${prologue}${decoy}${body}\n${tail}`;
        parseJs(code); // it is a program to begin with
        const res = injectTempo(code, bpm, qpc);
        expect(res.policy, code).toBe(policy);
        expect(res.cps).toBe(bpmToCps(bpm, qpc));
        if (policy.startsWith("inserted")) expect(res.code).toContain(`setcps(${res.cps});`);
        expect(() => parseJs(res.code)).not.toThrow();
      }), { numRuns: 4 });
    // Nothing may come between a directive and the `.trim()` that makes it none.
    expect(() => parseJs(injectTempo("'use strict'\n.trim()\ns('bd')", 120).code)).not.toThrow();
  });

  it("lexical bindings and non-call aliases of setcps/setcpm always yield unchanged-ambiguous & byte-identical code without TDZ throws", () => {
    const bindingProgArb = fc.constantFrom(
      "const setcps = 1; return setcps;",
      "let setcps = 2; setcps++; return setcps;",
      "var setcpm = 3; return setcpm;",
      "function setcps() { return 4; } return setcps();",
      "function* setcps() { yield 5; } return setcps().next().value;",
      "class setcpm { static v = 6; } return setcpm.v;",
      "const g = { setcps: 7 }; const { setcps } = g; return setcps;",
      "const t = setcps; return typeof t;",
      "const f = (setcps) => setcps + 1; return f(8);",
    );

    fc.assert(
      fc.property(
        fc.tuple(commentOrLiteralDecoy(0), commentOrLiteralDecoy(1), fc.integer({ min: 0, max: 2 })),
        bindingProgArb,
        bpmArb,
        ([d0, d1, dCount], prog, bpm) => {
          const decoys = dCount === 0 ? "" : dCount === 1 ? d0 : d0 + d1;
          const code = `${decoys}${prog}`;
          const res = injectTempo(code, bpm);
          expect(res.policy).toBe("unchanged-ambiguous");
          expect(res.code).toBe(code);
          // Executing inside a scope where outer setcps/setcpm exist must never throw TDZ ReferenceError
          const fn = new Function(
            "outerSetcps",
            "outerSetcpm",
            `const setcps = outerSetcps, setcpm = outerSetcpm; return (() => { ${res.code} })();`,
          );
          expect(() => fn(() => {}, () => {})).not.toThrow();
        },
      ),
      { numRuns: 150 },
    );
  });

  it("a bpm left to the caller gives way to a tempo the changed code really sets, and to nothing else", () => {
    const head = fc.constantFrom("const setcps = (x) => x;", "function setcps(x) { return x; }", "const t = setcps;", "let t; t = setcps;", "");
    const line = fc.constantFrom("", "", "setcps(0.7);", "setcps( 0.9 );", "setcpm(30);", "t(0.7);", "t(1 / 2);", "// setcps(0.7)\n", "'setcps(0.7)';");
    // The same piece with another note at its end, with its lines the other way round, or something else.
    const change = fc.tuple(head, line, line, head, line, line, fc.constantFrom("a note", "the order", "all of it")).map(([h, a, b, h2, a2, b2, what]) => ({
      what, sent: [h, a, b, "1;"].join(" "), now: (what === "a note" ? [h, a, b, "2;"] : what === "the order" ? [h, b, a, "1;"] : [h2, a2, b2, "1;"]).join(" "),
    }));
    /** What running it sets, or null if it does not run. */
    const sets = (code: string) => {
      const calls: string[] = [];
      try {
        new Function("setcps", "setcpm", `{ ${code}\n }`)((x: number) => calls.push(`cps ${x}`), (x: number) => calls.push(`cpm ${x}`));
      } catch { return null; }
      return calls;
    };
    const seen = { kept: 0, reordered: 0, won: 0 };
    fc.assert(fc.property(change, bpmArb, ({ what, sent, now }, bpm) => {
      const { left } = injectTempo(sent, bpm);
      const [before, after] = [sets(sent), sets(now)];
      fc.pre(left !== null && before !== null && after !== null);
      const tempo = tempoAfter(now, left);
      if (!after!.length || now === sent || what === "a note") {
        if (after!.length && now !== sent) seen.kept++;
        expect(tempo?.cps).toBe(bpmToCps(bpm));
      } else if (after!.join() !== before!.join()) {
        seen[what === "the order" ? "reordered" : "won"]++;
        expect(tempo).toBeNull();
      }
    }), { numRuns: 1000 });
    expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(15);
  });

  it("replaces single top-level pure numeric setcps/setcpm and preserves surrounding bytes", () => {
    const exprArb = fc.constantFrom(
      "0.5",
      "120 / 240",
      "120 / (60 * 4)",
      "0.25 + 0.25",
      "(1 + 1) / 4",
    );
    const fnArb = fc.constantFrom("setcps" as const, "setcpm" as const);

    fc.assert(
      fc.property(
        fc.tuple(commentOrLiteralDecoy(0), commentOrLiteralDecoy(1), fc.integer({ min: 0, max: 2 })),
        fnArb,
        exprArb,
        tailPatternArb,
        bpmArb,
        qpcArb,
        ([d0, d1, dCount], fnName, expr, tail, bpm, qpc) => {
          const decoys = dCount === 0 ? "" : dCount === 1 ? d0 : d0 + d1;
          const prefix = `${decoys}${fnName}(`;
          const suffix = `);\n${tail}`;
          const code = `${prefix}${expr}${suffix}`;
          const res = injectTempo(code, bpm, qpc);
          expect(res.policy).toBe("replaced");
          expect(res.code.startsWith(prefix)).toBe(true);
          expect(res.code.endsWith(suffix)).toBe(true);
          const expectedArg =
            fnName === "setcpm"
              ? String(Math.round((bpm / qpc) * 10000) / 10000)
              : String(bpmToCps(bpm, qpc));
          expect(res.code.slice(prefix.length, res.code.length - suffix.length)).toBe(expectedArg);
          expect(() => parseJs(res.code)).not.toThrow();
        },
      ),
      { numRuns: 150 },
    );
  });

  it("never fuses an inserted setter with a trailing IIFE or array literal", () => {
    fc.assert(
      fc.property(
        prologueArb,
        fc.constantFrom("(() => 42)()", "[1, 2, 3][0]", "((x) => x)(99)"),
        bpmArb,
        (prologue, expr, bpm) => {
          const code = `${prologue}${expr}`;
          const res = injectTempo(code, bpm);
          expect(res.policy).toBe("inserted");
          const ast = parseJs(res.code) as unknown as { body: unknown[] };
          // Must have at least 2 top-level statements (or directive + 2 statements)
          expect(ast.body.length).toBeGreaterThanOrEqual(2);
        },
      ),
      { numRuns: 120 },
    );
  });

  it("tracks nested default-arg function/class expressions, and the end of the declaration around them", () => {
    // Closing `}` of a declaration with a nested default-arg function must remain statement punctuation
    // so a following `/setcps(2)/` regex literal is skipped rather than scanned as division.
    const declWithRegex = "function f(a = function(){}) {}\n/setcps(2)/";
    const resDecl = injectTempo(declWithRegex, 120);
    expect(resDecl.policy).toBe("inserted");
    expect(() => parseJs(resDecl.code)).not.toThrow();

    // Same for nested `class C extends class {} {}`
    const nestedClass = "class C extends class {} {}\n/setcps(2)/";
    const resClass = injectTempo(nestedClass, 120);
    expect(resClass.policy).toBe("inserted");
    expect(() => parseJs(resClass.code)).not.toThrow();

    // Meanwhile a real `setcps(2)` call inside the outer function body must remain `"inserted-ambiguous"`.
    const callInBody = "function f(a = function(){}) { setcps(2) }";
    const resBody = injectTempo(callInBody, 120);
    expect(resBody.policy).toBe("inserted-ambiguous");
  });
});

describe("detectViz & extractSayLines & applyVisualPreset properties", () => {
  const vizMethodArb = fc.constantFrom(
    "pianoroll",
    "punchcard",
    "wordfall",
    "spiral",
    "pitchwheel",
    "tscope",
    "scope",
    "fscope",
    "spectrum",
    "onPaint",
    "draw",
    "animate",
  );

  // What may stand inside a comment, a string, a template or a regular expression and look like its end, or like code.
  const inside = (kind: "//" | "/*" | "'" | '"' | "`" | "/") => {
    const { bits, never } = {
      "//": { bits: ["it's", '"', "`", "/*", "*/", "${", "}"], never: [] as string[] },
      "/*": { bits: ["it's", '"', "`", "//", "\n", "${", "}"], never: ["*/"] },
      "'": { bits: ["it\\'s", '"', "`", "//", "/*", "*/", "\\\\", "${", "}"], never: [] },
      '"': { bits: ["it's", '\\"', "`", "//", "/*", "*/", "\\\\", "${", "}"], never: [] },
      "`": { bits: ["it's", '"', "\\`", "//", "/*", "\n", "\\\\", "\\${", "}", "${1 + 2}", "${`${3}`}", "${{ a: 1 }.a}"], never: [] },
      "/": { bits: ["it's", '"', "`", "\\/\\/", "[/'\"`]", "\\\\"], never: [] },
    }[kind];
    return fc.array(fc.constantFrom(...bits, " "), { maxLength: 4 }).map((parts) => parts.join("")).filter((text) => !never.some((end) => text.includes(end)));
  };
  const notCode = fc.tuple(inside("//"), inside("/*"), inside("'"), inside('"'), inside("`"), inside("/"));

  it("detectViz ignores comments, strings, regular expressions, and templates outside ${...}", () => {
    fc.assert(
      fc.property(vizMethodArb, notCode, (method, [line, block, single, double, template, regex]) => {
        const code = [
          `// ${line} s("bd").${method}() initHydra()`,
          `/* ${block} all(${method}) getDrawContext('a') */`,
          `const a = "${double} .${method}() initHydra() getDrawContext('b')";`,
          `const b = '${single} .${method}() initHydra()';`,
          `const c = \`${template} .${method}() initHydra()\`;`,
          `const d = /${regex} .${method}() initHydra()/g;`,
          `s("bd")._${method}()`, // inline underscore form must not trigger backdrop
        ].join("\n");
        parseJs(code);
        expect(detectViz(code), code).toEqual({ strudelViz: false, hydra: false, any: false });
        expect(stripNonCode(code).split("\n").map((l) => l.length)).toEqual(code.split("\n").map((l) => l.length));
      }),
      { numRuns: 300 },
    );
  });

  it("detectViz catches real draw calls even after any of those, or inside template ${...}", () => {
    fc.assert(
      fc.property(vizMethodArb, notCode, (method, [line, block, single, double, template, regex]) => {
        const call = `s("bd").${method}()`;
        for (const before of [`// ${line}\n`, `/* ${block} */ `, `const a = "${double}"; `, `const b = '${single}'; `, `const c = \`${template}\`; `, `const d = x.split(/${regex}|,/); `, `const e = 8 / 2; `])
          expect(detectViz(`const x = "a,b"; ${before}${call}`).strudelViz, before).toBe(true);
        expect(detectViz(`const t = \`${template} \${${call}}\`;`).strudelViz).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("extractSayLines ignores comments, double-quoted strings, templates, and preserves order & cap", () => {
    const safeWord = fc.constantFrom("one", "two", "three", "four", "five", "six"); // few enough to be said twice
    const voiceArb = fc.constantFrom("luna", "orion", "asteria");

    let [twice, over] = [0, 0];
    fc.assert(
      fc.property(
        fc.array(fc.tuple(safeWord, voiceArb, fc.boolean()), { minLength: 1, maxLength: 20, size: "max" }),
        (entries) => {
          const lines: string[] = [
            `// say('commented')`,
            `/* sing('block', "c4") */`,
            `say("double quoted");`,
            "say(`template`);",
            `say('ignored' + x);`,
          ];
          const expectedIds: string[] = [];
          const seen = new Set<string>();
          for (const [word, voice, isSing] of entries) {
            if (isSing) {
              lines.push(`sing('${word}', "c4", { voice: '${voice}' });`);
            } else {
              lines.push(`say('${word}', { voice: '${voice}' });`);
            }
            const id = `${voice}\u0000${word}`;
            if (!seen.has(id)) {
              seen.add(id);
              expectedIds.push(id);
            }
          }
          if (expectedIds.length < entries.length) twice++;
          if (expectedIds.length > 8) over++;
          const res = extractSayLines(lines.join("\n"), 8);
          expect(res.lines.length).toBe(Math.min(8, expectedIds.length));
          expect(res.overCap).toBe(Math.max(0, expectedIds.length - 8));
          expect(res.lines.map((l) => `${l.voice}\u0000${l.text}`)).toEqual(
            expectedIds.slice(0, 8),
          );
        },
      ),
      { numRuns: 150 },
    );
    met({ twice, over });
  });

  it("applyVisualPreset leaves the pattern the last statement, whatever it begins with, and pins single-quoted hydra URL", () => {
    for (const preset of VISUAL_PRESETS) for (const tail of TAILS) for (const allowHydra of [true, false]) {
      const out = applyVisualPreset(tail, preset, { allowHydra });
      if (preset === "none" || (preset.startsWith("hydra-") && !allowHydra)) {
        expect(out).toBe(tail);
        continue;
      }
      // By itself: `initHydra()\n(() => 1)()` would be one call of what initHydra() gave back.
      const { body } = parseJs(out);
      expect(body.length).toBeGreaterThan(1);
      expect(out.slice(body.at(-1)!.start, body.at(-1)!.end), out).toBe(tail);
      if (preset.startsWith("hydra-")) {
        expect(out).toContain(`'${HYDRA_SYNTH_CDN}'`);
        expect(out).not.toContain(`"${HYDRA_SYNTH_CDN}"`);
      }
    }
  });
});
