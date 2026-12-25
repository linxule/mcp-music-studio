/**
 * @file Marks: what the pages of the studio are made of. No page has a copy of any of it.
 *
 * Whatever does something looks like it, in one of three ways:
 *   verb        a sign that everybody knows and a word that says what it does: Loop, Save
 *   heard       somebody's name with a speaker, which is on, or crossed out
 *   choice      what is chosen, with the arrow of a menu
 * and in a line of text, `press`: underlined words that say what they do.
 *
 * For everyone (the score, the live pattern, the front page):
 *   marks.css   the inks for light and dark, the look of everything here, and the page:
 *               `h1`, `.figure`, `.heading`, `.name` in the margin, `.last` lines, `.mono`
 *   faces.ts    the faces. Wait for `facesReady` before you measure words
 *   sign        the signs alone
 *   playMark    Play and Pause
 *   dial        slower and faster, and what it is now
 *   sentence    words and text in a row: a comma stays with the word before it
 *   either      underlined words that say what a press does now: "show the band", "hide the band"
 *   voice       somebody's place on the page, where the player speaks too
 *   ruler       the bars from the first to the last, where the music is, and what goes round
 * For the foot of a player:
 *   foot        Play, what stands over the verbs, and the verbs
 *   strip.ts    a whole one, with a ruler: for a score, or whatever else has bars and an end
 *
 * They show what they are told and report what is pressed. They decide nothing.
 */
import "./marks.css";
import { el } from "../widget-host.js";

export { facesReady } from "./faces.js";

const SVG = "http://www.w3.org/2000/svg";
/** What is filled, and what is drawn with a line, on 24 by 24. */
const SIGNS = {
  play: ["M6 3.4v17.2L20.4 12z"],
  pause: ["M7.5 3.5h2.4v17H7.5zM14.1 3.5h2.4v17h-2.4z"],
  loop: ["M15.4 1.4 21 5.4l-5.6 4zM8.6 14.6 3 18.6l5.6 4z", "M4.6 10.2A6.6 6.6 0 0 1 11 5.4h6.2M19.4 13.8A6.6 6.6 0 0 1 13 18.6H6.8"],
  heard: ["M2.6 8.8v6.4h4.2l5.4 4.6V4.2L6.8 8.8z", "M15.2 8.6a4.6 4.6 0 0 1 0 6.8M18 5.6a8.8 8.8 0 0 1 0 12.8"],
  silent: ["M2.6 8.8v6.4h4.2l5.4 4.6V4.2L6.8 8.8z", "m15.4 9 6 6m0-6-6 6"],
  keys: ["M6.8 4.6H11V13H6.8zM13 4.6h4.2V13H13z", "M2.6 4.6h18.8v14.8H2.6zM8.9 13v6.4M15.1 13v6.4"],
  save: ["M6.4 10.6h11.2L12 17z", "M12 3v11.4M4 20.2h16"],
  done: ["M9.7 19.4 2.9 12.6l2-2 4.8 4.8L19.2 5.9l1.9 2.1z"],
  record: ["M12 4.6a7.4 7.4 0 1 0 0 14.8a7.4 7.4 0 1 0 0-14.8z"],
  stop: ["M5.6 5.6h12.8v12.8H5.6z"],
  menu: ["M6 9.4h12l-6 6.4z"],
  window: ["M14.6 3H21v6.4zM9.4 21H3v-6.4z", "M18.4 5.6 13.8 10.2M5.6 18.4 10.2 13.8"],
} as const satisfies Record<string, readonly [filled: string, drawn?: string]>;
export type Sign = keyof typeof SIGNS;
export function sign(name: Sign): SVGSVGElement {
  const picture = document.createElementNS(SVG, "svg");
  for (const [key, value] of [["viewBox", "0 0 24 24"], ["class", "sign"], ["aria-hidden", "true"]] as const) picture.setAttribute(key, value);
  for (const [i, shape] of SIGNS[name].entries()) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", shape);
    if (i) path.setAttribute("class", "line");
    picture.append(path);
  }
  return picture;
}

