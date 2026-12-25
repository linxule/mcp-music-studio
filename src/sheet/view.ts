/**
 * @file The page. It draws the music with its players' names in the margin, lights what
 * sounds, marks what is chosen and what goes round, greys who is silent, and keeps the
 * line that is played in sight between the band and the foot.
 */
import { end, heard, press, type Heard, type Side } from "../marks/marks.js";
import { buildPage, type Page } from "../page/page.js";
import type { Score } from "../score/read.js";
import { followScrollTarget, moveToSee, stavesToSee } from "../sheet-follow.js";
import { el } from "../widget-host.js";

/** Music is drawn a little larger where there is room for it. */
const zoomFor = (width: number) => (width < 440 ? 1 : width < 860 ? 1.1 : 1.25);
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);
/** Lower than this, nobody can play on the picture. */
const LOWEST = 110;
/** Between the words in the margin of one staff. */
const NAME_ROW = 19;
const SVG = "http://www.w3.org/2000/svg";
function svg(tag: string, attrs: Record<string, string | number>, ...inside: SVGElement[]): SVGElement {
  const made = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) made.setAttribute(name, String(value));
  made.append(...inside);
  return made;
}

/** A name in the margin. `voice` is the id of the voice in the ABC. */
export interface Named { key: string; voice: string; name: string; muted: boolean; /** Muted because the listener plays it. */ yours: boolean }

interface System {
  el: HTMLElement;
  svg: SVGSVGElement;
  /** Pixels a unit of the drawing takes. */
  scale: number;
  /** Top and bottom of each staff, in units of the drawing. */
  staves: { top: number; bottom: number; voices: string[] }[];
  /** The bars in it, counted from 0. */
  bars: [first: number, last: number];
  /** Where each bar of it begins and ends. Known once somebody has asked. */
  places?: Map<number, { left: number; right: number }>;
  /** What is drawn for each staff, and, where voices share one, for each of them. Known once somebody has asked. */
  drawn?: { staves: Element[][]; voices: Map<string, Element[]> };
}

export interface Places {
  /** What scrolls. */
  scroller: HTMLElement;
  /** The band, which stays at the top; everything that goes by beneath it; and the foot, which stays at the bottom. */
  band: HTMLElement;
  room: HTMLElement;
  body: HTMLElement;
  sheet: HTMLElement;
  foot: HTMLElement;
}
export interface Presses {
  note(id: number, extend: boolean, byMouse: boolean): void;
  part(key: string): void;
  bar(index: number): void;
  /** The music was pressed in this bar, on a note or beside one. True if that was all that was meant. */
  staff(bar: number): boolean;
  /** An end of what goes round is dragged to the beginning (`from`) or the end (`to`) of a bar. */
  end(side: Side, bar: number, done: boolean): void;
}

export class SheetView {
  private page: Page = { lines: [], notes: new Map() };
  private systems: System[] = [];
  private score: Score | null = null;
  private lit: ReadonlySet<number> = new Set();
  private chosen: ReadonlySet<number> = new Set();
  private names: Named[] = [];
  private playing: System | null = null;
  /** Somebody scrolled. They are left where they are until they ask for the music again. */
  private away = false;
  /** When that was, last. */
  scrolled = -Infinity;
  private readonly still = matchMedia("(prefers-reduced-motion: reduce)");

