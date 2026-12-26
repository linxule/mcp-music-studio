import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_SOURCE_CHARS } from "../src/shared/input-bounds";
import { readJs } from "../src/shared/js";
import {
  describeSession,
  ingestWidgetBatch,
  newSession,
  type SessionSound,
} from "../src/shared/session";
import { STRUDEL_GUIDES } from "../src/strudel-guide";
import {
  applyCarryLine,
  CARRY_HEADROOM,
  CARRY_MAX_ROOM,
  carryRoom,
  createOwnSoundsPanel,
  createOwnSoundsSessionLog,
  findOwnNames,
  formatCarryReport,
  formatOwnSoundChangeReport,
  formatOwnSoundsNote,
  insertOwnUse,
  isAudioFile,
  isTunedForOwn,
  MAX_REPORT_NOTE_CHARS,
  midiToNoteName,
  recordingTitle,
  stripCarryLine,
} from "../src/strudel-app/own-sounds";
import type { OwnCarried, OwnListening, OwnSound, OwnSoundsApi } from "../src/strudel/types";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const soundFixture = (overrides: Partial<OwnSound> = {}): OwnSound => ({
  name: "mine",
  title: "door.wav",
  from: "file",
  seconds: 0.8,
  pitch: 48,
  cuts: [0, 0.25, 0.5, 0.75],
  line: 's("mine").slice([0, 0.25, 0.5, 0.75], "0 1 2 1")',
  shortened: false,
  ...overrides,
});

// ---------------------------------------------------------------- pure logic

describe("midiToNoteName", () => {
  it("converts MIDI numbers to scientific note names with rounding", () => {
    expect(midiToNoteName(48)).toBe("C3");
    expect(midiToNoteName(60)).toBe("C4");
    expect(midiToNoteName(69)).toBe("A4");
    expect(midiToNoteName(61)).toBe("C#4");
    expect(midiToNoteName(59.6)).toBe("C4");
    expect(midiToNoteName(60.4)).toBe("C4");
    expect(midiToNoteName(0)).toBe("C-1");
  });
});

describe("findOwnNames", () => {
  it("finds quoted own names in strings and templates, deduplicated in order", () => {
    expect(findOwnNames('s("mine*4")')).toEqual(["mine"]);
    expect(findOwnNames("s('bd [MY_BELL:2, mine] ~ my_bell')")).toEqual(["my_bell", "mine"]);
    expect(findOwnNames("s(`my_door ~ my_clap/2`)")).toEqual(["my_door", "my_clap"]);
  });

  it("ignores comments, unquoted identifiers, near-misses, and URLs", () => {
    expect(findOwnNames('// s("mine")\n/* s("my_door") */\nconst mine = 1; const my_bell = 2; s("bd")')).toEqual([]);
    expect(findOwnNames('s("miner myth my my_ RolandTR909_mine a-mine")')).toEqual([]);
    expect(findOwnNames('const url = "data:audio/wav;base64,mine_my_fake"; s("bd")')).toEqual([]);
    expect(findOwnNames('samples("https://example.com/my_pack/mine.json"); s("bd")')).toEqual([]);
  });

  it("ignores own names defined inline via samples({ ... }) while keeping other device names", () => {
    expect(findOwnNames("samples({ mine: 'data:audio/wav;base64,UklGRg==' })\ns(\"mine*4\")")).toEqual([]);
    expect(
      findOwnNames("samples({ 'my_door': { c4: 'data:audio/wav;base64,UklGRg==' } })\nstack(s(\"my_door\"), s(\"mine\"))"),
    ).toEqual(["mine"]);
  });

  it("falls back conservatively on incomplete/unparseable code", () => {
    expect(findOwnNames('stack(s("mine*4"), s("my_bell"')).toEqual(["mine", "my_bell"]);
    expect(findOwnNames('// s("mine")\ns("my_clap"')).toEqual(["my_clap"]);
  });
});

describe("isTunedForOwn", () => {
  it("detects pitched playback chains for the target sound name", () => {
    expect(isTunedForOwn('note("c3 e3").s("mine")', "mine")).toBe(true);
    expect(isTunedForOwn('note("c3 e3 g3").lpf(900).room(0.4).sound("my_bell").gain(0.8)', "my_bell")).toBe(true);
    expect(isTunedForOwn('s("mine").note("c3 e3")', "mine")).toBe(true);
    expect(isTunedForOwn('n("0 2 4").scale("C:major").s("mine")', "mine")).toBe(true);
    expect(isTunedForOwn('chord("Cm7 F7").voicing().s("my_pad")', "my_pad")).toBe(true);
    expect(isTunedForOwn('stack(note("c3 e3").s("mine"), s("bd*4"))', "mine")).toBe(true);
  });

  it("returns false for unpitched usage and when note() belongs to another layer", () => {
    expect(isTunedForOwn('s("mine*4")', "mine")).toBe(false);
    expect(isTunedForOwn('s("mine").slice(4, "0 1 2 3")', "mine")).toBe(false);
    expect(isTunedForOwn('s("mine").loopAt(2).chop(16)', "mine")).toBe(false);
    expect(isTunedForOwn('stack(note("c3 e3").s("piano"), s("mine*4"))', "mine")).toBe(false);
    expect(isTunedForOwn('note("c3 e3").s("miner")', "mine")).toBe(false);
  });
});

