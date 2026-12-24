import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_HARMONY_ITEMS,
  MAX_SOURCE_CHARS,
  SEARCH_DOCS_MAX_QUERY,
  analyzeHarmonyInputSchema,
  convertAbcInputSchema,
  playLiveInputSchema,
  playSheetInputSchema,
  searchDocsInputSchema,
} from "../src/shared/tool-defs";

afterEach(() => vi.restoreAllMocks());

// =============================================================================
// Schema bounds
// =============================================================================
//
// Unbounded strings and arrays are the cheapest way to make a server do
// unbounded work: an oversized `abcNotation` is parsed, hashed, URL-encoded for
// the share link, and (on the worker) written to KV. Nothing below rejects a
// real piece of music — the caps are orders of magnitude above one.
describe("input bounds", () => {
  const OK_ABC = "X:1\nK:C\nCDEF|";

  it("accepts an ordinary score, pattern, query and chord list", () => {
    expect(playSheetInputSchema.safeParse({ abcNotation: OK_ABC }).success).toBe(
      true,
    );
    expect(playLiveInputSchema.safeParse({ code: 's("bd sd")' }).success).toBe(
      true,
    );
    expect(
      searchDocsInputSchema.safeParse({ query: "fm synthesis" }).success,
    ).toBe(true);
    expect(
      analyzeHarmonyInputSchema.safeParse({
        task: "detect-chord",
        notes: ["C", "E", "G"],
      }).success,
    ).toBe(true);
  });

  it("rejects an abcNotation past the size cap", () => {
    const huge = "C".repeat(MAX_SOURCE_CHARS + 1);
    expect(playSheetInputSchema.safeParse({ abcNotation: huge }).success).toBe(
      false,
    );
    expect(convertAbcInputSchema.safeParse({ abcNotation: huge }).success).toBe(
      false,
    );
    // ...and accepts one exactly at the cap.
    expect(
      playSheetInputSchema.safeParse({ abcNotation: "C".repeat(MAX_SOURCE_CHARS) })
        .success,
    ).toBe(true);
  });

  it("rejects a pattern past the size cap", () => {
    expect(
      playLiveInputSchema.safeParse({ code: "x".repeat(MAX_SOURCE_CHARS + 1) })
        .success,
    ).toBe(false);
  });

  it("rejects a query past SEARCH_DOCS_MAX_QUERY", () => {
    expect(
      searchDocsInputSchema.safeParse({
        query: "q".repeat(SEARCH_DOCS_MAX_QUERY + 1),
      }).success,
    ).toBe(false);
    expect(
      searchDocsInputSchema.safeParse({ query: "q".repeat(SEARCH_DOCS_MAX_QUERY) })
        .success,
    ).toBe(true);
  });

  it.each(["notes", "chords", "romanNumerals"] as const)(
    "rejects a %s list past MAX_HARMONY_ITEMS",
    (field) => {
      const tooMany = Array.from({ length: MAX_HARMONY_ITEMS + 1 }, () => "C");
      expect(
        analyzeHarmonyInputSchema.safeParse({ task: "detect-key", [field]: tooMany })
          .success,
      ).toBe(false);
      expect(
        analyzeHarmonyInputSchema.safeParse({
          task: "detect-key",
          [field]: tooMany.slice(0, MAX_HARMONY_ITEMS),
        }).success,
      ).toBe(true);
    },
  );
});