  constructor(private readonly at: Places, private readonly on: Presses) {
    at.sheet.classList.add("page");
    at.sheet.addEventListener("pointerdown", (event) => { this.pressed = event.pointerType; }, { capture: true });
    // A click, and not a press: a finger that scrolls the page never makes one.
    at.sheet.addEventListener("click", (event) => {
      const on = event.target as Element;
      if (on.closest("button")) return;
      const box = on.closest<SVGElement>("[data-note]");
      const bar = event.shiftKey ? null : this.barUnder(event.clientX, event.clientY);
      if (bar !== null && this.on.staff(bar)) return;
      if (box) this.on.note(Number(box.dataset.note), event.shiftKey, this.byMouse(event));
    });
    // Shift-click extends our selection, not the browser's.
    at.sheet.addEventListener("mousedown", (event) => { if (event.shiftKey) event.preventDefault(); });
    const byHand = () => { this.away = true; this.scrolled = performance.now(); };
    at.scroller.addEventListener("wheel", (event) => { if (!event.ctrlKey && !event.metaKey) byHand(); }, { passive: true });
    at.scroller.addEventListener("touchmove", (event) => { if (!at.foot.contains(event.target as Node)) byHand(); }, { passive: true }); // there it drags
    at.scroller.addEventListener("keydown", (event) => { if (SCROLL_KEYS.has(event.key) && event.target === at.sheet.parentElement) byHand(); });
    at.scroller.addEventListener("pointerdown", (event) => { if (event.target === at.scroller) byHand(); }); // its scrollbar
    at.scroller.addEventListener("scroll", () => {
      // Its width is all there is: only a browser looking for the end of a long text would go further.
      if (at.scroller.scrollLeft) at.scroller.scrollLeft = 0;
      this.settle();
    }, { passive: true });
    this.words = at.foot.querySelector(".answer")!;
    // Settling changes the height of the Stage, which is one of those measured, and Safari calls that a loop. So the Stage is listened to again a picture later.
    let left = -1;
    const sizes = new ResizeObserver((all) => {
      if (at.band.offsetHeight === left && all.every((one) => one.target === at.band)) return;
      sizes.unobserve(at.band);
      this.settle();
      left = at.band.offsetHeight;
      requestAnimationFrame(() => sizes.observe(at.band));
    });
    for (const part of [at.scroller, at.band, at.body, at.foot, this.words]) sizes.observe(part);
  }

  /** What the last press was made with. */
  private pressed = "";
  /** Whether a click is that of a mouse. After a finger's tap WebKit says so too, and only the press before it tells. */
  byMouse(click: MouseEvent): boolean { return (click as PointerEvent).pointerType === "mouse" && this.pressed === "mouse"; }

  /** Pixels the engine should draw for. */
  get width(): number {
    const inside = this.at.sheet.clientWidth;
    return Math.max(240, inside) / zoomFor(inside);
  }

  /** `whole`: it is a piece, and not one that is still being written, where nothing can be pressed yet. */
  show(markup: string[], score: Score, whole = true): void {
    this.page = buildPage(markup);
    this.score = score;
    this.hushed.clear();
    this.playing = null;
    this.lit = this.chosen = new Set(); // whoever asked says again what is, by the names of this page
    const held = this.held();
    this.systems = [];
    // The engine begins a page with whatever stands over the music, which here is nothing.
    this.page.lines = this.page.lines.filter((line) => line.querySelector("path, text"));
    const rows = this.page.lines.map((line) => el("div", { className: line.querySelector(".slW") ? "system" : "words" }, line));
    this.at.sheet.replaceChildren(...rows, ...Object.values(this.ends));
    // What every light on the page is painted with.
    this.page.lines[0]?.prepend(svg("defs", {}, ...[["halo", "--sound-glow"], ["halo-yours", "--glow"]].map(([id, ink]) => svg("radialGradient", { id: id! },
      svg("stop", { offset: 0, "stop-color": `var(${ink})` }), svg("stop", { offset: 1, "stop-color": `var(${ink})`, "stop-opacity": 0 })))));
    this.measure(rows);
    if (whole) this.label();
    if (held) this.at.sheet.querySelector<HTMLElement>(held)?.focus({ preventScroll: true });
    this.goRound(null);
    this.settle();
  }

  /** The button in the margin that has the focus, for when the margin is made anew. */
  private held(): string | null {
    const now = document.activeElement;
    if (!(now instanceof HTMLElement) || !this.at.sheet.contains(now)) return null;
    return now.dataset.part ? `.part[data-part="${CSS.escape(now.dataset.part)}"]` : now.dataset.bar ? `.bar[data-bar="${now.dataset.bar}"], .part` : null;
  }

  clear(): void {
    this.page = { lines: [], notes: new Map() };
    this.systems = [];
    this.score = this.playing = null;
    this.lit = this.chosen = new Set();
    this.at.sheet.replaceChildren();
  }

  /** As music is written into it, the end of the page is the part to watch. */
  showEnd(): void {
    if (!this.away) this.at.scroller.scrollTop = this.at.scroller.scrollHeight;
  }

  // ---------------------------------------------------------------------------
  // Where things are
  // ---------------------------------------------------------------------------

