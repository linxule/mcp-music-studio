// The law of the two tools that hand out Strudel code: whatever they hand out runs in play-live-pattern.
import { ChordType } from "tonal";
import { describe, expect, it } from "vitest";
import { analyzeHarmony } from "../src/shared/harmony";
import { convertAbcToStrudel } from "../src/shared/abc-to-strudel";
import { validateStrudelInProcess } from "../src/shared/strudel-validate-core";
import { readScore } from "../src/score/read";

const ROOTS = ["C", "F#", "Bb", "E"], BASSES = ["", "/E", "/F#", "/Bb", "/G"];
/** Every way the reader knows to write a chord, each with a root and mostly with a bass under it. */
const SYMBOLS = [...new Set(ChordType.all().flatMap((type) => type.aliases))].filter((alias) => !/["\s\\[\]%]/.test(alias)).map((alias, i) => `${ROOTS[i % ROOTS.length]}${alias}${BASSES[i % BASSES.length]}`);

async function runs(code: string): Promise<string | null> {
  const said = await validateStrudelInProcess(code, { cycles: 40, timeoutMs: 20_000 });
  return !said.ok ? said.error!.message : said.unknownChords?.length ? `unknown: ${said.unknownChords}` : said.unregistered?.length ? `no sound: ${said.unregistered}` : null;
}

describe("what is handed out runs", () => {
  it("a tune with every chord there is a sign for", async () => {
    expect(SYMBOLS.length).toBeGreaterThan(150);
    expect(SYMBOLS.filter((s) => /.\/[A-G]/.test(s)).length).toBeGreaterThan(110);
    for (let i = 0; i < SYMBOLS.length; i += 24) {
      const some = SYMBOLS.slice(i, i + 24), abc = `X:1\nM:4/4\nL:1/4\nK:C\n${some.map((s) => `"${s}"c d e f|`).join("")}`;
      const result = convertAbcToStrudel({ abcNotation: abc }, readScore(abc));
      if (!result.ok) throw new Error(result.error);
      expect(await runs(result.code), some.join(" ")).toBeNull();
      // And it says what it left out: a bass is not among it.
      expect(result.dropped.join()).not.toMatch(/bass/);
    }
  });

  it("the bass of a slash chord is played where it is written, and changes with it inside a bar", async () => {
    const abc = 'X:1\nM:4/4\nL:1/4\nK:G\n"G"GBdB|"D/F#"AF"C/E"DF|"Em"GEGB|', result = convertAbcToStrudel({ abcNotation: abc }, readScore(abc));
    expect(result).toMatchObject({ ok: true, dropped: [] });
    const { code } = result as { code: string };
    expect(code).toContain('note("<~ [f#2 e2] ~>")');
    expect(code).not.toMatch(/chord\("[^"]*\//);
    expect(await runs(code)).toBeNull();
  });

  it("every line of code of the harmony tool", async () => {
    let ran = 0, slashes = 0;
    const all = [
      ...["C", "A minor", "D dorian", "Eb", "F# minor", "B locrian"].flatMap((key) => [analyzeHarmony({ task: "key-chords", key }), analyzeHarmony({ task: "suggest-progression", key }), analyzeHarmony({ task: "suggest-progression", key, romanNumerals: ["I", "V7/V", "ii7", "V7", "vii°7"] })]),
      ...[["e3", "g3", "c4"], ["f#3", "a3", "d4"], ["g2", "c3", "e3", "bb3"], ["c4", "e4", "g4", "b4"], ["c4", "db4"]].map((notes) => analyzeHarmony({ task: "detect-chord", notes })),
      ...[["Dm7", "G7", "Cmaj7"], ["D/F#", "G", "Em"], ["C7", "F7", "G7"]].flatMap((chords) => [analyzeHarmony({ task: "detect-key", chords }), analyzeHarmony({ task: "scale-for-chord", chords })]),
    ];
    for (const text of all) for (const [, code] of text.matchAll(/Strudel(?: scale)?: (.*?)(?: {2}—.*| {2}\(.*)?$/gm)) {
      expect(await runs(code!), code).toBeNull();
      ran++;
      if (code!.includes("stack(chord(")) slashes++;
    }
    expect(ran).toBeGreaterThan(40);
    expect(slashes).toBeGreaterThan(1);
  });

  it("a slash chord written by hand is named, not only refused", async () => {
    for (const code of ['chord("<G D/F# Em C>").voicing()', "chord(`C^7/E`).voicing()"]) expect(await runs(code)).toMatch(/in a pattern \/ means slower, so (D\/F#|C\^7\/E) is no chord there/);
    expect(await runs('note("[c4 e4]/2")')).toBeNull();
  });
});
