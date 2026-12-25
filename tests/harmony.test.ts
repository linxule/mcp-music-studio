import { STRUDEL_GUIDES } from "../src/strudel-guide";
import { Note } from "tonal";
import { readFileSync } from "node:fs";
import { Scale } from "tonal";
import { describe, expect, it } from "vitest";
import { textOf } from "./helpers/mcp-result";
import {
  analyzeHarmony,
  analyzeHarmonyResult,
  type AnalyzeHarmonyArgs,
  asciiChordSymbol,
  CHORD_SCALE_NAMES,
  friendlyChordSymbol,
  HARMONY_TASKS,
  irealChordSymbol,
  IREAL_VOICING_SUFFIXES,
  isChordSymbol,
  KEY_MODES,
  keyMaterial,
  normalizeRomanNumeral,
  parseKeyName,
  scoreKeys,
  strudelScaleName,
} from "../src/shared/harmony";
import { handleAnalyzeHarmony } from "../server";

describe("friendlyChordSymbol", () => {
  it("spells chords the way lead sheets and ABC do", () => {
    expect(friendlyChordSymbol("CM")).toBe("C");
    expect(friendlyChordSymbol("CM7")).toBe("Cmaj7");
    expect(friendlyChordSymbol("Cmaj7")).toBe("Cmaj7");
    expect(friendlyChordSymbol("Am7")).toBe("Am7");
    expect(friendlyChordSymbol("Bdim")).toBe("Bdim");
    expect(friendlyChordSymbol("G7")).toBe("G7");
  });

  it("keeps slash bass notes", () => {
    expect(friendlyChordSymbol("F6/D")).toBe("F6/D");
  });

  it("passes unparseable input through untouched", () => {
    expect(friendlyChordSymbol("not-a-chord")).toBe("not-a-chord");
  });
});

describe("parseKeyName", () => {
  it("reads the spellings a model is likely to send", () => {
    expect(parseKeyName("C")).toMatchObject({ tonic: "C", mode: "major" });
    expect(parseKeyName("A minor")).toMatchObject({ tonic: "A", mode: "minor" });
    expect(parseKeyName("F# major")).toMatchObject({ tonic: "F#", mode: "major" });
    expect(parseKeyName("bbm")).toMatchObject({ tonic: "Bb", mode: "minor" });
    expect(parseKeyName("Eb")).toMatchObject({ tonic: "Eb", mode: "major" });
  });

  it("does not mistake 'major' for 'minor'", () => {
    expect(parseKeyName("C major")?.mode).toBe("major");
    expect(parseKeyName("Cmaj")?.mode).toBe("major");
  });

  it("rejects nonsense", () => {
    expect(parseKeyName("H")).toBeNull();
    expect(parseKeyName("")).toBeNull();
    expect(parseKeyName("hello")).toBeNull();
  });
});

describe("scoreKeys", () => {
  it("puts C major first for the C major scale", () => {
    const ranked = scoreKeys(["C", "D", "E", "F", "G", "A", "B"]);
    expect(ranked[0]?.name).toBe("C major");
    expect(ranked[0]?.matched).toBe(7);
  });

  it("finds A minor from a harmonic-minor melody", () => {
    const ranked = scoreKeys(["A", "B", "C", "D", "E", "F", "G#"]);
    expect(ranked[0]?.name).toBe("A minor");
  });

  it("finds Bb major from its own scale", () => {
    const ranked = scoreKeys(["Bb", "C", "D", "Eb", "F", "G", "A"]);
    expect(ranked[0]?.name).toBe("Bb major");
  });

  it("only offers conventionally spelled minor tonics", () => {
    const minors = scoreKeys(["C"])
      .filter((k) => k.mode === "minor")
      .map((k) => k.tonic);
    expect(minors).not.toContain("Db");
    expect(minors).toContain("C#");
  });

  it("returns something for empty input rather than throwing", () => {
    expect(scoreKeys([]).length).toBe(24);
  });
});

describe("the key of a progression is where it is at home", () => {
  it.each([
    ["A minor", ["Am", "F", "C", "G"]], ["C major", ["C", "G", "Am", "F"]], ["D minor", ["Dm", "Bb", "F", "C"]], ["C major", ["Dm9", "G13", "Cmaj9", "A7b9"]],
    ["Bb major", ["Bbmaj7", "G7", "Cm7", "F7"]], ["F major", ["Gm7", "C7", "Fmaj7", "D7"]], ["E minor", ["Am7", "D7", "Gmaj7", "Cmaj7", "F#m7b5", "B7", "Em"]],
  ])("%s: %j", (key, chords) => expect(analyzeHarmony({ task: "detect-key", chords })).toContain(`Best key: ${key} `));
});

describe("normalizeRomanNumeral", () => {
  // tonal reads "ii7" literally as "degree 2, dominant 7th" (D7 in C).
  it("gives lowercase numerals their minor quality", () => {
    expect(normalizeRomanNumeral("ii7")).toBe("iim7");
    expect(normalizeRomanNumeral("vi")).toBe("vim");
    expect(normalizeRomanNumeral("bVII")).toBe("bVII");
  });

  it("leaves an explicit quality alone", () => {
    expect(normalizeRomanNumeral("iim7b5")).toBe("iim7b5");
    expect(normalizeRomanNumeral("viidim")).toBe("viidim");
    expect(normalizeRomanNumeral("Imaj7")).toBe("Imaj7");
    expect(normalizeRomanNumeral("V7")).toBe("V7");
  });
});