export interface Verb {
  el: HTMLButtonElement;
  /** Whether it is doing it now, and, if a press then means something else, the word for that: "Record", "Stop 0:12". */
  show(on: boolean, word?: string, as?: Sign): void;
}
/** Something to do. While it lasts, it is in the ink of whatever a hand has done. */
export function verb(id: string, as: Sign, word: string, title = ""): Verb {
  const text = el("span", { text: word });
  const button = el("button", { id, className: "verb", ...(title ? { title } : {}), attrs: { type: "button" } }, sign(as), text);
  let shown = as;
  return { el: button, show(on, said = word, now = as) {
    button.setAttribute("aria-pressed", String(on));
    if (text.textContent !== said) text.textContent = said;
    if (now !== shown) button.replaceChild(sign((shown = now)), button.firstChild!);
  } };
}

export interface Heard {
  el: HTMLButtonElement;
  /** `yours`: not played, because the listener does. */
  show(state: "heard" | "silent" | "yours"): void;
}
/** Somebody who can be heard or not. Their name is not underlined: the speaker beside it says what a press does. */
export function heard(name: string): Heard {
  const button = el("button", { className: "heard", attrs: { type: "button" } }, el("span", { text: name }), sign("heard"));
  return { el: button, show(state) {
    if (button.dataset.state === state) return;
    button.dataset.state = state;
    button.setAttribute("aria-pressed", String(state === "heard"));
    button.title = state === "heard" ? `Silence ${name}` : `Hear ${name}`;
    button.replaceChild(sign(state === "yours" ? "keys" : state), button.lastChild!);
  } };
}

/** Words that do something, in a line of text. */
export const press = (text: string, id = "", title = ""): HTMLButtonElement =>
  el("button", { className: "press", text, ...(id ? { id } : {}), ...(title ? { title } : {}), attrs: { type: "button" } });

/** A line may break after a word that can be pressed, but not between it and its comma. */
export const sentence = (...parts: (Node | string)[]): Node[] => parts.flatMap((part, i) => {
  const before = parts[i - 1];
  if (typeof part !== "string") {
    const [mark] = (typeof parts[i + 1] === "string" && /^[^\s\p{L}\p{N}]+/u.exec(parts[i + 1] as string)) || [];
    return [mark ? el("span", { className: "kept" }, part, mark) : part];
  }
  return [document.createTextNode(before && typeof before !== "string" ? part.replace(/^[^\s\p{L}\p{N}]+/u, "") : part)];
});

export interface Choice {
  el: HTMLElement;
  /** The real menu. Listen for its `change`. */
  select: HTMLSelectElement;
  /** Choose without anybody pressing. */
  set(value: string): void;
}
/** `word` is how a choice reads on the page, if not as it does in the list. */
export function choice(id: string, label: string, options: readonly (readonly [value: string, text: string, word?: string])[]): Choice {
  const word = el("span", { attrs: { "aria-hidden": "true" } });
  const select = el("select", { id, attrs: { "aria-label": label } }, ...options.map(([value, text]) => el("option", { text, attrs: { value } })));
  const show = () => {
    const chosen = options[select.selectedIndex], text = chosen ? (chosen[2] ?? chosen[1]) : "";
    // Written again, even the same word has the whole page laid out anew.
    if (word.textContent !== text) word.textContent = text;
  };
  select.addEventListener("change", show);
  show();
  return { el: el("span", { className: "choice" }, word, sign("menu"), select), select, set(value) { select.value = value; show(); } };
}

export interface Either {
  el: HTMLButtonElement;
  show(on: boolean): void;
}
/** The words say what a press does now, and may depend on where this is. `label` names the thing itself for a screen reader, whose user hears "pressed" or "not pressed" with it. */
export function either(id: string, label: string, [turnOn, turnOff]: readonly [turnOn: string, turnOff: string | (() => string)], title = ""): Either {
  const button = press(turnOn, id, title);
  button.setAttribute("aria-label", label);
  return { el: button, show(on) { button.textContent = !on ? turnOn : typeof turnOff === "string" ? turnOff : turnOff(); button.setAttribute("aria-pressed", String(on)); } };
}

