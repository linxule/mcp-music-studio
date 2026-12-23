import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createServer, handlePlaySheetMusic } from "../server";
import { readInThread } from "../src/read-in-thread";
import { SERVER_INSTRUCTIONS } from "../src/shared/tool-defs";

/** Every tool the server must advertise, on both transports. */
const EXPECTED_TOOLS = [
  "analyze-harmony",
  "convert-abc-to-strudel",
  "create-share-link",
  "get-music-guide",
  "get-session",
  "get-strudel-guide",
  "play-live-pattern",
  "play-sheet-music",
  "search-music-docs",
  "update-session",
];

describe("tool registration", () => {
  let client: Client;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    const server = createServer();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test-client", version: "1.0.0" });
    await Promise.all([
      client.connect(clientTransport),
      server.server.connect(serverTransport),
    ]);
    cleanup = async () => {
      await client.close();
      await server.close();
    };
  });

  afterEach(async () => {
    await cleanup();
  });

  it("lists all ten tools", async () => {
    const res = await client.listTools();
    expect(res.tools.map((t) => t.name).sort()).toEqual(EXPECTED_TOOLS);
  });

  it("keeps every tool description under the 2KB client truncation cap", async () => {
    const res = await client.listTools();
    for (const tool of res.tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(tool.description!.length, tool.name).toBeLessThan(2048);
    }
  });

  it("marks the two analysis tools read-only and idempotent", async () => {
    const res = await client.listTools();
    for (const name of ["analyze-harmony", "convert-abc-to-strudel"]) {
      const tool = res.tools.find((t) => t.name === name)!;
      expect(tool.annotations?.readOnlyHint, name).toBe(true);
      expect(tool.annotations?.idempotentHint, name).toBe(true);
      // no widget — these are pure text tools
      expect(tool._meta?.ui, name).toBeUndefined();
    }
  });

  it("points the model at the two new tools in the server instructions", () => {
    expect(SERVER_INSTRUCTIONS).toContain("analyze-harmony");
    expect(SERVER_INSTRUCTIONS).toContain("convert-abc-to-strudel");
    // instructions are re-sent every turn and truncated at 2KB by Claude Code
    expect(SERVER_INSTRUCTIONS.length).toBeLessThan(2000);
  });

  it("offers analyze-harmony rather than ordering a detour through it", () => {
    // Instructions ride on every turn; a standing "call X before Y" costs a
    // round trip on every chord symbol the model writes.
    expect(SERVER_INSTRUCTIONS).toContain("If unsure about chord spelling");
    expect(SERVER_INSTRUCTIONS).not.toMatch(/call analyze-harmony before/i);
  });
});

describe("play-sheet-music handler", () => {
  // What it says about the score is in tests/play-sheet-result.test.ts.
  it("refuses notation it cannot read", async () => {
    const result = await handlePlaySheetMusic({ abcNotation: "X:1\nL:1/4\nK:C\nCDEF|G^" });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("ABC notation has errors:");
  });

  it("gives up on notation that would never be read, and answers the next request", async () => {
    await expect(readInThread("X:1\nK:C\n" + "C".repeat(60_000), 1)).rejects.toThrow(/could not be read within/);
    expect((await readInThread("X:1\nL:1/4\nK:C\nCDEF|\n")).voices[0]!.notes).toHaveLength(4);
  });

  it("answers many at once, each with its own score", async () => {
    const scores = await Promise.all([1, 2, 3, 4, 5].map((n) => readInThread(`X:1\nL:1/4\nK:C\n${"C".repeat(n)}|\n`)));
    expect(scores.map((s) => s.voices[0]!.notes.length)).toEqual([1, 2, 3, 4, 5]);
  });

  it("clean parse returns honest text and does not claim playback", async () => {
    const result = await handlePlaySheetMusic(
      { abcNotation: "X:1\nK:C\nCDEF|" }
    );

    expect(result.isError).toBeUndefined();
    const text = result.content[0]?.text ?? "";
    // Honest: tells the agent nothing played if there's no widget...
    expect(text).toContain("nothing has played yet");
    // ...and never asserts it played.
    expect(text).not.toMatch(/playing!|successfully played|now playing/i);
  });

  // An unmatched instrument name used to fall back to a grand piano in silence:
  // the agent asked for a banjo, got a piano, and was told the piece played.
  describe("instrument resolution is spoken out loud", () => {
    const play = (instrument?: string) =>
      handlePlaySheetMusic({ abcNotation: "X:1\nK:C\nCDEF|", instrument });

    it("stays quiet when the instrument matched exactly", async () => {
      const text = (await play("Banjo")).content[0]?.text ?? "";
      expect(text).not.toContain("Instrument:");
    });

    it("stays quiet when no instrument was asked for", async () => {
      const text = (await play()).content[0]?.text ?? "";
      expect(text).not.toContain("Instrument:");
    });

    it("names the fallback when the instrument is unknown", async () => {
      const text = (await play("kazoo")).content[0]?.text ?? "";
      expect(text).toContain('Instrument: Acoustic Grand Piano (requested "kazoo")');
      expect(text).toContain("Unknown instrument");
    });

    it("names the resolved instrument when the match was fuzzy", async () => {
      const text = (await play("sax")).content[0]?.text ?? "";
      expect(text).toContain('Instrument: Soprano Sax (requested "sax")');
      expect(text).toContain("GM program 64");
    });

    // #25: `instrument` is only the STARTING program, so a score that sets
    // its first voice's own %%MIDI program outranks it.
    it("says when the score's own %%MIDI program outranks the instrument", async () => {
      const result = await handlePlaySheetMusic(
        { abcNotation: "X:1\nK:C\n%%MIDI program 73\nCDEF|", instrument: "Violin" }
      );
      const text = result.content[0]?.text ?? "";
      expect(text).toContain('the ABC\'s own "%%MIDI program 73" (Flute, GM program 73)');
      expect(text).toContain('takes precedence over instrument "Violin"');
    });

    it("stays quiet when the score's program agrees, or only a later voice sets one", async () => {
      const agrees = await handlePlaySheetMusic(
        { abcNotation: "X:1\nK:C\n%%MIDI program 73\nCDEF|", instrument: "flute" }
      );
      expect(agrees.content[0]?.text ?? "").not.toContain("takes precedence");
      const laterVoice = await handlePlaySheetMusic(
        {
          abcNotation: "X:1\nK:C\nV:1\nCDEF|\nV:2\n%%MIDI program 32\nC,D,E,F,|",
          instrument: "Violin",
        }
      );
      expect(laterVoice.content[0]?.text ?? "").not.toContain("Instrument:");
    });
  });
});
