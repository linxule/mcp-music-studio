/**
 * @file The lanes on the page: each under its lines in the editor, turned every four cycles,
 * lit by what sounds, with its name in the margin to silence it.
 */
import { heard, type Heard } from "../marks/marks";
import type { Editor, Note } from "../strudel/engine";
import { stripsIn, type Strip, type Strips } from "./editor";
import { asHeard, litAt, MOST_LANES, PAGE, Reading, type Lane, type Page } from "./lanes";
import { muteEdit, type Edit } from "./mute";
import { Staff } from "./staff";

export interface LanesHost {
  /** The cycle that is heard now; null when nothing is. */
  cycle(): number | null;
  /** A name was pressed: change the code like this, and play that. */
  change(edit: Edit): void;
  /** What of the page's edges lies over the code, in px. */
  covered?(): { top: number; bottom: number };
  /** Another bar begins: which, from 0; or null, nothing is heard. */
  bar?(at: number | null): void;
  /** The page of lanes is another one, or some of it is heard again, or no more: the band plays from it. */
  turned?(page: Page): void;
  /** Nobody hears such a note now, whatever the code says: its sound is not there. */
  silent?(note: Note): boolean;
}

/** Space over and under a staff. CodeMirror is told a lane's whole height before it sees it, and it must be so. */
const AROUND = 14;
/** The line that says how many parts have no lane. */
const MORE_PX = 24;
/** Looking ahead for parts to come takes this long of a frame at most. */
const LOOK_MS = 8;

interface Shown { lane: Lane; el: HTMLElement; name: Heard; rest: HTMLElement; staff: Staff; height: number }

let pen: CanvasRenderingContext2D | null = null;
/** How wide a name is, in its own size. */
function emsOf(name: string): number {
  pen ??= document.createElement("canvas").getContext?.("2d") ?? null;
  if (!pen) return name.length / 2;
  pen.font = `italic 100px ${getComputedStyle(document.documentElement).getPropertyValue("--text") || "serif"}`;
  return pen.measureText(name).width / 100;
}

export class LanesView {
  private strips: Strips | null = null;
  private view: unknown = null;
  /** What was shown last. From its bar on it is what one hears. */
  reading: Reading | null = null;
  private page: Page | null = null;
  /** The page as the code has it, each kind of note on it once, and which of those are silent now. */
  private written: Page | null = null;
  private kinds: Note[] = [];
  private quiet = "";
  private readonly shown = new Map<string, Shown>();
  private frame = 0;
  private wide = 0;
  private stale = false;
  /** Before this cycle, what was there still sounds. */
  private since = 0;
  private readonly sizes = new ResizeObserver(() => this.resize());

  constructor(private readonly host: LanesHost) {}

  /** The editor to put them in: CodeMirror's own view. Another one leaves the last. */
  attach({ view, codemirror }: Pick<Editor, "view" | "codemirror">): void {
    if (view === this.view) return;
    this.clear();
    this.view = view;
    this.strips = stripsIn(view, codemirror, () => this.host.covered?.() ?? { top: 0, bottom: 0 });
    this.sizes.disconnect();
    this.sizes.observe(view.contentDOM);
  }

  /** What has been evaluated, heard from `since` on. */
  show(reading: Reading, since = 0): void {
    this.reading = reading.after(this.host.cycle() === null ? null : this.page, since);
    this.since = since;
    this.stale = true;
    this.run();
  }

  /** Something the pattern reads has changed (a fader, a tap): read the page again. */
  refresh(): void {
    this.stale = true;
    this.run();
  }

  /** The foot of the first lane in the code that plays on this page, or of the last, in the window's px; also when it is out of sight. */
  foot(which: "first" | "last"): number | null {
    const playing = new Set([...this.shown.values()].filter(({ lane }) => lane.notes.length && !lane.silent).map(({ lane }) => lane.id));
    const strips = (this.strips?.now() ?? []).filter((s) => playing.has(s.id)).sort((a, b) => a.to - b.to), strip = which === "first" ? strips[0] : strips.at(-1);
    const view = this.view as any;
    return strip ? view.documentTop + view.lineBlockAt(strip.to).bottom : null;
  }

  clear(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.reading = null;
    this.page = null;
    this.strips?.set([], "");
    this.strips?.light([]);
    this.words = "";
    this.shown.clear();
  }

  dispose(): void {
    this.clear();
    this.sizes.disconnect();
  }

