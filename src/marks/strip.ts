/**
 * @file The strip at the foot of a player, the same for a score and for a live pattern: Play,
 * where the music is and what goes round, slower and faster, playing along, saving. It is
 * always in sight, and the player speaks in it, beside what was pressed. A page hides what it
 * does not have. What is open just now, "let go" or "take it back", stands at the end where
 * there is room, and else over the strip: nothing in it moves because something was pressed.
 *
 *   const foot = strip(status, { pace, drag, step });
 *   page.append(foot.el);                         // sticky at the bottom is the page's own business
 *   foot.ruler.range(0, seconds, bars); foot.loop.el.addEventListener("click", …);
 *   foot.open(playTheChange, takeItBack);
 *
 * To see it and to press it: dev/marks.ts, http://localhost:5177/marks.html.
 */
import { el } from "../widget-host.js";
import { dial, foot, playMark, ruler, verb, voice, type Dial, type Rounds, type Ruler, type Verb, type Voice } from "./marks.js";

export interface Asked extends Rounds {
  /** Slower, faster, or (0) as it is written. */
  pace(by: -1 | 0 | 1): void;
}
export interface Strip {
  el: HTMLElement;
  play: ReturnType<typeof playMark>;
  ruler: Ruler;
  loop: Verb;
  pace: Dial;
  along: Verb;
  save: Verb;
  /** What the player says takes the place of the clock for as long as it is to be seen. */
  voice: Voice;
  /** With nothing to play, there is only what is said. */
  empty(on: boolean): void;
  /** Words for what is open just now. */
  open(...words: Node[]): void;
  /** Making a file takes a while, and that it is done is seen for a moment. Only the sign changes: nothing beside it may move. */
  showSaving(state: "saving" | "saved" | ""): void;
}
const SAVED_MS = 2600;

/** `said` is the page's live region. `ids` are for whoever knows the buttons by other names. */
export function strip(said: HTMLElement, on: Asked, ids: Partial<Record<"play" | "loop" | "pace" | "along" | "save", string>> = {}): Strip {
  const play = playMark(ids.play ?? "play");
  const time = ruler(on);
  const speaker = voice(said, time.clock);
  time.el.append(speaker.el);
  const loop = verb(ids.loop ?? "loop", "loop", "Loop", "Again and again: these bars, or what is chosen");
  const pace = dial(ids.pace ?? "pace", { less: "slower", more: "faster" }, on.pace, () => on.pace(0));
  const along = verb(ids.along ?? "play-along", "keys", "Play along", "Take somebody's place, on your keyboard or on the drawing");
  const save = verb(ids.save ?? "save", "save", "Save", "What you hear, as a sound file");
  const words = el("p", { className: "answer" });
  const base = foot(play.el, time.el, loop.el, pace.el, along.el, save.el, words);
  let saved: ReturnType<typeof setTimeout> | undefined;
  return {
    el: base, play, ruler: time, loop, pace, along, save, voice: speaker,
    empty(on) { base.classList.toggle("empty", on); },
    open(...now) { words.replaceChildren(...now); },
    showSaving(state) {
      clearTimeout(saved);
      save.show(state === "saving", "Save", state === "saved" ? "done" : "save");
      if (state === "saved") saved = setTimeout(() => save.show(false), SAVED_MS);
    },
  };
}
