/**
 * @file The ABC under the bars that it makes, to be read there and to be written there. It is a view: the text
 * is in the one text box, which has the keyboard, the selection, the undoing and every way of typing that a
 * system knows. That box lies unseen where the caret is drawn, so that a page scrolls to where somebody writes
 * and a phone does not cover it. What a press or a drag in here chooses, it chooses there.
 *
 * For music on one staff. With more of them there is no room for this, and the text is shown as a whole.
 */
import type { Score } from "../score/read.js";
import { el } from "../widget-host.js";
import { cellsOf, placeOf, type Cell } from "./cells.js";
import { moving } from "./timeline.js";
import type { SheetView } from "./view.js";

/** This part of the bars may be cut short until somebody is in them. */
const CUT_SHORT = 1 / 8;

/** Milliseconds: so long after a press another may belong to it, and the two are a double click. */
const AGAIN = 500;

/** `room` is for its letters. `wide` is all that a press may hit: as far as the next bar. */
interface Shown { cell: Cell; el: HTMLElement; row: HTMLElement; left: number; room: number; wide: number }

export class UnderBars {
  private abc = "";
  private shown: Shown[] = [];
  private live: Cell[] = [];
  private readonly caret = el("i", { className: "caret" });
  /** A line of the text that belongs to no bar, for as long as the caret is in it. */
  private readonly line = el("pre", { className: "cell line" });

  constructor(private readonly at: { view: SheetView; sheet: HTMLElement; editor: HTMLTextAreaElement; scroller: HTMLElement }, private readonly select: (from: number, to: number) => void) {
    // Whoever has a key under the finger is not about to press again.
    at.editor.addEventListener("keydown", () => { this.still = 0; });
    for (const type of ["selectionchange", "focusin", "focusout"]) document.addEventListener(type, () => this.moved());
    // A finger may only be scrolling; it presses when it has been lifted.
    let pressed = false;
    at.sheet.addEventListener("pointerdown", (event) => {
      pressed = event.pointerType === "mouse" && !event.button && Boolean(this.under(event));
      if (pressed) this.press(event);
    });
    // The text box has the focus, and keeps it, though the page may have moved under the press by now.
    document.addEventListener("mousedown", (event) => { if (pressed) event.preventDefault(); pressed = false; });
    at.sheet.addEventListener("click", (event) => {
      if (!this.under(event)) return;
      event.stopImmediatePropagation();
      if (!at.view.byMouse(event)) this.press(event);
    }, { capture: true });
    at.sheet.addEventListener("dblclick", (event) => {
      const at = this.offsetAt(event);
      if (at === null) return;
      const { value } = this.at.editor, word = /[^\s|]*$/.exec(value.slice(0, at))![0].length;
      this.choose(at - word, at + /^[^\s|]*/.exec(value.slice(at))![0].length);
    });
  }

  /** Under this page. False: there is no room for it. */
  draw(score: Score): boolean {
    const [cells, places] = [cellsOf(score), this.at.view.underBars()];
    this.clear();
    if (!places || !cells.length || new Set(cells.map((c) => c.voice)).size > 1) return false;
    this.abc = score.abc;
    this.at.sheet.classList.add("written");
    for (const [i, { bar, row, left, room }] of places.entries()) {
      const cell = cells.find((c) => c.bar === bar);
      if (!cell) continue;
      const text = el("pre", { className: "cell" });
      row.append(text);
      const next = places[i + 1];
      this.shown.push({ cell, el: text, row, left, room, wide: next?.row === row ? next.left - left : room });
    }
    this.moved();
    return this.shown.filter(({ el: text }) => text.scrollWidth > text.clientWidth + 1).length <= this.shown.length * CUT_SHORT;
  }
  private choose(from: number, to: number): void {
    this.wrote = performance.now();
    this.select(from, to);
  }
  /** Somebody wants to write: where they were, if that was in a bar, or else in the first. */
  begin(): void {
    const { selectionStart: from, selectionEnd: to } = this.at.editor;
    if ("line" in placeOf(this.at.editor.value, this.live, to)) this.choose(this.live[0]!.start, this.live[0]!.start);
    else this.choose(from, to);
  }
  clear(): void {
    this.at.sheet.classList.remove("written");
    for (const { el: text } of this.shown) text.remove();
    for (const part of [this.caret, this.line]) part.remove();
    this.shown = this.live = [];
    CSS.highlights?.delete("picked");
  }

