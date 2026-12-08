import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { staleControlAction } from "../src/abc-edit";

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8");

const ABC = read("src/mcp-app.ts");
const ABC_CSS = read("src/mcp-app.css");
const ABC_HTML = read("mcp-app.html");
const STRUDEL = read("src/strudel-app.ts");
const STRUDEL_CSS = read("src/strudel-app.css");

const rules = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const body = (source: string, signature: string) => {
  const start = source.indexOf(signature);
  expect(start, `${signature} not found`).toBeGreaterThanOrEqual(0);
  return source.slice(start, source.indexOf("\n}\n", start));
};

describe("staleControlAction & controller ownership lifecycle (Codex #3)", () => {
  it("keeps newer owners, retires active cancelling owners, and destroys orphans", () => {
    expect(staleControlAction({ isCurrent: true, owner: 2, generation: 1 })).toBe("keep");
    expect(staleControlAction({ isCurrent: true, owner: 1, generation: 1 })).toBe("retire");
    expect(staleControlAction({ isCurrent: false, owner: 2, generation: 1 })).toBe("destroy");
    expect(staleControlAction({ isCurrent: false, owner: 0, generation: 1 })).toBe("destroy");
  });

  it("preserves an edited controller across late autoplay, retires cancelled ones, and destroys replaced ones", () => {
    class FakeControl {
      destroyed = 0;
      destroy() { this.destroyed += 1; }
    }
    class Widget {
      generation = 0;
      control: FakeControl | null = null;
      owner = 0;
      startRender() {
        const generation = ++this.generation;
        const control = new FakeControl();
        this.control = control;
        this.owner = generation;
        return { generation, control };
      }
      startEdit() {
        const generation = ++this.generation;
        this.owner = generation;
        return { generation, control: this.control! };
      }
      retire() {
        this.control?.destroy();
        this.control = null;
        this.owner = 0;
      }
      releaseStale(control: FakeControl, generation: number) {
        const action = staleControlAction({ isCurrent: this.control === control, owner: this.owner, generation });
        if (action === "retire") this.retire();
        else if (action === "destroy") control.destroy();
      }
    }

    const w1 = new Widget();
    const render = w1.startRender();
    const edit = w1.startEdit();
    expect(edit.control).toBe(render.control);
    w1.releaseStale(render.control, render.generation);
    expect(render.control.destroyed).toBe(0);
    expect(w1.control).toBe(render.control);

    const w2 = new Widget();
    const r2 = w2.startRender();
    w2.generation += 1;
    w2.releaseStale(r2.control, r2.generation);
    expect(r2.control.destroyed).toBe(1);
    expect(w2.control).toBeNull();

    const w3 = new Widget();
    const first = w3.startRender();
    const second = w3.startRender();
    w3.releaseStale(first.control, first.generation);
    expect(first.control.destroyed).toBe(1);
    expect(second.control.destroyed).toBe(0);
    expect(w3.control).toBe(second.control);
  });
});

