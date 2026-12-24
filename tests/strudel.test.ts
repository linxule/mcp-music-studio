import { describe, expect, it } from "vitest";
import { handlePlayLivePattern, handleGetStrudelGuide } from "../server";
import {
  STRUDEL_GUIDE_TOPICS,
  STRUDEL_GUIDES,
} from "../src/strudel-guide";
import {
  GET_STRUDEL_GUIDE_DESCRIPTION,
  PLAY_LIVE_BASE_DESCRIPTION,
  PLAY_LIVE_EXT_APPS_SUFFIX,
} from "../src/shared/tool-defs";
import { EDITOR_THEMES, VISUAL_PRESETS } from "../src/shared/visual-presets";

describe("play-live-pattern handler", () => {
  it("returns text result with title", async () => {
    const result = await handlePlayLivePattern({
      code: 's("bd sd")',
      title: "Test Beat",
    });

    expect(result.isError).toBeUndefined();
    expect(result.content).toHaveLength(1);
    expect(result.content[0]?.type).toBe("text");
    expect(result.content[0]?.text).toContain('"Test Beat"');
    expect(result.content[0]?.text).toContain("Strudel pattern ready");
  });

  it("reports what the pattern actually does", async () => {
    const result = await handlePlayLivePattern({ code: 's("bd sd")' });

    expect(result.isError).toBeUndefined();
    expect(result.content[0]?.text).toBe(
      "Strudel pattern ready; the code runs. Read from its notes over 16 bars (1 bar = 1 cycle = 2 s; 120 BPM with four beats to it):\n" +
        "- drums: kick beat 1, snare beat 3; same every bar\n" +
        "It all comes back after 1 bar (2 s).\n" +
        "At most 1 part and 1 note at once; 1 note a second.\n" +
        "It plays in the chat's editable player (Claude Desktop, claude.ai and other MCP-app hosts), which reports into the " +
        "model context whether it plays, failed or stays silent; read that (claude.ai: read_widget_context) before saying " +
        "it played. If the user sees no player (in a terminal, for example), nothing has played yet, and the piece is too long for a link that carries it: " +
        "offer to store it with create-share-link (30 days, anyone with the link can play it), and do that once they say yes.",
    );
  });

  it("tells the tempo that will be heard: the code's, or the bpm parameter's over it", async () => {
    const said = async (args: { code: string; bpm?: number }) => /(\d+) BPM/.exec((await handlePlayLivePattern(args)).content[0]!.text as string)?.[1];
    expect(await said({ code: 's("bd*4")' })).toBe("120");
    expect(await said({ code: 'setcps(174/60/4)\ns("bd*4")' })).toBe("174");
    expect(await said({ code: 'setcpm(35)\ns("bd*4")' })).toBe("140");
    expect(await said({ code: 'setcps(174/60/4)\ns("bd*4")', bpm: 90 })).toBe("90");
  });

  it("says before anything else what nobody will hear", async () => {
    const lines = ((await handlePlayLivePattern({ code: 'stack(s("bd*4"), note("c2 e2").s("moogbass"))' })).content[0]!.text as string).split("\n");
    expect(lines.slice(0, 2)).toEqual([
      "Strudel pattern ready; the code runs, but not all of it is heard.",
      expect.stringMatching(/^Silent, because the player has no such sound: "moogbass" \(use sawtooth/),
    ]);
    expect(lines[2]).toMatch(/^Read from its notes/);
  });

  it("falls back to the neutral receipt when validation is skipped", async () => {
    const result = await handlePlayLivePattern({ code: 's("bd sd")' }, false);

    expect(result.content[0]?.text).toBe(
      "Strudel pattern ready. It plays in the chat's editable player (Claude Desktop, claude.ai and other MCP-app hosts), which reports into the " +
        "model context whether it plays, failed or stays silent; read that (claude.ai: read_widget_context) before saying " +
        "it played. If the user sees no player (in a terminal, for example), nothing has played yet, and the piece is too long for a link that carries it: " +
        "offer to store it with create-share-link (30 days, anyone with the link can play it), and do that once they say yes.",
    );
    expect(result.content[0]?.text).not.toContain('"');
  });

  it("marks code that does not evaluate as an error", async () => {
    const result = await handlePlayLivePattern({ code: 's("bd sd"]' });

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("failed to evaluate");
    // What the AI does next is to mend it, and not to hand somebody a link that plays nothing.
    expect(result.content[0]?.text).toContain("mend it and send it again");
    expect(result.content[0]?.text).not.toMatch(/link below|create-share-link/);
  });
});

describe("get-strudel-guide handler", () => {
  it("returns content for every topic", async () => {
    for (const topic of STRUDEL_GUIDE_TOPICS) {
      const result = await handleGetStrudelGuide({ topic });

      expect(result.isError).toBeUndefined();
      expect(result.content).toHaveLength(1);
      expect(result.content[0]?.type).toBe("text");
      expect(result.content[0]?.text).toBe(STRUDEL_GUIDES[topic]);
      expect(result.content[0]?.text.length).toBeGreaterThan(0);
    }
  });

  it("covers all 15 topics — music, then the audiovisual ones (0.7)", () => {
    expect(STRUDEL_GUIDE_TOPICS).toHaveLength(15);
    for (const topic of ["stage", "film", "interactive", "craft", "debugging", "gallery"]) {
      expect(STRUDEL_GUIDE_TOPICS).toContain(topic);
    }
    expect(STRUDEL_GUIDE_TOPICS).toContain("visuals");
    expect(STRUDEL_GUIDE_TOPICS).toContain("hydra");
  });
});

describe("strudel visualization guidance (v0.4.1, 'visuals' in v0.5, split into 'visuals' + 'hydra' in v0.5.5)", () => {
  const visuals = STRUDEL_GUIDES.visuals;

  it("encourages visualization with concrete methods", () => {
    expect(visuals).toContain(".pianoroll()");
    expect(visuals).toContain(".punchcard()");
    expect(visuals).toContain(".scope()");
    expect(visuals).toContain(".spectrum()");
  });

  it("no longer claims visuals are suppressed/hidden in ext-apps", () => {
    for (const text of [visuals, STRUDEL_GUIDES.advanced]) {
      const lower = text.toLowerCase();
      expect(lower).not.toContain("suppress");
      expect(lower).not.toContain("canvas is hidden");
      expect(lower).not.toContain("open in browser");
    }
  });

  it("documents that draw methods share one canvas, and the ways around it", () => {
    // Since 0.5.12 the rule is "one per canvas": layers and inline visuals
    // are the ways to have several.
    expect(visuals).toContain("clears it every frame");
    expect(visuals).toContain("getDrawContext('roll')");
    expect(visuals).toContain("._pianoroll()");
  });

  it("nudges visualization + Hydra from the play-live tool description", () => {
    expect(PLAY_LIVE_BASE_DESCRIPTION).toContain("pianoroll");
    expect(PLAY_LIVE_BASE_DESCRIPTION).toContain("initHydra");
    expect(PLAY_LIVE_BASE_DESCRIPTION).toContain("'hydra'");
  });

  it("advertises the visuals + theme parameters and the audio-reactive path", () => {
    expect(PLAY_LIVE_BASE_DESCRIPTION).toContain("`visuals`");
    expect(PLAY_LIVE_BASE_DESCRIPTION).toContain("`theme`");
    expect(PLAY_LIVE_BASE_DESCRIPTION).toContain("a.fft[0]");
    // Claude Code truncates a tool description at 2KB, and the widget variant
    // is the longest one actually registered.
    expect((PLAY_LIVE_BASE_DESCRIPTION + PLAY_LIVE_EXT_APPS_SUFFIX).length).toBeLessThan(2048);
  });

  it("says the hydra topic covers audio-reactive shaders", () => {
    expect(GET_STRUDEL_GUIDE_DESCRIPTION).toContain("audio-reactive a.fft");
  });
});

describe("visuals guide topic", () => {
  // The shader half moved to its own topic in v0.5.5 (the combined topic was
  // 13 KB — an agent that wanted a piano roll paid for four shader recipes).
  // These assertions read both, so the split cannot lose a rule.
  const text = STRUDEL_GUIDES.visuals + "\n" + STRUDEL_GUIDES.hydra;

  it("teaches both layers: draw methods and Hydra", () => {
    expect(STRUDEL_GUIDES.visuals).toContain(".pianoroll()");
    expect(STRUDEL_GUIDES.visuals).toContain('topic "hydra"');
    expect(STRUDEL_GUIDES.hydra).toContain("await initHydra()");
    expect(STRUDEL_GUIDES.hydra).toContain("feedStrudel");
    expect(STRUDEL_GUIDES.hydra).toContain("H(");
    expect(STRUDEL_GUIDES.hydra).toContain('topic "visuals"');
  });

  it("still tells the agent not to reach for the microphone", () => {
    expect(text.toLowerCase()).toContain("microphone");
    expect(text).toContain("detectAudio: true");
    // ...but the mic is no longer the topic's answer to "how do I react to
    // audio" — `a` is, and it is wired to Strudel's own output bus.
    expect(text).toContain("never the microphone");
  });

  it("every Hydra recipe starts with initHydra and ends a chain with .out(o0)", () => {
    const recipes = text.split("### Recipe:").slice(1);
    expect(recipes.length).toBeGreaterThanOrEqual(4);
    for (const r of recipes) {
      expect(r).toMatch(/await initHydra\(/);
      expect(r).toContain(".out(o0)");
    }
  });

  it("documents the audio-reactive `a` object the widget installs", () => {
    for (const member of [
      "a.fft[0..3]",
      "a.bins",
      "a.vol",
      "a.setSmooth(x)",
      "a.setCutoff(x)",
      "a.setScale(x)",
      "a.setBins(n)",
      "a.show()",
      "a.hide()",
      "a0(scale, off)",
      "a3(scale, off)",
    ]) {
      expect(text, member).toContain(member);
    }
    // The value semantics have to match src/strudel-app.ts, or tuning advice
    // ported from hydra docs stops applying.
    expect(text).toContain("fft[i] = max(0, (bins[i] - cutoff) / scale)");
    expect(text).toContain("(default 0.4)");
    expect(text).toContain("(default 2)");
    expect(text).toContain("(default 10)");
    expect(text).toContain("(default 4)");
  });

  it("insists the audio value is passed as a function, not read once", () => {
    expect(text).toContain("() => a.fft[0]");
    expect(text).toContain("PASS IT AS A FUNCTION");
  });

  it("carries the kick-driven shader recipe and its modulateScale variation", () => {
    const recipe = text.split("### Recipe: kick-driven kaleidoscope")[1] ?? "";
    expect(recipe).toContain("await initHydra()");
    expect(recipe).toContain("osc(10, 0, () => a.fft[0] * 4)");
    expect(recipe).toContain(".kaleid(3)");
    expect(recipe).toContain(".out(o0)");
    // a TR808 kick is what fft[0] is listening to
    expect(recipe).toContain('s("bd*4").bank("RolandTR808")');
    expect(recipe).toContain(".modulateScale(osc(2), () => a.fft[1])");
  });

  it("documents every value of the visuals enum", () => {
    for (const preset of VISUAL_PRESETS) expect(text, preset).toContain(preset);
    expect(text).toContain("prefers-reduced-motion");
    // the preset is a floor: hand-written visuals stay the recommended path
    expect(text).toContain("a floor, not a ceiling");
  });

  it("lists every editor theme the widget accepts, and pairs some with moods", () => {
    const block = text.split("## The \`theme\` parameter")[1]?.split("## Stage mode")[0] ?? "";
    expect(block.length).toBeGreaterThan(0);
    for (const theme of EDITOR_THEMES) expect(block, theme).toContain(theme);
    for (const pairing of ["teletext", "sonicPink", "nord", "gruvboxDark"]) {
      expect(block, pairing).toMatch(new RegExp(`${pairing}[\\s\\S]{0,80}(chiptune|synthwave|ambient|lofi)`));
    }
  });

  it("says that a picture may be watched alone", () => {
    expect(text).toContain("## Watched alone");
    expect(text).toContain("fill the window");
  });

  it("warns that plain strings need single quotes (mini-notation gotcha)", () => {
    for (const topic of [text, STRUDEL_GUIDES.tips]) expect(topic).toContain("[mini] parse error");
    expect(text).toContain("await initHydra({ src: 'https://unpkg.com/hydra-synth@1.4.0' })");
    expect(STRUDEL_GUIDES.tips).toContain("Single quotes for plain text");
  });

  it("the other topics leave the draw methods to visuals", () => {
    expect(STRUDEL_GUIDES.tips).toContain("topic\n'visuals'");
    expect(STRUDEL_GUIDES.advanced).not.toContain("### pianoroll options");
  });
});