  private measure(rows: HTMLElement[]): void {
    const barOf = new Map<number, number>();
    const voiceOf = new Map<number, string>();
    for (const voice of this.score!.voices) for (const note of voice.notes) {
      barOf.set(note.id, note.bar);
      voiceOf.set(note.id, voice.over === null ? voice.id : this.score!.voices[voice.over]!.id);
    }
    for (const [i, line] of this.page.lines.entries()) {
      const lines = [...line.querySelectorAll(".slW")];
      if (!lines.length) continue;
      const from = line.getBoundingClientRect();
      const scale = from.width / (Number(line.getAttribute("viewBox")?.split(/[\s,]+/)[2]) || from.width) || 1;
      const staves = lines.map((staff) => {
        const box = staff.getBoundingClientRect();
        return { top: (box.top - from.top) / scale, bottom: (box.bottom - from.top) / scale, voices: [] as string[] };
      }).sort((a, b) => a.top - b.top);
      const [bars, seen] = [new Set<number>(), new Map<string, number[]>()];
      for (const box of line.querySelectorAll<SVGElement>(":scope > rect[data-note]")) {
        const id = Number(box.dataset.note);
        if (!barOf.has(id)) continue;
        bars.add(barOf.get(id)!);
        const middle = Number(box.getAttribute("y")) + Number(box.getAttribute("height")) / 2;
        const staff = staves.reduce((best, s, k) => (Math.abs((s.top + s.bottom) / 2 - middle) < Math.abs((staves[best]!.top + staves[best]!.bottom) / 2 - middle) ? k : best), 0);
        const votes = seen.get(voiceOf.get(id)!) ?? seen.set(voiceOf.get(id)!, staves.map(() => 0)).get(voiceOf.get(id)!)!;
        votes[staff]!++;
      }
      for (const { id } of this.score!.voices) {
        const votes = seen.get(id);
        if (votes) staves[votes.indexOf(Math.max(...votes))]!.voices.push(id);
      }
      this.systems.push({ el: rows[i]!, svg: line, scale, staves, bars: [Math.min(...bars), Math.max(...bars)] });
    }
  }
  private systemOf(id: number): System | null {
    const line = this.page.notes.get(id)?.[0]?.ownerSVGElement;
    return this.systems.find((s) => s.svg === line) ?? null;
  }

  // ---------------------------------------------------------------------------
  // The margin
  // ---------------------------------------------------------------------------

  /** Who plays what. A name in the first line is a word to press, and so is the number of the bar that a later line begins with. */
  nameParts(names: Named[]): void {
    const said = (list: Named[]) => JSON.stringify(list.map((n) => [n.key, n.name]));
    const same = said(names) === said(this.names);
    const sat = this.names.some((n) => n.yours);
    this.names = names;
    if (!same) this.label();
    this.hush();
    // Whoever sits down wants to see what they are to play, wherever they had scrolled.
    if (!sat && names.some((n) => n.yours)) this.release();
  }

  /** Every name on the page, by the part it is for. */
  private said: [key: string, show: Heard["show"]][] = [];
  private label(): void {
    this.said = [];
    const held = this.held();
    for (const [i, { el: row, svg: line, scale, staves, bars }] of this.systems.entries()) {
      for (const old of row.querySelectorAll(".name, .bar")) old.remove();
      const across = (y: number) => `${((y * scale) / Math.max(1, line.getBoundingClientRect().height)) * 100}%`;
      // Somebody alone on the page need not be named on every line of it.
      for (const staff of i && staves.length < 2 ? [] : staves) {
        const here = staff.voices.flatMap((id) => this.names.filter((n) => n.voice === id));
        here.forEach((part, k) => {
          const { el: name, show } = heard(part.name);
          name.classList.add("name", ...(i ? [] : ["part"]));
          name.dataset.part = part.key;
          name.style.top = `calc(${across((staff.top + staff.bottom) / 2)} + ${(k - (here.length - 1) / 2) * NAME_ROW}px)`;
          if (i) { // the first line's is the one to stop at, and to be read out
            name.tabIndex = -1;
            name.setAttribute("aria-hidden", "true");
          }
          name.addEventListener("click", () => this.on.part(part.key));
          this.said.push([part.key, show]);
          row.append(name);
        });
      }
      if (!i || !Number.isFinite(bars[0])) continue;
      const bar = press(String(bars[0] + 1), "", `Play from bar ${bars[0] + 1}`);
      bar.classList.add("mono", "bar");
      bar.dataset.bar = String(bars[0]);
      bar.style.top = `calc(${across(staves[0]!.top)} - 40px)`;
      bar.addEventListener("click", () => { this.away = false; this.on.bar(bars[0]); });
      row.append(bar);
    }
    this.fit();
    this.hush();
    if (held) this.at.sheet.querySelector<HTMLElement>(held)?.focus({ preventScroll: true });
  }

