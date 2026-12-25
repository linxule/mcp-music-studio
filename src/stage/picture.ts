/**
 * @file The picture of the band: its canvas, what draws on it, and what is seen of it.
 *
 * The chip draws somewhere else and the picture is copied here, so that this one stays when the
 * chip is taken away. A browser allows a page only so many at once, and a chat has a player for
 * every piece: whoever rests gives theirs back, and a browser without one gets a plain drawing, which is
 * made away from the page and is there a little later. So is whatever goes wrong with a chip.
 */
import { Camera, blend, secondsFor, shortest, shotOf, type View } from "./camera";
import type { Vec3 } from "./solids";
import { coloursFor, paletteFor } from "./ink/colours";
import { InkRenderer, NoChip, type Palette } from "./ink/ink";
import { PlainRenderer } from "./ink/raster";
import { Pace, WHILE_IT_PLAYS, inPortions } from "./pace";
import { placed, seenAt, seenBy, type Shot } from "./ink/space";
import { pick, pressAt, solidsOf, type Hit } from "./pick";
import { smooth } from "./playing";
import { another } from "./ensemble";
import { Scene, seating, type Seat, type Seating } from "./scene";
import type { Player } from "./stage-model";
import { wordsOf, write, type Colours, type Word } from "./words";

/** Where the music is. */
export interface Now { t: number; running: boolean; begun: boolean; /** Nothing is lit: it has not begun, or is back at its beginning. */ waiting: boolean }
/** A view given from outside: what is looked at, from where, and how many centimetres of it the picture is high. */
export interface Placing { at: string | readonly [string, "sound"] | Vec3; round?: number; down?: number; height: number; lens?: number }