describe("carry-in-code helpers and MAX_SOURCE_CHARS ceiling", () => {
  const untunedLine = "samples({ mine: 'data:audio/wav;base64,UklGRg==' })";
  const tunedLine = "samples({ mine: { c4: 'data:audio/wav;base64,UklGRg==' } })";
  const otherLine = "samples({ my_bell: 'data:audio/wav;base64,AAAA' })";

  it("strips only previous generated carry lines for the target name", () => {
    const code = `${untunedLine}\n${otherLine}\ns("mine*4")`;
    expect(stripCarryLine(code, "mine")).toBe(`${otherLine}\ns("mine*4")`);
    expect(stripCarryLine(`${tunedLine}\nnote("c3 e3").s("mine")`, "mine")).toBe('note("c3 e3").s("mine")');
    // Multi-key samples() and comments stay untouched.
    const multi = "samples({ mine: 'data:audio/wav;base64,AA', my_bell: 'data:audio/wav;base64,BB' })\ns(\"mine\")";
    expect(stripCarryLine(multi, "mine")).toBe(multi);
    const commented = `// ${untunedLine}\ns("mine")`;
    expect(stripCarryLine(commented, "mine")).toBe(commented);
  });

  it("computes room capped at 48_000 and strictly below MAX_SOURCE_CHARS minus headroom", () => {
    expect(carryRoom('s("mine*4")', "mine")).toBe(CARRY_MAX_ROOM);
    const largeCode = "a".repeat(MAX_SOURCE_CHARS - 10_000);
    expect(carryRoom(largeCode, "mine")).toBe(10_000 - CARRY_HEADROOM);
    // Existing carry line for the same name does not eat into its own replacement room.
    const withOldCarry = `samples({ mine: 'data:audio/wav;base64,${"A".repeat(40_000)}' })\n${largeCode}`;
    expect(carryRoom(withOldCarry, "mine")).toBe(10_000 - CARRY_HEADROOM);
    // Clamps to 0 when code is already near the ceiling.
    expect(carryRoom("a".repeat(MAX_SOURCE_CHARS - 100), "mine")).toBe(0);
  });

  it("prepends the carry line and never exceeds MAX_SOURCE_CHARS", () => {
    expect(applyCarryLine('s("mine*4")', "mine", untunedLine)).toBe(`${untunedLine};\ns("mine*4")`);
    expect(applyCarryLine(`${untunedLine}\nnote("c3 e3").s("mine")`, "mine", tunedLine)).toBe(
      `${tunedLine};\nnote("c3 e3").s("mine")`,
    );
    expect(applyCarryLine("", "mine", untunedLine)).toBe(untunedLine);

    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: MAX_SOURCE_CHARS }),
        fc.boolean(),
        (bodyLen, hadExisting) => {
          const body = "x".repeat(bodyLen);
          const existing = hadExisting ? `samples({ mine: 'data:audio/wav;base64,${"A".repeat(2000)}' })\n` : "";
          const code = existing + body;
          const room = carryRoom(code, "mine");
          expect(room).toBeGreaterThanOrEqual(0);
          expect(room).toBeLessThanOrEqual(CARRY_MAX_ROOM);
          if (room > 0) {
            const generated = "s".repeat(room);
            expect(applyCarryLine(code, "mine", generated).length).toBeLessThanOrEqual(MAX_SOURCE_CHARS);
          }
        },
      ),
    );
  });
});

describe("insertOwnUse", () => {
  const sound = soundFixture();

  it("puts the starter line when code is empty or whitespace", () => {
    expect(insertOwnUse("", null, sound)).toEqual({
      from: 0,
      to: 0,
      insert: sound.line,
      next: sound.line,
    });
    expect(insertOwnUse("   \n\t ", { from: 2, to: 2 }, sound)).toEqual({
      from: 0,
      to: 6,
      insert: sound.line,
      next: sound.line,
    });
  });

  it('inserts s("<name>") at the cursor or replaces the selection when code is non-empty', () => {
    expect(insertOwnUse('stack(s("bd*4"), )', { from: 17, to: 17 }, sound)).toEqual({
      from: 17,
      to: 17,
      insert: 's("mine")',
      next: 'stack(s("bd*4"), s("mine"))',
    });
    expect(insertOwnUse('s("bd")', { from: 0, to: 7 }, sound)).toEqual({
      from: 0,
      to: 7,
      insert: 's("mine")',
      next: 's("mine")',
    });
    expect(insertOwnUse('s("bd")\n', null, sound).next).toBe('s("bd")\ns("mine")');
  });
});

describe("model-context formatting", () => {
  it("returns empty string when nothing is held and code uses no unheld own names", () => {
    expect(formatOwnSoundsNote([], 's("bd*4")')).toBe("");
    expect(formatOwnSoundsNote([], "samples({ mine: 'data:audio/wav;base64,AA' })\ns(\"mine\")")).toBe("");
  });

  it("describes held sounds and missing own names within hard caps", () => {
    const note = formatOwnSoundsNote([soundFixture()], 's("mine*4")');
    expect(note).toContain("own sounds on the listener's device: mine");
    expect(note).toContain('file "door.wav"');
    expect(note).toContain("0.8 s");
    expect(note).toContain("pitched C3");
    expect(note).toContain("4 cuts");
    expect(note).toContain("starter:");
    expect(note.length).toBeLessThanOrEqual(MAX_REPORT_NOTE_CHARS);

    const missingOnly = formatOwnSoundsNote([], 's("mine*4")');
    expect(missingOnly).toBe('uses "mine", which is not held here: a knock stands in');

    const both = formatOwnSoundsNote([soundFixture()], 'stack(s("mine"), s("my_bell"))');
    expect(both).toContain("own sounds on the listener's device: mine");
    expect(both).toContain('uses "my_bell", which is not held here: a knock stands in');

    // Oversize: 20 sounds with long titles and lines stay strictly bounded (≤ 8 shown, ≤ 600 chars).
    const many = Array.from({ length: 20 }, (_, i) =>
      soundFixture({
        name: i === 0 ? "mine" : `my_sound_${i}`,
        title: `long_recording_title_${i}_${"x".repeat(80)}.wav`,
        line: `s("my_sound_${i}").slice([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7], "0 1 2 3 4 5 6 7")`,
      }),
    );
    const bounded = formatOwnSoundsNote(many, 's("my_missing")');
    expect(bounded.length).toBeLessThanOrEqual(MAX_REPORT_NOTE_CHARS);
    expect(bounded).toMatch(/\(\+\d+ more\)/);
    expect(bounded).not.toContain("my_sound_9");
  });

  it("formats add/remove and carry reports cleanly without verbatim base64", () => {
    const added = formatOwnSoundChangeReport([soundFixture()], []);
    expect(added).toContain("The listener loaded their own sound mine");
    expect(added).toContain('Use s("mine")');

    const recorded = formatOwnSoundChangeReport([soundFixture({ from: "microphone", title: "Recording, 14:32" })], []);
    expect(recorded).toContain("The listener recorded their own sound mine");

    const removed = formatOwnSoundChangeReport([], ["my_bell"]);
    expect(removed).toContain('let go of their own sound "my_bell"');

    const carried = formatCarryReport("mine", 12_288);
    expect(carried).toBe("Strudel widget: carried 'mine' in the code (12 kB)");
    expect(carried).not.toContain("data:audio");
  });

  it("identifies audio files and formats recording titles", () => {
    expect(isAudioFile({ type: "audio/wav", name: "x" })).toBe(true);
    expect(isAudioFile({ type: "", name: "clip.flac" })).toBe(true);
    expect(isAudioFile({ type: "image/png", name: "photo.png" })).toBe(false);
    expect(isAudioFile({ type: "text/plain", name: "notes.txt" })).toBe(false);
    expect(recordingTitle(new Date(2026, 0, 1, 9, 5))).toBe("Recording, 09:05");
  });
});