  /** A name goes over two lines, and if a word of it is still too long for the margin, all of it is set smaller. */
  private fit(): void {
    const sizes = new Map<string, number>();
    for (const name of this.at.sheet.querySelectorAll<HTMLElement>(".name")) {
      const word = name.firstElementChild!;
      const size = sizes.get(name.dataset.part!) ?? Math.min(1, word.clientWidth / word.scrollWidth);
      sizes.set(name.dataset.part!, size);
      if (size < 1) (word as HTMLElement).style.fontSize = `${size}em`;
    }
  }

  /** The staff of a silent part is grey; where it shares its staff, its notes are. One that you play stays black, and its light is yours. */
  private hush(): void {
    const silent = new Set(this.names.filter((n) => n.muted && !n.yours).map((n) => n.voice));
    const yours = new Set(this.names.filter((n) => n.yours).map((n) => n.voice));
    for (const [key, show] of this.said) {
      const part = this.names.find((n) => n.key === key);
      if (part) show(part.yours ? "yours" : part.muted ? "silent" : "heard");
    }
    for (const system of this.systems) {
      if (!silent.size && !system.drawn) continue;
      const drawn = (system.drawn ??= this.whatIsDrawn(system));
      system.staves.forEach((staff, k) => {
        const all = staff.voices.length > 0 && staff.voices.every((id) => silent.has(id));
        for (const part of drawn.staves[k]!) part.classList.toggle("tacet", all);
      });
      for (const [id, parts] of drawn.voices) for (const part of parts) part.classList.toggle("tacet", silent.has(id));
    }
    for (const voice of this.score?.voices ?? []) {
      const player = voice.over === null ? voice.id : this.score!.voices[voice.over]!.id;
      const now = silent.has(player) ? "tacet" : yours.has(player) ? "yours" : "";
      if (now === (this.hushed.get(voice.id) ?? "")) continue;
      this.hushed.set(voice.id, now);
      for (const note of voice.notes) for (const part of this.page.notes.get(note.id)?.slice(1) ?? [])
        for (const each of [part, this.halos.get(part)]) for (const state of ["tacet", "yours"]) each?.classList.toggle(state, state === now);
    }
  }
  private readonly hushed = new Map<string, string>();

  /** Whose each thing on the page is. What reaches over several staves is nobody's, except the stems, which the engine draws in one stroke. */
  private whatIsDrawn({ svg: line, scale, staves }: System): NonNullable<System["drawn"]> {
    const out: Element[][] = staves.map(() => []);
    const voices = new Map<string, Element[]>();
    const heads = new Set<Element>([...this.page.notes.values()].flatMap((parts) => parts.slice(1)));
    const from = line.getBoundingClientRect();
    const middle = (k: number) => (staves[k]!.top + staves[k]!.bottom) / 2;
    const nearest = (y: number) => staves.reduce((best, _, k) => (Math.abs(middle(k) - y) < Math.abs(middle(best) - y) ? k : best), 0);

    const voiceOf = new Map(this.score!.voices.flatMap((v) => v.notes.map((n) => [n.id, v.over === null ? v.id : this.score!.voices[v.over]!.id])));
    const boxes = [...line.querySelectorAll<SVGElement>(":scope > rect[data-note]")].map((box) => {
      const [x, y, w, h] = ["x", "y", "width", "height"].map((name) => Number(box.getAttribute(name))) as [number, number, number, number];
      return { voice: voiceOf.get(Number(box.dataset.note)), x, y, w, h };
    });
    /** On a staff that is shared, a stem, a flag or a beam is that of the note it is with. */
    const give = (part: Element, k: number, x: number, y: number) => {
      const away = (b: (typeof boxes)[number]) => Math.max(b.x - x, x - b.x - b.w, 0) + Math.max(b.y - y, y - b.y - b.h, 0) + b.h / 1000;
      const near = staves[k]!.voices.length > 1 ? boxes.filter((b) => b.voice && staves[k]!.voices.includes(b.voice)).sort((a, b) => away(a) - away(b))[0] : undefined;
      if (!near || away(near) > 8) return void out[k]!.push(part);
      voices.set(near.voice!, [...(voices.get(near.voice!) ?? []), part]);
    };

    const loud: [part: Element, y: number][] = [];
    const sung = new Set<number>();
    for (const part of [...line.children]) {
      if (part.localName === "defs" || part.localName === "rect" || part.matches(".halo, .round, .round-wash") || heads.has(part)) continue;
      // Lines, words and slurs are placed from the lowest line of their staff.
      const base = part.localName === "g" ? Number(/^translate\([-\d.]+,\s*([-\d.]+)\)/.exec(part.getAttribute("transform") ?? "")?.[1]) : NaN;
      const own = staves.findIndex((s) => Math.abs(s.bottom - base) < 2);
      if (own >= 0) {
        out[own]!.push(part.querySelector(".slW") ?? part);
        if ([...part.querySelectorAll("text:not(.chord, .word)")].some((t) => Number(t.getAttribute("y")) > 0)) sung.add(own);
        continue;
      }
      if (part.matches(".sW")) {
        for (const d of part.getAttribute("d")!.split(/(?=M)/)) {
          const [, x, y, long] = /^M([-\d.]+)[ ,]([-\d.]+)v([-\d.]+)/.exec(d) ?? [];
          const stem = svg("path", { class: "sW", d });
          part.before(stem);
          const at = Number(y ?? 0) + Number(long ?? 0) / 2;
          give(stem, nearest(at), Number(x ?? 0), at);
        }
        part.remove();
        continue;
      }
      const box = part.getBoundingClientRect();
      const [top, bottom, x] = [(box.top - from.top) / scale, (box.bottom - from.top) / scale, ((box.left + box.right) / 2 - from.left) / scale];
      const y = (top + bottom) / 2;
      const near = nearest(y);
      if (staves.some((s, k) => k !== near && top < s.bottom && bottom > s.top)) continue;
      if (part.matches(".loud, .stroke")) loud.push([part, y]);
      else give(part, near, x, y);
    }
    // How loud it is stands under a staff, or over one that is sung.
    for (const [part, y] of loud) {
      const over = staves.findLastIndex((_, k) => middle(k) < y);
      out[over < 0 || (over < staves.length - 1 && y > staves[over]!.bottom && sung.has(over)) ? over + 1 : over]!.push(part);
    }
    return { staves: out, voices };
  }