  /** Runs while there is something to follow, and stops by itself. */
  run(): void {
    if (this.frame || !this.reading) return;
    const step = () => {
      this.frame = 0;
      if (this.tick()) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  private tick(): boolean {
    const { reading } = this;
    if (!reading) return false;
    // First everybody who will ever play is found, so that the page does not grow while it is read.
    if (!this.page || this.page.reading !== reading) {
      const until = performance.now() + LOOK_MS;
      while (performance.now() < until) if (!reading.ahead()) { this.turn(this.host.cycle() ?? 0); break; }
      return true;
    }
    const cycle = this.host.cycle(), from = this.page.from;
    if (this.stale || (cycle !== null && cycle >= 0 && (cycle < from || cycle >= from + PAGE))) this.turn(cycle ?? from);
    else if (this.unheard() !== this.quiet) this.hear();
    const heard = cycle !== null && cycle >= this.since ? cycle : null;
    for (const { lane, staff } of this.shown.values()) staff.light(lane, heard, this.page.from, this.wide, this.tall);
    this.lightWords(heard);
    const bar = cycle === null ? null : Math.max(0, Math.floor(cycle));
    if (bar !== this.bar) this.host.bar?.((this.bar = bar));
    return cycle !== null;
  }

  private bar: number | null = null;
  private words = "";
  /** The characters that made what sounds, at the same moment as the notes under them. */
  private lightWords(cycle: number | null): void {
    const { state, viewport } = this.view as any;
    const places = cycle === null ? [] : this.page!.lanes.flatMap((lane) => (lane.silent ? [] : litAt(lane.notes, cycle).flatMap((n) => n.places)));
    const words = `${[...new Set(places.map((p) => `${p.from} ${p.to}`))].sort().join()} ${viewport.from} ${viewport.to}`;
    if (words === this.words && state.doc === this.doc) return;
    this.words = words;
    this.doc = state.doc;
    this.strips?.light(places);
  }
  private doc: unknown = null;

  private get tall(): number { return this.wide < 480 ? 30 : 34; }

  private turn(cycle: number): void {
    this.stale = false;
    this.written = this.reading!.page(cycle);
    this.kinds = [...new Map(this.written.lanes.flatMap((lane) => lane.notes.map((n) => [`${n.sound}:${n.variant} ${n.pitch}`, n]))).values()];
    this.hear();
  }

  private unheard(): string { return this.kinds.map((n) => (this.host.silent?.(n) ? 1 : 0)).join(""); }
  private hear(): void {
    this.quiet = this.unheard();
    this.page = asHeard(this.written!, (n) => this.host.silent?.(n) ?? false);
    this.draw();
    this.host.turned?.(this.page);
  }

  private resize(): void {
    const content = (this.view as any)?.contentDOM as HTMLElement | undefined;
    const line = content?.querySelector<HTMLElement>(".cm-line");
    if (!content || !line) return;
    const style = getComputedStyle(content), own = getComputedStyle(line);
    const wide = Math.floor(content.clientWidth - [style, own].reduce((sum, s) => sum + parseFloat(s.paddingLeft) + parseFloat(s.paddingRight), 0));
    if (wide === this.wide || wide <= 0) return;
    this.wide = wide;
    if (this.page) this.draw();
  }

  private draw(): void {
    if (!this.wide) this.resize();
    const { page, strips, reading } = this;
    if (!page || !strips || !this.wide || !reading) return;
    const lanes = page.lanes.slice(0, MOST_LANES);
    let moved = lanes.length !== this.shown.size;
    for (const lane of lanes) {
      let it = this.shown.get(lane.id);
      if (!it || it.lane.name !== lane.name) this.shown.set(lane.id, (it = this.make(lane))), (moved = true);
      it.lane = lane;
      const height = Math.ceil(it.staff.draw(lane, page.from, this.wide, this.tall)) + AROUND;
      if (height !== it.height) (it.el.style.height = `${height}px`), (it.height = height), (moved = true);
      const able = !!muteEdit(reading.code, lane), { name } = it;
      if (able === name.el.disabled) delete name.el.dataset.state; // its title is another one
      name.show(lane.silent ? "silent" : "heard");
      name.el.disabled = !able;
      if (!able) name.el.title = "It plays together with others, and cannot be silenced alone";
      const rest = lane.notes.length ? "" : lane.next !== null ? `from bar ${lane.next + 1}` : lane.last !== null ? `until bar ${lane.last + 1}` : "rests";
      if (it.rest.textContent !== rest) it.rest.textContent = rest;
      it.el.classList.toggle("tacet", lane.silent);
    }
    for (const id of this.shown.keys()) if (!lanes.some((l) => l.id === id)) this.shown.delete(id), (moved = true);
    // A page turn moves nothing. New code does, and puts everything where it now belongs.
    if (moved || this.placed !== reading) this.place(lanes, reading);
    else strips.measure();
  }

  private placed: Reading | null = null;
  private readonly more = Object.assign(document.createElement("div"), { className: "many mono" });
  private place(lanes: readonly Lane[], reading: Reading): void {
    this.placed = reading;
    const code = (this.view as any).state.doc.toString() as string;
    // The text has been changed since it was evaluated: what stands somewhere stays there.
    const were = code === reading.code.text ? null : new Map(this.strips!.now().map((s) => [s.id, s]));
    this.words = "";
    const more = this.page!.lanes.length - lanes.length, end = code.trimEnd().length;
    this.more.textContent = `and ${more} more ${more > 1 ? "parts" : "part"}`;
    this.strips!.set(lanes.flatMap((lane): Strip[] => {
      const { el, height } = this.shown.get(lane.id)!, was = were?.get(lane.id);
      if (were && !was) return [];
      return [{ id: lane.id, from: was?.from ?? lane.from, to: was?.to ?? lane.to, el, height, edit: was ? was.edit : muteEdit(reading.code, lane) }];
    }).concat(more > 0 ? [{ id: "", from: end - 1, to: end, el: this.more, height: MORE_PX, edit: null }] : []), reading.code.text);
  }

  private make(lane: Lane): Shown {
    const el = document.createElement("div"), name = heard(lane.name), rest = document.createElement("span"), staff = new Staff();
    el.className = "lane";
    el.dataset.lane = lane.id;
    name.el.classList.add("name");
    name.el.style.setProperty("--ems", String(emsOf(lane.name)));
    rest.className = "rest mono";
    name.el.addEventListener("click", () => {
      const edit = this.strips?.now().find((s) => s.id === lane.id)?.edit;
      if (edit) this.host.change(edit);
    });
    el.append(name.el, rest, staff.el);
    return { lane, el, name, rest, staff, height: 0 };
  }
}
