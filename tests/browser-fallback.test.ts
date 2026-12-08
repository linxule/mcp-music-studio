import vm from "node:vm";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generatePlayerHtml } from "../src/browser-fallback";
import { generateStrudelPlayerHtml } from "../src/strudel-browser-fallback";
import { paddingRightToFit } from "../src/score-fit";
import { ROOM, ROOM_PREF_KEY, impulseResponseChannels } from "../src/room-settings";
import { FakeDomElement, fakeRoomAudioContext } from "./helpers/dom-stubs";
import { strudelInit } from "./helpers/worker-harness";

const ABC = "X:1\nT:Fallback Tune\nK:C\nCDEF|";
const CODE = 'sound("bd hh")';

describe("generatePlayerHtml (ABC browser fallback)", () => {
  const html = generatePlayerHtml({ abcNotation: ABC });

  it("returns a self-contained ABCJS HTML document and escapes notation/title", () => {
    expect(html).toContain("<!DOCTYPE html>");
    expect(html.trimEnd().endsWith("</html>")).toBe(true);
    expect(html).toContain("cdn.jsdelivr.net/npm/abcjs");
    expect(html).toContain("CDEF|");
    expect(html).toContain("<title>Fallback Tune — Music Studio</title>");

    const tricky = generatePlayerHtml({ abcNotation: 'X:1\nT:Tune <b>&"\nK:C\nCDEF|' });
    expect(tricky).not.toContain("Tune <b>");
    expect(tricky).toContain("&lt;b&gt;");

    const overridden = generatePlayerHtml({ abcNotation: ABC, title: "Overridden Name" });
    expect(overridden).toContain("<title>Overridden Name — Music Studio</title>");
    expect(overridden).toContain('class="piece-title anim d2">Overridden Name<');
    expect(overridden).not.toContain(">Fallback Tune<");

    const xss = generatePlayerHtml({ abcNotation: ABC, title: 'Danger <script>alert("x")</script>' });
    expect(xss).not.toContain("<script>alert");
    expect(xss).toContain("&lt;script&gt;");
  });

  it("bakes tempo, keeps quoted V: voice names intact, and transposes notation + key", () => {
    expect(generatePlayerHtml({ abcNotation: ABC, tempo: 132 })).toContain("Q:1/4=132");

    const fixture = readFileSync(join(import.meta.dirname, "fixtures/abc/02-multiple-voices.abc"), "utf-8");
    const multi = generatePlayerHtml({ abcNotation: fixture });
    expect(multi).toContain("name=&quot;Melody&quot;");
    expect(multi).toContain('name=\\"Melody\\"');
    expect(multi).not.toContain("name=Melody");
    expect(multi).toContain("Studio fixture 02");

    const wide = generatePlayerHtml({ abcNotation: 'X:1\nT:Wide\nM:4/4\nL:1/4\nV:1 name="Melody Line"\nK:C\nCDEF|' });
    expect(wide).toContain("Melody Line");
    expect(wide).not.toContain("name=Melody ");

    const transposed = generatePlayerHtml({ abcNotation: ABC, transpose: 3 });
    expect(transposed).toContain("K:Eb");
    expect(transposed).not.toContain("K:C\n");
    expect(transposed).not.toContain("%%MIDI transpose");
    expect(transposed).toContain("EFGA|");
  });

  it("passes clamped swing and drumIntro options through to synth options", () => {
    expect(generatePlayerHtml({ abcNotation: ABC, swing: 33 })).toContain('"swing":0');
    expect(generatePlayerHtml({ abcNotation: ABC, swing: 66 })).toContain('"swing":66');
    expect(generatePlayerHtml({ abcNotation: ABC, swing: 100 })).toContain('"swing":75');

    const withIntro = generatePlayerHtml({ abcNotation: ABC, drumIntro: 2 });
    expect(withIntro).toContain('"drumIntro":2');
    expect(withIntro).toContain("opts.drumIntro = INIT.drumIntro");
    expect(html).toContain('"drumIntro":0');
  });

  it("Render & Play actually plays, gates playback, swallows blocked play, and labels 'none' honestly", () => {
    const probe = generatePlayerHtml({
      abcNotation: 'X:1\nT:Fallback probe\nM:4/4\nL:1/8\nK:C\n"C"CDEF GABc |\n',
    });
    expect(probe).toContain("await synthControl.setTune(visualObj[0], false, opts);");
    expect(probe).toContain("await synthControl.play();");
    expect(probe).toContain('onclick="renderFromEditor()"');
    expect(probe).toMatch(/function renderFromEditor\(\)[\s\S]*?render\(true\)/);
    expect(probe).toContain("if (startPlaying) {");
    expect(probe).toContain("render(false);");
    expect(probe).toMatch(/getElementById\('style-select'\)\.addEventListener\('change', function \(\) \{ render\(false\); \}\)/);
    expect(probe).toMatch(/getElementById\('instrument-select'\)\.addEventListener\('change', function \(\) \{ render\(false\); \}\)/);
    expect(probe).toMatch(/catch \(e\) \{[\s\S]*?console\.debug\('Playback did not start:'/);
    expect(probe).toContain('<option value="">No preset accompaniment</option>');
    expect(probe).not.toContain("None (melody only)");
    expect(probe).not.toContain("chordsOff");
  });
});

describe("ABC fallback annotation fit (#28) & Room reverb parity", () => {
  it.each([
    { width: 770, edges: [820] },
    { width: 770, edges: [300, 771] },
    { width: 770, edges: [770.4] },
    { width: 770, edges: [500] },
    { width: 770, edges: [] },
  ])("overhangPadding agrees with widget paddingRightToFit: width $width, edges $edges", ({ width, edges }) => {
    const html = generatePlayerHtml({
      abcNotation: 'X:1\nT:Fit probe\nM:4/4\nL:1/8\nK:C\n"^Stretto: truth in augmentation"CDEF GABc |\n',
    });
    const start = html.indexOf("function overhangPadding(el, tunes) {");
    const end = html.indexOf("\n    }\n", start);
    const overhangPadding = vm.runInNewContext(`(${html.slice(start, end + "\n    }".length)})`);
    const fakeScore = (rightmargin?: number) => ({
      el: {
        querySelector: () => ({
          viewBox: { baseVal: { width } },
          querySelectorAll: (sel: string) => {
            expect(sel).toBe(".abcjs-annotation, .abcjs-chord, .abcjs-lyric");
            return edges.map((edge) => ({ getBBox: () => ({ x: edge - 40, width: 40 }) }));
          },
        }),
      },
      tunes: [{ formatting: rightmargin === undefined ? {} : { rightmargin } }],
    });
    const { el, tunes } = fakeScore();
    expect(overhangPadding(el, tunes)).toBe(paddingRightToFit(edges, width));
    expect(overhangPadding(fakeScore(20).el, fakeScore(20).tunes)).toBeNull();
    expect(html).toContain("var visualObj = engrave(sheetEl, fullAbc);");
    expect(html).toMatch(/opts\.paddingright = pad;\s*return ABCJS\.renderAbc\(el, abc, opts\);/);
  });

  it("share page Room matches widget settings, impulse response, routing, and toggle persistence", () => {
    const html = generatePlayerHtml({
      abcNotation: 'X:1\nT:Room probe\nM:3/4\nL:1/4\nK:C\n"C"c z e |]\n',
    });
    const start = html.indexOf("// room:begin");
    const end = html.indexOf("// room:end");
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const block = html.slice(start, end);

    function runPage(stored: string | null = null) {
      const audio = fakeRoomAudioContext(8000);
      const storage = new Map<string, string>();
      if (stored !== null) storage.set(ROOM_PREF_KEY, stored);
      const sandbox: Record<string, unknown> = {
        ABCJS: { synth: { activeAudioContext: () => audio.ctx } },
        localStorage: {
          getItem: (k: string) => storage.get(k) ?? null,
          setItem: (k: string, v: string) => void storage.set(k, v),
        },
        Float32Array,
      };
      vm.runInNewContext(block, sandbox);
      return { ...audio, sandbox, storage };
    }

    const { ctx, destination, connections, sandbox, storage } = runPage();
    expect(JSON.parse(JSON.stringify(sandbox.ROOM))).toEqual(ROOM);

    const [left, right] = (sandbox.roomImpulse as (r: number, s: unknown) => Float32Array[])(8000, ROOM);
    const [wLeft, wRight] = impulseResponseChannels(8000, ROOM);
    expect(Array.from(left)).toEqual(Array.from(wLeft));
    expect(Array.from(right)).toEqual(Array.from(wRight));

    const midiBuffer = {
      _kickOffSound() {
        const source = ctx.createBufferSource();
        source.connect(ctx.destination);
      },
    };
    (sandbox.routeRoom as (b: unknown) => void)(midiBuffer);
    (sandbox.routeRoom as (b: unknown) => void)(midiBuffer); // idempotent
    midiBuffer._kickOffSound();
    const fromSource = connections.filter(([name]) => name === "source");
    expect(fromSource).toHaveLength(1);
    expect(fromSource[0][1]).not.toBe(destination);
    expect((fromSource[0][1] as { name: string }).name).toBe("gain");
    expect(connections.filter(([, target]) => target === destination)).toHaveLength(2);
    expect(Object.prototype.hasOwnProperty.call(ctx, "createBufferSource")).toBe(true);

    expect(runPage("off").sandbox.roomOn).toBe(false);
    expect(sandbox.roomOn).toBe(true);
    (sandbox.setRoom as (v: boolean) => void)(false);
    expect(storage.get(ROOM_PREF_KEY)).toBe("off");

    expect(html).toContain('<input type="checkbox" id="room-toggle" checked>');
    expect(html).toMatch(/onReady: function\(controller\) \{\s*if \(controller\) routeRoom\(controller\.midiBuffer\);/);
    expect(html).toContain("roomToggle.addEventListener('change', function () { setRoom(roomToggle.checked); });");
  });
});

describe("generateStrudelPlayerHtml (Strudel browser fallback)", () => {
  it("passes code through JSON safely, escapes comments/</script>, and wires evaluation/retry", () => {
    const html = generateStrudelPlayerHtml({ code: CODE });
    expect(html).toContain("<!DOCTYPE html>");
    expect(html.trimEnd().endsWith("</html>")).toBe(true);
    expect(html).toContain("<strudel-editor");
    expect(html).not.toContain("&quot;bd hh&quot;");
    expect(html).toContain("@strudel/repl");
    expect(html).toContain("ed.setCode(INIT.code)");
    expect(html).toContain("ed.evaluate(true)");
    expect(html).not.toMatch(/ed\.evaluate\(\s*code\s*,/);
    expect(html).toContain("EDITOR_TIMEOUT_MS");
    expect(html).toContain("waitForEditor(EDITOR_TIMEOUT_MS)");
    expect(html).toContain('id="retry-btn"');
    expect(html).toContain("location.reload()");
    expect(html).toContain("state.evalError");
    expect(html).toContain("state.schedulerError");
    expect(html).toContain("state.started");

    const commentAttack = 'sound("bd").gain(0.8) // <-- watch out --> & "quoted"';
    expect(strudelInit(generateStrudelPlayerHtml({ code: commentAttack })).code).toBe(commentAttack);

    const scriptAttack = 'sound("bd") // </script><script>globalThis.pwned=1</script>';
    const scriptHtml = generateStrudelPlayerHtml({ code: scriptAttack });
    expect(scriptHtml).not.toContain("<script>globalThis.pwned=1");
    expect(strudelInit(scriptHtml).code).toBe(scriptAttack);
  });

  it("bakes tempo or carries runtime cps when setcps is shadowed, and formats titles", () => {
    const baked = strudelInit(generateStrudelPlayerHtml({ code: CODE, bpm: 120 }));
    expect(baked.code).toContain("setcps(");
    expect(baked.code.endsWith(CODE)).toBe(true);

    const noBpm = strudelInit(generateStrudelPlayerHtml({ code: CODE }));
    expect(noBpm.code).toBe(CODE);
    expect(noBpm.cps).toBeNull();
    expect(noBpm.tempoPolicy).toBeNull();

    const nested = generateStrudelPlayerHtml({ code: 'setcps(120 / (60 * 4))\nsound("bd hh")', bpm: 120 });
    expect(nested).toContain("setcps(0.5)");
    expect(nested).not.toContain("setcps(0.5))");
    expect(nested).not.toContain("120 / (60 * 4)");

    const shadowed = 'const setcps = (x) => x\nsound("bd hh")';
    const shadowHtml = generateStrudelPlayerHtml({ code: shadowed, bpm: 120 });
    const shadowInit = strudelInit(shadowHtml);
    expect(shadowInit.code).toBe(shadowed);
    expect(shadowInit.tempoPolicy).toBe("unchanged-ambiguous");
    expect(shadowInit.cps).toBeCloseTo(0.5, 4);
    expect(shadowHtml).toContain("ed.repl.setCps(INIT.cps)");
    expect(shadowHtml).toContain("INIT.tempoPolicy !== 'unchanged-ambiguous'");

    for (const c of ['sound("bd hh")', 'setcps(0.7)\nsound("bd")']) {
      const init = strudelInit(generateStrudelPlayerHtml({ code: c, bpm: 120 }));
      expect(init.tempoPolicy).not.toBe("unchanged-ambiguous");
      expect(init.code).toContain("setcps(0.5)");
    }

    expect(generateStrudelPlayerHtml({ code: CODE })).toContain("<h1>Strudel Live Pattern</h1>");
    expect(generateStrudelPlayerHtml({ code: CODE, title: "   " })).toContain("<h1>Strudel Live Pattern</h1>");
    const titled = generateStrudelPlayerHtml({ code: CODE, title: "Kick Pulse" });
    expect(titled).toContain("<title>Kick Pulse — MCP Music Studio</title>");
    expect(titled).toContain("<h1>Kick Pulse</h1>");
    const xssTitle = generateStrudelPlayerHtml({ code: CODE, title: '</h1><script>alert(1)</script> & "x"' });
    expect(xssTitle).not.toContain("<script>alert(1)</script>");
    expect(xssTitle).toContain("&lt;/h1&gt;&lt;script&gt;");
  });
});

describe("Strudel standalone player: intentional evaluation in VM", () => {
  const PLAY_CODE = 'note("c3 e3 g3").sound("piano")';

  function bootstrap(html: string) {
    const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/json)[^>]*>([\s\S]*?)<\/script>/g)];
    expect(scripts).toHaveLength(2);
    expect(scripts[0][1]).toContain("MusicStudioStage");

    const initJson = /<script type="application\/json" id="init-data">([\s\S]*?)<\/script>/.exec(html)![1];
    let evaluations = 0;
    let started = false;
    let reloads = 0;

    const editorEl = new FakeDomElement("strudel-editor");
    const playBtn = new FakeDomElement("button", ".controls");
    const stopBtn = new FakeDomElement("button", ".controls");
    const retryBtn = new FakeDomElement("button", ".controls");
    const statusEl = new FakeDomElement("span", ".controls");
    const canvas = new FakeDomElement("canvas");
    const initData = new FakeDomElement("script");
    initData.textContent = initJson;

    (editorEl as any).editor = {
      code: JSON.parse(initJson).code,
      setCode(next: string) { (editorEl as any).editor.code = next; },
      async evaluate(shouldPlay: boolean) {
        evaluations++;
        started = shouldPlay !== false;
      },
      stop() { started = false; },
      repl: { state: { get started() { return started; } } },
    };

    const byId: Record<string, FakeDomElement> = {
      editor: editorEl, "play-btn": playBtn, "stop-btn": stopBtn, "retry-btn": retryBtn,
      status: statusEl, "test-canvas": canvas, "init-data": initData,
    };
    const doc = new FakeDomElement("#document");
    const body = new FakeDomElement("body");
    (doc as any).getElementById = (id: string) => byId[id] ?? null;
    (doc as any).body = body;
    (doc as any).documentElement = new FakeDomElement("html");

    const win = new FakeDomElement("window");
    (win as any).innerWidth = 800;
    (win as any).innerHeight = 600;
    (win as any).devicePixelRatio = 1;

    const ctx = vm.createContext({
      document: doc, window: win,
      location: { reload() { reloads++; } },
      setTimeout, clearTimeout,
      console: { log() {}, warn() {}, error() {}, debug() {} },
    });
    (ctx as any).globalThis = ctx;
    for (const m of scripts) vm.runInContext(m[1], ctx);

    async function click(target: FakeDomElement) {
      const ev = { type: "click", target };
      for (const fn of [...(target.listeners.get("click") ?? [])]) await fn(ev);
      for (const fn of [...(doc.listeners.get("click") ?? [])]) {
        if ((doc.listeners.get("click") ?? []).includes(fn)) await fn(ev);
      }
      await new Promise((r) => setTimeout(r, 0));
    }

    return {
      editorEl, playBtn, stopBtn, retryBtn, doc,
      status: () => statusEl.textContent,
      evaluations: () => evaluations,
      started: () => started,
      reloads: () => reloads,
      click,
      armedAutoStart: () => (doc.listeners.get("click") ?? []).length,
    };
  }

  async function ready() {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  }

  it.each([true, false, undefined])("does not evaluate on load or incidental clicks with autoplay=%s", async (autoplay) => {
    const html = generateStrudelPlayerHtml({ code: PLAY_CODE, autoplay });
    expect(html).not.toContain("function autoStart(ev)");
    expect(strudelInit(html).autoplay).toBeUndefined();
    const h = bootstrap(html);
    await ready();
    expect(h.armedAutoStart()).toBe(0);
    await h.click(h.editorEl);
    await h.click((h.doc as any).body);
    expect(h.evaluations()).toBe(0);
    expect(h.started()).toBe(false);
  });

  it("plays explicitly, stays stopped after incidental clicks, toggles off, and ignores premature clicks", async () => {
    const h = bootstrap(generateStrudelPlayerHtml({ code: PLAY_CODE, autoplay: true }));
    await h.click(h.playBtn); // before ready: ignored
    await h.click(h.editorEl);
    expect(h.evaluations()).toBe(0);

    await ready();
    await h.click(h.editorEl);
    expect(h.evaluations()).toBe(0);

    await h.click(h.playBtn);
    expect(h.status()).not.toMatch(/^Error:/);
    expect(h.evaluations()).toBe(1);
    expect(h.started()).toBe(true);

    await h.click(h.stopBtn);
    await h.click(h.editorEl);
    expect(h.evaluations()).toBe(1);
    expect(h.started()).toBe(false);

    await h.click(h.playBtn);
    expect(h.evaluations()).toBe(2);
    expect(h.started()).toBe(true);

    await h.click(h.playBtn); // toggle off
    expect(h.evaluations()).toBe(2);
    expect(h.started()).toBe(false);

    await h.click(h.retryBtn);
    expect(h.reloads()).toBe(1);
    expect(h.evaluations()).toBe(2);
  });
});