  // ---------------------------------------------------------------------------
  // Light, choice and passages
  // ---------------------------------------------------------------------------

  light(now: ReadonlySet<number>): void {
    for (const id of this.lit) if (!now.has(id)) for (const part of this.page.notes.get(id) ?? []) {
      part.classList.remove("sounding");
      this.halos.get(part)?.classList.remove("on");
    }
    for (const id of now) if (!this.lit.has(id)) (this.page.notes.get(id) ?? []).forEach((part, k) => {
      part.classList.add("sounding", "warm");
      if (k) this.haloOf(part).classList.add("on");
    });
    const fresh = [...now].some((id) => !this.lit.has(id));
    this.lit = now;
    if (fresh) this.follow();
  }
  private readonly halos = new WeakMap<Element, SVGElement>();
  private haloOf(head: SVGElement): SVGElement {
    let halo = this.halos.get(head);
    if (!halo) {
      const [, x, y] = /translate\(([-\d.]+),([-\d.]+)\)/.exec(head.getAttribute("transform") ?? "translate(0,0)")!;
      this.halos.set(head, (halo = svg("circle", { cx: Number(x) + 3.8, cy: y!, r: 15, class: `halo ${head.classList.contains("tacet") ? "tacet" : head.classList.contains("yours") ? "yours" : ""}` })));
      head.before(halo);
    }
    return halo;
  }

  choose(ids: ReadonlySet<number>): void {
    for (const id of this.chosen) if (!ids.has(id)) for (const part of this.page.notes.get(id) ?? []) part.classList.remove("chosen");
    for (const id of ids) if (!this.chosen.has(id)) for (const part of this.page.notes.get(id) ?? []) part.classList.add("chosen");
    this.chosen = ids;
  }

