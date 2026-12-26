/**
 * @file The Stage: the band above the music (its picture is src/stage/picture.ts),
 * what is said under it, and your hands on its instruments.
 *
 * - Every frame it asks the host where playback is. What sounds is lit, and what a
 *   muted practice voice would play; what starts within a beat is marked for you.
 * - Drag to look from another side; pinch, ⌘ or Ctrl and scroll, or + and − to come
 *   closer. Until you do, the camera listens (src/stage/camera.ts).
 * - Press a key, a drum, a string stop: it sounds through the host while it is
 *   held; slide to the next one without lifting. A finger plays when it lifts, since it
 *   may be about to scroll, until you have sat down there. The computer keyboard plays
 *   the instrument you are looking at, mapped by physical key: GarageBand's
 *   Musical Typing (a s d f … white, w e t … black; z x octave, c v velocity)
 *   or a tracker's two rows (z s x d c … / q 2 w 3 e …, 2½ octaves); ← → octave
 *   while you play yourself, and otherwise from one player to the next.
 * - Under each instrument stands what it is, which the host may let you change,
 *   and it is lit there who sounds. Press an instrument to look at it from the
 *   player's seat, with note names; Esc steps back. Digits 1–9 pick one. The
 *   caption is then that player's own line: what they play on, "silence it",
 *   "only this one" and "play it yourself".
 * - **Playing it yourself** takes over the part: its voices go quiet in the
 *   playback, its notes stay lit as "your part", the keys show their letters,
 *   and a MIDI keyboard (where the browser allows Web MIDI) plays every key.
 */
import { press } from "../marks/marks";
import { PORTION, WHILE_IT_IS_EMPTY, WHILE_IT_PLAYS, inPortions, others } from "./pace";
import { el } from "../widget-host";
import { DRUM_NAMES } from "../sound/gm";
import { noteName } from "./note-name";
import { inSpace } from "./hold";
import { ensureStageFigures, keyOf, prepareStageFigures, stageFiguresReady } from "./instruments";
import { placed as inRoom } from "./ink/space";
import type { Vec3 } from "./solids";
import type { Near } from "./camera";
import type { Hit } from "./pick";
import type { Sight } from "../at-rest";
import { Picture, type Now, type Placing } from "./picture";
import { near, sideBySide, standing } from "./names";
import { LASTS, type Struck } from "./playing";
import { playedBy, soonOn, type Seat, type Seating } from "./scene";
import { labelOf, shortName } from "./labels";
import { inWords, momentAt, waiting, type Moment, type Player, type Position } from "./stage-model";
import { TAP_SLOP_PX } from "../audio-unlock";

export interface StageHost {
  /** Playback position (seconds into the audio), whether it is moving, and whether it ever has in this piece. */
  position(): Position;
  /** Start a note on an instrument (GM program; 128 = drums); velocity 1–127; `player` is whose it is. */
  noteOn(program: number, pitch: number, velocity?: number, player?: string): void;
  /** Let it go. As many times as it was pressed: it may be held from two places. */
  noteOff(program: number, pitch: number, player?: string): void;
  /** You take over `player`'s part (its voices go quiet), or hand it back (null). */
  join?(player: Player | null): void;
  /** Whether Join can quiet this player's part (a style's chords, bass and drums cannot be muted). */
  canJoin?(player: Player): boolean;
  /** Fetch `program`'s samples for `low…high` ahead of presses. */
  warm?(program: number, low: number, high: number): void;
  /** What shows, and changes, what this player plays on; or null if that cannot be changed. Every player's stays the same element. */
  menu?(player: Player): HTMLElement | null;
  /** The words that silence this player, or everybody else. */
  words?(player: Player): HTMLElement[];
  /** Whether anybody sees the page: if nobody does, nothing is drawn. */
  sight?: Sight;
}

/** Between two names, so that "bass" and "guitar" are not a bass guitar. */
const APART_PX = 16;
const NOTHING: Moment = { on: [], yours: [], next: [], started: 0 };

type Layout = "typing" | "rows";
/**
 * Physical keys (`KeyboardEvent.code`, so AZERTY and QWERTZ get the same shape)
 * → semitones above the window's lowest C.
 * - typing: GarageBand / Logic / Ableton "Musical Typing" — a s d f g h j k l ; '
 *   white keys, w e t y u o p the black ones between; about 1½ octaves.
 * - rows: a tracker's two rows — z s x d c v g b h n j m , l . ; / and
 *   q 2 w 3 e r 5 t 6 y 7 u i 9 o 0 p [ = ] an octave up; 2½ octaves, two hands.
 */
const LAYOUTS: Record<Layout, Record<string, number>> = {
  typing: {
    KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9,
    KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17,
  },
  rows: Object.fromEntries([
    ...["KeyZ", "KeyS", "KeyX", "KeyD", "KeyC", "KeyV", "KeyG", "KeyB", "KeyH", "KeyN", "KeyJ", "KeyM", "Comma", "KeyL", "Period", "Semicolon", "Slash"].map((c, i) => [c, i]),
    ...["KeyQ", "Digit2", "KeyW", "Digit3", "KeyE", "KeyR", "Digit5", "KeyT", "Digit6", "KeyY", "Digit7", "KeyU", "KeyI", "Digit9", "KeyO", "Digit0", "KeyP", "BracketLeft", "Equal", "BracketRight"].map((c, i) => [c, 12 + i]),
  ]),
};
const SPAN: Record<Layout, number> = { typing: 17, rows: 31 };
const LAYOUT_NAMES: Record<Layout, string> = { typing: "typing", rows: "2 rows" };
const LAYOUT_PREF_KEY = "music-studio-stage-keys";
/** What a US keyboard prints on a physical key — the label until the browser tells us the user's own. */
const QWERTY: Record<string, string> = { Comma: ",", Period: ".", Semicolon: ";", Slash: "/", Quote: "'", BracketLeft: "[", BracketRight: "]", Equal: "=" };
const printed = (code: string) => QWERTY[code] ?? code.replace(/^(Key|Digit)/, "");
/** Kinds whose keys carry their letter when you join. */
const lettered = ({ figure }: Seat) => /^k\d/.test(figure.light([60])[0] ?? "");
/** A tap is a short press: long enough to hear the note bloom. */
const TAP_HOLD_MS = 450;
/** Where a letter is a letter. */
const WRITES = "input, textarea, select, .cm-editor, [contenteditable]:not([contenteditable=false])";
/** Physical keys → drum pieces, low row left to right (both layouts). */
const DRUM_KEYS: Record<string, number> = { KeyZ: 36, KeyX: 38, KeyC: 42, KeyV: 48, KeyB: 45, KeyN: 41, KeyM: 49, Comma: 51, Period: 76 };
const MIN_PRESS_MS = 110;
/** Musical Typing's C / V step, as GarageBand's. */
const VELOCITY_STEP = 20;

interface Hold {
  obj: string;
  /** What `obj` was called when it was struck: it is let go under the same name. */
  struck: string;
  keys: string[];
  serial: number;
  program?: number;
  pitch?: number;
  /** A MIDI note: not released when the page loses focus (note-offs still arrive). */
  midi?: boolean;
}

/** A word in the caption that does something. */
function action(name: string, word: string, title: string): HTMLButtonElement {
  const button = press(word, "", title);
  button.dataset.act = name;
  return button;
}
/** Letters are only worth talking about where there are keys. */
const hasKeyboard = () => typeof matchMedia !== "function" || matchMedia("(hover: hover)").matches;

