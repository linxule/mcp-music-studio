/**
 * @file The picture of the band: its canvas, what draws on it, and what is seen of it.
 *
 * The chip draws somewhere else and the picture is copied here, so that this one stays when the
 * chip is taken away. A browser allows a page only so many at once, and a chat has a player for
 * every piece: whoever rests gives theirs back, and a browser without one gets a plain drawing.
 */
import { Camera, blend, secondsFor, shortest, shotOf, type View } from "./camera";
import type { Vec3 } from "./solids";
import { coloursFor, paletteFor } from "./ink/colours";
import { InkRenderer, type Palette, type Renderer } from "./ink/ink";
import { MOST, PlainRenderer } from "./ink/raster";
import { Pace } from "./pace";
import { placed, seenAt, type Shot } from "./ink/space";
import { pick, pressAt, solidsOf, type Hit } from "./pick";
import { lastBy, smooth } from "./playing";
import { another } from "./ensemble";
import { Scene, type Seat } from "./scene";
import type { Player } from "./stage-model";
import { wordsOf, write, type Colours, type Word } from "./words";

/** Where the music is. */
export interface Now { t: number; running: boolean; begun: boolean; /** Nothing is lit: it has not begun, or is back at its beginning. */ waiting: boolean }
/** A view given from outside: what is looked at, from where, and how many centimetres of it the picture is high. */
export interface Placing { at: string | readonly [string, "sound"] | Vec3; round?: number; down?: number; height: number; lens?: number }

/** Milliseconds: how long a hand's light takes to go, and how long a picture that nobody touches keeps the chip. */
const FADES = 260, KEEPS = 2_000, KEEPS_USED = 20_000, SOON = 120;
/** A key on the page that is narrower than this is not meant when it is pressed: the instrument is. */
const LEAST = { mouse: 5.5, touch: 9 };
const MOST_DPR = 3;
const FOOT = 22;
/** What takes longer than this (ms) to make is not made while music plays. */
const NOT_NOW = 60;

export class Picture {
  readonly canvas = document.createElement("canvas");
  camera: Camera | null = null;
  seats: readonly Seat[] = [];
  /** The view has moved, or the picture has another size. */
  onMove: () => void = () => {};
  /** The page has other colours now. */
  onStale: () => void = () => {};
  /** The player whose part somebody has taken over. What they are to play is shown; whoever else is silent shows nothing. */
  yours: string | null = null;
  /** What comes next for whoever plays along, and the letters on the keys. */
  next: ReadonlyMap<string, ReadonlySet<string>> = new Map();
  get letters(): { player: string; on: ReadonlyMap<string, string> } | null { return this.lettered; }
  set letters(on) { if (on || this.lettered) this.asked++; this.lettered = on; this.last.key = ""; }
  private lettered: { player: string; on: ReadonlyMap<string, string> } | null = null;
  /** How many pictures there have been, and whether the last one was drawn from where the camera wants to be. */
  drawn = 0;
  get arrived(): boolean { return this.way === null && !this.owed; }
  get stands(): boolean { return this.last.running && this.pace.still; }
  /** Somebody who is seen from close by is not made finely yet. */
  private coarse = false;
  /** No moving by itself, and no ways between views. */
  calm = false;
  /** Pixels for one of the page's, whatever the screen has. */
  fineness: number | null = null;

  private readonly ctx = this.canvas.getContext("2d")!;
  private scene: Scene | null = null;
  private renderer: Renderer | null = null;
  private failed = false;
  private palette: Palette | null = null;
  private colours!: Colours;
  private words = new Map<Seat, Word[]>();
  private readonly hands = new Map<string, Map<string, { down: boolean; at: number }>>();
  private way: { from: View; round: number; began: number; ms: number } | null = null;
  private shown: View | null = null;
  private given: View | null = null;
  private last = { key: "", t: 0, at: 0, begun: false, running: false };
  private used = false;
  private touched = 0;
  /** The music never waits for the picture. */
  private readonly pace = new Pace("chip");
  private owed = false;
  /** Everybody there, and nobody lit, mostly from before the music. For a machine on which the picture has to stand still while it plays. */
  private before: { picture: HTMLCanvasElement; view: View; asked: number } | null = null;
  /** How often somebody has gone elsewhere. What stands still has to be where they are now. */
  private asked = 0;

