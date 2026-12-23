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
import { parse } from "acorn";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bpmToCps, injectTempo } from "../../src/shared/tempo";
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

const prologueArb = fc.constantFrom(
  "",
  "#!/usr/bin/env strudel\n",
  '"use strict";\n',
  "'use strict'\n",
  "#!/usr/bin/env strudel\n'use strict';\n",
  '"use strict"\n// comment after directive\n',
);

const tailPatternArb = fc.constantFrom(
  'note("c4 e4 g4")',
  '(() => 1)()',
  '[1, 2, 3][0]',
  '`c4`',
  's("bd sd")',
);

describe("injectTempo AST & policy properties", () => {
  it("always produces valid JS under acorn.parse for valid adversarial JS programs", () => {
    const bodyArb = fc.constantFrom(
      "setcps(0.5);",
      "setcps(120 / (60 * 4))\n(() => 1)()",
      "setcpm(120)\n[1]",
      "const x = 1; setcps(0.25);",
      "if (false)\n  setcps(0.25);",
      "for await (const x of [])\n  setcps(0.25);",
      "for (let i = 0; i < 1; i++)\n  setcps(0.25);",
      "const t = () => setcps(0.5);",
      "const { setcps } = g;",
      "function* setcps() { yield 1; }",
      "const setcps = 1; note('c4');",
      "let setcpm = 2; note('c4');",
      "const fn = (setcps) => setcps;",
      "obj.setcps(0.5);",
      "setcps(getTempo());",
      "setcps(0.5); setcps(0.75);",
      "`val ${setcps(0.5)}`;",
      "const a = 1; a++ / 2;\nsetcps(0.5);",
      "const arr = [4]; arr[0]-- / 2;\n(() => 1)()",
      "const o = {} / 2;\n[1]",
      "'use strict'\n.trim()",
    );

    fc.assert(
      fc.property(
        prologueArb,
        fc.tuple(commentOrLiteralDecoy(0), commentOrLiteralDecoy(1), fc.integer({ min: 0, max: 2 })),
        bodyArb,
        tailPatternArb,
        bpmArb,
        qpcArb,
        (prologue, [d0, d1, dCount], body, tail, bpm, qpc) => {
          const decoys = dCount === 0 ? "" : dCount === 1 ? d0 : d0 + d1;
          // Ensure `'use strict'\n.trim()` isn't broken by inserting between directive and `.trim()`
          const code =
            body === "'use strict'\n.trim()"
              ? `${body}\n${tail}`
              : `${prologue}${decoys}${body}\n${tail}`;
          // Sanity: input itself parses
          parseJs(code);
          const res = injectTempo(code, bpm, qpc);
          expect(res.cps).toBe(bpmToCps(bpm, qpc));
          if (res.policy.startsWith("inserted")) expect(res.code).toContain(`setcps(${res.cps});`);
          // Output must parse cleanly under acorn
          expect(() => parseJs(res.code)).not.toThrow();
        },
      ),
      { numRuns: 200 },
    );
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

  it("tracks nested default-arg function/class expressions via pendingBodies stack without misclassifying outer declaration }", () => {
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

  it("detectViz ignores comments and string/template literals outside ${...}", () => {
    fc.assert(
      fc.property(
        vizMethodArb,
        fc.stringMatching(/^[a-zA-Z0-9 _:-]{0,20}$/),
        (method, filler) => {
          const decoyCode = [
            `// s("bd").${method}() initHydra()`,
            `/* all(${method}) getDrawContext('a') */`,
            `const a = ".${method}() initHydra() getDrawContext('b')";`,
            `const b = '.${method}() initHydra()';`,
            `const c = \`${filler} .${method}() initHydra()\`;`,
            `s("bd")._${method}()`, // inline underscore form must not trigger backdrop
          ].join("\n");
          const viz = detectViz(decoyCode);
          expect(viz.strudelViz).toBe(false);
          expect(viz.hydra).toBe(false);
          expect(viz.any).toBe(false);
          expect(stripNonCode(decoyCode).split("\n").length).toBe(
            decoyCode.split("\n").length,
          );
        },
      ),
      { numRuns: 150 },
    );
  });

  it("detectViz catches real draw calls even after strings containing // or inside template ${...}", () => {
    fc.assert(
      fc.property(vizMethodArb, fc.boolean(), (method, inTemplate) => {
        const call = `.${method}()`;
        const code = inTemplate
          ? `const t = \`url https://x // y \${s("bd")${call}}\`;`
          : `s("http://example.com // not a comment")${call}`;
        const viz = detectViz(code);
        expect(viz.strudelViz).toBe(true);
        expect(viz.any).toBe(true);
      }),
      { numRuns: 120 },
    );
  });

  it("extractSayLines ignores comments, double-quoted strings, templates, and preserves order & cap", () => {
    const safeWord = fc.stringMatching(/^[a-z]{2,10}$/);
    const voiceArb = fc.constantFrom("luna", "orion", "asteria");

    fc.assert(
      fc.property(
        fc.array(fc.tuple(safeWord, voiceArb, fc.boolean()), { minLength: 1, maxLength: 12 }),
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
  });

  it("applyVisualPreset emits parseable JS before trailing IIFEs/arrays and pins single-quoted hydra URL", () => {
    const presetArb = fc.constantFrom(...VISUAL_PRESETS);

    fc.assert(
      fc.property(presetArb, tailPatternArb, fc.boolean(), (preset, tail, allowHydra) => {
        const out = applyVisualPreset(tail, preset, { allowHydra });
        expect(() => parseJs(out)).not.toThrow();
        if (preset === "none" || (preset.startsWith("hydra-") && !allowHydra)) {
          expect(out).toBe(tail);
        } else {
          // Pattern stays at the end (last expression)
          expect(out.trimEnd().endsWith(tail)).toBe(true);
          if (preset.startsWith("hydra-")) {
            expect(out).toContain(`'${HYDRA_SYNTH_CDN}'`);
            expect(out).not.toContain(`"${HYDRA_SYNTH_CDN}"`);
          }
        }
      }),
      { numRuns: 150 },
    );
  });
});