/** What others may ask of a Stage on the page (`document.querySelector(".stage").stage`): a film, a test, a menu that stands beside a figure. */
export interface StageHandle {
  /** Look from here, at once and until it is let go (null). Until then, and while the music stands, it draws only when it is told to. */
  place(view: Placing | null): void;
  /** Draw now: where the music is, or the second you name. */
  draw(t?: number): void;
  /** Pixels of the drawing for one of the page's; null leaves it to the screen. */
  fineness: number | null;
  /** In the window: where a player's sound is made, the top or the foot of them, or one of their keys. */
  whereIs(player: string, what: "sound" | "top" | "foot" | { key: string }): { x: number; y: number } | null;
  /** Who is at a point of the window, and which of their keys, if it is large enough to be meant. */
  whoIsAt(x: number, y: number): { player: string; key: string | null } | null;
  /** The view has moved. */
  onMove: () => void;
  /** Who is here, on what and where, what of them sounds, is yours to play, is held or comes next, and whether this is the whole band. */
  readonly state: { players: { id: string; figure: string; box: { left: number; top: number; right: number; bottom: number } | null; sounds: string[]; yours: string[]; held: string[]; next: string[]; letters: string }[]; whole: boolean; /** Pictures so far, and whether the camera has got to where it was going. */ pictures: number; arrived: boolean };
}

const calm = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;

export class StageView {
  readonly el: HTMLElement;
  /** The drawing. The caption stands without it too. */
  readonly room: HTMLElement;
  private readonly picture = new Picture();
  /** Everybody, each under their own instrument, or else in a row under the drawing; or the one you are close to. */
  private readonly who = el("span", { className: "stage-who mono" });
  private readonly words: HTMLElement;
  private readonly names = new Map<string, HTMLElement>();
  /** The names that stand under their instruments. */
  private feet: { item: HTMLElement; half: number; player: string; stood: number | null }[] = [];
  private readonly readout = el("span", { className: "stage-now", attrs: { "aria-live": "off" } });
  private readonly hint = el("span", { className: "stage-hint" });
  private readonly back = action("back", "back to the band", "Back to the band (Esc)");
  private readonly mode = action("mode", "whole", "The whole instrument, or just where the hands go");
  /** Close-up framing: the whole instrument, or (default) where the hands go. */
  private whole = false;
  /** A mouse drag on the drawing (not on a key) turns it; a drag must not also click. */
  private drag: { id: number; x: number; y: number; moved: boolean } | null = null;
  /** Two fingers: how far apart they are, and their middle. */
  private pinch: { apart: number; x: number; y: number } | null = null;
  /** Who a click goes to: whoever was there when it began, and nobody once it has moved or was a key. */
  private goes: string | null = null;

  private signature = "";
  private focus: string | null = null;
  private raf = 0;
  private idle = 0;
  private lookahead = 0.45;
  /**
   * Every pointer on a part. A mouse presses at once and can glide; a touch is
   * only a tap candidate until it lifts within TAP_SLOP_PX — a scroll that
   * starts on the Stage must not play a note (the 0.5.9 iOS lesson,
   * src/audio-unlock.ts TapTracker), and `preventDefault` on pointerdown cannot
   * stop a pan that `touch-action` allows.
   */
  private pointers = new Map<number, { obj: string; key: string; at: number; x: number; y: number; touch: boolean; /** It is down on the key, and no tap that may still become one. */ plays: boolean; serial: number }>();
  /** Everything held — a pointer on a part, a letter, a MIDI note — by hold id; `serial` lets a delayed release free only its own press. */
  private held = new Map<string, Hold>();
  /** How many holds keep each part down (the same key held from two places stays down until both let go). */
  private downs = new Map<string, number>();
  private serial = 0;
  private layout: Layout = readLayout();
  /** The user's own keyboard layout (code → printed character), where the browser can say. */
  private layoutMap: Map<string, string> | null = null;
  private velocity = 90;
  private midiAccess: MIDIAccess | null = null;
  private readonly keysBtn = action("keys", "keys", "How the computer keyboard maps to the keys");
  /** The part you are playing (a player id), if you joined one. */
  private joined: string | null = null;
  /** Where each instrument's letter window starts (its lowest C), once moved. */
  private bases = new Map<string, number>();
  private readonly join = action("join", "play it yourself", "It goes quiet in the playback and shows you what to play");
  private readonly midi = action("midi", "midi", "Play with a MIDI keyboard");
  /** The key of the piece, for the names of its notes (`noteName`). Without one the black keys are sharps. */
  fifths: number | undefined = undefined;
  private told = "";
  private notice = "";
  private noticeTimer = 0;
  /** MIDI pitches held by the sustain pedal after their key came up. */
  /** For each MIDI keyboard whose pedal is down, the keys that were let go meanwhile. */
  private readonly pedals = new Map<string, Set<number>>();
  private readonly midiInputs = new WeakMap<object, number>();
  private midiCount = 0;