describe("keyMaterial", () => {
  it("builds the diatonic set for C major", () => {
    const material = keyMaterial({ tonic: "C", mode: "major", name: "C major" })!;
    expect(material.triads).toEqual(["C", "Dm", "Em", "F", "G", "Am", "Bdim"]);
    expect(material.sevenths).toEqual([
      "Cmaj7",
      "Dm7",
      "Em7",
      "Fmaj7",
      "G7",
      "Am7",
      "Bm7b5",
    ]);
  });

  it("builds the natural-minor set for A minor", () => {
    const material = keyMaterial({ tonic: "A", mode: "minor", name: "A minor" })!;
    expect(material.scale).toEqual(["A", "B", "C", "D", "E", "F", "G"]);
    expect(material.sevenths[0]).toBe("Am7");
  });
});

describe("analyzeHarmony — detect-chord", () => {
  it("names a major seventh and suggests where to go next", () => {
    const text = analyzeHarmony({
      task: "detect-chord",
      notes: ["c4", "e4", "g4", "b4"],
    });
    expect(text).toContain("Cmaj7");
    expect(text).toContain("C E G B");
    expect(text).toContain("Fits keys: C major");
    expect(text).toContain("Try next");
    // ABC spells it Cmaj7; Strudel's ireal voicing dictionary only knows C^7.
    expect(text).toContain('chord("C^7").voicing()');
    expect(text).toContain('ABC chord symbol: "Cmaj7"');
  });

  it("reads Dm7 as ii of C major, not vi of F major", () => {
    const text = analyzeHarmony({
      task: "detect-chord",
      notes: ["d4", "f4", "a4", "c5"],
    });
    expect(text).toContain("Dm7");
    expect(text).toContain("Try next (in C major): G7, Am7, Bm7b5.");
  });

  it("spells the Strudel voicing ascending", () => {
    const text = analyzeHarmony({
      task: "detect-chord",
      notes: ["d4", "f4", "a4", "c5"],
    });
    // Comma-separated inside one bracketed step — `note("d4 f4 a4 c5")` would
    // play the chord as an arpeggio, one note per quarter of the cycle.
    expect(text).toContain('note("[d4,f4,a4,c5]")');
  });

  it("explains itself when no chord matches", () => {
    const text = analyzeHarmony({ task: "detect-chord", notes: ["c4", "c#4"] });
    expect(text).toContain("No standard chord matches");
    expect(text).not.toContain("undefined");
  });

  it("asks for more notes instead of throwing", () => {
    expect(analyzeHarmony({ task: "detect-chord" })).toContain("at least 2 notes");
    expect(analyzeHarmony({ task: "detect-chord", notes: ["c4"] })).toContain(
      "at least 2 notes",
    );
  });

  it("handles garbage note names", () => {
    const text = analyzeHarmony({ task: "detect-chord", notes: ["zz", "qq"] });
    expect(text).toContain("Could not read");
  });
});

describe("analyzeHarmony — detect-key", () => {
  it("hears ii-V-I as C major", () => {
    const text = analyzeHarmony({
      task: "detect-key",
      chords: ["Dm7", "G7", "Cmaj7"],
    });
    expect(text).toContain("Best key: C major");
    expect(text).toContain("ABC key field: K:C");
    expect(text).toContain('scale("C:major")');
  });

  it("hears a raised leading tone as minor", () => {
    const text = analyzeHarmony({
      task: "detect-key",
      notes: ["a4", "b4", "c5", "d5", "e5", "f5", "g#5"],
    });
    expect(text).toContain("Best key: A minor");
    expect(text).toContain("ABC key field: K:Am");
  });

  it("needs some input", () => {
    expect(analyzeHarmony({ task: "detect-key" })).toContain("needs notes or chords");
  });

  it("says so when nothing was readable", () => {
    const text = analyzeHarmony({ task: "detect-key", chords: ["???", "!!!"] });
    expect(text).toContain("Could not read");
  });
});