export function playMark(id = "play"): { el: HTMLButtonElement; show(playing: boolean, loading?: boolean): void } {
  const button = el("button", { id, className: "play", attrs: { type: "button" } });
  const show = (playing: boolean, loading = false) => {
    // Whatever a press would stop shows as something to stop, the wait for the first sounds too.
    const now = playing || loading ? "pause" : "play";
    if (button.dataset.sign !== now) button.replaceChildren(sign((button.dataset.sign = now)));
    button.setAttribute("aria-label", playing ? "Pause" : loading ? "Stop loading" : "Play");
    button.dataset.playing = String(playing);
    button.toggleAttribute("data-loading", loading);
  };
  show(false);
  return { el: button, show };
}

export interface Voice {
  el: HTMLElement;
  /** Whose place it is. */
  is(name: string): void;
  /** What the player says is always read out. On the page it is seen `not` at all, for `a moment`, or `until` it says something else. */
  say(text: string, seen?: "not" | "a moment" | "until"): void;
}
const MOMENT_MS = 2600;
/** `said` may be an element that is on the page already; it is a live region. `who` is whatever gives way to it. */
export function voice(said: HTMLElement, who: HTMLElement = el("span")): Voice {
  who.classList.add("who");
  said.classList.add("said");
  const place = el("span", { className: "voice mono" }, who, said);
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    el: place,
    is(name) { who.textContent = name; },
    say(text, seen = "not") {
      // A moment is not cut short by something nobody needs to see.
      if (seen !== "not" || !timer) {
        clearTimeout(timer);
        timer = undefined;
        place.classList.toggle("speaking", seen !== "not" && text !== "");
      }
      said.textContent = text;
      if (seen === "a moment") timer = setTimeout(() => { timer = undefined; place.classList.remove("speaking"); }, MOMENT_MS);
    },
  };
}

export interface Dial {
  el: HTMLElement;
  /** The number and what stands before it, how that is read out, and, if somebody has changed it, the way back: "back to 66". */
  show(before: (Node | string)[], reads: number, spoken: string, back?: string): void;
}
/**
 * "slower ♩ = 66 faster". `id` is the number's; `onStep` is told −1 or 1, and `onReset` that the written value is wanted back.
 * The way back is the number itself, once somebody has changed it: nothing in a row of controls moves because one of them was pressed.
 */
export function dial(id: string, { less, more }: { less: string; more: string }, onStep: (by: -1 | 1) => void, onReset: () => void): Dial {
  const number = el("output", { id });
  const step = (word: string, by: -1 | 1) => {
    const button = el("button", { className: "verb", text: word, id: `${id}-${word}`, attrs: { type: "button" } });
    button.addEventListener("click", () => onStep(by));
    return button;
  };
  const [down, up, back] = [step(less, -1), step(more, 1), press("", `${id}-reset`)];
  const group = el("span", { className: "dial" }, down, el("span", { className: "reads" }, number, back), up);
  back.addEventListener("click", () => { up.focus({ preventScroll: true }); onReset(); });
  group.addEventListener("keydown", (event) => {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key];
    if (!by) return;
    onStep(by as -1 | 1);
    event.preventDefault();
    event.stopPropagation();
  });
  return { el: group, show(before, reads, spoken, way = "") {
    number.replaceChildren(...before, el("b", { text: String(reads) }));
    number.setAttribute("aria-label", spoken);
    group.classList.toggle("changed", Boolean(way));
    back.textContent = back.title = way;
    back.hidden = !way;
  } };
}

