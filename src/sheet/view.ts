/** @file The page in its scroller: draws it, lights what sounds, marks what is chosen, and keeps the playing line in sight. */
import { buildPage, type Page } from "../page/page.js";
import { USER_SCROLL_GRACE_MS, followScrollTarget } from "../sheet-follow.js";

/** Music is drawn a little larger where there is room for it. */
const zoomFor = (width: number) => (width < 520 ? 1 : width < 900 ? 1.1 : 1.25);
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

export class SheetView {
  private page: Page = { lines: [], notes: new Map() };
  private lit: ReadonlySet<number> = new Set();
  private chosen: ReadonlySet<number> = new Set();
  private line: SVGSVGElement | null = null;
  private scrolledAt = -Infinity;
  private readonly still = matchMedia("(prefers-reduced-motion: reduce)");

  constructor(private readonly sheet: HTMLElement, private readonly scroller: HTMLElement, onPick: (id: number, extend: boolean, byMouse: boolean) => void) {
    sheet.classList.add("page");
    // A click, and not a press: a finger that scrolls the page never makes one.
    sheet.addEventListener("click", (event) => {
      const box = (event.target as Element).closest<SVGElement>("[data-note]");
      if (box) onPick(Number(box.dataset.note), event.shiftKey, (event as PointerEvent).pointerType === "mouse");
    });
    // Shift-click extends our selection, not the browser's.
    sheet.addEventListener("mousedown", (event) => { if (event.shiftKey) event.preventDefault(); });
    const byHand = () => { this.scrolledAt = performance.now(); };
    scroller.addEventListener("wheel", byHand, { passive: true });
    scroller.addEventListener("touchmove", byHand, { passive: true });
    scroller.addEventListener("keydown", (event) => { if (SCROLL_KEYS.has(event.key)) byHand(); });
    scroller.addEventListener("pointerdown", (event) => { if (event.target === scroller) byHand(); }); // its scrollbar
  }

  /** Pixels the engine should draw for. */
  get width(): number {
    const style = getComputedStyle(this.scroller);
    const inside = this.scroller.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return Math.max(240, inside) / zoomFor(inside);
  }
  private get userIsScrolling(): boolean { return performance.now() - this.scrolledAt < USER_SCROLL_GRACE_MS; }

  show(markup: string[]): void {
    this.page = buildPage(markup);
    this.sheet.replaceChildren(...this.page.lines);
    this.line = null;
    const [lit, chosen] = [this.lit, this.chosen];
    this.lit = this.chosen = new Set();
    this.light(lit);
    this.choose(chosen);
  }

  clear(...instead: Node[]): void {
    this.page = { lines: [], notes: new Map() };
    this.lit = this.chosen = new Set();
    this.sheet.replaceChildren(...instead);
  }

  /** As music is written into it, the end of the page is the part to watch. */
  showEnd(): void {
    if (!this.userIsScrolling) this.scroller.scrollTop = this.scroller.scrollHeight;
  }

  light(now: ReadonlySet<number>): void {
    this.mark(this.lit, now, "sounding");
    const fresh = [...now].some((id) => !this.lit.has(id));
    this.lit = now;
    if (fresh) this.follow();
  }

  choose(ids: ReadonlySet<number>): void {
    this.mark(this.chosen, ids, "chosen");
    this.chosen = ids;
  }

  private mark(before: ReadonlySet<number>, after: ReadonlySet<number>, name: string): void {
    for (const id of before) if (!after.has(id)) for (const part of this.page.notes.get(id) ?? []) part.classList.remove(name);
    for (const id of after) if (!before.has(id)) for (const part of this.page.notes.get(id) ?? []) part.classList.add(name);
  }

  private follow(): void {
    const [first] = this.lit;
    const line = first === undefined ? null : this.page.notes.get(first)?.[0]?.ownerSVGElement;
    if (!line) return;
    const lineChanged = line !== this.line;
    this.line = line;
    if (this.userIsScrolling) return;
    const box = line.getBoundingClientRect();
    const origin = this.scroller.getBoundingClientRect().top + this.scroller.clientTop - this.scroller.scrollTop;
    const top = followScrollTarget({
      systemTop: box.top - origin, systemBottom: box.bottom - origin, scrollTop: this.scroller.scrollTop,
      viewHeight: this.scroller.clientHeight, scrollHeight: this.scroller.scrollHeight, lineChanged,
    });
    if (top !== null) this.scroller.scrollTo({ top, behavior: this.still.matches ? "auto" : "smooth" });
  }
}