// ------------------------------------------------------ DOM & controller tests

class StubNode extends EventTarget {
  children: Array<StubNode | StubText> = [];
  parentNode: StubNode | null = null;
  id = "";
  className = "";
  hidden = false;
  open = false;
  title = "";
  value = "";
  files: File[] | null = null;
  dataset: Record<string, string> = {};
  style: Record<string, string> & { setProperty(k: string, v: string): void } = Object.assign(
    {} as Record<string, string>,
    { setProperty(this: Record<string, string>, k: string, v: string) { this[k] = v; } },
  );
  attrs = new Map<string, string>();
  clicked = 0;
  focused = 0;
  private ownText = "";

  classList = {
    add: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const n of names) set.add(n);
      this.className = [...set].join(" ");
    },
    remove: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const n of names) set.delete(n);
      this.className = [...set].join(" ");
    },
    contains: (name: string) => this.className.split(/\s+/).includes(name),
    toggle: (name: string, force?: boolean) => {
      const has = this.classList.contains(name);
      const want = force ?? !has;
      if (want) this.classList.add(name);
      else this.classList.remove(name);
      return want;
    },
  };

  constructor(public readonly tagName: string) {
    super();
  }

  get textContent(): string {
    if (this.children.length === 0) return this.ownText;
    return this.children.map((c) => c.textContent).join("");
  }

  set textContent(v: string) {
    this.children = [];
    this.ownText = v ?? "";
  }

  get firstChild(): StubNode | StubText | null {
    return this.children[0] ?? null;
  }

  get lastChild(): StubNode | StubText | null {
    return this.children[this.children.length - 1] ?? null;
  }

  append(...nodes: Array<StubNode | StubText | string>): void {
    for (const node of nodes) {
      const child = typeof node === "string" ? new StubText(node) : node;
      child.parentNode = this;
      this.children.push(child);
    }
  }

  replaceChildren(...nodes: Array<StubNode | StubText | string>): void {
    this.children = [];
    this.ownText = "";
    this.append(...nodes);
  }

  replaceChild(next: StubNode | StubText, old: StubNode | StubText): StubNode | StubText {
    const idx = this.children.indexOf(old);
    if (idx >= 0) {
      next.parentNode = this;
      this.children[idx] = next;
    }
    return old;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
    if (name === "hidden") this.hidden = true;
    if (name === "id") this.id = value;
    if (name === "class") this.className = value;
    if (name.startsWith("data-")) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
      this.dataset[key] = value;
    }
  }

  getAttribute(name: string): string | null {
    if (name === "id") return this.id || null;
    if (name === "class") return this.className || null;
    return this.attrs.get(name) ?? null;
  }

  toggleAttribute(name: string, force?: boolean): boolean {
    const has = this.attrs.has(name);
    const want = force ?? !has;
    if (want) this.setAttribute(name, "");
    else this.attrs.delete(name);
    return want;
  }

  click(): void {
    this.clicked++;
    this.dispatchEvent(new Event("click"));
  }

  focus(): void {
    this.focused++;
  }

  getBoundingClientRect() {
    return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
  }

  checkVisibility(): boolean {
    return !this.hidden;
  }

  querySelectorAll(selector: string): StubNode[] {
    const hits: StubNode[] = [];
    const matches = (node: StubNode): boolean => {
      if (selector.startsWith("#")) return node.id === selector.slice(1);
      if (selector.startsWith(".")) return node.classList.contains(selector.slice(1));
      const attrMatch = /^(\w+)\[([^\]=]+)(?:="([^"]*)")?\]$/.exec(selector);
      if (attrMatch) {
        const [, tag, attr, val] = attrMatch;
        if (node.tagName.toLowerCase() !== tag!.toLowerCase()) return false;
        const got = node.getAttribute(attr!);
        return val === undefined ? got !== null : got === val;
      }
      return node.tagName.toLowerCase() === selector.toLowerCase();
    };
    const walk = (node: StubNode) => {
      for (const child of node.children) {
        if (child instanceof StubNode) {
          if (matches(child)) hits.push(child);
          walk(child);
        }
      }
    };
    walk(this);
    return hits;
  }

  querySelector(selector: string): StubNode | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

class StubText {
  parentNode: StubNode | null = null;
  constructor(public textContent: string) {}
}

function installStubDom() {
  const doc = {
    documentElement: new StubNode("html"),
    fonts: { add() {} },
    createElement: (tag: string) => new StubNode(tag),
    createElementNS: (_ns: string, tag: string) => new StubNode(tag),
    createTextNode: (text: string) => new StubText(text),
  };
  vi.stubGlobal("FontFace", class { async load() {} });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("getComputedStyle", () => ({ position: "static" }));
  return doc;
}