describe("display mode, container sizing, safe-area & responsive layout (both widgets)", () => {
  it.each([
    ["mcp-app", ABC, ABC_CSS],
    ["strudel-app", STRUDEL, STRUDEL_CSS],
  ] as const)("%s toggles display mode safely, follows host context, and clips mobile overflow", (label, source, css) => {
    expect(source).toContain('availableDisplayModes: ["inline", "fullscreen"]');
    expect(source).toContain("void toggleDisplayMode();");
    expect(source).toContain("const result = await app.requestDisplayMode({ mode: wanted });");
    expect(source).toMatch(/displayMode === "fullscreen" \? "inline" : "fullscreen"/);
    expect(source).toContain("if (result?.mode) displayMode = result.mode;");
    expect(source).toMatch(/\} catch \{\s*setStatus\(\s*\n?\s*"Fullscreen isn't available here/);
    expect(source).toContain("if (availableDisplayModes && !availableDisplayModes.includes(wanted))");
    expect(source).toMatch(/if \(ctx\.displayMode\) \{\s*\n\s*displayMode = ctx\.displayMode;/);
    expect(source).toContain("availableDisplayModes = ctx.availableDisplayModes;");
    expect(source).toContain("function syncFullscreenButton()");
    expect(source).toMatch(/setAttribute\("aria-pressed", String\(isFullscreen\)\)/);

    expect(source).toContain("resolveFrameSize(");
    expect(source).toContain("if (ctx.displayMode || ctx.containerDimensions) syncFrameSize();");
    expect(source).toMatch(/if \(result\?\.mode\) displayMode = result\.mode;\s*syncFullscreenButton\(\);\s*syncFrameSize\(\);/);

    expect(source).toContain("applyHostFonts(ctx.styles.css.fonts)");
    expect(source).toContain("applySafeAreaInsets(ctx.safeAreaInsets)");
    expect(source).not.toMatch(/mainEl\.style\.padding/);

    const cleanCss = rules(css);
    const main = cleanCss.match(/(^|\n)\.main \{[^}]*\}/)?.[0] ?? "";
    for (const side of ["top", "right", "bottom", "left"]) {
      expect(main, `${label} --safe-${side}`).toContain(`var(--safe-${side}, 0px)`);
    }
    const htmlRule = cleanCss.match(/(^|\n)html \{[^}]*\}/)?.[0] ?? "";
    expect(htmlRule).toContain("overflow-x: clip;");
    expect(htmlRule).toContain("text-size-adjust: 100%;");
  });

  it("falls back to system fonts when host sends none", () => {
    expect(read("src/global.css")).toContain("font-family: var(--font-sans, system-ui, -apple-system, sans-serif);");
    expect(STRUDEL_CSS).toContain("font-family: var(--font-sans, system-ui, -apple-system, sans-serif);");
  });

  it("sheet music widget avoids vh feedback, keeps score scrollable, and fits line-end annotations", () => {
    const css = rules(ABC_CSS);
    expect(css).not.toMatch(/max-height:\s*\d+vh/);
    expect(css).toContain("max-height: var(--frame-max-height, none)");
    expect(css.match(/(^|\n)\.main \{[^}]*\}/)?.[0] ?? "").toContain("overflow-y: auto;");
    expect(css.match(/(^|\n)\.abc-editor \{[^}]*\}/)?.[0] ?? "").toContain(
      "max-height: calc(var(--frame-max-height, var(--frame-height, 100vh)) * 0.4);",
    );
    expect(css).not.toContain("scroll-behavior");
    expect(css).toMatch(/\.sheet-section #sheet-music svg \{\s*overflow: visible !important;/);
    expect(css).toMatch(/\.sheet-section \{\s*overflow-x: hidden;/);

    expect(ABC_HTML).toContain('<section class="sheet-section" tabindex="0" aria-label="Sheet music">');
    expect(ABC).not.toMatch(/\.scrollIntoView\(/);
    expect(ABC).toContain("followScrollTarget({");
    expect(ABC).toContain("sheetSectionEl.scrollTo({");
    expect(ABC).toMatch(/followLine = line;\s*if \(userIsScrolling\(\)\) return;/);
    for (const event of ["wheel", "touchmove", "keydown", "pointerdown"]) {
      expect(ABC).toContain(`sheetSectionEl.addEventListener("${event}"`);
    }

    const engrave = body(ABC, "function engraveScore(");
    expect(ABC.match(/ABCJS\.renderAbc\(/g)).toHaveLength(2);
    expect(engrave.match(/ABCJS\.renderAbc\(/g)).toHaveLength(2);
    expect(engrave).toContain("{ ...SCORE_RENDER_OPTIONS, paddingright }");
    expect(ABC).toContain("state.visualObj = engraveScore(abcWithStyle);");
    expect(ABC).toContain("const visualObj = engraveScore(effective);");
    expect(ABC).toMatch(/partialRenderTimer = setTimeout\([\s\S]*?engraveScore\(abcWithStyle\);/);
    expect(body(ABC, "function overhangPadding(")).toMatch(
      /querySelectorAll<SVGGraphicsElement>\(OVERHANG_TEXT_SELECTOR\)[\s\S]*?getBBox\(\)[\s\S]*?paddingRightToFit\(edges, width\)/,
    );
    expect(read("src/abc-guide.ts")).toContain("Put section labels on the first bar of a line and keep them short");
  });

  it("strudel widget wraps toolbar, sizes stage cleanly, and keeps editor wrapping/theme ephemeral", () => {
    const css = rules(STRUDEL_CSS);
    expect(css).toMatch(/\.toolbar \{[^}]*flex-wrap: wrap;/);
    expect(css).toMatch(/\.control-btn \{[^}]*white-space: nowrap;/);
    expect(css).not.toMatch(/min-height:\s*3\d\dpx/);
    expect(css).toContain("height: var(--frame-max-height, 100%)");
    expect(css).toContain('[data-frame="fill"] .main');
    expect(css).toMatch(/\.cm-editor \{\s*height: 100% !important;/);
    expect(STRUDEL).not.toContain("sibling.style.minHeight");

    expect(STRUDEL.slice(STRUDEL.indexOf("function syncEditorToWidth()"))).toContain(
      'if (first) changeEditorSetting(editor, "isLineWrappingEnabled", true);',
    );
    expect(STRUDEL).toMatch(/currentTheme = null;\s*editorCompact = null;/);
    expect(STRUDEL.slice(STRUDEL.indexOf("function isCompactStage("))).toContain(
      'app.getHostContext()?.platform === "mobile"',
    );
    expect(STRUDEL).toContain("observeVisualSize(syncEditorToWidth);");
    expect(read("src/strudel-app/layers.ts")).toMatch(
      /new ResizeObserver\(\(\) => \{\s*syncVizCanvasSize\(\);\s*onResize\(\);/,
    );
    const themeFn = body(STRUDEL, "function applyEditorTheme(");
    expect(themeFn).toContain('changeEditorSetting(editor, "theme", wanted);');
    expect(STRUDEL).toContain("const wanted = theme || DEFAULT_EDITOR_THEME;");
  });
});

describe("ABC & Strudel widget transport, cancel, editor sync, and sound-cache contracts", () => {
  it("routes every ABC stale cleanup through releaseStaleControl and protects user editor drafts", () => {
    expect(ABC).not.toContain('appInstance?.requestDisplayMode({ mode: "fullscreen" })');
    const callers = ABC.split("\n").filter((line) => /destroySynthControl\(/.test(line));
    expect(callers.length).toBeGreaterThan(0);
    for (const line of callers) {
      expect(/function destroySynthControl|destroySynthControl\(state\.synthControl\)|destroySynthControl\(control\)/.test(line), line).toBe(true);
    }
    expect(ABC.match(/ownSynthControl\(synthControl, generation\);/g)).toHaveLength(2);
    expect(ABC).toContain("synthControlOwner = generation;");
    expect(ABC.match(/releaseStaleControl\(synthControl, generation\);/g)).toHaveLength(3);
    expect(ABC).toMatch(/state\.synthControl = null;\s*\n\s*synthControlOwner = 0;/);

    const prime = body(ABC, "async function primeEdit(");
    expect(prime).toContain("if (disposed || state.synthControl !== synthControl) return;");
    expect(prime.match(/if \(ownerCancelled\(synthControl\)\) \{\s*silence\(synthControl\);/g)).toHaveLength(2);

    const renderAbc = ABC.slice(ABC.indexOf("async function renderAbc("), ABC.indexOf("// MCP Apps SDK Integration"));
    expect(renderAbc).not.toContain("syncEditor(");
    const styleHandler = ABC.slice(ABC.indexOf('styleSelect.addEventListener("change"'), ABC.indexOf("const styleLabel"));
    expect(styleHandler).toContain("renderAbc(state.currentAbc, undefined, { autoplay, carry })");
    expect(styleHandler).not.toContain("syncEditor");
    expect(styleHandler).not.toContain("editorEl.value =");

    const onToolInput = ABC.slice(ABC.indexOf("app.ontoolinput = (params) => {"), ABC.indexOf("// Handle streaming/partial tool input"));
    expect(onToolInput).toContain("syncEditor(abc);");
    expect(onToolInput).toContain("lastEditRendered = abc;");
    const onPartial = ABC.slice(ABC.indexOf("app.ontoolinputpartial = (params) => {"), ABC.indexOf("app.onerror = console.error;"));
    expect(onPartial).toContain("syncEditor(abcNotation);");

    // Audio-only transposition caveat
    expect(ABC).toContain("transposeAbcDetailed(");
    expect(ABC).toContain("transposeNote = transposed.warning;");
    expect(ABC).toContain("reportTransposeToModel(transposed.warning);");
    expect(ABC).toContain('setStatus(withTransposeNote("Playing..."));');
    expect(ABC).toContain('setStatus(withTransposeNote("Click ▶ to play"));');
    expect(ABC).toContain("transposeNote = null;");
    expect(ABC).toContain("return transposeNote ? `${text} · ${transposeNote}` : text;");
  });

  it("keeps transport playable after cancel, queues edits/settings/warp, and preserves Loop", () => {
    const release = body(ABC, "function releaseStaleControl(");
    expect(release).toMatch(/if \(disposed\) retireSynthControl\(\);\s*else silence\(control\);/);
    expect(release).toMatch(/\} else if \(ownerCancelled\(control\)\) \{[\s\S]{0,300}silence\(control\);/);
    expect(ABC).toMatch(/function silence\(control: ABCJS\.SynthObjectController\): void \{\s*pauseTransport\(control\);/);
    expect(ABC).toMatch(/case "started":[\s\S]{0,300}if \(ownerCancelled\(control\)\) return;/);
    expect(ABC).toMatch(/audioControlsEl\.addEventListener\(\s*"click",[\s\S]{0,300}closest\("\.abcjs-midi-start"\)[\s\S]{0,200}ownSynthControl\(state\.synthControl, renderGeneration\)/);
    expect(ABC).toMatch(/queueWarp\(synthControl, transportQueue, \(\) => \{[\s\S]{0,300}if \(isStale\(requested\) && ownerCancelled\(synthControl\)\) silence\(synthControl\);/);
    expect(ABC).toMatch(/listenForAudioGestures\(document, \{[\s\S]*?press: \(\) => noteGestureStart\(\),\s*activate: wakeAudio,\s*\}\);/);

    // Serialized settings & current options
    expect(ABC).toContain("const transportQueue = new TransportQueue(() => state.synthControl, () => !disposed);");
    expect(ABC).toMatch(/function applySettings\(prepare\?: \(\) => void, keepPosition = false\): Promise<void>/);
    const applyFn = body(ABC, "function applySettings(");
    expect(applyFn).toContain("wakeAudio();");
    expect(applyFn).toMatch(/transportQueue\.run\(\(\) => \{\s*prepare\?\.\(\);\s*return applySettingsNow\(keepPosition\);/);

    const applyNow = body(ABC, "async function applySettingsNow(");
    expect(applyNow).toContain("currentSynthOptions()");
    expect(applyNow).toContain("await reprime(control, {");
    expect(applyNow).toContain("await control.setTune(tune, true, currentSynthOptions() as SynthOptions);");
    expect(applyNow).toMatch(/const generation = renderGeneration;/);
    expect(applyNow).toContain("stillWanted: () => state.synthControl === control && !isStale(generation),");

    // Count-in timer offset & edit queueing
    const synthOpts = body(ABC, "function currentSynthOptions()");
    expect(synthOpts).toContain("cursorControl.extraMeasuresAtBeginning =");
    expect(synthOpts).toContain("options.drumIntro");

    const applyEdit = body(ABC, "async function applyEditorAbc(");
    expect(applyEdit.indexOf("visualObj = engraveEdit(abc, effective, messages);")).toBeGreaterThan(0);
    expect(applyEdit.indexOf("visualObj = engraveEdit(")).toBeLessThan(applyEdit.indexOf("await transportQueue.run("));
    expect(applyEdit).toMatch(/await transportQueue\.run\(\(\) =>\s*!disposed && state\.synthControl === synthControl && state\.visualObj === visualObj\s*\? primeEdit\(edit\)/);

    const prime = body(ABC, "async function primeEdit(");
    expect(prime.indexOf("restoreLoop(synthControl, transport);")).toBeLessThan(prime.indexOf("if (state.visualObj !== visualObj) {"));
    expect(prime).toContain("supersededEditWasPlaying = wasPlaying;");
    expect(prime).toContain("const wasPlaying = transport.wasPlaying || supersededEditWasPlaying;");
    expect(prime.indexOf("readTransport(synthControl)")).toBeGreaterThanOrEqual(0);
    expect(prime).toMatch(/await synthControl\s*\.setTune\(/);
    expect(prime).toMatch(/const primed = await synthControl\s*\.setTune\(visualObj\[0\], true, currentSynthOptions\(\) as SynthOptions\)\s*\.then\(\s*\(\) => true,\s*\(\) => false,\s*\);/);
    expect(prime).toContain("if (primed && (wasPlaying || forcePlay)) {");

    expect(ABC).toMatch(/onEvent\(ev: NoteTimingEvent\) \{[\s\S]{0,300}if \(first && !first\.isConnected\) return;/);
    expect(body(ABC, "function wakeAudio()")).toContain("if (disposed) return;");
    expect(body(ABC, "function wakeAudio()")).toContain("resumeAudioContext(audioContext(),");
    expect(body(ABC, "function stopPlayback()")).toContain("pauseTransport(state.synthControl)");
    expect(body(ABC, "function autoplayLoading(")).toContain("!isStale(pendingAutoplay.generation)");
  });

  it("handles Style/Soundfont changes, load failures, transport status, blocked autoplay, Loop wrap, and Strudel cancel/stop", () => {
    const render = body(ABC, "async function renderAbc(");
    expect(ABC.match(/new ABCJS\.synth\.SynthController\(\)/g)).toHaveLength(1);
    expect(render).toMatch(/new ABCJS\.synth\.SynthController\(\);[\s\S]*?keepLoopLitThroughWarp\(synthControl\);[\s\S]*?synthControl\.load\(/);
    expect(render).toMatch(/trackTransport\(synthControl, [^\n]*\);\s*queueWarp\(synthControl, transportQueue, [\s\S]{0,400}?\}\);\s*synthControl\.load\(/);
    expect(render).toContain("trackTransport(synthControl, (event) => onTransportEvent(synthControl, event));");
    expect(render).toMatch(/synthControl\.load\([\s\S]*?carryWarp\(synthControl, transport\.carry\.warp/);
    expect(render).toMatch(/if \(isStale\(generation\)\) \{[\s\S]*?if \(transport\.carry\) restoreLoop\(synthControl, transport\.carry\);/);
    expect(render).toMatch(/if \(!transport\.autoplay\) \{[\s\S]*?return;\s*\}[\s\S]*?synthControl\.play\(\)/);
    expect(render).toMatch(/if \(!statusEl\.classList\.contains\("error"\)\) \{\s*setStatus\(withTransposeNote\("Click ▶ to play"\)\);/);
    expect(render).toMatch(/resumeAudioContext\(audioContext\(\), AUDIO_SETTLE_MS\)\.then\(\(running\) => \{\s*if \(!running && autoplayLoading\(synthControl\)\) \{\s*setStatus\(withTransposeNote\("Click ▶ to play"\)\);/);

    // Explicit autoplay on every renderAbc call
    const stripped = ABC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const calls = stripped.match(/[^.\w]renderAbc\((?!\s*abcNotation)/g) ?? [];
    const explicit = stripped.match(/[^.\w]renderAbc\([^)]*\{ autoplay[^}]*\}\)/g) ?? [];
    const forwarded = stripped.match(/renderAbc\(abc, preparedInput\.synthOptions, transport\)/g) ?? [];
    expect(explicit.length).toBe(2);
    expect(forwarded.length).toBe(1);
    expect(calls.length).toBe(explicit.length + forwarded.length);

    // Soundfont change resets cache AFTER wait & updates status honestly
    const sfStart = ABC.indexOf('soundFontSelect.addEventListener("change"');
    const sfFn = ABC.slice(sfStart, ABC.indexOf("\n});\n", sfStart));
    expect(sfFn).not.toContain('.then(() => setStatus("Click ▶ to play"))');
    expect(sfFn).toMatch(/if \(!control \|\| statusEl\.textContent !== LOADING_SOUNDS\) return;\s*const playing = readTransport\(control\)\.wasPlaying;\s*setStatus\(withTransposeNote\(playing \? "Playing\.\.\." : "Click ▶ to play"\)\);/);
    expect(sfFn).toContain("applySettings(resetSoundsCache)");
    expect(sfFn).not.toMatch(/resetSoundsCache\(\)/);
    expect(sfFn.indexOf("soundsCacheLooksLive(hasPrimedAudio)")).toBeLessThan(sfFn.indexOf("applySettings(resetSoundsCache)"));

    const onTransport = body(ABC, "function onTransportEvent(");
    expect(onTransport).toMatch(/if \(event\.type === "load-failed"\) void forgetFailedSounds\(\);\s*if \(disposed \|\| state\.synthControl !== control\) return;/);
    expect(onTransport).toContain("setStatus(withTransposeNote(LOAD_FAILED_STATUS), true);");
    expect(onTransport).toContain('case "paused":\n      return showTransportStatus("Paused");');
    expect(onTransport).toContain('case "finished":\n      return showTransportStatus("Finished — ▶ to play again");');
    expect(body(ABC, "function showTransportStatus(")).toContain("if (error && !statusEl.textContent?.startsWith(LOAD_FAILED_STATUS)) return;");

    // Strudel cancel/stop
    const cancel = STRUDEL.slice(STRUDEL.indexOf("app.ontoolcancelled = "));
    const cancelFn = cancel.slice(0, cancel.indexOf("\n};\n"));
    expect(cancelFn).toContain("renderGeneration++;");
    expect(cancelFn).toContain('pendingPartialCode = "";');
    expect(cancelFn).toContain("getEditor()?.stop?.();");
    expect(STRUDEL).toMatch(/if \(!started && !widgetState\.isRecording && !statusEl\.classList\.contains\("error"\)\) \{\s*setStatus\("Ready", "normal"\);/);
  });
});