  constructor() {
    const stale = () => { this.palette = this.before = null; this.last.key = ""; this.onStale(); };
    const watch = new MutationObserver(stale), looks = { attributes: true, attributeFilter: ["class", "style", "data-theme"] };
    watch.observe(document.documentElement, looks);
    watch.observe(document.body, looks);
    for (const query of ["(prefers-color-scheme: dark)", "(forced-colors: active)"]) matchMedia?.(query).addEventListener?.("change", stale);
  }

  // ---- Who is on it ----

  setPlayers(players: readonly Player[], same: boolean): void {
    if (same && this.scene) {
      const byId = new Map(players.map((p) => [p.id, p]));
      for (const seat of this.scene.seats) { const p = byId.get(seat.player.id); if (p) this.scene.learn(seat, p); }
      this.hush();
      this.camera!.listenTo(this.scene.seats.map((s) => s.player));
      this.last.key = "";
      return;
    }
    this.hands.clear(); this.letters = null; this.shown = null; this.way = null;
    this.build(players);
  }

  /** Whoever is silenced holds still, from now on, and goes on when they are heard again. */
  private hush(): void {
    for (const seat of this.seats) { const { id, notes } = seat.player; this.scene!.hush(seat, id !== this.yours && notes.length > 0 && notes.every((n) => n.volume === 0), this.last.t); }
  }
  private build(players: readonly Player[]): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const wide = w && h ? w / h : this.scene?.wide ?? 2.5;
    this.scene = players.length ? new Scene(players, wide, this.scene) : null;
    this.seats = this.scene?.seats ?? [];
    this.words.clear();
    this.camera = this.scene && new Camera(this.seats, players, 17 + 6 * (this.scene.rows - 1));
    if (this.camera) { this.camera.aspect = wide; this.camera.solids = solidsOf(this.seats); }
    this.renderer?.show(this.scene?.things ?? [], this.scene?.corners ?? []);
    this.before = null;
    this.hush();
    this.last.key = "";
  }

  /** The canvas as large as it is on the page. */
  private fit(fine: number): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const dpr = this.fineness ?? Math.min(MOST_DPR, devicePixelRatio || 1) * (this.failed ? 1 : fine), [W, H] = [Math.round(w * dpr), Math.round(h * dpr)];
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W; this.canvas.height = H; this.last.key = "";
      // Another shape of the page: the players use the room there is.
      if (another(this.scene!.wide, w / h) && this.camera!.free) { this.build(this.seats.map((s) => s.player)); this.shown = null; this.way = null; }
    }
    // Always: the page may have been another shape for a moment, and somebody has been seated for that one.
    this.camera!.aspect = w / h;
  }

  // ---- Drawing ----

  /** What is under the hand from now on, or no longer. */
  press(player: string, key: string, down: boolean): void {
    const keys = this.hands.get(player) ?? this.hands.set(player, new Map()).get(player)!;
    keys.set(key, { down, at: performance.now() });
    this.last.key = "";
  }
  private held(player: string, now: number): Map<string, number> | undefined {
    const keys = this.hands.get(player);
    if (!keys?.size) return undefined;
    const out = new Map<string, number>();
    for (const [key, { down, at }] of keys) {
      const left = down ? 1 : 1 - smooth((now - at) / FADES);
      if (left <= 0) keys.delete(key); else out.set(key, left);
    }
    return out;
  }

  /** From here to wherever the camera is now, in one move. */
  glide(): void { this.asked++; this.setOut(); }
  private setOut(): void {
    if (!this.shown || !this.camera || this.calm) { this.way = null; return; }
    const to = this.camera.view(this.last.t, this.last.begun);
    this.way = { from: this.shown, round: shortest(this.shown, to), began: performance.now(), ms: secondsFor(this.shown, to) * 1000 };
    this.last.key = "";
  }
  /** Where a hand takes over: from what is seen now, or, for one step after another, from where the last one goes. */
  take(stepping = false): View {
    this.asked++;
    const from = this.way && !stepping ? this.shown : null;
    this.way = null; this.last.key = "";
    return from ?? (this.camera!.free ? this.shown : null) ?? this.camera!.view(this.last.t, this.last.begun);
  }

  /** Whether something moves that does not come from the music. */
  get moving(): boolean { return this.way !== null || this.coarse || this.owed || [...this.hands.values()].some((keys) => [...keys.values()].some((k) => !k.down)); }

  /** Draws the moment, if it differs from what is there. `at once`: even if a device is slow or the page rests. */
  draw({ t, running, begun, waiting }: Now, atOnce = false): void {
    const { camera, last } = this, now = performance.now();
    if (!camera || !this.canvas.clientWidth || !this.canvas.clientHeight) return;
    if (running || atOnce) this.used = true;
    const setsOut = running && !last.running && camera.tame;
    if (setsOut) camera.tame = false;
    // There is time now: a chip that was given up may show what it can.
    if (last.running && !running && this.pace.rested()) { this.failed = false; this.leave(); }
    last.running = running;
    // Somewhere else in the music, or it begins: the way there is a move and not a jump.
    const jumped = this.shown && !this.given && camera.free && (setsOut || begun !== last.begun || Math.abs(t - last.t) > 0.4);
    last.t = t; last.begun = begun;
    if (jumped && !this.way) this.setOut();
    const still = running && this.pace.still && !atOnce;
    if (still && this.before && Math.abs((this.before.picture.width * this.canvas.clientHeight) / (this.before.picture.height * this.canvas.clientWidth) - 1) > 0.02) this.before = null;
    // It stands still, and what stands there is another band or another place, or has other colours or another shape: once more, with nobody lit.
    const again = still && this.before?.asked !== this.asked;
    // The music never waits for the picture. What is left out now is owed.
    this.owed = !atOnce && !this.pace.may(now, running, still ? this.quiet(t) : 0, again);
    if (this.owed) return;
    // One picture is no way there.
    if (again) this.way = null;
    // At rest there is time to be fine.
    const fine = running && !atOnce ? this.pace.fine : 1;
    this.fit(fine);
    // In another shape of the page they stand elsewhere, and somebody else looks at them.
    const eye = this.camera!;
    [eye.alive, eye.tame] = [!this.calm && !again, camera.tame];
    let view = this.given ?? eye.view(t, begun);
    if (this.way && !this.given) { const u = (now - this.way.began) / this.way.ms; if (u >= 1) this.way = null; else view = blend(this.way.from, view, smooth(u), this.way.round); }
    const key = [t, waiting, running, this.palette ? "" : now, this.moving ? now : "", ...view.at, view.round, view.down, view.away, view.lens].join();
    if (key === last.key && !atOnce) return;
    last.key = key; last.at = now; this.touched = now;
    this.refine(shotOf(view), atOnce, running);
    const renderer = this.chip();
    if (renderer instanceof PlainRenderer) renderer.most = MOST * fine;
    renderer.canvas.width === this.canvas.width && renderer.canvas.height === this.canvas.height || Object.assign(renderer.canvas, { width: this.canvas.width, height: this.canvas.height });
    renderer.dpr = this.canvas.width / this.canvas.clientWidth;
    // The floor ends softly there too, and at the sides. A film has edges of its own, and close up the page makes them.
    renderer.foot = this.given || !eye.free ? 0 : FOOT;
    if (!this.palette) { const on = this.canvas.parentElement ?? document.body; this.palette = paletteFor(on); this.colours = coloursFor(on, this.palette); }
    this.scene!.show(renderer, t, waiting || again, again ? undefined : (player) => this.held(player, now), this.calm, this.yours);
    const shot = shotOf(view);
    renderer.draw(shot, this.palette, [view.away * (0.9 + 0.35 * view.close), (0.5 + 0.05 * view.close) / view.away]);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.drawImage(renderer.canvas, 0, 0);
    this.annotate(shot, again);
    this.drawn++;
    const moved = !this.shown || view !== this.shown;
    this.shown = view;
    if (moved) this.onMove();
    if (again || (waiting && !running && !this.given && eye.free && !this.way)) this.keep(view);
    if (!atOnce) this.spent(now, running, again);
  }
  private keep(view: View): void {
    const { width, height } = this.canvas, picture = this.before?.picture ?? document.createElement("canvas");
    Object.assign(picture, { width, height });
    picture.getContext("2d")!.drawImage(this.canvas, 0, 0);
    this.before = { picture, view, asked: this.asked };
  }
  /** No more pictures while the music goes on: then none that says somebody is playing who has stopped long ago. */
  private standStill(): void {
    // None yet of where somebody is: it is the next one.
    if (this.before?.asked !== this.asked) return;
    for (const seat of this.seats) seat.struck = NOBODY;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.drawImage(this.before.picture, 0, 0, this.canvas.width, this.canvas.height);
    this.shown = this.before.view; this.way = null;
    this.onMove();
  }
  /** For how many milliseconds nobody begins a note, however fast it is played: at most twice as fast as it is written. */
  private quiet(t: number): number {
    const next = Math.min(...this.seats.map(({ player: { notes } }) => { for (let i = Math.max(0, lastBy(notes, t + 0.1) + 1); i < notes.length; i++) if (notes[i]!.volume > 0) return notes[i]!.start; return Infinity; }));
    // After the last one that is known there may be others.
    return Number.isFinite(next) ? (next - t) * 500 : 0;
  }
  /** What a picture has cost the music (src/stage/pace.ts). A chip that holds up the page is given up, until the music rests. */
  private spent(from: number, running: boolean, asked: boolean): void {
    const { renderer } = this;
    if (!this.pace.drew(from, performance.now(), running, asked)) { this.failed = true; this.renderer = null; renderer?.free(); }
    if (this.pace.still && running) this.standStill();
  }

  private annotate(shot: Shot, still: boolean): void {
    const focus = this.camera!.focus;
    if (this.camera!.free && !this.letters) return;
    this.seats.forEach((seat, i) => {
      if (focus !== null && i !== focus) return;
      const words = this.words.get(seat) ?? this.words.set(seat, wordsOf(seat.figure)).get(seat)!;
      write(this.ctx, words, seat.now, shot, this.renderer!.dpr, this.colours, {
        close: focus !== null,
        struck: seat.struck, next: (still ? null : this.next.get(seat.player.id)) ?? NONE, letters: this.letters?.player === seat.player.id ? this.letters.on : NO_LETTERS,
      });
    });
  }

  /** Whoever is seen from close by is made finely: once the camera has arrived, because that takes a moment, and one after another, the nearest first. A picture that is asked for has it at once. */
  private refine(shot: Shot, atOnce: boolean, running: boolean): void {
    if (this.way && !atOnce) return;
    const far = (seat: Seat) => Math.hypot(...seat.heart.map((v, k) => v - shot.eye[k]!)) - 60;
    const coarse = this.seats.filter((seat) => !seat.fine && (2 * shot.lens * far(seat)) / this.canvas.clientHeight < 0.42).filter((seat) => atOnce || !running || this.scene!.takes(seat) < NOT_NOW).sort((a, b) => far(a) - far(b));
    for (const seat of atOnce ? coarse : coarse.slice(0, 1)) this.scene!.refine(seat);
    this.coarse = !atOnce && coarse.length > 1;
  }

  private chip(): Renderer & { canvas: HTMLCanvasElement } {
    if (!this.renderer) {
      const surface = document.createElement("canvas");
      try {
        if (this.failed) throw new Error("no chip");
        const made = new InkRenderer(surface);
        // Taken away: what was drawn stays, and the next picture asks for another.
        surface.addEventListener("webglcontextlost", () => { if (this.renderer === made) this.renderer = null; });
        this.renderer = made;
      } catch {
        this.failed = true;
        this.renderer = new PlainRenderer(document.createElement("canvas"));
      }
      this.pace.drawnBy(this.failed ? "plain" : "chip");
      this.renderer.show(this.scene!.things, this.scene!.corners);
    }
    return this.renderer as Renderer & { canvas: HTMLCanvasElement };
  }

  /**
   * Nothing moves. After a while the chip goes back, and while there is time those who may be looked at from
   * close by are made finely. Gives back in how many milliseconds there is something to do again; Infinity: never.
   */
  idle(): number {
    if (!this.scene || !(this.renderer instanceof InkRenderer)) return Infinity;
    const left = this.touched + (this.used ? KEEPS_USED : KEEPS) - performance.now();
    if (left <= 0) { this.leave(); return Infinity; }
    const next = this.used ? this.seats.find((s) => !s.fine) : undefined;
    if (next) this.scene.refine(next);
    return next ? SOON : left + 1;
  }
  /** The chip goes back at once. What was drawn stays. */
  leave(): void { const { renderer } = this; this.renderer = null; renderer?.free(); }
  ready(): void { this.used = true; this.touched = performance.now(); if (this.scene && this.canvas.clientWidth) this.chip(); }

  // ---- Where things are ----

  private get shot(): Shot | null { return this.shown && shotOf(this.shown); }
  private get aspect(): number { return this.canvas.width / this.canvas.height; }
  /** A point of the window in the picture: from -1 to 1, to the right and up. */
  place(x: number, y: number): readonly [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2];
  }
  private onPage(p: Vec3): { x: number; y: number; far: number } | null {
    const { shot } = this;
    if (!shot) return null;
    const [x, y, far] = seenAt(shot, this.aspect, p), r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((x + 1) / 2) * r.width, y: r.top + ((1 - y) / 2) * r.height, far };
  }

  /** What is at a point of the window. */
  hit(x: number, y: number, touch: boolean): Hit | null {
    const { shot } = this;
    if (!shot) return null;
    const [px, py] = this.place(x, y), height = this.canvas.clientHeight, hit = pick(this.seats, shot, this.aspect, px, py, ((touch ? 9 : 3) * 2) / height);
    if (!hit?.key) return hit;
    // Of a band one first goes up to somebody.
    if (this.camera!.free && this.seats.length > 1) return { seat: hit.seat, key: null };
    // Whoever has sat down there means every key, however close the strings lie to each other.
    if (hit.seat.player.id === this.yours) return hit;
    const part = hit.seat.figure.parts.find((p) => p.key === hit.key)!, rect = part.decals[0]?.rect;
    const sizes = part.mat === "cell" && rect ? [rect[2] - rect[0], rect[3] - rect[1]] : part.box.max.map((v, k) => v - part.box.min[k]!).sort((a, b) => b - a).slice(0, 2);
    const at = this.onPage(this.pointOf(hit.seat, hit.key)), onPage = at ? (Math.min(...sizes) * height) / (2 * shot.lens * at.far) : 0;
    // Too small to be meant.
    return onPage < (touch ? LEAST.touch : LEAST.mouse) ? { seat: hit.seat, key: null } : hit;
  }

  private pointOf(seat: Seat, key: string): Vec3 {
    const word = (this.words.get(seat) ?? this.words.set(seat, wordsOf(seat.figure)).get(seat)!).find((w) => w.key === key);
    return word ? placed(seat.now, word.at) : pressAt(seat, key);
  }

  /** In the window: where a player's sound is made, the top or the foot of them, or one of their keys. */
  whereIs(player: string, what: "sound" | "top" | "foot" | { key: string }): { x: number; y: number } | null {
    const seat = this.seats.find((s) => s.player.id === player);
    if (!seat || !this.shot) return null;
    if (what === "sound") return this.onPage(seat.heart);
    if (typeof what === "object") return seat.figure.parts.some((p) => p.key === what.key) ? this.onPage(this.pointOf(seat, what.key)) : null;
    const { left, right, top, bottom } = this.box(player)!;
    return { x: (left + right) / 2, y: what === "top" ? top : bottom };
  }

  /** How far to the right of the drawing's middle a player stands, in pixels of the page: now, or when the camera shows the whole band from the front. */
  footOf(player: string, atRest: boolean): number | null {
    const seat = this.seats.find((s) => s.player.id === player), { clientWidth: w, clientHeight: h } = this.canvas;
    if (!seat || !this.camera || !w || !h || (!atRest && !this.shown)) return null;
    const shot = shotOf(atRest ? this.camera.home(undefined, w / h) : this.shown!), xs = seat.outer.map((p) => seenAt(shot, w / h, p)[0]);
    return ((Math.min(...xs) + Math.max(...xs)) / 4) * w;
  }

  /** In the window: all of a player. */
  box(player: string): { left: number; top: number; right: number; bottom: number } | null {
    const all = this.seats.find((s) => s.player.id === player)?.outer.map((p) => this.onPage(p)), xs = all?.map((p) => p?.x ?? NaN), ys = all?.map((p) => p?.y ?? NaN);
    return xs && ys && this.shot ? { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) } : null;
  }

  /** Somebody else has the camera. */
  get directed(): boolean { return this.given !== null; }
  /** A view from outside, at once and until it is let go (null). */
  give(placing: Placing | null): void {
    this.last.key = ""; this.way = null;
    if (!placing || !this.camera) { this.given = null; return; }
    const { at, height, lens = 0.19 } = placing, front = this.camera.home(), seat = (id: string) => this.seats.find((s) => s.player.id === id);
    const middle = (s: Seat) => [0, 1, 2].map((k) => { const at = s.outer.map((p) => p[k]!); return (Math.min(...at) + Math.max(...at)) / 2; }) as unknown as Vec3;
    const target = typeof at === "string" ? (at === "all" ? front.at : seat(at) && middle(seat(at)!)) : typeof at[0] === "string" ? seat(at[0])?.heart : (at as Vec3);
    if (!target) throw new Error(`Nobody here is called ${String(at)}.`);
    const one = typeof at !== "string" || at !== "all";
    this.given = { at: target, round: placing.round ?? front.round, down: placing.down ?? front.down, away: height / (2 * lens), lens, close: one && height < 120 ? 1 : 0 };
  }
}
const NOBODY: Seat["struck"] = new Map();
const NONE: ReadonlySet<string> = new Set();
const NO_LETTERS: ReadonlyMap<string, string> = new Map();
