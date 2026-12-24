// The build takes out of a shader what no chip reads, and nothing else.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { squeezeAll, squeezed } from "../scripts/lib/glsl.mjs";

const read = (glsl: string) => glsl.replace(/\/\/[^\n]*/g, "").match(/#[^\n]*\n|[A-Za-z_]\w*|\d[\w.]*|\.\d+\w*|\+\+|--|[<>=!]=|&&|\|\||[-+*/]=|\S/g)?.map((w) => w.trimEnd());

describe("a shader without what no chip reads", () => {
  it("is the same shader, word for word", () => {
    const source = readFileSync("src/stage/ink/ink.ts", "utf8"), all = [...source.matchAll(/\/\* glsl \*\/ `([^`]*)`/g)].map((m) => m[1]!);
    expect(all).toHaveLength(8);
    for (const glsl of all) expect(read(squeezed(glsl))).toEqual(read(glsl));
    expect(source.length - squeezeAll(source).length).toBeGreaterThan(2000);
    expect(squeezeAll(source)).toContain("${INKS.length}");
  });
  it("keeps the two signs of a minus and a minus, words apart, and the line of a #version", () => {
    expect(squeezed("#version 300 es\n  in vec3 a;  // no\n  float b = c - -d + +e - f * -g;\n  if (a.x < .5) return ;")).toBe("#version 300 es\nin vec3 a;float b=c - -d + +e-f*-g;if(a.x<.5)return;");
  });
});