function makeFakeOwnApi(options: {
  initial?: OwnSound[];
  kept?: boolean;
  canListen?: boolean;
  restorePromise?: Promise<OwnSound[]>;
  onAdd?: (title: string, audio: ArrayBuffer | AudioBuffer, from: string) => OwnSound | Promise<OwnSound>;
  onCarry?: (name: string, room: number, opts?: { tuned?: boolean }) => OwnCarried | null;
  onListen?: (opts?: OwnListening) => Promise<ArrayBuffer>;
} = {}) {
  const map = new Map<string, OwnSound>((options.initial ?? []).map((s) => [s.name, s]));
  const listeners = new Set<() => void>();
  const notify = () => { for (const fn of [...listeners]) fn(); };
  let restoreCalls = 0;
  const standInCalls: string[][] = [];
  const carryCalls: Array<{ name: string; room: number; tuned?: boolean }> = [];
  const listenCalls: Array<OwnListening | undefined> = [];

  const api: OwnSoundsApi = {
    restore: vi.fn(() => {
      restoreCalls++;
      if (options.restorePromise) {
        return options.restorePromise.then((list) => {
          for (const s of list) map.set(s.name, s);
          notify();
          return [...map.values()];
        });
      }
      notify();
      return Promise.resolve([...map.values()]);
    }),
    list: () => [...map.values()],
    has: (name) => map.has(name.toLowerCase()),
    add: vi.fn(async (title, audio, from) => {
      const made = options.onAdd
        ? await options.onAdd(title, audio, from)
        : soundFixture({
            name: map.has("mine") ? `my_${title.replace(/\..*$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "_") || "sound"}` : "mine",
            title,
            from,
          });
      map.set(made.name, made);
      notify();
      return { ...made, kept: options.kept ?? true };
    }),
    remove: vi.fn(async (name) => {
      map.delete(name.toLowerCase());
      notify();
    }),
    standIn: vi.fn((names) => {
      const arr = [...names];
      standInCalls.push(arr);
      const missing = arr.filter((n) => !map.has(n.toLowerCase()));
      if (!missing.length) return null;
      return missing.length === 1
        ? `"${missing[0]}" is a sound from the device where this piece was made. A plain knock or tone plays in its place; load a sound of your own as "${missing[0]}" to replace it.`
        : `${missing.map((n) => `"${n}"`).join(", ")} are sounds from the device where this piece was made. Plain knocks and tones play in their place.`;
    }),
    carry: vi.fn((name, room, opts) => {
      carryCalls.push({ name, room, tuned: opts?.tuned });
      if (options.onCarry) return options.onCarry(name, room, opts);
      if (!map.has(name)) return null;
      return { line: `samples({ ${name}: 'data:audio/wav;base64,${"A".repeat(100)}' })`, rate: 22_050 };
    }),
    listen: vi.fn(async (opts) => {
      listenCalls.push(opts);
      if (options.onListen) return options.onListen(opts);
      return new ArrayBuffer(16);
    }),
    canListen: () => options.canListen ?? true,
    onChange(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
  };
  return { api, map, notify, standInCalls, carryCalls, listenCalls, restoreCalls: () => restoreCalls };
}

describe("tactile UI (createOwnSoundsPanel & controls visibility)", () => {
  it("hides the own-sounds region until engine is ready and always on watch-only pages", async () => {
    installStubDom();
    const { buildControls } = await import("../src/pattern/controls");
    const status = new StubNode("span");
    const last = new StubNode("footer");
    const controls = buildControls({ status: status as unknown as HTMLElement, last: last as unknown as HTMLElement }, () => {});
    const own = controls.own as unknown as StubNode;

    expect(own.hidden).toBe(true);
    controls.show({ ready: true });
    expect(own.hidden).toBe(true); // engine.own not usable yet
    controls.show({ ownSounds: true });
    expect(own.hidden).toBe(false);
    controls.show({ watchPage: true });
    expect(own.hidden).toBe(true); // watch-only page shows nothing
  });

  it("mounts the stable E2E DOM contract, repaints after restore, and handles use / carry / remove", async () => {
    installStubDom();
    const mount = new StubNode("div");
    const dropTarget = new StubNode("main");
    let code = "";
    let selection: { from: number; to: number } | null = null;
    const reports: string[] = [];
    const sessionLists: SessionSound[][] = [];

    const panel = createOwnSoundsPanel({
      mount: mount as unknown as HTMLElement,
      dropTarget: dropTarget as unknown as HTMLElement,
      getCode: () => code,
      getSelection: () => selection,
      applyEdit({ from, to, insert }) {
        code = code.slice(0, from) + insert + code.slice(to);
      },
      reportToModel: (t) => reports.push(t),
      onSessionSounds: (list) => sessionLists.push(list),
      watchPage: false,
      reportDebounceMs: 20,
    });

    // Verify stable E2E contract elements.
    const details = mount.querySelector("#own-sounds")!;
    const fileInput = mount.querySelector("#own-file")!;
    const loadBtn = mount.querySelector("#own-load")!;
    const recordBtn = mount.querySelector("#own-record")!;
    const levelEl = mount.querySelector("#own-level")!;
    const shelf = mount.querySelector("#own-shelf")!;
    const notice = mount.querySelector("#own-notice")!;
    expect(details.tagName).toBe("details");
    expect(details.open).toBe(false);
    expect(fileInput.getAttribute("type")).toBe("file");
    expect(fileInput.getAttribute("accept")).toBe("audio/*,.wav,.mp3,.m4a,.ogg,.flac");
    expect(fileInput.hidden).toBe(true);
    expect(loadBtn.textContent).toBe("Load a sound");
    expect(recordBtn.textContent).toBe("Record a sound");
    expect(levelEl.tagName).toBe("span");
    expect(shelf.tagName).toBe("ul");
    expect(notice.getAttribute("role")).toBe("status");
    expect(notice.getAttribute("aria-live")).toBe("polite");

    // Clicking #own-load triggers hidden #own-file click.
    loadBtn.click();
    expect(fileInput.clicked).toBe(1);

    // Attach engine with restored sound + no microphone support.
    const door = soundFixture();
    const fake = makeFakeOwnApi({
      canListen: false,
      restorePromise: Promise.resolve([door]),
    });
    panel.attach(fake.api);
    await panel.prepareFor('s("bd*4")');

    // Microphone button stays hidden when !canListen().
    expect(recordBtn.hidden).toBe(true);
    // Restore did not emit a spurious "listener loaded" report.
    expect(reports).toEqual([]);
    expect(sessionLists.at(-1)).toHaveLength(1);

    // Shelf renders the restored row with name in <code>, title, duration, pitch, cuts.
    const rows = shelf.querySelectorAll("li[data-own]");
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.getAttribute("data-own")).toBe("mine");
    expect(row.querySelector("code")!.textContent).toBe("mine");
    expect(row.textContent).toContain("door.wav");
    expect(row.textContent).toContain("0.8 s");
    expect(row.textContent).toContain("C3");
    expect(row.textContent).toContain("4 cuts");

    // `.own-use` on empty code writes the starter line.
    row.querySelector(".own-use")!.click();
    expect(code).toBe(door.line);

    // `.own-use` on non-empty code inserts s("<name>") at the cursor/selection.
    code = 'stack(s("bd*4"), )';
    selection = { from: 17, to: 17 };
    row.querySelector(".own-use")!.click();
    expect(code).toBe('stack(s("bd*4"), s("mine"))');

    // `.own-carry` detects tuned vs untuned, prepends carry line, shows an honest notice, and reports size only (no base64).
    code = 'note("c3 e3").s("mine")';
    row.querySelector(".own-carry")!.click();
    expect(fake.carryCalls.at(-1)).toMatchObject({ name: "mine", tuned: true });
    expect(code.startsWith("samples({ mine: 'data:audio/wav;base64,")).toBe(true);
    expect(code.endsWith('\nnote("c3 e3").s("mine")')).toBe(true);
    const carryNotice = mount.querySelector("#own-notice")!.textContent;
    expect(carryNotice).toMatch(/Carried "mine" in the code \(~\d+ kB\)/);
    expect(carryNotice).toContain("travels with the code");
    expect(carryNotice).toMatch(/live session.*AI reads it/i);
    expect(carryNotice).toContain("share links");
    expect(reports.at(-1)).toMatch(/^Strudel widget: carried 'mine' in the code \(\d+ kB\)$/);
    expect(reports.at(-1)).not.toContain("base64");

    // Carrying again replaces the previous carry line rather than duplicating it.
    row.querySelector(".own-carry")!.click();
    expect(code.match(/samples\(\{ mine:/g)).toHaveLength(1);

    // `.own-remove` removes the sound and updates the shelf.
    row.querySelector(".own-remove")!.click();
    await vi.waitFor(() => expect(shelf.querySelectorAll("li[data-own]")).toHaveLength(0));
    expect(sessionLists.at(-1)).toEqual([]);

    panel.dispose();
  });

  it("shows plain notices on carry-too-long, add error, kept=false (once), and stand-ins (once per distinct sentence)", async () => {
    installStubDom();
    const mount = new StubNode("div");
    const dropTarget = new StubNode("main");
    let code = 's("my_bell*4")';
    const panel = createOwnSoundsPanel({
      mount: mount as unknown as HTMLElement,
      dropTarget: dropTarget as unknown as HTMLElement,
      getCode: () => code,
      getSelection: () => null,
      applyEdit({ from, to, insert }) { code = code.slice(0, from) + insert + code.slice(to); },
      reportToModel: vi.fn(),
      onSessionSounds: vi.fn(),
      watchPage: false,
    });
    const notice = mount.querySelector("#own-notice")!;
    let failAdd = false;
    const fake = makeFakeOwnApi({
      kept: false,
      onAdd(title, _audio, from) {
        if (failAdd) throw new Error(`"${title}" cannot be read as sound here.`);
        return soundFixture({ name: fake.map.has("mine") ? "my_second" : "mine", title, from: from as OwnSound["from"] });
      },
      onCarry: () => null,
    });
    panel.attach(fake.api);

    // Stand-in shown once per distinct sentence.
    await panel.prepareFor('s("my_bell*4")');
    expect(notice.textContent).toContain('"my_bell" is a sound from the device');
    notice.textContent = "cleared by user";
    await panel.prepareFor('s("my_bell*4")'); // same sentence → not repeated
    expect(notice.textContent).toBe("cleared by user");
    // Different missing sound → shown.
    await panel.prepareFor('s("mine*4")');
    expect(notice.textContent).toContain('"mine" is a sound from the device');

    // Inline samples() needs no stand-in; stale stand-in clears.
    await panel.prepareFor("samples({ mine: 'data:audio/wav;base64,AA' })\ns(\"mine*4\")");
    expect(notice.textContent).toBe("");

    // File add error goes to #own-notice and never throws.
    failAdd = true;
    const fileInput = mount.querySelector("#own-file")!;
    fileInput.files = [{ name: "letter.pdf", type: "application/pdf", arrayBuffer: async () => new ArrayBuffer(4) } as unknown as File];
    fileInput.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(notice.textContent).toContain('"letter.pdf" cannot be read'));

    // Successful add with kept=false shows the "gone when this page closes" warning ONCE.
    failAdd = false;
    fileInput.files = [{ name: "door.wav", type: "audio/wav", arrayBuffer: async () => new ArrayBuffer(8) } as unknown as File];
    fileInput.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(notice.textContent).toContain("gone when this page closes"));

    fileInput.files = [{ name: "bell.wav", type: "audio/wav", arrayBuffer: async () => new ArrayBuffer(8) } as unknown as File];
    fileInput.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(mount.querySelectorAll("li[data-own]")).toHaveLength(2));
    expect(notice.textContent).toBe(""); // warning was not repeated

    // carry returning null leaves code untouched and explains plainly.
    const beforeCode = code;
    mount.querySelector(".own-carry")!.click();
    expect(code).toBe(beforeCode);
    expect(notice.textContent).toContain("too long to carry");

    panel.dispose();
  });

  it("guards .own-use against pushing code past MAX_SOURCE_CHARS", async () => {
    installStubDom();
    const mount = new StubNode("div");
    const dropTarget = new StubNode("main");
    // Trim to exactly MAX_SOURCE_CHARS - 5 so inserting `s("mine")` (9 chars) overflows by 4 chars.
    let code = `//${"x".repeat(MAX_SOURCE_CHARS - 7)}`;
    expect(code.length).toBe(MAX_SOURCE_CHARS - 5);
    const applyEdit = vi.fn(({ from, to, insert }: { from: number; to: number; insert: string }) => {
      code = code.slice(0, from) + insert + code.slice(to);
    });
    const panel = createOwnSoundsPanel({
      mount: mount as unknown as HTMLElement,
      dropTarget: dropTarget as unknown as HTMLElement,
      getCode: () => code,
      getSelection: () => ({ from: code.length, to: code.length }),
      applyEdit,
      reportToModel: vi.fn(),
      onSessionSounds: vi.fn(),
      watchPage: false,
    });
    const fake = makeFakeOwnApi({ restorePromise: Promise.resolve([soundFixture()]) });
    panel.attach(fake.api);
    await panel.prepareFor('s("bd*4")');

    const before = code;
    mount.querySelector(".own-use")!.click();
    expect(applyEdit).not.toHaveBeenCalled();
    expect(code).toBe(before);
    expect(code.length).toBe(MAX_SOURCE_CHARS - 5);
    expect(mount.querySelector("#own-notice")!.textContent).toContain('does not fit inside the code limit');

    panel.dispose();
  });

  it("handles drag-and-drop highlight for audio files and ignores non-audio drags", async () => {
    installStubDom();
    const mount = new StubNode("div");
    const dropTarget = new StubNode("main");
    const panel = createOwnSoundsPanel({
      mount: mount as unknown as HTMLElement,
      dropTarget: dropTarget as unknown as HTMLElement,
      getCode: () => "",
      getSelection: () => null,
      applyEdit: vi.fn(),
      reportToModel: vi.fn(),
      onSessionSounds: vi.fn(),
      watchPage: false,
    });
    const fake = makeFakeOwnApi();
    panel.attach(fake.api);

    // Non-audio drag (e.g. text selection inside editor): ignored, no highlight, no preventDefault.
    const textOver = Object.assign(new Event("dragover", { cancelable: true }), {
      dataTransfer: { items: [{ kind: "string", type: "text/plain" }], dropEffect: "none" },
    });
    dropTarget.dispatchEvent(textOver);
    expect(dropTarget.classList.contains("own-drop")).toBe(false);
    expect(textOver.defaultPrevented).toBe(false);

    // Audio dragover highlights and sets dropEffect=copy.
    const audioOver = Object.assign(new Event("dragover", { cancelable: true }), {
      dataTransfer: { items: [{ kind: "file", type: "audio/wav" }], dropEffect: "none" },
    });
    dropTarget.dispatchEvent(audioOver);
    expect(dropTarget.classList.contains("own-drop")).toBe(true);
    expect(audioOver.defaultPrevented).toBe(true);

    // Dropping a non-audio file is ignored; dropping an audio file adds it and clears highlight.
    const nonAudioDrop = Object.assign(new Event("drop", { cancelable: true }), {
      dataTransfer: { files: [{ name: "readme.md", type: "text/markdown", arrayBuffer: async () => new ArrayBuffer(4) }] },
    });
    dropTarget.dispatchEvent(nonAudioDrop);
    expect(fake.api.add).not.toHaveBeenCalled();

    const audioDrop = Object.assign(new Event("drop", { cancelable: true }), {
      dataTransfer: { files: [{ name: "clap.wav", type: "audio/wav", arrayBuffer: async () => new ArrayBuffer(8) }] },
    });
    dropTarget.dispatchEvent(audioDrop);
    expect(dropTarget.classList.contains("own-drop")).toBe(false);
    await vi.waitFor(() => expect(mount.querySelectorAll("li[data-own]")).toHaveLength(1));
    expect(mount.querySelector("li[data-own]")!.textContent).toContain("clap.wav");

    panel.dispose();
  });

  it("records from the microphone with level needle, supports early Stop via AbortController, and always cleans up", async () => {
    installStubDom();
    const mount = new StubNode("div");
    const dropTarget = new StubNode("main");
    let reduced = false;
    const panel = createOwnSoundsPanel({
      mount: mount as unknown as HTMLElement,
      dropTarget: dropTarget as unknown as HTMLElement,
      getCode: () => "",
      getSelection: () => null,
      applyEdit: vi.fn(),
      reportToModel: vi.fn(),
      onSessionSounds: vi.fn(),
      watchPage: false,
      prefersReducedMotion: () => reduced,
    });

    let listenOpts: OwnListening | undefined;
    let resolveListen!: (buf: ArrayBuffer) => void;
    const fake = makeFakeOwnApi({
      canListen: true,
      onListen: (opts) =>
        new Promise<ArrayBuffer>((resolve) => {
          listenOpts = opts;
          resolveListen = resolve;
          opts?.until?.addEventListener("abort", () => resolve(new ArrayBuffer(32)), { once: true });
        }),
    });
    panel.attach(fake.api);

    const recordBtn = mount.querySelector("#own-record")!;
    const levelEl = mount.querySelector("#own-level")!;
    expect(recordBtn.hidden).toBe(false);
    expect(recordBtn.textContent).toBe("Record a sound");

    // Start recording.
    recordBtn.click();
    expect(recordBtn.textContent).toBe("Stop");
    expect(recordBtn.getAttribute("aria-pressed")).toBe("true");
    expect(listenOpts?.seconds).toBe(8);
    expect(listenOpts?.until).toBeInstanceOf(AbortSignal);

    // Level updates drive #own-level transform; prefers-reduced-motion quantizes steps.
    listenOpts?.onLevel?.(0.62);
    expect(levelEl.style.transform).toBe("scaleX(0.62)");
    reduced = true;
    listenOpts?.onLevel?.(0.62);
    expect(levelEl.style.transform).toBe("scaleX(0.5)");

    // Clicking Stop aborts `until`, adds recording with from="microphone", resets UI.
    recordBtn.click();
    expect(listenOpts?.until?.aborted).toBe(true);
    await vi.waitFor(() => expect(recordBtn.textContent).toBe("Record a sound"));
    expect(recordBtn.getAttribute("aria-pressed")).toBe("false");
    expect(levelEl.style.transform).toBe("scaleX(0)");
    expect(fake.api.add).toHaveBeenCalledWith(expect.stringMatching(/^Recording, \d{2}:\d{2}$/), expect.any(ArrayBuffer), "microphone");
    expect(mount.querySelectorAll("li[data-own]")).toHaveLength(1);
    void resolveListen;

    panel.dispose();
  });

  it("debounces and deduplicates add/remove reports, and never blocks forever on a stalled restore()", async () => {
    vi.useFakeTimers();
    installStubDom();
    const mount = new StubNode("div");
    const dropTarget = new StubNode("main");
    const reports: string[] = [];
    const panel = createOwnSoundsPanel({
      mount: mount as unknown as HTMLElement,
      dropTarget: dropTarget as unknown as HTMLElement,
      getCode: () => "",
      getSelection: () => null,
      applyEdit: vi.fn(),
      reportToModel: (t) => reports.push(t),
      onSessionSounds: vi.fn(),
      watchPage: false,
      reportDebounceMs: 500,
      restoreTimeoutMs: 100,
    });

    // Hanging restore() resolves prepareFor after restoreTimeoutMs without blocking forever.
    const fake = makeFakeOwnApi({
      restorePromise: new Promise(() => {}),
    });
    panel.attach(fake.api);
    const prep = panel.prepareFor('s("mine*4")');
    await vi.advanceTimersByTimeAsync(100);
    await prep;
    expect(mount.querySelector("#own-notice")!.textContent).toContain('"mine" is a sound from the device');

    // Burst add + remove within debounce window cancels out.
    await fake.api.add("temp.wav", new ArrayBuffer(4), "file");
    await fake.api.remove("mine");
    await vi.advanceTimersByTimeAsync(500);
    expect(reports).toEqual([]);

    // Adding two sounds coalesces into one debounced report.
    await fake.api.add("door.wav", new ArrayBuffer(4), "file");
    await fake.api.add("bell.wav", new ArrayBuffer(4), "file");
    expect(reports).toEqual([]);
    await vi.advanceTimersByTimeAsync(500);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain("mine");
    expect(reports[0]).toContain("my_bell");

    // Removing a sound reports cleanly; dispose cancels any pending timer.
    await fake.api.remove("my_bell");
    await vi.advanceTimersByTimeAsync(500);
    expect(reports).toHaveLength(2);
    expect(reports[1]).toContain('let go of their own sound "my_bell"');

    await fake.api.remove("mine");
    panel.dispose();
    await vi.advanceTimersByTimeAsync(500);
    expect(reports).toHaveLength(2);
  });

  it("renders nothing on watch pages while still restoring and standing in", async () => {
    installStubDom();
    const mount = new StubNode("div");
    const dropTarget = new StubNode("main");
    const panel = createOwnSoundsPanel({
      mount: mount as unknown as HTMLElement,
      dropTarget: dropTarget as unknown as HTMLElement,
      getCode: () => 's("mine*4")',
      getSelection: () => null,
      applyEdit: vi.fn(),
      reportToModel: vi.fn(),
      onSessionSounds: vi.fn(),
      watchPage: true,
    });
    expect(mount.children).toHaveLength(0);

    const fake = makeFakeOwnApi();
    panel.attach(fake.api);
    await panel.prepareFor('s("mine*4")');
    expect(fake.restoreCalls()).toBe(1);
    expect(fake.standInCalls).toEqual([["mine"]]);
    panel.dispose();
  });

  it("F5: resolves prepareFor quietly when disposed while restore() is still pending", async () => {
    installStubDom();
    const mount = new StubNode("div");
    const dropTarget = new StubNode("main");
    const panel = createOwnSoundsPanel({
      mount: mount as unknown as HTMLElement,
      dropTarget: dropTarget as unknown as HTMLElement,
      getCode: () => 's("mine*4")',
      getSelection: () => null,
      applyEdit: vi.fn(),
      reportToModel: vi.fn(),
      onSessionSounds: vi.fn(),
      watchPage: false,
      restoreTimeoutMs: 5000,
    });

    let resolveRestore!: (list: OwnSound[]) => void;
    const fake = makeFakeOwnApi({
      restorePromise: new Promise<OwnSound[]>((resolve) => {
        resolveRestore = resolve;
      }),
    });
    panel.attach(fake.api);

    // Start prepareFor while restore is pending, then dispose before restore resolves.
    const pending = panel.prepareFor('s("mine*4")');
    panel.dispose();
    resolveRestore([]);

    await expect(pending).resolves.toBeUndefined();
    expect(fake.standInCalls).toEqual([]);
    expect(mount.querySelector("#own-notice")!.textContent).toBe("");
  });

  it("F6: does not log an empty initial list on session join, while logging held joins and later removals", async () => {
    installStubDom();
    const sent: SessionSound[][] = [];
    const sync = createOwnSoundsSessionLog((list) => sent.push(list));
    const door: SessionSound = {
      name: "mine",
      title: "door.wav",
      seconds: 0.8,
      pitch: 48,
      cuts: 4,
      from: "file",
      line: 's("mine")',
    };

    // Empty screen joining a session sends nothing (and repeated empty publishes stay silent).
    sync.reset([]);
    sync.publish([]);
    expect(sent).toEqual([]);

    // Adding then removing a sound publishes both transitions.
    sync.publish([door]);
    sync.publish([]);
    expect(sent).toEqual([[door], []]);

    // Joining a session when this screen already holds sounds logs them at once.
    sent.length = 0;
    sync.reset([door]);
    expect(sent).toEqual([[door]]);
    sync.publish([]);
    expect(sent).toEqual([[door], []]);

    // End-to-end two-screen state transition with createOwnSoundsPanel + SessionData:
    // Screen 1 holds `mine`; Screen 2 joins with no sounds and must not make describeSession
    // claim the listener let go of `mine`.
    const data = newSession("abcdefghijklmnop", 0);
    let seq1 = 0;
    let seq2 = 0;
    const mount1 = new StubNode("div");
    const drop1 = new StubNode("main");
    const sync1 = createOwnSoundsSessionLog((list) => {
      ingestWidgetBatch(data, [{ n: ++seq1, t: "sounds", list }], 1000, "screen-1");
    });
    const panel1 = createOwnSoundsPanel({
      mount: mount1 as unknown as HTMLElement,
      dropTarget: drop1 as unknown as HTMLElement,
      getCode: () => 's("mine*4")',
      getSelection: () => null,
      applyEdit: vi.fn(),
      reportToModel: vi.fn(),
      onSessionSounds: (list) => sync1.publish(list),
      watchPage: false,
    });
    const api1 = makeFakeOwnApi({ restorePromise: Promise.resolve([soundFixture()]) });
    panel1.attach(api1.api);
    await panel1.prepareFor('s("mine*4")');
    sync1.reset(panel1.sessionSounds());
    expect(describeSession(data, 1500)).toContain('Own sounds on the listener\'s device now: "mine"');
    data.readSeq = data.seq;

    const mount2 = new StubNode("div");
    const drop2 = new StubNode("main");
    const screen2Events: SessionSound[][] = [];
    const sync2 = createOwnSoundsSessionLog((list) => {
      screen2Events.push(list);
      ingestWidgetBatch(data, [{ n: ++seq2, t: "sounds", list }], 2000, "screen-2");
    });
    const panel2 = createOwnSoundsPanel({
      mount: mount2 as unknown as HTMLElement,
      dropTarget: drop2 as unknown as HTMLElement,
      getCode: () => 's("mine*4")',
      getSelection: () => null,
      applyEdit: vi.fn(),
      reportToModel: vi.fn(),
      onSessionSounds: (list) => sync2.publish(list),
      watchPage: false,
    });
    // Screen 2 joins before restore and then restores an empty IndexedDB.
    sync2.reset(panel2.sessionSounds());
    const api2 = makeFakeOwnApi({ restorePromise: Promise.resolve([]) });
    panel2.attach(api2.api);
    await panel2.prepareFor('s("mine*4")');

    expect(screen2Events).toEqual([]);
    const afterSecondJoin = describeSession(data, 2500);
    expect(afterSecondJoin).toContain('Own sounds on the listener\'s device now: "mine"');
    expect(afterSecondJoin).not.toContain("let go of");

    // When Screen 1 actually removes `mine`, the empty list IS logged and reported.
    await api1.api.remove("mine");
    const afterRealRemove = describeSession(data, 3000);
    expect(afterRealRemove).not.toContain("Own sounds on the listener's device now:");
    expect(afterRealRemove).toContain('let go of their own sound "mine"');

    panel1.dispose();
    panel2.dispose();
  });
});