describe("analyzeHarmony — suggest-progression", () => {
  it("offers stock progressions when no numerals are given", () => {
    const text = analyzeHarmony({ task: "suggest-progression", key: "C" });
    expect(text).toContain("ii7-V7-Imaj7 (jazz cadence): Dm7 G7 Cmaj7");
    expect(text).toContain("I-V-vi-IV (pop): C G Am F");
    expect(text).toContain('chord("<Dm7 G7 C^7>").voicing()');
  });

  it("gives the roots as a bass, and one scale after the other for a tune", () => {
    expect(analyzeHarmony({ task: "suggest-progression", key: "D minor", romanNumerals: ["i", "VI", "III", "VII"] })).toContain('"<Dm Bb F C>".rootNotes(2).note()');
    expect(analyzeHarmony({ task: "scale-for-chord", chords: ["Dm7", "G7", "Cmaj7"] })).toContain('.scale("<D4:dorian G4:mixolydian C4:major>")');
  });

  // It answered Dm B F# C#: tonal counts every numeral along the major scale.
  it.each([
    ["D minor", ["i", "VI", "III", "VII"], "Dm Bb F C"],
    ["A minor", ["i", "bVI", "bIII", "bVII"], "Am F C G"],
    ["A minor", ["i", "iv", "V7", "vii°"], "Am Dm E7 G#dim"],
    ["D dorian", ["i", "IV", "VII"], "Dm G C"],
    ["E phrygian", ["i", "II"], "Em F"],
    ["G mixolydian", ["I", "VII", "IV"], "G F C"],
    ["C", ["I", "vi", "IV", "V", "iii"], "C Am F G Em"],
    ["C lydian", ["I", "iv°", "#iv°", "IV"], "C F#dim F#dim F"],
    ["A minor", ["#viø7", "#VII", "♭VI"], "F#m7b5 G# F"],
    ["A minor", ["V7/VI", "VI", "V7/iv", "iv"], "C7 F A7 Dm"],
    ["A minor", ["i", "viø7", "iiø7", "V7"], "Am F#m7b5 Bm7b5 E7"],
    ["A minor", ["vii°7", "#vii°7", "viimin7b5", "viim7(b5)"], "G#dim7 G#dim7 G#m7b5 G#m7b5"],
    ["C minor", ["iiiø7", "vi°"], "Em7b5 Adim"],
    ["A minor", ["VI6/9", "VI/A", "V7/VII"], "F6add9 F/A D7"],
    ["E phrygian", ["iim7b5", "V7", "im7", "ii7/iv"], "F#m7b5 B7 Em7 Bm7"],
  ])("in %s %j is %s", (key, romanNumerals, chords) => {
    expect(analyzeHarmony({ task: "suggest-progression", key, romanNumerals })).toContain(`→  ${chords}\n`);
  });

  it("the numerals that key-chords prints come back as the chords beside them, in every mode", () => {
    for (const tonic of ["C", "F#", "Bb"]) for (const mode of ["major", "minor", "dorian", "phrygian", "lydian", "mixolydian", "locrian"]) {
      const { romans, triads } = keyMaterial(parseKeyName(`${tonic} ${mode}`)!)!;
      expect(analyzeHarmony({ task: "suggest-progression", key: `${tonic} ${mode}`, romanNumerals: romans }), `${tonic} ${mode}`).toContain(`→  ${triads.join(" ")}\n`);
    }
  });

  it("answers as the guide says it does", () => {
    expect(Object.values(STRUDEL_GUIDES).join("\n")).toContain("in C minor VI7 is Ab7, and V7/ii, the dominant of ii, is A7.");
    expect(analyzeHarmony({ task: "suggest-progression", key: "C minor", romanNumerals: ["VI7", "V7/ii"] })).toContain("→  Ab7 A7");
  });

  it("a blues is in the key of its first chord, in any key and however long", () => {
    for (const tonic of ["C", "F#", "Bb", "E", "Ab"]) {
      const [i, iv, v] = ["1P", "4P", "5P"].map((by) => `${Note.transpose(tonic, by)}7`) as [string, string, string];
      for (const chords of [[i, iv, v], [i, i, iv, i, v, iv, i], [i, iv, i, i, iv, iv, i, i, v, iv, i, v]]) expect(analyzeHarmony({ task: "detect-key", chords }), chords.join(" ")).toMatch(new RegExp(`^Best key: ${tonic} major[^]*as in a blues`));
    }
    // A chain of dominants that comes to rest is none.
    expect(analyzeHarmony({ task: "detect-key", chords: ["E7", "A7", "D7", "G7", "C"] })).toMatch(/^Best key: C major/);
    expect(analyzeHarmony({ task: "detect-key", chords: ["Dm7", "G7", "Cmaj7"] })).not.toContain("blues");
  });

  it("tells of the sixth that is added and the one of a figured bass", () => {
    expect(analyzeHarmony({ task: "suggest-progression", key: "A minor", romanNumerals: ["i", "iv6", "V7"] })).toContain("6 is an added sixth here, Dm6. The first inversion of a figured bass is the chord over its third: write Dm/F.");
    expect(analyzeHarmony({ task: "suggest-progression", key: "A minor", romanNumerals: ["i", "iv", "V7"] })).not.toContain("sixth");
  });

  it("every numeral without an accidental stands on a note of its key", () => {
    let minor = 0;
    for (const tonic of ["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"]) for (const mode of ["major", "minor", "dorian", "phrygian", "lydian", "mixolydian", "locrian"]) {
      const { scale } = keyMaterial(parseKeyName(`${tonic} ${mode}`)!)!, chromas = scale.map((n) => Note.chroma(n));
      for (const suffix of ["", "7", "maj7", "sus4"]) for (const lower of [false, true]) {
        const numerals = ["I", "II", "III", "IV", "V", "VI", "VII"].map((r) => (lower ? r.toLowerCase() : r) + suffix);
        const [, chords] = /→  (.*)\n/.exec(analyzeHarmony({ task: "suggest-progression", key: `${tonic} ${mode}`, romanNumerals: numerals }))!;
        const roots = chords!.split(" ").map((c) => Note.chroma(/^[A-G][#b]*/.exec(c)![0]));
        // Lydian has no plain fourth: whoever writes IV there borrows it, and the key's own is #iv° (see above).
        const wanted = chromas.map((c, i) => (mode === "lydian" && i === 3 ? (c! + 11) % 12 : c));
        expect(roots, `${tonic} ${mode} ${numerals.join(" ")}: ${chords}`).toEqual(wanted);
        if (mode !== "major") minor++;
      }
    }
    expect(minor).toBeGreaterThan(500);
  });

  it("says how it counted where that decides the chord", () => {
    const ask = (key: string) => analyzeHarmony({ task: "suggest-progression", key, romanNumerals: ["I", "VI"] });
    expect(ask("D minor")).toContain("VI is Bb, counted along the D minor scale.");
    expect(ask("D")).not.toContain("counted along");
  });

  it("renders supplied roman numerals with minor quality intact", () => {
    const text = analyzeHarmony({
      task: "suggest-progression",
      key: "C",
      romanNumerals: ["ii7", "V7", "Imaj7"],
    });
    expect(text).toContain("Dm7 G7 Cmaj7");
    expect(text).toContain('ABC: "Dm7" "G7" "Cmaj7"');
  });

  it("works in minor", () => {
    const text = analyzeHarmony({ task: "suggest-progression", key: "A minor" });
    expect(text).toContain("Key: A minor");
    expect(text).toContain("Bm7b5");
  });

  it("rejects an unreadable key kindly", () => {
    expect(analyzeHarmony({ task: "suggest-progression", key: "H" })).toContain(
      "Could not read the key",
    );
    expect(analyzeHarmony({ task: "suggest-progression" })).toContain("needs a key");
  });
});

describe("what is printed can be asked for", () => {
  const KEYS = ["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"].flatMap((tonic) => ["major", "minor", "dorian", "phrygian", "lydian", "mixolydian", "locrian"].map((mode) => `${tonic} ${mode}`));
  it("a progression is called by the numerals that make it, in every key", () => {
    let progressions = 0;
    for (const key of KEYS) for (const [, label, chords] of analyzeHarmony({ task: "suggest-progression", key }).matchAll(/^(\S+) \([^)]*\): (.*)$/gm)) {
      progressions++;
      expect(analyzeHarmony({ task: "suggest-progression", key, romanNumerals: label!.split("-") }), `${label} in ${key}`).toContain(`→  ${chords}\n`);
    }
    expect(progressions).toBe(4 * KEYS.length);
  });
  it("in minor as in major", () => {
    expect(analyzeHarmony({ task: "suggest-progression", key: "A minor" })).toContain("i-VI-III-VII (pop): Am F C G");
    expect(analyzeHarmony({ task: "suggest-progression", key: "A minor" })).toContain("iiø7-V7-i7 (jazz cadence): Bm7b5 E7 Am7");
    expect(analyzeHarmony({ task: "suggest-progression", key: "C" })).toContain("ii7-V7-Imaj7 (jazz cadence): Dm7 G7 Cmaj7");
    expect(analyzeHarmony({ task: "suggest-progression", key: "D dorian" })).toContain("i-bVI-III-VII (pop): Dm Bb F C");
  });
});

describe("a scale over a chord whose key is known", () => {
  const over = (chords: string[], key?: string) => Object.fromEntries([...analyzeHarmony({ task: "scale-for-chord", chords, ...(key ? { key } : {}) }).matchAll(/^(\S+) \([^)]*\) → (.*?): (.*?)(?: \(.*)?$/gm)].map(([, chord, scale, notes]) => [chord, `${scale}: ${notes}`]));
  it("over the V7 of a minor key is the fifth mode of its harmonic minor", () => {
    expect(over(["Am7", "E7"])).toEqual({ Am7: "A minor: A B C D E F G", E7: "E phrygian dominant: E F G# A B C D" });
    expect(over(["E7"], "A minor").E7).toBe("E phrygian dominant: E F G# A B C D");
    expect(over(["G7b9"], "C minor").G7b9).toBe("G phrygian dominant: G Ab B C D Eb F");
    expect(analyzeHarmony({ task: "scale-for-chord", chords: ["Bm7b5", "E7", "Am7"] })).toContain('.scale("<B4:locrian E4:phrygian:dominant A4:minor>")');
  });
  it("and only there", () => {
    expect(over(["E7"]).E7).toBe("E mixolydian: E F# G# A B C# D");
    expect(over(["E7"], "A major").E7).toMatch(/^E mixolydian/);
    expect(over(["D7"], "A minor").D7).toMatch(/^D mixolydian/);
    // Dorian has a B, and the harmonic minor on D a B flat.
    expect(over(["A7"], "D dorian").A7).toMatch(/^A mixolydian/);
    expect(over(["E7#9"], "A minor")["E7#9"]).toMatch(/^E altered/);
  });
  it("has the notes of the key, wherever the chord belongs to it", () => {
    let inside = 0;
    for (const tonic of ["C", "F#", "Bb", "A"]) for (const mode of ["major", "minor", "dorian", "mixolydian"]) {
      const key = `${tonic} ${mode}`, rows = analyzeHarmony({ task: "key-chords", key }), scale = /Scale: (.*)/.exec(rows)![1]!.split(" ").sort().join(" ");
      const sevenths = /ABC chord symbols: (.*)/.exec(rows)![1]!.replaceAll('"', "").split(" ");
      for (const said of Object.values(over(sevenths, key))) { inside++; expect(said.split(": ")[1]!.split(" ").sort().join(" "), `${said} in ${key}`).toBe(scale); }
    }
    expect(inside).toBe(4 * 4 * 7);
  });
  it("says when it cannot read the key", () => expect(analyzeHarmonyResult({ task: "scale-for-chord", chords: ["E7"], key: "a moll" })).toMatchObject({ ok: false, text: expect.stringContaining('Could not read the key "a moll"') }));
});

describe("analyzeHarmony — scale-for-chord", () => {
  it("maps each chord quality to its chord scale", () => {
    const text = analyzeHarmony({
      task: "scale-for-chord",
      chords: ["Dm7", "G7", "Cmaj7", "Bm7b5"],
    });
    expect(text).toContain("D dorian");
    expect(text).toContain("G mixolydian");
    expect(text).toContain("C major");
    expect(text).toContain("B locrian");
    expect(text).toContain('scale("D:dorian")');
  });

  it("skips unreadable chords but still answers", () => {
    const text = analyzeHarmony({
      task: "scale-for-chord",
      chords: ["G7", "nonsense"],
    });
    expect(text).toContain("G mixolydian");
    expect(text).toContain('Ignored unreadable chords: "nonsense".');
  });

  it("needs chords", () => {
    expect(analyzeHarmony({ task: "scale-for-chord" })).toContain("needs chords");
  });

  // Regression: the Strudel line used to be built with `scaleName.replace(/ .*/, "")`,
  // which truncated "whole tone" → "whole" (no such scale) and the printed notes
  // came from names tonal never knew ("diminished (whole-half)").
  it("prints real notes and a colon-spelled Strudel scale for the exotic qualities", () => {
    const text = analyzeHarmony({
      task: "scale-for-chord",
      chords: ["Caug", "Cdim7", "Calt7"],
    });
    expect(text).toContain("C whole tone: C D E F# G# A#");
    expect(text).toContain('scale("C:whole:tone")');
    expect(text).toContain("C whole-half diminished: C D Eb F Gb Ab A B");
    expect(text).toContain('scale("C:whole-half:diminished")');
    expect(text).toContain("C altered:");
    expect(text).toContain('scale("C:altered")');
    expect(text).not.toContain("whole)");
    expect(text).not.toContain('scale("C:whole")');
  });
});

describe("scale names are real in BOTH tonals", () => {
  // Strudel's `.scale("C:whole:tone")` does `name.replaceAll(":", " ")` and hands
  // the result to the tonal Strudel is made with — an OLDER one than ours. A name
  // we emit has to resolve in our tonal AND appear in that one's list.
  const strudelNames: Set<string> = new Set(
    (
      JSON.parse(
        readFileSync(new URL("./fixtures/strudel-scale-names.json", import.meta.url), "utf-8"),
      ) as { names: string[] }
    ).names,
  );

  it.each(CHORD_SCALE_NAMES)("%s resolves in tonal and exists in the Strudel bundle", (name) => {
    expect(Scale.get(`C ${name}`).empty).toBe(false);
    expect(strudelNames.has(name)).toBe(true);
    // Round-trip through the colon spelling Strudel actually receives.
    expect(Scale.get(`C ${strudelScaleName(name).replaceAll(":", " ")}`).empty).toBe(false);
  });

  it("every scale name analyze-harmony can print survives both", () => {
    // Sweep the whole surface: one chord per CHORD_SCALE_BY_TYPE branch plus the
    // chord-scale column of key-chords, then scrape the emitted names back out.
    const texts = [
      analyzeHarmony({
        task: "scale-for-chord",
        chords: [
          "Cm7b5",
          "Cdim7",
          "Cdim",
          "Caug",
          "C7b9",
          "Calt7",
          "C7",
          "Cmaj7",
          "C6",
          "Cm7",
          "Cm6",
          "Csus4",
          "Cm",
          "C",
        ],
      }),
      analyzeHarmony({ task: "key-chords", key: "C" }),
      analyzeHarmony({ task: "key-chords", key: "A minor" }),
      analyzeHarmony({ task: "detect-key", chords: ["Dm7", "G7", "Cmaj7"] }),
    ].join("\n");

    const emitted = [...texts.matchAll(/scale\("[A-G][b#]?:([^"]+)"\)/g)].map((m) => m[1]!);
    expect(emitted.length).toBeGreaterThan(5);
    for (const colonName of new Set(emitted)) {
      const spaced = colonName.replaceAll(":", " ");
      expect(Scale.get(`C ${spaced}`).empty, `tonal: ${spaced}`).toBe(false);
      expect(strudelNames.has(spaced), `strudel bundle: ${spaced}`).toBe(true);
    }
  });
});

describe("analyzeHarmony — key-chords", () => {
  it("lists every degree of F# major", () => {
    const text = analyzeHarmony({ task: "key-chords", key: "F# major" });
    expect(text).toContain("Key: F# major");
    expect(text).toContain("F#maj7");
    expect(text).toContain("C#7");
    expect(text).toContain("ABC key field: K:F#");
    for (const roman of ["I", "ii", "iii", "IV", "V", "vi", "vii°"]) {
      expect(text).toContain(roman);
    }
  });

  it("uses the minor roman numerals for a minor key", () => {
    const text = analyzeHarmony({ task: "key-chords", key: "A minor" });
    expect(text).toContain("ABC key field: K:Am");
    expect(text).toContain("III");
    expect(text).toContain("Am7");
  });
});

describe("analyzeHarmony — robustness", () => {
  it("never throws on an unknown task", () => {
    // deliberately off-schema, as a defensive client might send
    const text = analyzeHarmony({ task: "nope" as never });
    expect(text).toContain("Unknown task");
  });

  it("never throws on undefined input", () => {
    const text = analyzeHarmony(undefined as never);
    expect(text).toContain("Unknown task");
  });

  it("covers all five declared tasks", () => {
    expect(HARMONY_TASKS).toHaveLength(5);
    for (const task of HARMONY_TASKS) {
      const text = analyzeHarmony({ task });
      expect(text.length).toBeGreaterThan(0);
      expect(text).not.toContain("Unknown task");
    }
  });
});

describe("analyze-harmony handler", () => {
  it("wraps the analysis in a non-error text result", async () => {
    const result = await handleAnalyzeHarmony({
      task: "detect-chord",
      notes: ["c4", "e4", "g4"],
    });
    expect(result.isError).toBeUndefined();
    expect(result.content[0]?.type).toBe("text");
    expect(textOf(result)).toContain("C ");
  });

  it("returns an MCP tool error with help for missing arguments", async () => {
    const result = await handleAnalyzeHarmony({ task: "detect-chord" });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("at least 2 notes");
  });
});

// =============================================================================
// Regressions the mechanical audit found (report section 5)
// =============================================================================

describe("H1 — the key suffix is read, not skimmed", () => {
  // The old parser tested `rest.startsWith("m")` and called everything else
  // major, so "garbage" was G major, "D dorian" was D major, "A aeolian" was A
  // major, and "Cmonsoon" was C minor.
  it("names the mode that was actually asked for", () => {
    expect(parseKeyName("D dorian")).toMatchObject({ tonic: "D", mode: "dorian" });
    expect(parseKeyName("G mixolydian")).toMatchObject({ tonic: "G", mode: "mixolydian" });
    expect(parseKeyName("E phrygian")).toMatchObject({ tonic: "E", mode: "phrygian" });
    expect(parseKeyName("F lydian")).toMatchObject({ tonic: "F", mode: "lydian" });
    expect(parseKeyName("B locrian")).toMatchObject({ tonic: "B", mode: "locrian" });
    // ionian and aeolian are major and minor under their other names
    expect(parseKeyName("C ionian")).toMatchObject({ tonic: "C", mode: "major" });
    expect(parseKeyName("A aeolian")).toMatchObject({ tonic: "A", mode: "minor" });
  });

  it("refuses a suffix it does not know", () => {
    for (const bad of ["garbage", "Cmonsoon", "D dorina", "C blues", "Ffoo", "Bbmajorish"]) {
      expect(parseKeyName(bad), bad).toBeNull();
    }
  });

  it("keeps the shorthands, case and all", () => {
    expect(parseKeyName("Cm")).toMatchObject({ mode: "minor" });
    expect(parseKeyName("Cmin")).toMatchObject({ mode: "minor" });
    expect(parseKeyName("CM")).toMatchObject({ mode: "major" });
    expect(parseKeyName("Cmaj")).toMatchObject({ mode: "major" });
    expect(parseKeyName("C")).toMatchObject({ mode: "major" });
  });

  it("tells the caller what a key may look like", () => {
    const text = analyzeHarmony({ task: "key-chords", key: "Cmonsoon" });
    expect(text).toContain('Could not read the key "Cmonsoon"');
    expect(text).toContain("dorian");
    expect(text).toContain("mixolydian");
  });

  it("builds the modal material, not the parallel major's", () => {
    const text = analyzeHarmony({ task: "key-chords", key: "D dorian" });
    expect(text).toContain("Key: D dorian");
    expect(text).toContain("Scale: D E F G A B C");
    // dorian's degree 1 is minor and its IV is dominant — that is the whole point
    expect(text).toContain("Dm7");
    expect(text).toContain("G7");
    expect(text).toContain("ABC key field: K:Ddor");
    expect(text).toContain('scale("D:dorian")');
  });

  it("reads the roman numerals off the triads, for every mode", () => {
    const romans = (key: string) => keyMaterial(parseKeyName(key)!)!.romans;
    expect(romans("C")).toEqual(["I", "ii", "iii", "IV", "V", "vi", "vii°"]);
    expect(romans("A minor")).toEqual(["i", "ii°", "III", "iv", "v", "VI", "VII"]);
    expect(romans("D dorian")).toEqual(["i", "ii", "III", "IV", "v", "vi°", "VII"]);
    expect(romans("G mixolydian")).toEqual(["I", "ii", "iii°", "IV", "v", "vi", "VII"]);
  });

  it("has material and an ABC spelling for every declared mode", () => {
    for (const mode of KEY_MODES) {
      const parsed = parseKeyName(`C ${mode}`);
      expect(parsed, mode).not.toBeNull();
      const material = keyMaterial(parsed!)!;
      expect(material.scale, mode).toHaveLength(7);
      expect(material.sevenths, mode).toHaveLength(7);
      expect(material.romans, mode).toHaveLength(7);
      expect(Scale.get(`C ${material.strudelScale}`).empty, mode).toBe(false);
      expect(analyzeHarmony({ task: "key-chords", key: `C ${mode}` }), mode).toContain(
        `Key: C ${mode}`,
      );
    }
  });
});

describe("H2 — the chord scale follows the chord's intervals", () => {
  const scaleFor = (chord: string) => {
    const line = analyzeHarmony({ task: "scale-for-chord", chords: [chord] }).split("\n")[0]!;
    return line.slice(line.indexOf("→ ") + 2).split(":")[0]!.trim();
  };

  it("hears the flat nine in a G7b9", () => {
    // tonal calls this type "dominant flat ninth", which no prose branch matched,
    // so it fell through to /dominant/ and was answered with G mixolydian — a
    // scale containing the very A the chord flattens.
    expect(scaleFor("G7b9")).toBe("G altered");
    expect(scaleFor("C7#9")).toBe("C altered");
    expect(scaleFor("C7b13")).toBe("C altered");
    expect(scaleFor("C7alt")).toBe("C altered");
    expect(scaleFor("Calt7")).toBe("C altered");
  });

  it("leaves an unaltered dominant on mixolydian", () => {
    expect(scaleFor("G7")).toBe("G mixolydian");
    expect(scaleFor("C13")).toBe("C mixolydian");
    expect(scaleFor("C7sus4")).toBe("C mixolydian");
  });

  it("separates the two sharp-eleven dominants", () => {
    expect(scaleFor("C7#11")).toBe("C lydian dominant");
    expect(scaleFor("C7b9#11")).toBe("C altered");
  });

  it("keeps the diminished family apart", () => {
    expect(scaleFor("Cdim7")).toBe("C whole-half diminished");
    expect(scaleFor("Cm7b5")).toBe("C locrian");
    expect(scaleFor("Cdim")).toBe("C locrian");
  });

  it("hears a minor triad with a major seventh as melodic minor", () => {
    expect(scaleFor("CmMaj7")).toBe("C melodic minor");
    expect(scaleFor("Cm7")).toBe("C dorian");
    expect(scaleFor("Cm6")).toBe("C dorian");
  });

  it("reads a slash chord from its root, not its bass", () => {
    // `Chord.get("C/G").intervals` is measured from the BASS (5P 8P 10M), so a
    // naive interval test finds no third at all.
    expect(scaleFor("C/G")).toBe("C major");
    expect(scaleFor("Cmaj7/E")).toBe("C major");
    expect(scaleFor("G7/B")).toBe("G mixolydian");
  });

  it("still answers for the plain triads", () => {
    expect(scaleFor("C")).toBe("C major");
    expect(scaleFor("Cm")).toBe("C dorian");
    expect(scaleFor("Caug")).toBe("C whole tone");
    expect(scaleFor("Cmaj7")).toBe("C major");
  });

  // Codex review #16. Both symbols name an alteration OUT LOUD and both used to
  // be answered with a scale that does not contain it:
  //   Cmaj7#11 → C major   (no F#, the one note the symbol adds)
  //   Cmaj7#5  → C whole tone (no B, the major 7th the symbol names — tonal
  //                            spells maj7#5 "augmented seventh", 1P 3M 5A 7M,
  //                            and the generic augmented branch caught it first)
  it("gives an altered major seventh a scale that contains the alteration", () => {
    expect(scaleFor("Cmaj7#11")).toBe("C lydian");
    expect(scaleFor("Cmaj9#11")).toBe("C lydian");
    expect(scaleFor("Cmaj7#5")).toBe("C lydian augmented");
  });

  it("prints the altered chord tone in the notes it lists", () => {
    const sharp11 = analyzeHarmony({ task: "scale-for-chord", chords: ["Cmaj7#11"] });
    expect(sharp11).toContain("C lydian: C D E F# G A B");
    expect(sharp11).toContain('scale("C:lydian")');

    const sharp5 = analyzeHarmony({ task: "scale-for-chord", chords: ["Cmaj7#5"] });
    expect(sharp5).toContain("C lydian augmented: C D E F# G# A B");
    expect(sharp5).toContain('scale("C:lydian:augmented")');
  });
});

describe("H3 — the Strudel snippets are ones Strudel can play", () => {
  it("prints a chord as one bracketed step, not an arpeggio", () => {
    // `note("c4 e4 g4")` is a SEQUENCE — three events, one per third of a cycle.
    const text = analyzeHarmony({ task: "detect-chord", notes: ["c4", "e4", "g4"] });
    expect(text).toContain('note("[c4,e4,g4]")');
    expect(text).not.toMatch(/note\("[a-g][#b]?\d [a-g]/);
  });

  it("brackets the fallback spelling when no chord matches either", () => {
    const text = analyzeHarmony({ task: "detect-chord", notes: ["c4", "c#4"] });
    expect(text).toContain('note("[c4,c#4]")');
  });

  describe("irealChordSymbol", () => {
    // Verified against the published @strudel/tonal@1.2.6 source: renderVoicing
    // does `dictionary[suffix]` — an exact lookup in ireal.mjs's `simple` table
    // plus the aliases voicings.mjs derives at import time. A miss is caught and
    // becomes `silence`, so a wrong spelling is a SILENT layer, not an error.
    it("respells the symbols the dictionary would otherwise miss", () => {
      expect(irealChordSymbol("Cmaj7")).toBe("C^7");
      expect(irealChordSymbol("Cmaj9")).toBe("C^9");
      expect(irealChordSymbol("Cmaj13")).toBe("C^13");
      expect(irealChordSymbol("Cdim")).toBe("Co");
      expect(irealChordSymbol("Cdim7")).toBe("Co7");
      expect(irealChordSymbol("Csus4")).toBe("Csus");
      expect(irealChordSymbol("Csus2")).toBe("C2");
      expect(irealChordSymbol("C6/9")).toBe("C69");
      expect(irealChordSymbol("CmMaj7")).toBe("Cm^7");
      expect(irealChordSymbol("Calt7")).toBe("C7alt");
    });

    it("leaves the spellings the dictionary already accepts alone", () => {
      for (const symbol of ["C", "Cm", "Cm7", "C7", "C9", "C6", "Cm6", "C69", "Cadd9",
        "Cm7b5", "C7b9", "C7#9", "C7#11", "C7b13", "C11", "Cm11", "C13", "C5"]) {
        expect(irealChordSymbol(symbol), symbol).toBe(symbol);
      }
    });

    it("keeps the root's spelling and the slash bass", () => {
      expect(irealChordSymbol("Bbmaj7")).toBe("Bb^7");
      expect(irealChordSymbol("F#m7")).toBe("F#m7");
      expect(irealChordSymbol("Cmaj7/E")).toBe("C^7");
    });

    it("says no rather than guessing", () => {
      for (const bad of ["N.C.", "rit.", "", "hello"]) {
        expect(irealChordSymbol(bad), bad).toBeNull();
      }
    });

    it("only ever returns a suffix the dictionary holds", () => {
      const roots = ["C", "F#", "Bb"];
      const suffixes = ["", "m", "maj7", "m7", "7", "6", "m6", "maj9", "m9", "9", "sus4",
        "sus2", "add9", "dim", "dim7", "aug", "m7b5", "7b9", "7#9", "7#11", "7b13", "11",
        "13", "mMaj7", "6/9", "alt7"];
      for (const root of roots) {
        for (const suffix of suffixes) {
          const out = irealChordSymbol(`${root}${suffix}`);
          expect(out, `${root}${suffix}`).not.toBeNull();
          const tail = out!.replace(/^[A-G][b#]*/, "").split("/")[0]!;
          expect(IREAL_VOICING_SUFFIXES.has(tail), `${root}${suffix} → ${out}`).toBe(true);
        }
      }
    });
  });

  it("respells every chord it prints inside chord(…)", () => {
    const texts = [
      analyzeHarmony({ task: "detect-chord", notes: ["c4", "e4", "g4", "b4"] }),
      analyzeHarmony({ task: "suggest-progression", key: "C" }),
      analyzeHarmony({ task: "suggest-progression", key: "A minor" }),
      analyzeHarmony({ task: "suggest-progression", key: "D dorian" }),
      analyzeHarmony({ task: "suggest-progression", key: "C", romanNumerals: ["iim7", "V7", "Imaj7"] }),
      analyzeHarmony({ task: "key-chords", key: "C" }),
      analyzeHarmony({ task: "key-chords", key: "F# major" }),
      analyzeHarmony({ task: "key-chords", key: "A minor" }),
      analyzeHarmony({ task: "key-chords", key: "G mixolydian" }),
    ].join("\n");

    const emitted = [...texts.matchAll(/chord\("<?([^"]*?)>?"\)/g)].flatMap((m) =>
      m[1]!.split(/[\s[\]]+/).filter(Boolean),
    );
    expect(emitted.length).toBeGreaterThan(15);
    for (const token of emitted) {
      if (token === "~") continue;
      const suffix = token.replace(/^[A-G][b#]*/, "").split("/")[0]!.replace(/@\d+$/, "");
      expect(IREAL_VOICING_SUFFIXES.has(suffix), `${token} → "${suffix}"`).toBe(true);
    }
    // ABC still gets the lead-sheet spelling — the two notations differ on purpose.
    expect(texts).toContain('ABC chord symbol: "Cmaj7"');
  });

  it("derives the dictionary the way voicings.mjs does", () => {
    // Spot-checks against the published table, so a wrong derivation is caught.
    for (const present of ["", "^7", "M7", "m7", "-7", "m7b5", "h7", "o7", "o", "aug",
      "+", "sus", "7sus", "69", "add9", "7alt", "m^7", "-^7", "2", "5"]) {
      expect(IREAL_VOICING_SUFFIXES.has(present), present).toBe(true);
    }
    for (const absent of ["maj7", "maj9", "dim", "dim7", "sus4", "sus2", "mMaj7", "6/9",
      "min7", "M9#5", "alt7"]) {
      expect(IREAL_VOICING_SUFFIXES.has(absent), absent).toBe(false);
    }
  });
});

describe("chord symbols arrive as ASCII", () => {
  it("undoes the typographic accidentals abcjs prints", () => {
    expect(asciiChordSymbol("B♭maj7")).toBe("Bbmaj7");
    expect(asciiChordSymbol("F♯m7")).toBe("F#m7");
    expect(asciiChordSymbol("C△")).toBe("Cmaj7");
    expect(asciiChordSymbol("C°7")).toBe("Cdim7");
    // ø already means the seventh — don't let it survive twice
    expect(asciiChordSymbol("Cø7")).toBe("Cm7b5");
    expect(asciiChordSymbol("Cø")).toBe("Cm7b5");
  });

  it("separates chord symbols from annotations", () => {
    for (const yes of ["C", "Am7", "B♭maj7", "F#m7b5", "G7/B", "Csus4"]) {
      expect(isChordSymbol(yes), yes).toBe(true);
    }
    for (const no of ["rit.", "N.C.", "", "poco a poco", "cresc."]) {
      expect(isChordSymbol(no), no).toBe(false);
    }
  });
});


describe("harmony execution status", () => {
  it.each(HARMONY_TASKS)("rejects missing input for %s", (task) => {
    expect(analyzeHarmonyResult({ task }).ok).toBe(false);
  });

  it.each<AnalyzeHarmonyArgs>([
    { task: "detect-chord", notes: ["C", "not a note"] },
    { task: "detect-key", notes: ["not a note"], chords: ["not a chord"] },
    { task: "scale-for-chord", chords: ["not a chord"] },
    { task: "key-chords", key: "Cmonsoon" },
    { task: "suggest-progression", key: "Cmonsoon" },
  ])("rejects unusable input: %j", (args) => {
    expect(analyzeHarmonyResult(args).ok).toBe(false);
  });

  it("keeps a valid cluster with no standard chord as a successful analysis", async () => {
    const args = { task: "detect-chord" as const, notes: ["c4", "c#4"] };
    expect(analyzeHarmonyResult(args)).toMatchObject({ ok: true });
    const result = await handleAnalyzeHarmony(args);
    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toContain("No standard chord matches");
  });

  it("keeps usable partial analyses and identifies ignored inputs", () => {
    for (const args of [
      { task: "detect-chord", notes: ["c4", "e4", "g4", "bad note"] },
      { task: "detect-key", chords: ["C", "G7", "bad chord"] },
      { task: "scale-for-chord", chords: ["C", "bad chord"] },
    ] satisfies AnalyzeHarmonyArgs[]) {
      const result = analyzeHarmonyResult(args);
      expect(result.ok).toBe(true);
      expect(result.text).toContain("Ignored unreadable");
    }
  });

  it.each(["potato", "Vgarbage", "V/potato"])("rejects an unresolved numeral %s without emitting broken code", (numeral) => {
    const result = analyzeHarmonyResult({
      task: "suggest-progression", key: "C", romanNumerals: ["I", numeral, "ii7"],
    });
    expect(result.ok).toBe(false);
    expect(result.text).toContain(numeral);
    expect(result.text).not.toContain("ABC:");
    expect(result.text).not.toContain("Strudel:");
  });

  it("resolves a secondary dominant and a parenthesised extension (tonal 6.20)", () => {
    const result = analyzeHarmonyResult({ task: "suggest-progression", key: "C", romanNumerals: ["I", "V/V", "V7", "I"] });
    expect(result.ok).toBe(true);
    expect(result.text).toContain('ABC: "C" "D" "G7" "C"');
    expect(irealChordSymbol("Cm(add9)")).toBe("Cmadd9");
  });

  it("keeps valid harmony outside the voicing dictionary successful and discloses the silent step", () => {
    const result = analyzeHarmonyResult({
      task: "suggest-progression", key: "C", romanNumerals: ["IM7sus4", "V7"],
    });
    expect(result.ok).toBe(true);
    expect(result.text).toContain('ABC: "CM7sus4" "G7"');
    expect(result.text).toContain("No default Strudel voicing for CM7sus4");
    expect(result.text).toContain('chord("<~ G7>")');
  });

  it("retains supported diminished, half-diminished and lowercase numeral qualities", () => {
    const result = analyzeHarmonyResult({
      task: "suggest-progression", key: "C", romanNumerals: ["iiø7", "V7", "i", "vii°"],
    });
    expect(result.ok).toBe(true);
    expect(result.text).toContain('ABC: "Dm7b5" "G7" "Cm" "Bdim"');
    expect(result.text).toContain('chord("<Dm7b5 G7 Cm Bo>")');
  });
});