  /** The text as it is now, which may be ahead of the page, with what is chosen in it. */
  write(): void {
    const { value, selectionStart: from, selectionEnd: to } = this.at.editor, { was } = this;
    if (value !== was.value || from !== was.from || to !== was.to) { this.was = { value, from, to }; this.wrote = performance.now(); }
    if (!this.shown.length) return;
    const now = moving(this.abc, value, to);
    this.live = this.shown.map(({ cell }) => ({ ...cell, start: now(cell.start, false), end: now(cell.end, true) }));
    const here = document.activeElement === this.at.editor, place = placeOf(value, this.live, to);
    const inBar = "cell" in place ? this.live.indexOf(place.cell) : -1;
    this.shown.forEach(({ el: text, left, room, wide, row }, i) => {
      const cell = this.live[i]!, active = here && i === inBar;
      say(text, value.slice(cell.start, active && "beyond" in place && place.beyond ? place.beyond.end : cell.end));
      text.classList.toggle("here", active);
      // Spaces before the first note stand before it here too.
      const from = left - spaces(text) * letter(text);
      // Whoever presses beside the letters means this bar as well.
      text.style.minWidth = `${wide + left - from}px`;
      text.style.maxWidth = active ? "" : `${wide + left - from}px`;
      text.style.borderRightWidth = `${wide - room}px`;
      text.style.left = `${active ? Math.max(0, Math.min(from, row.clientWidth - text.offsetWidth)) : from}px`;
    });
    // What is pressed stays on the page meanwhile, or the browser makes no click of it.
    if (!here || !("line" in place)) this.line.remove();
    else {
      say(this.line, value.slice(place.line.start, place.line.end));
      this.line.style.left = "";
      const { sheet } = this.at, next = this.shown.find((_, i) => this.live[i]!.start > place.line.start)?.row ?? null;
      if ((next ? next.previousElementSibling : sheet.lastElementChild) !== this.line) sheet.insertBefore(this.line, next);
    }
    const home = !here ? null : "line" in place ? { text: this.line, start: place.line.start } : { text: this.shown[inBar]!.el, start: place.cell.start };
    this.pick(from, to);
    this.caret.remove();
    if (!home) return;
    // Beside nothing, it stands at the beginning.
    const box = home.text.getBoundingClientRect(), at = rangeIn(home.text, to - home.start, to - home.start).getBoundingClientRect();
    this.caret.style.left = `${(at.height ? at.left : box.left) - box.left}px`;
    this.caret.style.visibility = from === to ? "" : "hidden";
    home.text.append(this.caret);
    const { scroller, editor } = this.at, page = scroller.getBoundingClientRect();
    // Of a text that is longer than the page, the part with the caret is seen.
    const beyond = this.caret.getBoundingClientRect().right - this.at.sheet.getBoundingClientRect().right;
    if (beyond > 0) home.text.style.left = `${(parseFloat(home.text.style.left) || 0) - beyond}px`;
    const caret = this.caret.getBoundingClientRect();
    editor.style.left = `${caret.left - page.left}px`;
    editor.style.top = `${caret.top - page.top + scroller.scrollTop}px`;
    editor.style.height = `${caret.height}px`;
  }
  /** Whatever has changed, the line that somebody writes in is in sight, with its music. */
  moved(): void {
    this.write();
    clearTimeout(this.soon);
    // A browser scrolls to a text box by its own lights, and has the last word if one does not wait for it.
    const wait = Math.max(50, this.still - performance.now());
    if (wait === Infinity) return;
    // Whoever has scrolled since is not fetched back until they write again.
    this.soon = setTimeout(() => { if (this.row && this.at.view.scrolled < this.wrote) this.at.view.reveal(this.row); }, wait);
  }
  private soon: ReturnType<typeof setTimeout> | undefined;
  /** Until when the page stands still, so that nothing moves away from under a mouse: while it is down, and as long as it may come down again. */
  private still = 0;
  /** When somebody has last written, or gone somewhere in the text; and what there was then. */
  private wrote = 0;
  private was = { value: "", from: 0, to: 0 };
  /** What the caret is in: a line of music, or of the text that has none. */
  get row(): HTMLElement | null { return this.line.isConnected ? this.line : this.shown.find((s) => s.el.matches(".here"))?.row ?? null; }
  private pick(from: number, to: number): void {
    CSS.highlights?.set("picked", new Highlight(...(from === to ? [] : this.rangesOf([{ start: from, end: to }]))));
  }
  /** Where stretches of the text are seen. */
  rangesOf(spans: readonly { start: number; end: number }[]): Range[] {
    return spans.flatMap(({ start, end }) => this.shown.flatMap(({ el: text }, i) => {
      const cell = this.live[i]!, [from, to] = [Math.max(start, cell.start), Math.min(end, cell.end)];
      return from < to ? [rangeIn(text, from - cell.start, to - cell.start)] : [];
    }));
  }