describe("F2: applyCarryLine terminates with a semicolon so following expressions stay separate", () => {
  const CARRIED_UNTUNED = "samples({ mine: 'data:audio/wav;base64,UklGRiQAAABXQVZF' })";
  const CARRIED_TUNED = "samples({ mine: { c4: 'data:audio/wav;base64,UklGRiQAAABXQVZF' } })";

  it.each([
    ["parenthesised pattern", '(s("mine*4"))'],
    ["bracketed pattern", '[s("mine"), s("bd")][0]'],
    ["template literal", "`mine`"],
    ["tagged/multiline expression", '(\n  stack(s("mine"), s("bd*4"))\n)'],
  ])("parses as 2 top-level statements in acorn for %s", (_label, body) => {
    const carried = applyCarryLine(body, "mine", CARRIED_UNTUNED);
    const { program } = readJs(carried);
    expect(program, `expected valid JS:\n${carried}`).not.toBeNull();
    expect(program!.body).toHaveLength(2);
    expect(program!.body[0]!.type).toBe("ExpressionStatement");
    expect(program!.body[1]!.type).toBe("ExpressionStatement");
    expect(findOwnNames(carried)).toEqual([]);
  });

  it("stays idempotent across repeated carry calls and strips both bare and semicolon forms", () => {
    const body = '(s("mine*4"))';
    const once = applyCarryLine(body, "mine", CARRIED_UNTUNED);
    const twice = applyCarryLine(once, "mine", CARRIED_UNTUNED);
    expect(twice).toBe(once);
    expect(twice.match(/samples\(\{/g)).toHaveLength(1);
    expect(twice).not.toContain(";;");
    expect(readJs(twice).program?.body).toHaveLength(2);

    const preTerminated = applyCarryLine(body, "mine", `${CARRIED_UNTUNED};`);
    expect(preTerminated).toBe(once);

    expect(stripCarryLine(`${CARRIED_UNTUNED}\n${body}`, "mine")).toBe(body);
    expect(stripCarryLine(`${CARRIED_UNTUNED};\n${body}`, "mine")).toBe(body);
    expect(stripCarryLine(`${CARRIED_TUNED}\n${body}`, "mine")).toBe(body);
    expect(stripCarryLine(`${CARRIED_TUNED};\n${body}`, "mine")).toBe(body);
  });

  it("documents carried data:audio URIs in the Strudel sounds guide", () => {
    expect(STRUDEL_GUIDES.sounds).toContain("data:audio/...");
    expect(STRUDEL_GUIDES.sounds).toMatch(/keep that line as it is/i);
    expect(STRUDEL_GUIDES.sounds).not.toContain("…(N chars)");
  });
});