/** Seconds as a clock: 1:04, and -0:03 while counting in. */
export function clockText(seconds: number): string {
  const whole = Math.floor(Math.abs(seconds) + (seconds < 0 ? 0.999 : 0));
  return `${seconds < 0 && whole ? "-" : ""}${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export type Side = "from" | "to";
/**
 * One end of what goes round: on the ruler and on the music it is the same thing to take hold of,
 * with the number of its bar. `on` is told where the end itself is, wherever it was taken hold of;
 * and of a press that was not a drag, where that was.
 */
export function end(side: Side, on: { drag(x: number, y: number, done: boolean): void; press(x: number, y: number): void }): HTMLButtonElement {
  const grip = el("button", { className: "end", attrs: { type: "button", "data-side": side } }, el("span", { className: "mono" }));
  let held: { x: number; off: number; moved: boolean } | null = null;
  grip.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
    const { left, right } = grip.getBoundingClientRect();
    held = { x: event.clientX, off: event.clientX - ((side === "from") !== grip.classList.contains("outside") ? left : right), moved: false };
  });
  grip.addEventListener("pointermove", (event) => {
    if (!held) return;
    held.moved ||= Math.abs(event.clientX - held.x) >= DRAG_PX;
    if (held.moved) on.drag(event.clientX - held.off, event.clientY, false);
  });
  for (const type of ["pointerup", "pointercancel"] as const) grip.addEventListener(type, (event) => {
    if (held?.moved) on.drag(event.clientX - held.off, event.clientY, true);
    else if (held && type === "pointerup") on.press(event.clientX, event.clientY);
    held = null;
  });
  return grip;
}

export interface Ruler {
  el: HTMLElement;
  /** At the right end: where the music is, and how long it lasts. */
  clock: HTMLElement;
  /** `input` while it is dragged, `change` when it is let go. */
  seek: HTMLInputElement;
  /** From when to when, with a stroke for each bar: when it begins, and its number. */
  range(from: number, to: number, bars?: readonly { at: number; name: number }[]): void;
  at(t: number): void;
  /** What goes round, and the numbers at its ends. */
  round(stretch: { from: number; to: number; names: readonly [string, string] } | null): void;
}
export interface Rounds {
  /** An end is being dragged, and is here now, in seconds; or it has been let go there. */
  drag(side: Side, t: number, done: boolean): void;
  /** One bar earlier or later, by keyboard. */
  step(side: Side, by: -1 | 1): void;
}
/** Strokes need this much room, numbers this much, and there are never more of them than this. */
const [STROKE_PX, NUMBER_PX, MOST_NUMBERS] = [4, 34, 9];
/** The clock at the right end; what there is to take hold of at an end, and its number; and what a hand moves that only presses. */
const [CLOCK_PX, END_PX, TAG_PX, DRAG_PX] = [92, 30, 22, 4];

export function ruler(on?: Rounds): Ruler {
  const seek = el("input", { id: "seek", attrs: { type: "range", min: "0", max: "1", step: "0.01", value: "0", "aria-label": "Position" } });
  const [now, length] = [el("span", { id: "clock", text: "0:00" }), el("span", { id: "length", text: "0:00" })];
  const strokes = el("div", { className: "strokes mono", attrs: { "aria-hidden": "true" } });
  const stretch = el("div", { className: "stretch" });
  const timeAt = (x: number) => {
    const { left: from, width } = box.getBoundingClientRect();
    return begins + Math.min(1, Math.max(0, (x - from) / width)) * (ending - begins);
  };
  const grip = (side: Side) => end(side, {
    drag: (x, _y, done) => on?.drag(side, timeAt(x), done),
    // Pressed and not dragged, it is only in the way of the ruler.
    press(x) {
      seek.value = String(timeAt(x));
      for (const type of ["input", "change"]) seek.dispatchEvent(new Event(type, { bubbles: true }));
    },
  });
  const ends = { from: grip("from"), to: grip("to") };
  const clock = el("span", { className: "clock" }, now, " / ", length);
  const box = el("div", { className: "ruler" }, strokes, stretch, seek, ends.from, ends.to, clock);
  let [begins, ending, bars]: [number, number, readonly { at: number; name: number }[]] = [0, 1, []];
  const part = (t: number) => Math.min(1, Math.max(0, (t - begins) / (ending - begins)));
  const left = (t: number) => `${part(t) * 100}%`;

  let goes: Parameters<Ruler["round"]>[0] = null;
  const draw = () => {
    const wide = box.clientWidth;
    if (!wide) return;
    const [from, to] = goes ? [part(goes.from) * wide, part(goes.to) * wide] : [NaN, NaN];
    // The ends stand inside, their numbers over the bars they name, unless there is no room for both, and some outside.
    const narrow = to - from < 2 * END_PX;
    const [fromOut, toOut] = [narrow && from >= END_PX, narrow && to <= wide - END_PX];
    ends.from.classList.toggle("outside", fromOut);
    ends.to.classList.toggle("outside", toOut);
    /** What the numbers of the two ends cover, and with them that of the bar one of them stands at. */
    const covered = goes ? [[fromOut ? from - TAG_PX : from, fromOut ? from + 1 : from + TAG_PX], [toOut ? to : to - TAG_PX, toOut ? to + TAG_PX : to]] : [];
    box.classList.toggle("crowded", to > wide - CLOCK_PX);
    const each = (wide * (part(bars.at(-1)?.at ?? ending) || 1)) / Math.max(1, bars.length - 1);
    const every = [1, 4, 8, 16, 32, 64, 128].find((n) => n * each >= NUMBER_PX && bars.length <= n * MOST_NUMBERS) ?? 256;
    strokes.replaceChildren(...bars.flatMap(({ at, name }) => {
      const numbered = (name - 1) % every === 0;
      if (!numbered && each < STROKE_PX) return [];
      const x = part(at) * wide;
      const reaches = x + 6 + 7 * String(name).length;
      const room = numbered && x < wide - CLOCK_PX - NUMBER_PX / 2 && !covered.some(([a, b]) => x < b! - 0.5 && reaches > a!);
      return [el("i", { className: numbered ? "numbered" : "", text: room ? String(name) : "", attrs: { style: `left:${left(at)}` } })];
    }));
  };
  new ResizeObserver(draw).observe(box);

  for (const side of ["from", "to"] as const) {
    const grip = ends[side];
    grip.setAttribute("role", "slider");
    grip.setAttribute("aria-label", side === "from" ? "Loop from" : "Loop to");
    grip.addEventListener("keydown", (event) => {
      const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key];
      if (!by) return;
      event.preventDefault();
      event.stopPropagation();
      on?.step(side, by as -1 | 1);
    });
  }
  const [lowest, highest] = [() => Math.min(...bars.map((b) => b.name)), () => Math.max(...bars.map((b) => b.name))];
  const round: Ruler["round"] = (stretched) => {
    goes = stretched;
    draw();
    for (const part of [stretch, ends.from, ends.to]) part.hidden = !goes;
    if (!goes) return;
    stretch.style.left = ends.from.style.left = left(goes.from);
    stretch.style.width = `${(part(goes.to) - part(goes.from)) * 100}%`;
    ends.to.style.left = left(goes.to);
    for (const [grip, name] of [[ends.from, goes.names[0]], [ends.to, goes.names[1]]] as const) {
      grip.firstChild!.textContent = name;
      const [first, last] = grip === ends.from ? [lowest(), goes.names[1]] : [goes.names[0], highest()];
      grip.setAttribute("aria-valuemin", String(first));
      grip.setAttribute("aria-valuemax", String(last));
      grip.setAttribute("aria-valuenow", name);
      grip.setAttribute("aria-valuetext", `bar ${name}`);
    }
  };
  round(null);
  return {
    el: box, clock, seek, round,
    range(from, to, list = []) {
      [begins, ending, bars] = [from, Math.max(to, from + 0.01), list];
      seek.min = String(begins);
      seek.max = String(ending);
      length.textContent = clockText(to);
      draw();
    },
    at(t) {
      const text = clockText(t);
      if (now.textContent !== text) {
        now.textContent = text;
        seek.setAttribute("aria-valuetext", text);
      }
      seek.value = String(t);
      seek.style.setProperty("--done", left(t));
    },
  };
}

/**
 * The foot of a player, always in sight. It is first in the document, for whoever listens or uses a keyboard. With the class `empty` there is only what is said in it.
 * The verb with the class `answer` is what is open just now. It may lie over the end of the page, which is told how much room it needs there.
 */
export function foot(play: HTMLElement, over: HTMLElement | null, ...verbs: Node[]): HTMLElement {
  const base = el("div", { className: "foot" }, play, ...(over ? [over] : []), el("div", { className: "verbs" }, ...verbs));
  const open = base.querySelector<HTMLElement>(".answer");
  // The page changes its height for it, so not while heights are being measured: WebKit reports that as an error.
  const tell = () => document.documentElement.style.setProperty("--open", getComputedStyle(open!).position === "absolute" ? `${open!.offsetHeight}px` : "0px");
  if (open) new ResizeObserver(() => requestAnimationFrame(tell)).observe(open);
  return base;
}