  private readonly ends = { from: this.grip("from"), to: this.grip("to") };
  private grip(side: Side): HTMLButtonElement {
    const grip = end(side, {
      drag: (x, y, done) => {
        const bar = this.barAt(x, y, side);
        this.away = true; // the page waits under the hand
        if (bar !== null) this.on.end(side, bar, done);
      },
      // Pressed and not dragged, it is only in the way of a note.
      press: (clientX, clientY) => {
        grip.style.visibility = "hidden";
        document.elementFromPoint(clientX, clientY)?.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX, clientY }));
        grip.style.visibility = "";
      },
    });
    // Over the first bar stands its chord. The ends on the ruler are the same, and can be reached with a keyboard.
    if (side === "from") grip.classList.add("outside");
    grip.tabIndex = -1;
    grip.setAttribute("aria-hidden", "true");
    grip.hidden = true;
    return grip;
  }
  /** The bar that is drawn at a point on the page. */
  private barUnder(x: number, y: number): number | null {
    for (const system of this.systems) {
      const box = system.el.getBoundingClientRect(), at = (x - box.left) / system.scale;
      if (y < box.top || y > box.bottom) continue;
      for (const [bar, { left, right }] of this.barsOf(system)) if (at >= left && at <= right) return bar;
    }
    return null;
  }
  /** The bar that begins (or ends) nearest to a point on the page. */
  private barAt(x: number, y: number, side: Side): number | null {
    let [best, away] = [null as number | null, Infinity];
    for (const [i, system] of this.systems.entries()) {
      const box = system.el.getBoundingClientRect();
      // Whatever is over a line and not on the one before it belongs to it.
      if ((y < box.top && i) || (y > box.bottom && i < this.systems.length - 1)) continue;
      for (const [bar, place] of this.barsOf(system)) {
        const distance = Math.abs(box.left + (side === "from" ? place.left : place.right) * system.scale - x);
        if (distance < away) [best, away] = [bar, distance];
      }
    }
    return best;
  }

  /** What goes round is marked as with a highlighter, and wears the signs that a score would give it. */
  goRound(ids: ReadonlySet<number> | null, names: readonly [string, string] = ["", ""]): void {
    for (const sign of this.at.sheet.querySelectorAll(".round, .round-wash")) sign.remove();
    const rows = !ids?.size ? [] : this.systems.flatMap((system) => {
      const boxes = this.boxesOf(system).filter((box) => ids.has(box.id));
      return boxes.length ? [{ system, ...this.between(system, boxes) }] : [];
    });
    this.ends.from.hidden = this.ends.to.hidden = !rows.length;
    if (!rows.length) return;
    const [first, last] = [rows[0]!, rows.at(-1)!];
    first.left = this.sign(first.system, first.barred.left ? first.left : this.inkFrom(first.system, first.left) - 5.2, 1, first.barred.left);
    last.right = this.sign(last.system, last.barred.right ? last.right : last.right - 1.8, -1, last.barred.right);
    for (const { system: { svg: line, staves }, left, right } of rows)
      line.prepend(svg("rect", { class: "round-wash", x: left, width: right - left, y: staves[0]!.top - 6, height: staves.at(-1)!.bottom - staves[0]!.top + 12 }));
    for (const [side, { system, left, right }, name] of [["from", first, names[0]], ["to", last, names[1]]] as const) {
      const [grip, { staves, scale, el: row }] = [this.ends[side], system];
      grip.firstChild!.textContent = name;
      grip.style.left = `${(side === "from" ? left : right) * scale + 1}px`;
      grip.style.top = `${row.offsetTop + staves[0]!.top * scale - 24}px`;
      grip.style.height = `${(staves.at(-1)!.bottom - staves[0]!.top) * scale + 24}px`;
    }
  }
  /** The notes of a line, where they are. */
  private boxesOf({ svg: line }: System): { id: number; x: number; end: number }[] {
    return [...line.querySelectorAll<SVGElement>(":scope > rect[data-note]")].map((box) => {
      const x = Number(box.getAttribute("x"));
      return { id: Number(box.dataset.note), x, end: x + Number(box.getAttribute("width")) };
    });
  }
  /** From where the first of these notes begins to where the last ends: at the bar line, if nothing stands between it and them. */
  private between(system: System, boxes: readonly { x: number; end: number }[]): { left: number; right: number; barred: { left: boolean; right: boolean } } {
    const [from, to] = [Math.min(...boxes.map((b) => b.x)), Math.max(...boxes.map((b) => b.end))];
    const lines = [...system.svg.querySelectorAll(".bW, .bthW")].flatMap((path) => [...path.getAttribute("d")!.matchAll(/M([\d.]+)[ ,]/g)].map((m) => Number(m[1])));
    const all = this.boxesOf(system);
    const before = Math.max(...lines.filter((l) => l <= from + 2 && !all.some((b) => b.x < from - 1 && b.x > l)));
    const after = Math.min(...lines.filter((l) => l >= to - 6 && !all.some((b) => b.x > to + 1 && b.x < l)));
    const barred = { left: Number.isFinite(before), right: Number.isFinite(after) };
    return { left: barred.left ? before : from - 1, right: barred.right ? after : to + 4, barred };
  }
  private barsOf(system: System): Map<number, { left: number; right: number }> {
    if (!system.places) {
      const barOf = new Map(this.score!.voices.flatMap((v) => v.notes.map((n) => [n.id, n.bar])));
      const bars = new Map<number, ReturnType<SheetView["boxesOf"]>>();
      for (const box of this.boxesOf(system)) {
        const bar = barOf.get(box.id) ?? -1;
        bars.set(bar, [...(bars.get(bar) ?? []), box]);
      }
      system.places = new Map([...bars].map(([bar, boxes]) => [bar, this.between(system, boxes)]));
    }
    return system.places;
  }
  /** The first ink of a note, with its accidental, from about `x` on. How loud it is stands further to the left, but not in a staff. */
  private inkFrom({ svg: line, scale, staves }: System, x: number): number {
    const zero = line.getBoundingClientRect();
    const ink = [...line.querySelectorAll("path:not(.slW, .bW, .bthW, .sW, .stroke, .halo)")].map((path) => path.getBoundingClientRect())
      .filter((box) => staves.some((staff) => (box.top - zero.top) / scale < staff.bottom - 1 && (box.bottom - zero.top) / scale > staff.top + 1));
    return Math.min(x + 7, ...ink.map((box) => (box.left - zero.left) / scale).filter((left) => left > x - 1));
  }
  /**
   * The sign of a repeat, as close as print sets it: there are 8 units between a bar line and a note, 5 to its accidental, and 6 where a row begins.
   * Its thin line is the bar line at `x`. In the middle of a bar, and where a row begins, there is none, and `x` is the heavy one.
   * That is the end to take hold of, and its place is the answer.
   */
  private sign({ svg: line, staves }: System, x: number, side: 1 | -1, barred: boolean): number {
    const heavy = barred ? x - side * 2.6 : x;
    line.append(svg("g", { class: "round" },
      ...(barred ? [svg("path", { d: `M${x} ${staves[0]!.top}V${staves.at(-1)!.bottom}`, "stroke-width": 1 })] : []),
      ...staves.flatMap((staff) => [-3, 3].map((y) => svg("circle", { cx: heavy + side * (barred ? 5 : 3.1), cy: (staff.top + staff.bottom) / 2 + y, r: 1.3 })))));
    return heavy;
  }

  /** Where text can stand under each bar, from its first note to that of the next; null where a line of music has several staves. */
  underBars(): { bar: number; row: HTMLElement; left: number; room: number }[] | null {
    if (!this.systems.length || this.systems.some((s) => s.staves.length > 1)) return null;
    const barOf = new Map(this.score!.voices.flatMap((v) => v.notes.map((n) => [n.id, n.bar])));
    return this.systems.flatMap((system) => {
      const first = new Map<number, number>();
      for (const { id, x } of this.boxesOf(system)) { const bar = barOf.get(id); if (bar !== undefined) first.set(bar, Math.min(x, first.get(bar) ?? Infinity)); }
      const bars = [...first].sort((a, b) => a[1] - b[1]);
      return bars.map(([bar, x], i) => ({ bar, row: system.el, left: x * system.scale, room: (bars[i + 1] ? bars[i + 1]![1] * system.scale - 8 : system.el.clientWidth) - x * system.scale }));
    });
  }

  // ---------------------------------------------------------------------------
  // Following
  // ---------------------------------------------------------------------------

  /** The music was asked for: from here on the page goes with it again. */
  release(): void {
    this.away = false;
    this.playing = null;
    this.follow();
  }

  private follow(): void {
    const [first] = this.lit;
    const system = first === undefined ? null : this.systemOf(first);
    if (!system) return;
    const lineChanged = system !== this.playing;
    this.playing = system;
    if (this.away) return;
    this.settle();
    const { scroller, band, sheet } = this.at;
    const box = system.el.getBoundingClientRect();
    const [from, to] = [band.getBoundingClientRect().bottom, this.footTop];
    const [over, under] = [this.smallest + 8, scroller.getBoundingClientRect().bottom - to];
    if (this.near || (box.height > scroller.clientHeight - over - under && stavesToSee(system.staves, this.names))) {
      const { top, bottom } = this.rowOf(system), by = moveToSee(box.top + top, box.top + bottom, this.open.top, to);
      if (Math.abs(by) >= 1) scroller.scrollBy({ top: by, behavior: this.still.matches ? "auto" : "smooth" });
      return;
    }
    // Nothing need move while the first line is in sight with the title over it, or all that is left of the music is.
    if (box.top >= from && (system === this.systems[0] ? box : sheet.getBoundingClientRect()).bottom <= to) return;
    const origin = scroller.getBoundingClientRect().top + scroller.clientTop - scroller.scrollTop;
    const target = followScrollTarget({
      systemTop: box.top - origin - over, systemBottom: box.bottom - origin - over, scrollTop: scroller.scrollTop,
      viewHeight: scroller.clientHeight - over - under, scrollHeight: scroller.scrollHeight - over - under, lineChanged,
    });
    if (target !== null) scroller.scrollTo({ top: target, behavior: this.still.matches ? "auto" : "smooth" });
  }

  /** Bring a line of the page into the open, between the band and the foot, if it is not there. */
  reveal(row: HTMLElement): void {
    this.away = true; // whoever is at work here is left here
    const { top, bottom } = row.getBoundingClientRect();
    const by = top < this.open.top ? top - this.open.top - 8 : Math.min(top - this.open.top - 8, bottom - this.open.bottom + 8);
    if (by < 0 ? top < this.open.top : by > 0 && bottom > this.open.bottom) this.at.scroller.scrollBy({ top: by, behavior: this.still.matches ? "auto" : "smooth" });
  }
  /** What is neither beneath the band nor beneath the foot. */
  private open = { top: 0, bottom: 0 };

  /** What is open just now, which may stand over the foot. */
  private readonly words: HTMLElement;
  private get footTop(): number { return Math.min(this.at.foot.getBoundingClientRect().top, this.words.getBoundingClientRect().top); }

  /** How little the band may come to while the score goes by beneath it. */
  private smallest = 0;
  /** Somebody looks closely. */
  private get near(): boolean { return this.at.band.classList.contains("near"); }
  /** What has to be seen of a line of music where not all of it can be: from its top, in pixels. If nobody is to be seen before others, the uppermost staff. */
  private rowOf({ staves, scale, el: row }: System): { top: number; bottom: number; needs: number } {
    const see = stavesToSee(staves, this.names), [first, last] = see ?? [0, 0], next = staves[last + 1];
    // Low notes, dynamics and words hang under a staff, as far as the next.
    const [top, bottom] = [staves[first]!.top * scale - 8, !see ? staves[last]!.bottom * scale + 10 : next ? next.top * scale - 8 : row.offsetHeight];
    return { top, bottom, needs: first ? bottom - top : bottom }; // over the first there are chords
  }

  /**
   * The page scrolls as one, but the band stays: it gives way until it is small, and then
   * the rest goes by beneath it, as it does beneath the foot. Nothing here has a ground of
   * its own to hide things behind, so what is beneath is cut off instead.
   * Whoever looks closely plays on it, or reads the words on the keys: then it keeps its size,
   * and it is drawn lower from the beginning where the window has no room for it and a staff.
   */
  private settle(): void {
    const { scroller, band, room, body, foot } = this.at;
    const caption = band.offsetHeight - room.offsetHeight;
    band.style.setProperty("--most", this.near ? `${Math.max(LOWEST, scroller.clientHeight - foot.offsetHeight - caption - Math.max(0, ...this.systems.map((s) => this.rowOf(s).needs)))}px` : "none");
    const [whole, drawing, seen] = [band.offsetHeight, room.offsetHeight, scroller.clientHeight];
    const [bandAt, page, footAt] = [band.getBoundingClientRect().top, body.getBoundingClientRect(), this.footTop];
    this.smallest = drawing && !this.near ? Math.min(whole, Math.max(caption + 84, Math.min(whole * 0.62, seen * 0.3))) : whole;
    // The band stands still while the page moves up behind it, by this much so far.
    const gone = Math.max(0, bandAt + whole - page.top);
    const height = Math.min(whole, Math.max(this.smallest, whole - gone));
    band.style.setProperty("--small", drawing ? String((height - caption) / drawing) : "1");
    band.style.setProperty("--up", `${height - whole}px`);
    band.classList.toggle("over", gone > 1);
    this.open = { top: bandAt + height, bottom: foot.hidden ? bandAt + seen : footAt };
    const [over, under] = [Math.max(0, bandAt + height - page.top), foot.hidden ? 0 : Math.max(0, page.bottom - footAt)];
    body.style.clipPath = over || under ? `inset(${over || -1000}px -100vw ${under || -1000}px -100vw)` : "";
  }
}