  // ---------------------------------------------------------------------------

  private under({ clientX, clientY }: MouseEvent): HTMLElement | null {
    return this.shown.length ? document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>(".cell") ?? null : null;
  }
  /** The place in the text that a point on the page is nearest to. */
  private offsetAt(event: MouseEvent): number | null {
    const text = this.under(event);
    if (!text) return null;
    const i = this.shown.findIndex((s) => s.el === text);
    const { value, selectionEnd } = this.at.editor;
    const start = i < 0 ? value.lastIndexOf("\n", selectionEnd - 1) + 1 : this.live[i]!.start, many = text.firstChild?.textContent?.length ?? 0;
    for (let k = 0; k < many; k++) {
      const { left, right } = rangeIn(text, k, k + 1).getBoundingClientRect();
      if (event.clientX < (left + right) / 2) return start + k;
    }
    return start + many;
  }
  private press(event: MouseEvent): void {
    const at = this.offsetAt(event);
    if (at === null) return;
    const { editor } = this.at, anchor = event.shiftKey ? (editor.selectionStart === at ? editor.selectionEnd : editor.selectionStart) : at;
    const choose = (to: number) => this.choose(Math.min(anchor, to), Math.max(anchor, to));
    if (event.type === "pointerdown") { this.still = Infinity; clearTimeout(this.soon); }
    choose(at);
    if (event.type !== "pointerdown") return;
    const drag = (moved: PointerEvent) => { const to = this.offsetAt(moved); if (to !== null) choose(to); };
    const stop = new AbortController();
    addEventListener("pointermove", drag, { signal: stop.signal });
    for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => { stop.abort(); this.still = performance.now() + AGAIN; this.moved(); }, { signal: stop.signal });
  }
}

/** The text is the first thing in it; the caret may come after. A line that is broken inside a bar goes on here with a sign for it, as long as the break. */
function say(at: HTMLElement, text: string): void {
  const now = text.replaceAll("\n", "\u21b5");
  if (!at.firstChild) at.append("");
  if (at.firstChild!.textContent !== now) at.firstChild!.textContent = now;
}
function rangeIn(at: HTMLElement, from: number, to: number): Range {
  const range = new Range(), text = at.firstChild!, most = text.textContent!.length;
  range.setStart(text, Math.min(most, Math.max(0, from)));
  range.setEnd(text, Math.min(most, Math.max(0, to)));
  return range;
}
const spaces = (at: HTMLElement) => /^ */.exec(at.firstChild!.textContent!)![0].length;
let wide = 0;
const letter = (at: HTMLElement): number => (wide ||= (() => { const probe = el("span", { text: "0".repeat(20) }); at.append(probe); const { width } = probe.getBoundingClientRect(); probe.remove(); return width / 20; })());