  constructor(private readonly host: StageHost) {
    const { canvas } = this.picture;
    canvas.className = "stage-picture";
    canvas.setAttribute("role", "img");
    const [nearer, farther, fit] = [action("in", "+", "Zoom in (+)"), action("out", "−", "Zoom out (−)"), action("fit", "fit", "Fit (0)")];
    this.room = el("div", { className: "stage-room" }, canvas);
    // Words of the page, and not of the picture, which may be made small.
    const zoom = el("span", { className: "stage-zoom mono" }, farther, nearer, fit, this.mode);
    this.room.hidden = true;
    this.words = el("figcaption", { className: "stage-caption mono" }, this.who, this.join, this.back, this.keysBtn, this.midi, this.readout, this.hint);
    this.el = el("figure", { className: "stage", attrs: { tabindex: "0", "aria-label": "The instruments playing this. Press one to go up to it, or go from one to the next with the arrow keys, and play it there." } },
      this.room, zoom, this.words);
    this.el.hidden = true;
    this.back.addEventListener("click", () => this.setFocus(null));
    this.mode.addEventListener("click", () => {
      this.whole = !this.whole;
      this.caption();
      this.look();
    });
    this.join.addEventListener("click", () => {
      const id = this.focus;
      this.setJoined(this.joined === id ? null : id);
    });
    this.keysBtn.addEventListener("click", () => this.setLayout(this.layout === "typing" ? "rows" : "typing"));
    const kb = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard;
    kb?.getLayoutMap?.().then((m) => { this.layoutMap = m; this.letters(); }).catch(() => undefined);
    this.midi.addEventListener("click", () => void this.connectMidi());
    nearer.addEventListener("click", () => this.step(true));
    farther.addEventListener("click", () => this.step(false));
    fit.addEventListener("click", () => this.look());
    // Zoom: ⌘/Ctrl + scroll and trackpad pinches (which arrive as ctrl + wheel); a
    // plain scroll still scrolls the page. Double-click zooms in, Shift out.
    canvas.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
    }, { passive: false });
    canvas.addEventListener("dblclick", (e) => {
      if (this.under(e, false)?.key) return;
      e.preventDefault();
      if (e.shiftKey) this.step(false);
      else this.zoomBy(1.8, e.clientX, e.clientY, true);
    });
    // The names find their places afterwards: moving them now would ask for another round of measuring.
    new ResizeObserver(() => { this.wake(); if (this.seats.length) requestAnimationFrame(() => this.caption()); }).observe(canvas);
    canvas.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    // Looking closer is a click: browsers don't fire one after a pan.
    canvas.addEventListener("click", () => this.onClick());
    canvas.addEventListener("pointermove", (e) => this.onPointerMove(e));
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      canvas.addEventListener(type, (e) => this.onPointerUp(e as PointerEvent));
    }
    // One finger scrolls the page. Two are for the drawing: apart is closer, together aside is round.
    for (const type of ["touchstart", "touchmove"] as const) canvas.addEventListener(type, (e) => this.onTouches(e), { passive: false });
    for (const type of ["touchend", "touchcancel"] as const) canvas.addEventListener(type, () => { this.pinch = null; });
    // Somebody comes near: what draws is there in time, and goes back if nothing comes of it.
    const near = () => { this.picture.ready(); this.wake(); };
    canvas.addEventListener("pointerenter", near);
    this.el.addEventListener("focusin", near);
    this.el.addEventListener("keydown", (e) => this.onKey(e, true));
    this.el.addEventListener("keyup", (e) => this.onKey(e, false));
    // Whoever sits at an instrument plays it, wherever they have just pressed: a button at the foot must not take the
    // keyboard with it. But not where somebody writes, and only the notes: Space and the arrows are the button's own.
    document.addEventListener("keydown", (e) => {
      if (this.joined === null || !(e.target instanceof Element) || this.el.contains(e.target) || e.target.closest(WRITES) || !this.plays(e.code)) return;
      this.onKey(e, true);
      if (e.defaultPrevented) this.el.focus({ preventScroll: true });
    });
    // Focus leaving the Stage takes its held letters and pointers with it (their keyup
    // goes elsewhere); MIDI notes stay — their note-offs arrive wherever focus is.
    window.addEventListener("blur", () => this.releaseInput());
    this.el.addEventListener("focusout", (e) => {
      if (!this.el.contains(e.relatedTarget as Node | null)) this.releaseInput();
    });
    const view = this, { picture } = this;
    let told = () => {};
    picture.onMove = () => { this.follows(); told(); };
    picture.onStale = () => this.wake();
    host.sight?.onTurn(() => this.wake());
    const handle: StageHandle = {
      place: (at) => { this.el.classList.toggle("placed", at !== null); picture.give(at); },
      draw: (t) => { view.arrive(); view.follow(true, t); },
      get fineness() { return picture.fineness; }, set fineness(n) { picture.fineness = n; },
      whereIs: (player, what) => picture.whereIs(player, what),
      whoIsAt: (x, y) => { const hit = picture.hit(x, y, false); return hit && { player: hit.seat.player.id, key: hit.key }; },
      get onMove() { return told; }, set onMove(f) { told = f; },
      get state() {
        const those = (seat: Seat, are: (s: Struck) => boolean) => [...seat.struck].filter(([, s]) => are(s)).map(([key]) => key);
        return {
          whole: view.stays(), pictures: picture.drawn, arrived: picture.arrived,
          players: view.seats.map((seat) => ({
            id: seat.player.id, figure: seat.key.split(" ")[0]!, box: picture.box(seat.player.id), sounds: those(seat, (s) => s.sounds > 0.1), yours: those(seat, (s) => s.hand > 0.1 && !s.held), held: those(seat, (s) => (s.held ?? 0) > 0.99), next: [...(picture.next.get(seat.player.id) ?? [])],
            letters: picture.letters?.player === seat.player.id ? [...picture.letters.on.values()].join("") : "",
          })),
        };
      },
    };
    Object.assign(this.el, { stage: handle });
  }

  private get seats(): readonly Seat[] { return this.picture.seats; }
  /** Who is here, or, before an empty stage, who is coming. */
  private get here(): readonly Player[] { return this.seats.length ? this.seats.map((s) => s.player) : this.coming?.players ?? []; }

  // ---------------------------------------------------------------------------
  // Content
  // ---------------------------------------------------------------------------

  private signatureOf(title: string, players: readonly Player[]): string {
    return JSON.stringify([title, players.map((p) => [p.id, p.program, p.label, p.seat, p.low, p.high, keyOf(p)])]);
  }

  /**
   * The players to show (src/stage/stage-model.ts). The band is rebuilt only
   * when something that is drawn changes; new notes for the same band
   * (a re-prime, a tempo change) just replace the timeline. `now`: another id
   * for somebody who was here, so that whoever sits there, or looks, stays.
   */
  setPlayers(players: readonly Player[], title: string, beatSeconds?: number, now?: ReadonlyMap<string, string>): void {
    players = players.map((p) => ({ ...p, fifths: this.fifths }));
    if (beatSeconds && beatSeconds > 0) this.lookahead = Math.min(1, Math.max(0.2, beatSeconds));
    if (this.pendingJoin !== null) {
      const mapped = now?.get(this.pendingJoin) ?? this.pendingJoin;
      this.pendingJoin = players.some((p) => p.id === mapped) ? mapped : null;
    }
    const { renamed } = this;
    if (now && renamed) now = new Map([...renamed.keys(), ...now.keys()].map((id) => { const then = renamed.get(id) ?? id; return [id, now!.get(then) ?? then]; }));
    this.renamed = now ?? renamed;
    // There is room for them first, and then they take their seats in it. (Nobody has come yet: there is none.)
    this.el.hidden = !players.length;
    const ready = stageFiguresReady();
    const signature = ready
      ? this.signatureOf(title, players)
      : JSON.stringify([title, "?pending", players.map((p) => [p.id, p.program, p.label, p.seat, p.low, p.high])]);
    const coming: typeof this.coming = (this.coming = { players, title, signature, pending: !ready });
    if (!players.length || (ready && coming.signature === this.signature)) return this.arrive();
    // Their names have their room as soon as the page is seen: the music under them must not move when they are there.
    if (!this.seats.length) requestAnimationFrame(() => { if (coming === this.coming) this.caption(); });
    if (this.visible && !ready) prepareStageFigures();
    void this.make(coming);
  }
  /** Whoever is new is made before they come, a little at a time, while the others play on. If others are called meanwhile, those come. */
  private async make(coming: NonNullable<StageView["coming"]>): Promise<void> {
    const wanted = () => coming === this.coming, waited = () => this.visible && !this.seats.length && !this.host.sight?.away;
    this.making = true;
    try {
      // The music on the page is seen first.
      await others();
      if (!wanted()) return;
      // Before an empty stage somebody waits: what draws gets ready first, for the chip can do that while they are made.
      if (waited()) this.picture.prepare();
      if (!(await ensureStageFigures())) {
        if (wanted()) {
          coming.failed = true;
          this.caption();
        }
        return;
      }
      if (!wanted()) return;
      coming.failed = false;
      if (coming.pending) {
        coming.signature = this.signatureOf(coming.title, coming.players);
        coming.pending = false;
        if (coming.signature === this.signature) return this.arrive();
      }
      const steps = this.picture.seating(coming.players), kept = (function* () { coming.seated = yield* steps; })();
      if (await inPortions(kept, wanted, () => (this.host.position().running && !waited() ? WHILE_IT_PLAYS : 0), () => (waited() ? WHILE_IT_IS_EMPTY : PORTION))) this.arrive();
    } finally {
      if (wanted()) this.making = false;
    }
  }
  /** Who has been called and is not there yet, and what those who were here are called by then. */
  private coming: { players: readonly Player[]; title: string; signature: string; pending?: boolean; failed?: boolean; seated?: Seating } | null = null;
  private making = false;
  private pendingJoin: string | null = null;
  private title = "";
  private renamed: ReadonlyMap<string, string> | undefined;

  /** Everybody who is coming takes their seat, now. */
  private arrive(): void {
    if (!this.coming) return;
    if (this.coming.players.length > 0 && !stageFiguresReady()) return;
    if (this.coming.pending) {
      this.coming.signature = this.signatureOf(this.coming.title, this.coming.players);
      this.coming.pending = false;
    }
    const { players, title, signature, seated } = this.coming, now = this.renamed, { sight } = this.picture;
    this.coming = null; this.renamed = undefined;
    // The same people as before, in the same piece: where each of them is now.
    const again = sight.seats.map((s) => players.findIndex((p) => p.id === (now?.get(s.player.id) ?? s.player.id))), theSame = title === this.title && again.length === players.length && !again.includes(-1);
    this.title = title;
    const same = this.seats.length > 0 && signature === this.signature;
    this.signature = signature;
    this.picture.setPlayers(players, same, seated);
    const moved = [this.focus, this.joined].some((id) => id !== null && now?.has(id));
    if (moved) {
      const still = (id: string | null) => (id === null ? null : now!.get(id) ?? id);
      [this.focus, this.joined] = [still(this.focus), still(this.joined)];
      this.picture.yours = this.joined;
    }
    if (same && !moved) return this.wake();
    if (this.focus && !this.seatOf(this.focus)) this.focus = null;
    if (this.joined && !this.seatOf(this.joined)) this.setJoined(null);
    // A note held on an instrument that has gone, or become another one, is let go; one that is still there stays down, whatever its player is called now.
    const called = (h: Hold) => now?.get(h.obj) ?? h.obj;
    for (const [id, h] of [...this.held]) if (this.seatOf(called(h))?.player.program !== h.program) this.unhold(id);
    if (same) for (const id of this.downs.keys()) { const [obj, key] = id.split("\n"); this.picture.press(obj!, key!, false); }
    this.downs.clear();
    for (const h of this.held.values()) { h.obj = called(h); for (const key of h.keys) this.down(h.obj, key, 1); }
    this.aim();
    if (theSame) this.picture.goOn(sight, again);
    this.caption();
    this.letters();
    this.turned();
    this.warmWindow();
    if (this.pendingJoin !== null) {
      const wantJoin = this.pendingJoin;
      this.pendingJoin = null;
      if (this.visible && this.seatOf(wantJoin)) this.setJoined(wantJoin);
    }
  }

  get visible(): boolean {
    return !this.room.hidden;
  }

  /** Show the drawing, or the caption alone. */
  setVisible(on: boolean): void {
    if (on === this.visible) return;
    this.room.hidden = !on;
    if (on) {
      if (this.coming?.failed) this.coming.failed = false;
      if (!stageFiguresReady()) prepareStageFigures();
      if (this.coming && !this.seats.length && !this.making) void this.make(this.coming);
      this.caption();
      this.letters();
      this.wake();
    } else {
      this.rest();
      this.picture.leave();
      this.caption();
      // Hidden, the Stage can't show your part: hand it back to the band.
      this.setJoined(null);
      this.releaseAll();
    }
  }

  /** Stop animation, cancel any pending deferred figure work, and detach observers on widget teardown. */
  dispose(): void {
    this.coming = null;
    this.renamed = undefined;
    this.pendingJoin = null;
    this.making = false;
    clearTimeout(this.noticeTimer);
    this.setVisible(false);
    this.rest();
    this.picture.leave();
    this.releaseAll();
    this.sized?.disconnect();
  }

  // ---------------------------------------------------------------------------
  // Looking
  // ---------------------------------------------------------------------------

  /** Where the camera has to go for what is looked at. */
  private aim(): void {
    const at = this.focus ? this.seats.findIndex((s) => s.player.id === this.focus) : -1;
    this.picture.calm = Boolean(calm?.matches);
    this.picture.camera?.go(at < 0 ? null : at, this.whole, at < 0 ? null : this.myHands(this.seats[at]!));
  }
  /** Look at the band, or at the player who was pressed, from wherever one is. */
  private look(): void {
    this.aim();
    this.picture.glide();
    this.turned();
  }
  /** The picture has another view: say what one can do from here, and draw it. */
  private turned(): void {
    const { camera } = this.picture;
    this.el.classList.toggle("near", !this.stays());
    this.el.classList.toggle("with", this.focus !== null);
    if (camera && this.back.hidden !== this.stays()) this.caption();
    this.wake();
  }

  /** There is nowhere to go back to: this is the whole band. */
  private stays(): boolean {
    return !this.focus && (this.picture.camera?.free ?? true);
  }

  /** Joined: where one plays. At a keyboard that is the keys the letters reach (the window moves with the octave). */
  private myHands(seat: Seat): Near | null {
    if (seat.player.id !== this.joined) return null;
    if (!lettered(seat)) return seat.hands ?? null;
    const base = this.baseFor(seat), out: Vec3[] = [];
    for (let p = base; p <= base + SPAN[this.layout]; p++) {
      const key = seat.figure.light([p])[0], { min, max } = seat.figure.parts.find((part) => part.key === key)?.box ?? {};
      if (min && max) for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) out.push(inRoom(seat.body, inSpace([x, y, z])));
    }
    return out.length ? { points: out, ahead: (seat.hands ?? seat.near).ahead } : null;
  }

  /** Zoom by `factor` (> 1 in), at once, about a point of the window or the middle. Out past the whole band there is nothing. */
  zoomBy(factor: number, clientX?: number, clientY?: number, slowly = false): void {
    const { picture } = this, { camera } = picture;
    if (!camera || (factor <= 1 && this.stays())) return;
    const from = picture.take(slowly);
    // From the band toward somebody, and not between their chairs.
    if (clientX === undefined && factor > 1 && !this.focus) camera.closer(from, factor);
    else camera.zoom(from, factor, ...(clientX === undefined || clientY === undefined ? [] : picture.place(clientX, clientY)));
    this.moved(slowly);
  }

  /** One press of + or −. */
  private step(closer: boolean): void {
    if (closer || !this.stays()) this.zoomBy(closer ? 1.5 : 1 / 1.5, undefined, undefined, true);
  }

  /** To another side. As wide as the picture is half way round. */
  private turnBy(dx: number, dy: number): void {
    const { picture } = this;
    picture.camera?.turn(picture.take(), (-dx * 170) / Math.max(1, picture.canvas.clientWidth), (dy * 90) / Math.max(1, picture.canvas.clientHeight));
    this.moved(false);
  }

  /** Somebody who has zoomed out to the whole band has left the player they were close to. */
  private moved(slowly: boolean): void {
    const { camera } = this.picture;
    if (camera?.free) {
      this.picture.glide();
      if (this.focus) { this.focus = null; this.whole = false; if (!this.leaves()) this.caption(); }
    } else if (slowly) this.picture.glide();
    this.turned();
  }

  private caption(): void {
    const hadFocus = this.el.contains(document.activeElement);
    const placed = this.focused();
    const joinedHere = Boolean(placed && placed.player.id === this.joined);
    this.nameWho(placed?.player);
    this.back.hidden = this.stays();
    this.back.textContent = this.seats.length > 1 ? "back to the band" : "step back";
    this.mode.hidden = !placed;
    this.mode.textContent = this.whole ? "hands" : "whole";
    this.mode.setAttribute("aria-pressed", String(this.whole));
    this.join.hidden = !placed || !this.visible || !this.host.join || !(this.host.canJoin?.(placed.player) ?? true);
    this.join.textContent = joinedHere ? "give it back" : "play it yourself";
    this.join.setAttribute("aria-pressed", String(joinedHere));
    this.midi.hidden = !joinedHere || typeof navigator === "undefined" || !("requestMIDIAccess" in navigator);
    const target = this.target();
    const pitched = Boolean(target && target.figure.kind !== "drums");
    this.keysBtn.hidden = !joinedHere || !pitched || !hasKeyboard();
    this.keysBtn.textContent = `keys: ${LAYOUT_NAMES[this.layout]}`;
    this.el.classList.toggle("close", Boolean(placed));
    this.el.classList.toggle("joined", Boolean(this.joined));
    const range = target && pitched ? `${noteName(this.baseFor(target))} to ${noteName(this.baseFor(target) + SPAN[this.layout], this.fifths)}` : "";
    const how = !pitched ? "z to . play the kit" : this.layout === "typing" ? `a to ' play ${range}, z and x an octave` : `z to / and q to ] play ${range}, ← and → an octave`;
    // Said to whoever has only fingers, at the first instrument they go up to: nothing in sight says so.
    if (placed && !hasKeyboard()) this.told ||= placed.player.id;
    this.hint.textContent = this.notice || (hasKeyboard() ? (joinedHere ? how : "") : placed && this.told === placed.player.id ? "one finger plays it, two turn it" : "");
    this.picture.canvas.setAttribute("aria-label", placed ? `${placed.player.label}, seen from the player's seat` : `The band: ${this.here.map((p) => p.label).join(", ")}`);
    // A control that just hid itself must not take keyboard focus away with it. In
    // Chromium the focus has already gone to <body> by now; in WebKit it is still on the control.
    const active = document.activeElement as HTMLElement | null;
    if (hadFocus && (active?.hidden || !this.el.contains(active))) this.el.focus({ preventScroll: true });
  }

  /** What each plays on, by name if they have one; and, for the one you are close to, whether they are heard. */
  private nameWho(one: Player | undefined): void {
    this.names.clear();
    const shown = one ? [one] : this.here;
    const items = shown.map((player) => {
      const instrument = inWords(labelOf(player.program)), plays = this.host.menu?.(player) ?? inWords(shortName(instrument));
      // "Cello: cello" says nothing twice, and nor does "erhu: erhu", whom General MIDI calls a fiddle.
      const said = `${instrument.toLowerCase()} ${typeof plays === "string" ? "" : plays.firstChild?.textContent?.toLowerCase()}`, whose = player.named && !said.includes(player.label.toLowerCase()) ? `${player.label}: ` : "";
      return { player, parts: [whose, plays, ...(one ? this.host.words?.(player) ?? [] : [])].filter((part) => part !== "") };
    });
    // A menu that is open must not be taken off the page.
    const same = items.length === this.who.children.length && items.every(({ player, parts }, i) => {
      const item = this.who.children[i] as HTMLElement;
      return item.dataset.who === player.id && item.children.length === parts.length && parts.every((part, k) => (typeof part === "string" ? item.children[k]!.textContent === part : item.children[k] === part));
    });
    if (!same) this.who.replaceChildren(...items.map(({ player, parts }) => el("span", { className: "stage-name", attrs: { "data-who": player.id } },
      ...parts.map((part) => (typeof part === "string" ? el("span", { text: part, className: part.endsWith(": ") ? "whose" : "" }) : part)))));
    this.sized.disconnect();
    for (const item of this.who.children) {
      this.names.set((item as HTMLElement).dataset.who!, item as HTMLElement);
      this.sized.observe(item);
    }
    this.underEach();
  }

  /**
   * Every name goes under its instrument, if the whole band is looked at and one line has room for all of them. That they
   * have or have not from the moment on when they are called, or the music under them would move when they come.
   */
  private underEach(): void {
    const items = [...this.who.children] as HTMLElement[], edge = this.picture.canvas.clientWidth / 2;
    // As wide as they are there, where nobody says whose they are unless they are alone. Measured where they stand: a menu that is open must not be taken off the page.
    const wide = (item: HTMLElement) => (items.length > 1 ? ([...item.children] as HTMLElement[]).filter((it) => !it.classList.contains("whose")).reduce((sum, it) => sum + it.offsetWidth, 0) : item.offsetWidth), half = (item: HTMLElement) => (wide(item) + APART_PX) / 2;
    const feet = items.map((item) => ({ item, half: half(item), player: item.dataset.who!, stood: null }));
    const under = this.visible && !this.coming?.failed && this.stays() && items.length > 0 && (!edge || sideBySide(feet.map(({ half }) => ({ half, at: 0 })), edge) !== null);
    if (under !== this.who.classList.contains("under")) {
      this.who.classList.toggle("under", under);
      if (under) this.room.append(this.who);
      else this.words.prepend(this.who);
    }
    this.room.classList.toggle("named", under);
    // Nobody knows their places yet, but the line is theirs.
    this.who.classList.toggle("coming", under && !this.seats.length);
    this.feet = under ? feet : [];
    if (!under) { for (const item of items) item.style.visibility = ""; return; }
    // Judged from where the camera comes to rest, not from wherever it is just now.
    const rest = this.feet.map((foot) => ({ foot, half: foot.half, at: this.picture.footOf(foot.player, true) }));
    if (!rest.every((p): p is typeof p & { at: number } => p.at !== null)) return;
    rest.sort((a, b) => a.at - b.at);
    const x = near(rest, edge);
    (x ?? sideBySide(rest, edge)!).forEach((x, i) => this.stand(rest[i]!.foot, x));
    // Some are not quite under theirs: then they are a row in the same order, and stay where they are when the camera moves.
    if (!x) this.feet = [];
  }
  /** The names go with their instruments as the camera moves. */
  private follows(): void {
    const at = this.feet.map(({ player }) => this.picture.footOf(player, false));
    if (at.some((x) => x === null)) return;
    standing(this.feet.map(({ half, stood }, i) => ({ at: at[i]!, half, stood })), this.picture.canvas.clientWidth / 2).forEach((x, i) => this.stand(this.feet[i]!, x));
  }
  /** `x`: pixels from the picture's middle, or null for not now. */
  private stand(foot: StageView["feet"][number], x: number | null): void {
    foot.stood = x;
    foot.item.style.visibility = x === null ? "hidden" : "";
    if (x !== null) foot.item.style.left = `calc(50% + ${x.toFixed(1)}px)`;
  }
  /** Letters that grow or arrive late: the names are measured again, after the measuring that said so. */
  private readonly sized = new ResizeObserver(() => {
    if (this.feet.some(({ item, half }) => Math.abs(item.offsetWidth / 2 + APART_PX / 2 - half) > 1)) requestAnimationFrame(() => this.underEach());
  });

  /** Whose line the caption is: the instrument you are close to, or the only one there is. */
  private subject(): Seat | undefined {
    return this.focused() ?? (this.seats.length === 1 ? this.seats[0] : undefined);
  }

  /** Go to a player, or (null) back to the whole band, from wherever the drawing has been moved to. */
  setFocus(id: string | null): void {
    this.arrive();
    if (id === this.focus) return this.look();
    this.focus = id;
    if (!id) this.whole = false;
    this.caption();
    if (!this.leaves()) this.look();
    this.warmWindow();
  }
  /** The seat is where one is: whoever goes back to the band, or to somebody else, has left it, by whatever way. */
  private leaves(): boolean {
    if (this.joined === null || this.joined === this.focus) return false;
    this.setJoined(null);
    return true;
  }

  /** Fetch the samples the letters reach on the instrument in view, so a first press is not late. */
  private warmWindow(): void {
    const target = this.focus ? this.target() : undefined;
    if (!target || target.figure.kind === "drums") return;
    const base = this.baseFor(target);
    this.host.warm?.(target.player.program, base, base + SPAN[this.layout]);
  }

  private focused(): Seat | undefined {
    return this.seatOf(this.focus);
  }

  // ---------------------------------------------------------------------------
  // Following the music
  // ---------------------------------------------------------------------------

  /** Every frame while something moves. Then it sleeps, until the host says that it goes on or is somewhere else, somebody presses something, or the page changes. */
  wake(): void {
    this.rest();
    if (!this.visible) return;
    // What was drawn stays, and there is the next one as soon as somebody looks.
    if (this.host.sight?.away) return this.picture.leave();
    // A film draws when it wants to; between its pictures nobody else does.
    try { if (!this.picture.directed || this.host.position().running) this.follow(); }
    // Whatever goes wrong with this one, there is another.
    finally {
      if (this.host.position().running || this.picture.moving || (this.ended !== null && this.sinceEnd < LASTS)) this.raf = requestAnimationFrame(() => this.wake());
      else {
        const again = this.picture.idle();
        if (again < Infinity) this.idle = window.setTimeout(() => this.wake(), again);
      }
    }
  }
  private rest(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.idle);
  }
  private now(t?: number): Now {
    if (t !== undefined) return { t, running: true, begun: true, waiting: false };
    const { over, ...at } = this.host.position();
    // At the end of a piece its clock stands still. For the Stage it goes on until the last notes have gone out, as between any two.
    this.ended = over && at.begun ? this.ended ?? performance.now() : null;
    return { ...at, t: at.t + Math.min(LASTS, this.sinceEnd), waiting: waiting(at) };
  }
  private ended: number | null = null;
  /** Seconds, after the end of a piece. */
  private get sinceEnd(): number { return this.ended === null ? 0 : (performance.now() - this.ended) / 1000; }

  /** The picture of now (or of `t`), and what the caption says of it. */
  private follow(atOnce = false, t?: number): void {
    if (!this.seats.length) return;
    const now = this.now(t), near = this.focused();
    this.picture.calm = Boolean(calm?.matches);
    const moment = (player: Player, ahead = 0): Moment => {
      if (now.waiting) return NOTHING;
      const m = momentAt(player, now.t, ahead);
      return player.id === this.joined ? m : { ...m, yours: [] };
    };
    const next = new Map<string, ReadonlySet<string>>();
    for (const seat of this.seats) {
      // What comes next is for the hand that plays it, close up. Across a band it reads as another note sounding.
      const m = moment(seat.player, now.running && seat === near ? this.lookahead : 0);
      this.names.get(seat.player.id)?.classList.toggle("lit", m.on.length > 0);
      if (!m.next.length) continue;
      const lit = new Set(seat.figure.light([...m.on, ...m.yours]));
      next.set(seat.player.id, new Set(seat.stops.size ? soonOn(seat, now.t, this.lookahead) : seat.figure.light(m.next).filter((k) => !lit.has(k))));
    }
    this.picture.next = next;
    this.picture.draw(now, atOnce);
    this.el.dataset.state = now.waiting ? "ready" : now.running ? "playing" : "paused";
    // The caption says who sounds; for one player, which notes, and whether they are yours to play.
    const one = this.subject();
    const m = one ? moment(one.player) : null;
    const name = (pitches: number[]) => one?.figure.kind === "drums"
      ? [...new Set(pitches.map((p) => one.figure.light([p])[0]?.slice(2) ?? DRUM_NAMES[p - 35]?.replace(/-/g, " ") ?? ""))].join(" ")
      : [...new Set(pitches)].sort((a, b) => a - b).map((p) => noteName(p, this.fifths)).join(" ");
    const text = m ? name(m.on.length ? m.on : m.yours) : "";
    if (this.readout.textContent !== text) this.readout.textContent = text;
    this.readout.classList.toggle("yours", Boolean(m && !m.on.length && m.yours.length));
  }

  // ---------------------------------------------------------------------------
  // Playing
  // ---------------------------------------------------------------------------

  private seatOf(id: string | null): Seat | undefined {
    return this.seats.find((s) => s.player.id === id);
  }

  /** Hold `keys` of `placed` down under `id` and sound `pitch`; returns the hold's serial. */
  private hold(id: string, placed: Seat, keys: string[], pitch: number | null, velocity?: number, midi = false): number {
    if (this.held.has(id)) this.unhold(id);
    const obj = placed.player.id, program = placed.player.program;
    for (const k of keys) this.down(obj, k, 1);
    this.held.set(id, { obj, struck: obj, keys, serial: ++this.serial, program, pitch: pitch ?? undefined, midi });
    if (pitch !== null) this.host.noteOn(program, pitch, velocity, obj);
    return this.serial;
  }

  /** Let go of hold `id` — only the press numbered `serial`, when given. */
  private unhold(id: string, serial?: number): void {
    const h = this.held.get(id);
    if (!h || (serial !== undefined && h.serial !== serial)) return;
    this.held.delete(id);
    for (const k of h.keys) this.down(h.obj, k, -1);
    if (h.program !== undefined && h.pitch !== undefined) this.host.noteOff(h.program, h.pitch, h.struck);
  }

  private down(obj: string, key: string, delta: number): void {
    const id = `${obj}\n${key}`;
    const n = (this.downs.get(id) ?? 0) + delta;
    if (n <= 0) {
      this.downs.delete(id);
      this.picture.press(obj, key, false);
      this.wake();
    } else {
      this.downs.set(id, n);
      if (n === 1 && delta > 0) { this.picture.press(obj, key, true); this.wake(); }
    }
  }

  /**
   * Press part `key` of `obj` (a pointer): it goes down and sounds. What a note has lit plays that note, whatever it
   * would give by itself: a flute's thumb is down for a D and for a B. Returns the hold's serial.
   */
  private pressKey(obj: string, key: string): number {
    const placed = this.seatOf(obj);
    if (!placed) return 0;
    const now = this.now(), yours = obj === this.joined, lit = now.waiting ? null : playedBy(placed, key, now.t, yours, yours && now.running ? this.lookahead : 0);
    const pitch = lit ? lit.pitch : placed.figure.pitchOf(key);
    const keys = lit?.keys ?? (pitch === null ? [key] : placed.figure.light([pitch], { pressed: key }));
    if (!keys.includes(key)) keys.push(key);
    return this.hold(`ptr:${obj}\n${key}`, placed, keys, pitch, this.velocity);
  }

  private releaseKey(obj: string, key: string, serial?: number): void {
    this.unhold(`ptr:${obj}\n${key}`, serial);
  }

  /** Release after the press has shown for MIN_PRESS_MS. */
  private releaseLater(obj: string, key: string, at: number, serial: number): void {
    const wait = Math.max(0, MIN_PRESS_MS - (performance.now() - at));
    setTimeout(() => this.releaseKey(obj, key, serial), wait);
  }

  /** Pointers and letters (not MIDI): what focus leaving takes with it. */
  private releaseInput(): void {
    for (const [id, h] of [...this.held]) if (!h.midi) this.unhold(id);
    this.pointers.clear();
  }

  private releaseAll(): void {
    for (const id of [...this.held.keys()]) this.unhold(id);
    this.pointers.clear();
    this.pedals.clear();
  }

  /** What a press there means. Close to somebody only they are played: whoever stands beside them is somebody to go to. */
  private under({ clientX, clientY }: MouseEvent, touch: boolean): Hit | null {
    const hit = this.picture.hit(clientX, clientY, touch);
    return hit?.key && this.focus && hit.seat.player.id !== this.focus ? { seat: hit.seat, key: null } : hit;
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    const touch = e.pointerType !== "mouse", hit = this.under(e, touch);
    this.goes = hit && !hit.key ? hit.seat.player.id : null;
    if (!hit?.key) {
      // Not a key: a mouse drag here turns the drawing (touch keeps scrolling the page).
      // Captured only once it moves: a capture retargets the click.
      if (!touch) this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      return;
    }
    const obj = hit.seat.player.id, { key } = hit;
    const p = { obj, key, at: performance.now(), x: e.clientX, y: e.clientY, touch, plays: false, serial: 0 };
    this.pointers.set(e.pointerId, p);
    // A finger may be about to scroll the page: it plays when it lifts, if it has not. Whoever has sat down
    // at this instrument plays it, with as many fingers as they have, and is heard when they land.
    if (touch && obj !== this.joined) return;
    p.plays = true;
    e.preventDefault();
    this.el.focus({ preventScroll: true });
    p.serial = this.pressKey(obj, key);
    try {
      this.picture.canvas.setPointerCapture(e.pointerId);
    } catch { /* the pointer is already gone */ }
  }

  /** Two fingers on the drawing. A page that is being scrolled already is let go on. */
  private onTouches(e: TouchEvent): void {
    const playing = [...this.pointers.values()].some((p) => p.plays && p.touch);
    if (playing && e.cancelable) e.preventDefault();
    if (playing || e.touches.length !== 2 || !e.cancelable) { this.pinch = null; return; }
    e.preventDefault();
    // They are no taps. What a mouse holds down stays down until it lets go.
    for (const [id, p] of this.pointers) if (p.touch) this.pointers.delete(id);
    const [a, b] = [e.touches[0]!, e.touches[1]!], now = { apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }, was = this.pinch;
    this.pinch = now;
    if (!was || !(was.apart > 0)) return;
    this.zoomBy(now.apart / was.apart, now.x, now.y);
    if (Math.hypot(now.x - was.x, now.y - was.y) > 0.5) this.turnBy(now.x - was.x, now.y - was.y);
  }

  /** Mouse: slide across keys without lifting (a glissando). Touch: moving past the slop makes it a scroll. */
  private onPointerMove(e: PointerEvent): void {
    const d = this.drag;
    if (d && d.id === e.pointerId) {
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
      if (!d.moved) try { this.picture.canvas.setPointerCapture(e.pointerId); } catch { /* gone */ }
      d.moved = true; this.goes = null;
      this.turnBy(e.clientX - d.x, e.clientY - d.y);
      d.x = e.clientX; d.y = e.clientY;
      return;
    }
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === "mouse") { const hit = this.under(e, false); this.picture.canvas.style.cursor = hit?.key || (hit && hit.seat.player.id !== this.focus) ? "pointer" : ""; }
      return;
    }
    if (!p.plays) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_SLOP_PX) this.pointers.delete(e.pointerId);
      return;
    }
    const hit = this.picture.hit(e.clientX, e.clientY, p.touch);
    if (!hit?.key || hit.seat.player.id !== p.obj || hit.key === p.key) return;
    this.releaseKey(p.obj, p.key, p.serial);
    p.key = hit.key;
    p.at = performance.now();
    p.serial = this.pressKey(p.obj, p.key);
  }

  private onPointerUp(e: PointerEvent): void {
    if (this.drag && this.drag.id === e.pointerId) {
      this.drag = null;
      return;
    }
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    if (!p.plays) {
      // A tap: it lifted where it landed and the browser never took it for a pan.
      if (e.type !== "pointerup") return;
      const serial = this.pressKey(p.obj, p.key);
      setTimeout(() => this.releaseKey(p.obj, p.key, serial), TAP_HOLD_MS);
      return;
    }
    this.releaseLater(p.obj, p.key, p.at, p.serial);
  }

  /** Press an instrument to look closer. */
  private onClick(): void {
    // Stepping back is a word or Esc (a click on the paper would leave the close-up mid-way through a double-click zoom).
    const { goes } = this;
    this.goes = null;
    if (goes && goes !== this.focus) this.setFocus(goes);
  }

  /** Is this key of the keyboard a note on the instrument? */
  private plays(code: string): boolean {
    const target = this.target();
    return Boolean(target && (target.figure.kind === "drums" ? DRUM_KEYS : LAYOUTS[this.layout])[code] !== undefined);
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const code = e.code || e.key;
    if (e.target instanceof HTMLSelectElement) return; // its letters choose from its list
    // A release always counts, modifiers or not: a key let go with ⌘ or Shift down
    // must not leave its note ringing (holds are named by physical key, which Shift
    // doesn't change).
    if (!down) {
      this.unhold(`key:${code}`);
      return;
    }
    // macOS sends no keyup while ⌘ is held: let go of every letter now.
    if (e.key === "Meta") {
      for (const [id, h] of [...this.held]) if (id.startsWith("key:") && !h.midi) this.unhold(id);
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const joined = this.joined !== null;
    if (e.key === "Escape" && (this.joined || !this.stays())) {
      e.preventDefault();
      if (this.joined) this.setJoined(null);
      else this.setFocus(null);
      return;
    }
    const target = this.target();
    const pitched = Boolean(target && target.figure.kind !== "drums");
    // A note key wins over everything below (digits, 0, = are notes in two rows while joined).
    const offset = pitched ? LAYOUTS[this.layout][code] : undefined;
    const rowsDigits = this.layout === "rows" && !joined && /^Digit|^Equal$/.test(code);
    if (target && offset !== undefined && !rowsDigits) {
      e.preventDefault();
      if (!e.repeat) this.playHold(target, `key:${code}`, this.baseFor(target) + offset, this.velocity);
      return;
    }
    if (target && !pitched && DRUM_KEYS[code] !== undefined) {
      e.preventDefault();
      if (!e.repeat) this.playHold(target, `key:${code}`, DRUM_KEYS[code], this.velocity);
      return;
    }
    if (target && pitched && ((joined && (e.key === "ArrowLeft" || e.key === "ArrowRight")) || (this.layout === "typing" && (code === "KeyZ" || code === "KeyX")))) {
      e.preventDefault();
      this.shiftOctave(target, e.key === "ArrowLeft" || code === "KeyZ" ? -12 : 12);
      return;
    }
    if (this.layout === "typing" && (code === "KeyC" || code === "KeyV")) {
      e.preventDefault();
      this.velocity = Math.min(127, Math.max(10, this.velocity + (code === "KeyV" ? VELOCITY_STEP : -VELOCITY_STEP)));
      this.flash(`velocity ${this.velocity}`);
      return;
    }
    if (e.key === "+" || e.key === "=") { e.preventDefault(); this.step(true); return; }
    if (e.key === "-" || e.key === "_") { e.preventDefault(); this.step(false); return; }
    if (e.key === "0") { e.preventDefault(); this.look(); return; }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); this.goAlong(e.key === "ArrowRight" ? 1 : -1); return; }
    if (/^[1-9]$/.test(e.key)) {
      const placed = this.seats[Number(e.key) - 1];
      if (placed) { e.preventDefault(); this.setFocus(placed.player.id); }
    }
  }

  /** To the next player as they stand there from left to right, or to the first of them. */
  private goAlong(by: 1 | -1): void {
    const row = [...this.seats].sort((a, b) => a.place[3] - b.place[3]), now = row.findIndex((s) => s.player.id === this.focus);
    const next = row[now < 0 ? (by > 0 ? 0 : row.length - 1) : (now + by + row.length) % row.length];
    if (next && row.length > 1) this.setFocus(next.player.id);
  }

  private shiftOctave(target: Seat, by: number): void {
    this.bases.set(target.player.id, this.clampBase(this.baseFor(target) + by));
    this.caption();
    this.letters();
    this.warmWindow();
    if (target.player.id === this.joined && !this.whole) this.look();
  }

  setLayout(layout: Layout): void {
    if (layout === this.layout) return;
    this.releaseInput();
    this.layout = layout;
    try { localStorage.setItem(LAYOUT_PREF_KEY, layout); } catch { /* storage blocked */ }
    this.caption();
    this.letters();
    this.warmWindow();
    const target = this.target();
    if (target && target.player.id === this.joined && !this.whole) this.look();
  }

  /** The instrument letters and MIDI play: the part you joined, the one in view, or the melody. */
  private target(): Seat | undefined {
    return (this.joined ? this.seatOf(this.joined) : undefined) ?? this.focused() ?? this.seats[0];
  }

  /** Keep the letter window on the samples (A0–C8): its lowest C between C1 and the top that still fits. */
  private clampBase(base: number): number {
    const top = 12 * Math.floor((108 - SPAN[this.layout]) / 12);
    return Math.min(top, Math.max(24, base));
  }

  /** Where `placed`'s letter window starts: a C, set so the window centres on the part's range. */
  private baseFor(placed: Seat): number {
    const moved = this.bases.get(placed.player.id);
    if (moved !== undefined) return this.clampBase(moved);
    const { low, high } = placed.player;
    const mid = Number.isFinite(low) ? (low + high) / 2 : 60;
    return this.clampBase(12 * Math.round((mid - SPAN[this.layout] / 2) / 12));
  }

  /** Hold `pitch` on `placed` under the name `hold` (a letter, a MIDI note) until it is let go. */
  private playHold(placed: Seat, hold: string, pitch: number, velocity?: number, midi = false): void {
    this.hold(hold, placed, placed.figure.light([pitch]), pitch, velocity, midi);
  }

  // ---------------------------------------------------------------------------
  // Joining the band
  // ---------------------------------------------------------------------------

  /** Take over `id`'s part, or hand it back (null). */
  setJoined(id: string | null): void {
    if (id === null) this.pendingJoin = null;
    this.arrive();
    if (id !== null && !this.seats.length && this.coming && !stageFiguresReady()) {
      const incoming = this.coming.players.find((p) => p.id === id);
      if (incoming && (this.host.canJoin?.(incoming) ?? true)) this.pendingJoin = id;
      return;
    }
    const placed = id ? this.seatOf(id) : undefined;
    if (id && (!placed || !(this.host.canJoin?.(placed.player) ?? true))) return;
    this.pendingJoin = null;
    if (id === this.joined) return;
    this.releaseAll();
    this.joined = this.picture.yours = id;
    this.host.join?.(placed?.player ?? null);
    if (placed && this.focus !== placed.player.id) this.setFocus(placed.player.id);
    else if (this.visible) this.look();
    this.caption();
    this.letters();
    if (!placed) return;
    this.warmWindow();
    // Whoever asked for it with a press plays from here on: a letter must not be meant for the word that was pressed.
    if (navigator.userActivation?.isActive ?? true) this.el.focus({ preventScroll: true });
  }

  /** Whoever the drawing is close to. */
  get closeTo(): Player | null {
    return this.focused()?.player ?? null;
  }

  get joinedPart(): string | null {
    return this.joined;
  }

  /** You take over the part of whoever is close, or of the first who can be joined; or hand it back. */
  playAlong(on: boolean): void {
    const can = (seat: Seat | undefined) => (seat && (this.host.canJoin?.(seat.player) ?? true) ? seat.player.id : null);
    const incoming = !this.seats.length ? this.here.find((p) => this.host.canJoin?.(p) ?? true)?.id ?? null : null;
    this.setJoined(on ? can(this.focused()) ?? this.seats.map(can).find(Boolean) ?? incoming : null);
  }

  /** Each mapped key of the joined keyboard carries the character the user's own keyboard prints there. */
  private letters(): void {
    const seat = this.seatOf(this.joined), on = new Map<string, string>();
    // Without such a keyboard they would be read as the names of the notes.
    if (seat && hasKeyboard() && lettered(seat)) for (const [code, offset] of Object.entries(LAYOUTS[this.layout])) {
      const key = seat.figure.light([this.baseFor(seat) + offset])[0];
      if (key) on.set(key, (this.layoutMap?.get(code) ?? printed(code)).toUpperCase());
    }
    this.picture.letters = seat && on.size ? { player: seat.player.id, on } : null;
    this.wake();
  }

  private flash(text: string): void {
    this.notice = text;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => { this.notice = ""; this.caption(); }, 4000);
    this.caption();
  }

  /** Web MIDI: every key of a real keyboard plays the joined part, with velocity and the sustain pedal. */
  private async connectMidi(): Promise<void> {
    const nav = navigator as Navigator & { requestMIDIAccess?: () => Promise<MIDIAccess> };
    try {
      // One access, kept: a second request would deliver every message twice.
      const access = this.midiAccess ?? (this.midiAccess = await nav.requestMIDIAccess!());
      const attach = () => {
        const names: string[] = [];
        const here = new Set<number>();
        for (const input of access.inputs.values()) {
          const id = this.midiInputs.get(input) ?? this.midiInputs.set(input, this.midiCount++).get(input)!;
          here.add(id);
          input.onmidimessage = (m) => { if (m.data) this.onMidi(m.data, id); };
          names.push(input.name ?? "keyboard");
        }
        // A keyboard that was pulled out holds nothing down.
        for (const [id, h] of [...this.held]) if (h.midi && !here.has(Number(id.split(":")[1]))) this.unhold(id);
        this.flash(names.length ? `midi: ${names.join(", ")}` : "midi: no keyboard found — plug one in");
      };
      attach();
      access.onstatechange = attach;
    } catch {
      this.flash("midi isn't allowed here — try the full player in a new tab");
    }
  }

  /** Each keyboard, and each of its channels, has keys and a pedal of its own. */
  private onMidi(data: Uint8Array, from: number): void {
    const [status, d1, d2] = data, cmd = status & 0xf0, by = `midi:${from}:${status & 0x0f}:`, down = this.pedals.get(by);
    // MIDI plays only the part you joined; a note-off still releases what it started.
    const placed = this.joined ? this.seatOf(this.joined) : undefined;
    if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
      if (down) down.add(d1);
      else this.unhold(by + d1);
    } else if (cmd === 0xb0 && d1 === 64 && d2 < 64) {
      this.pedals.delete(by);
      for (const p of down ?? []) this.unhold(by + p);
    } else if (!placed) return;
    else if (cmd === 0x90) {
      down?.delete(d1);
      this.playHold(placed, by + d1, d1, d2, true);
    } else if (cmd === 0xb0 && d1 === 64 && !down) this.pedals.set(by, new Set());
  }
}

function readLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_PREF_KEY) === "rows" ? "rows" : "typing";
  } catch {
    return "typing";
  }
}
