import { describe, expect, it } from "vitest";
import { readJs } from "../src/shared/js";

/** The code with everything that is not code as dots. */
const bare = (code: string) => { const out = code.split(""); for (const { from, to } of readJs(code).notCode) out.fill(".", from, to); return out.join(""); };

describe("what is code in a pattern", () => {
  it.each([
    ["s('bd') // kick", "s(....) ......."],
    ["/* a */ s('x')", "....... s(...)"],
    ["a / b / 'c'", "a / b / ..."],
    ["x.split(/['/]/)", "x.split(......)"],
    ["`one ${two('3')} four`", ".....${two(...)}......"],
  ])("%s", (code, expected) => {
    expect(bare(code)).toBe(expected);
    expect(readJs(code).program).not.toBeNull();
  });

  it.each([
    ["a bracket too few", "s('bd'\nnote('c3') // low", "s(....\nnote(....) ......"],
    ["one too many", "s('bd'))\nnote('c3') // low", "s(....))\nnote(....) ......"],
    ["a string that is not closed", "s('bd)\nnote('c3') // low", "s(....\nnote(....) ......"],
    ["a comment that is not closed", "s('bd') /* .scope()\nnote('c3')", "s(....) ...........\nnote('c3')".replace("\nnote('c3')", "...........")],
    ["a character that means nothing", "s('bd') @ x\nnote(#'c3') // low", "s(....) @ x\nnote(#....) ......"],
  ])("goes on reading after %s", (_what, code, expected) => {
    expect(bare(code)).toBe(expected);
    expect(readJs(code).program).toBeNull();
  });
});