/** Milliseconds: how long a hand's light takes to go, and how long a picture that nobody touches keeps the chip. */
const FADES = 260, KEEPS = 2_000, KEEPS_USED = 20_000;
/** A key on the page that is narrower than this is not meant when it is pressed: the instrument is. */
const LEAST = { mouse: 5.5, touch: 9 };
const MOST_DPR = 3;
const FOOT = 22;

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
  set letters(on) { this.lettered = on; this.last.key = NEVER; }
  private lettered: { player: string; on: ReadonlyMap<string, string> } | null = null;
  /** How many pictures there have been, and whether the last one was drawn from where the camera wants to be. */
  drawn = 0;
  get arrived(): boolean { return this.way === null && !this.owed && !this.coming; }
  /** Somebody who is seen from close by is not made finely yet. */
  private coarse = false;
  /** No moving by itself, and no ways between views. */
  calm = false;
  /** Pixels for one of the page's, whatever the screen has. */
  fineness: number | null = null;

  private readonly ctx = this.canvas.getContext("2d")!;
  private scene: Scene | null = null;
  private renderer: InkRenderer | PlainRenderer | null = null;
  /** Why no chip draws: there was none just now, or there is none at all. */
  private without: "now" | "ever" | null = null;
  private palette: Palette | null = null;
  private colours!: Colours;
  private words = new Map<Seat, Word[]>();
  private readonly hands = new Map<string, Map<string, { down: boolean; at: number }>>();
  private way: { from: View; round: number; began: number; ms: number } | null = null;
  private shown: View | null = null;
  private given: View | null = null;
  private last = { key: NEVER, t: 0, begun: false, running: false };
  private used = false;
  private touched = 0;
  /** The music never waits for the picture: one that is left out is owed, and one that is drawn somewhere else is coming. */
  private readonly pace = new Pace();
  private owed = false;
  private coming = false;
  private complained = false;

  constructor() {
    const stale = () => { this.palette = null; this.last.key = NEVER; this.onStale(); };
    const watch = new MutationObserver(stale), looks = { attributes: true, attributeFilter: ["class", "style", "data-theme"] };
    watch.observe(document.documentElement, looks);
    watch.observe(document.body, looks);
    for (const query of ["(prefers-color-scheme: dark)", "(forced-colors: active)"]) matchMedia?.(query).addEventListener?.("change", stale);
  }

  // ---- Who is on it ----

  /** What a stage-view has to know to find seats for others: the shape of the picture, and who is here. */
  seating(players: readonly Player[]): Generator<void, Seating> { return seating(players, this.wide, this.scene); }
  private get wide(): number { const { clientWidth: w, clientHeight: h } = this.canvas; return w && h ? w / h : this.scene?.wide ?? 2.5; }
  setPlayers(players: readonly Player[], same: boolean, seated?: Seating): void {
    if (same && this.scene) {
      const byId = new Map(players.map((p) => [p.id, p]));
      for (const seat of this.scene.seats) { const p = byId.get(seat.player.id); if (p) this.scene.learn(seat, p); }
      this.hush();
      this.camera!.listenTo(this.scene.seats.map((s) => s.player));
      this.last.key = NEVER;
      return;
    }
    this.hands.clear(); this.letters = null; this.shown = null; this.way = null;
    this.build(players, seated);
  }

  /** What is seen, and what a hand has made of it: for `goOn`. */
  get sight() { const { seats, shown, way } = this; return { held: this.camera?.held, seats, shown, way }; }
  /** The people of `was` are here again with something else, each of them as number `now[i]`. Whoever has turned them, or has come closer, still sees them so. */
  goOn({ held, seats, shown, way }: Picture["sight"], now: readonly number[]): void {
    if (!held || !this.camera) return;
    const i = held.about ?? 0, from = seats[i]!.at, to = this.seats[now[i]!]!.at;
    this.camera.keep(held, [to.x - from.x, to.y - from.y, 0]);
    this.shown = shown; this.way = way;
  }

  /** Whoever is silenced holds still, from now on, and goes on when they are heard again. */
  private hush(): void {
    for (const seat of this.seats) { const { id, notes } = seat.player; this.scene!.hush(seat, id !== this.yours && notes.length > 0 && notes.every((n) => n.volume === 0), this.last.t); }
  }
  private build(players: readonly Player[], seated?: Seating): void {
    const { wide } = this;
    this.scene = players.length ? new Scene(players, wide, this.scene, seated) : null;
    this.size = "";
    this.seats = this.scene?.seats ?? [];
    this.words.clear();
    this.camera = this.scene && new Camera(this.seats, players, 17 + 6 * (this.scene.rows - 1));
    if (this.camera) { this.camera.aspect = wide; this.camera.solids = solidsOf(this.seats); }
    this.renderer?.show(this.scene?.things ?? [], this.scene?.corners ?? []);
    this.hush();
    this.last.key = NEVER;
  }

  /** How large the picture has to be, for the canvas as it is on the page. */
  private fit(fine: number): { width: number; height: number } {
    const { clientWidth: w, clientHeight: h } = this.canvas, dpr = this.fineness ?? Math.min(MOST_DPR, devicePixelRatio || 1) * fine, width = Math.round(w * dpr), height = Math.round(h * dpr);
    if (this.size !== `${width} ${height}`) {
      this.size = `${width} ${height}`; this.last.key = NEVER;
      // Another shape of the page: the players use the room there is.
      if (another(this.scene!.wide, w / h) && this.camera!.free) { this.build(this.seats.map((s) => s.player)); this.shown = null; this.way = null; }
    }
    // Always: the page may have been another shape for a moment, and somebody has been seated for that one.
    this.camera!.aspect = w / h;
    return { width, height };
  }
  private size = "";

  // ---- Drawing ----

  /** What is under the hand from now on, or no longer. */
  press(player: string, key: string, down: boolean): void {
    const keys = this.hands.get(player) ?? this.hands.set(player, new Map()).get(player)!;
    keys.set(key, { down, at: performance.now() });
    this.last.key = NEVER;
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
  glide(): void {
    if (!this.shown || !this.camera || this.calm) { this.way = null; return; }
    const to = this.camera.view(this.last.t, this.last.begun);
    this.way = { from: this.shown, round: shortest(this.shown, to), began: performance.now(), ms: secondsFor(this.shown, to) * 1000 };
    this.last.key = NEVER;
  }
  /** Where a hand takes over: from what is seen now, or, for one step after another, from where the last one goes. */
  take(stepping = false): View {
    const from = this.way && !stepping ? this.shown : null;
    this.way = null; this.last.key = NEVER;
    return from ?? (this.camera!.free ? this.shown : null) ?? this.camera!.view(this.last.t, this.last.begun);
  }

  /** Whether something moves that does not come from the music. */
  get moving(): boolean { return this.way !== null || this.coarse || this.owed || this.coming || [...this.hands.values()].some((keys) => [...keys.values()].some((k) => !k.down)); }

  /** Draws the moment, if it differs from what is there. `at once`: even if a device is slow or the page rests. */
  draw({ t, running, begun, waiting }: Now, atOnce = false): void {
    const { camera, last } = this, now = performance.now();
    if (!camera || !this.canvas.clientWidth || !this.canvas.clientHeight) return;
    if (running || atOnce) this.used = true;
    const setsOut = running && !last.running && camera.tame;
    if (setsOut) camera.tame = false;
    // There is time now: who was without a chip looks for one.
    if (last.running && !running) { this.pace.rested(); if (this.without === "now") { this.without = null; this.last.key = NEVER; } }
    last.running = running;
    // Somewhere else in the music, or it begins: the way there is a move and not a jump.
    const jumped = this.shown && !this.given && camera.free && (setsOut || begun !== last.begun || Math.abs(t - last.t) > 0.4);
    last.t = t; last.begun = begun;
    if (jumped && !this.way) this.glide();
    this.owed = !atOnce && (this.coming || (this.renderer instanceof InkRenderer && !this.pace.may(now, running)));
    if (this.owed) return;
    // At rest there is time to be fine.
    const size = this.fit(running && !atOnce && !this.without ? this.pace.fine : 1);
    // In another shape of the page they stand elsewhere, and somebody else looks at them.
    const eye = this.camera!;
    [eye.alive, eye.tame] = [!this.calm, camera.tame];
    let view = this.given ?? eye.view(t, begun);
    if (this.way && !this.given) { const u = (now - this.way.began) / this.way.ms; if (u >= 1) this.way = null; else view = blend(this.way.from, view, smooth(u), this.way.round); }
    const key = [t, +waiting, +running, this.palette ? 0 : now, this.moving ? now : 0, ...view.at, view.round, view.down, view.away, view.lens];
    if (!atOnce && key.every((v, i) => v === last.key[i])) return;
    last.key = key; this.touched = now;
    this.refine(shotOf(view), atOnce);
    if (!this.palette) { const on = this.canvas.parentElement ?? document.body; this.palette = paletteFor(on); this.colours = coloursFor(on, this.palette); }
    const { palette, scene } = this, shot = shotOf(view), haze = [view.away * (0.9 + 0.35 * view.close), (0.5 + 0.05 * view.close) / view.away] as const;
    const renderer = this.drawer();
    if (renderer.canvas.width !== size.width || renderer.canvas.height !== size.height) Object.assign(renderer.canvas, size);
    renderer.dpr = size.width / this.canvas.clientWidth;
    // The floor ends softly there too, and at the sides. A film has edges of its own, and close up the page makes them.
    renderer.foot = this.given || !eye.free ? 0 : FOOT;
    const there = (picture: CanvasImageSource) => {
      if (this.canvas.width !== size.width || this.canvas.height !== size.height) Object.assign(this.canvas, size);
      this.ctx.clearRect(0, 0, size.width, size.height);
      this.ctx.drawImage(picture, 0, 0);
      if ("close" in picture) picture.close();
      this.annotate(shot, renderer.dpr);
      this.drawn++;
      const moved = !this.shown || view !== this.shown;
      this.shown = view;
      if (moved) this.onMove();
    };
    // Whatever goes wrong with one of them, the others play; and with a chip, somebody else draws.
    try { scene!.show(renderer, t, waiting, (player) => this.held(player, now), this.calm, this.yours); } catch (error) { this.complain(error); }
    if (renderer instanceof PlainRenderer && !atOnce) {
      this.coming = true;
      // Where nobody has been seen yet, they are where they are going to be.
      if (!this.shown) { this.shown = view; this.onMove(); }
      const done = () => { this.coming = false; };
      renderer.ask(shot, palette, haze).then((picture) => { if (picture && renderer === this.renderer && scene === this.scene) there(picture); else last.key = NEVER; }).catch((error) => this.complain(error)).then(done);
      return;
    }
    try { renderer.draw(shot, palette, haze); } catch (error) { this.complain(error); if (renderer instanceof InkRenderer) { this.giveUp(); return this.draw({ t, running, begun, waiting }, atOnce); } return; }
    there(renderer.canvas);
    if (!atOnce && !this.pace.drew(now, performance.now(), running)) this.giveUp();
  }
  /** This chip holds up the page, or does not draw. It may do better when the music rests. */
  private giveUp(): void { this.without = this.pace.again() ? "now" : "ever"; this.leave(); this.last.key = NEVER; }
  private complain(error: unknown): void { if (!this.complained) console.error(error); this.complained = true; }

  private annotate(shot: Shot, dpr: number): void {
    const focus = this.camera!.focus;
    if (this.camera!.free && !this.letters) return;
    this.seats.forEach((seat, i) => {
      if (focus !== null && i !== focus) return;
      const words = this.words.get(seat) ?? this.words.set(seat, wordsOf(seat.figure)).get(seat)!;
      write(this.ctx, words, seat.now, shot, dpr, this.colours, {
        close: focus !== null,
        struck: seat.struck, next: this.next.get(seat.player.id) ?? NONE, letters: this.letters?.player === seat.player.id ? this.letters.on : NO_LETTERS,
      });
    });
  }

  /** Whoever is seen from close by is made finely, and whoever somebody goes to: one after another, the nearest first. A picture that is asked for has it at once. */
  private refine(shot: Shot, atOnce: boolean): void {
    const { focus } = this.camera!, far = (seat: Seat) => Math.hypot(...seat.heart.map((v, k) => v - shot.eye[k]!)) - 60;
    const coarse = this.seats.filter((seat, i) => !seat.fine && (i === focus || (2 * shot.lens * far(seat)) / this.canvas.clientHeight < 0.42)).sort((a, b) => far(a) - far(b));
    if (atOnce) for (const seat of coarse) this.scene!.refine(seat);
    else if (coarse[0]) this.finely(coarse[0]);
    this.coarse = !atOnce && coarse.length > 0;
  }
  /** It takes a moment, and so it is done a little at a time. */
  private finely(seat: Seat): void {
    const { scene } = this;
    if (this.making) return;
    this.making = true;
    void inPortions(scene!.refining(seat), () => scene === this.scene, () => (this.last.running || this.way ? WHILE_IT_PLAYS : 0)).catch((error) => { seat.fine = seat.mesh; this.complain(error); }).then(() => { this.making = false; });
  }
  private making = false;

  /** Who draws: a chip, if there is one to be had. */
  private drawer(): InkRenderer | PlainRenderer {
    const { renderer } = this;
    if (renderer && (renderer instanceof InkRenderer || this.without)) return renderer;
    let made: InkRenderer | null = null;
    if (!this.without) try {
      const surface = document.createElement("canvas"), chip = (made = new InkRenderer(surface));
      // Taken away: what was drawn stays, and the next picture asks for another.
      surface.addEventListener("webglcontextlost", () => { if (this.renderer === chip) this.renderer = null; });
      this.pace.begins();
    } catch (error) { this.without = error instanceof NoChip ? "ever" : "now"; }
    if (!made && renderer) return renderer;
    renderer?.free();
    const next = (this.renderer = made ?? new PlainRenderer(document.createElement("canvas")));
    next.show(this.scene?.things ?? [], this.scene?.corners ?? []);
    return next;
  }

  /** Nothing moves. After a while what draws goes back, a chip or a Worker. In how many milliseconds there is something to do again; Infinity: never. */
  idle(): number {
    if (!this.renderer) return Infinity;
    const left = this.touched + (this.used ? KEEPS_USED : KEEPS) - performance.now();
    if (left <= 0) { this.leave(); return Infinity; }
    return left + 1;
  }
  /** What draws goes back at once. What was drawn stays. */
  leave(): void { const { renderer } = this; this.renderer = null; renderer?.free(); }
  /** Somebody is coming: what draws gets ready while they are made. */
  prepare(): void { this.touched = performance.now(); if (this.canvas.clientWidth) this.drawer(); }
  ready(): void { this.used = true; this.touched = performance.now(); if (this.scene && this.canvas.clientWidth) this.drawer(); }

  // ---- Where things are ----

  private get shot(): Shot | null { return this.shown && shotOf(this.shown); }
  private get aspect(): number { return this.camera!.aspect; }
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
    // Whoever has gone up to somebody, or has sat down there, means every key, however close the strings lie to each other: there is nowhere nearer to go.
    if (hit.seat.player.id === this.yours || hit.seat === this.seats[this.camera!.focus ?? -1]) return hit;
    const part = hit.seat.figure.parts.find((p) => p.key === hit.key && (p.mat === "cell" || p.faces.length))!, rect = part.decals[0]?.rect;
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
    const seen = seenBy(shotOf(atRest ? this.camera.home(undefined, w / h) : this.shown!), w / h), xs = seat.outer.map((p) => seen(p)[0]);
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
    this.last.key = NEVER; this.way = null;
    if (!placing || !this.camera) { this.given = null; return; }
    const { at, height, lens = 0.19 } = placing, front = this.camera.home(), seat = (id: string) => this.seats.find((s) => s.player.id === id);
    const middle = (s: Seat) => [0, 1, 2].map((k) => { const at = s.outer.map((p) => p[k]!); return (Math.min(...at) + Math.max(...at)) / 2; }) as unknown as Vec3;
    const target = typeof at === "string" ? (at === "all" ? front.at : seat(at) && middle(seat(at)!)) : typeof at[0] === "string" ? seat(at[0])?.heart : (at as Vec3);
    if (!target) throw new Error(`Nobody here is called ${String(at)}.`);
    const one = typeof at !== "string" || at !== "all";
    this.given = { at: target, round: placing.round ?? front.round, down: placing.down ?? front.down, away: height / (2 * lens), lens, close: one && height < 120 ? 1 : 0 };
  }
}
/** What no picture was drawn of. */
const NEVER: readonly number[] = [];
const NONE: ReadonlySet<string> = new Set();
const NO_LETTERS: ReadonlyMap<string, string> = new Map();
