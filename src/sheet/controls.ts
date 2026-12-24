/**
 * @file The controls of the sheet player, and what each is called. At the foot of the page,
 * always in sight: Play, the bars, and what most people want to do. Over the music: who
 * plays along with it. Under it: the rest. They show what they are told and report what is
 * pressed; they decide nothing.
 */
import { choice, either, heard, press, sentence, type Choice, type Heard } from "../marks/marks.js";
import { strip, type Asked } from "../marks/strip.js";
import { INSTRUMENTS, SOUNDFONTS, STYLE_NAMES } from "../music-logic.js";
import { GLYPHS } from "../page/glyphs.js";
import type { Ratio } from "../score/ratio.js";
import { SOURCE_URL } from "../source-info.js";
import { inWords } from "../stage/stage-model.js";
import { el } from "../widget-host.js";
import type { Passage } from "./timeline.js";

/** Styles as a lead sheet would say them. */
const STYLE_WORDS: Partial<Record<(typeof STYLE_NAMES)[number], string>> = { bossa: "bossa nova" };
const SOUND_WORDS: Record<keyof typeof SOUNDFONTS, string> = { default: "real instruments", musyngkite: "MusyngKite", dry: "light samples" };

const SVG = "http://www.w3.org/2000/svg";
/** How far the longest stem reaches over the middle of its head, and the head and a flag under it; and how high that is on the page. */
const [ABOVE, BELOW, BEAT_PX] = [700, 170, 19];
/** Whether there is a note as long as this one, with a dot or without. */
export const isNote = ({ n, d }: Ratio): boolean => (n === 1n && d <= 16n) || (n === 3n && d >= 2n && d <= 16n);
/** The note a tempo counts in, from the engraving's own font. */
function noteSign(beat: Ratio): SVGElement {
  const dotted = beat.n === 3n;
  const plain = dotted ? Number(beat.d) / 2 : Number(beat.d) / Number(beat.n);
  const [wide, note] = GLYPHS[plain <= 2 ? "eca3" : plain >= 8 ? "eca7" : "eca5"]!;
  const [dot, dotShape] = dotted ? GLYPHS.e1e7! : [0, ""];
  const icon = document.createElementNS(SVG, "svg");
  const across = wide + (dotted ? dot + 80 : 0);
  for (const [name, value] of Object.entries({ viewBox: `0 ${-ABOVE} ${across} ${ABOVE + BELOW}`, height: BEAT_PX, width: ((BEAT_PX * across) / (ABOVE + BELOW)).toFixed(1), "aria-hidden": "true", class: "beat" })) icon.setAttribute(name, String(value));
  for (const [shape, x] of dotted ? ([[note, 0], [dotShape, wide + 80]] as const) : ([[note, 0]] as const)) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", shape);
    if (x) path.setAttribute("transform", `translate(${x})`);
    icon.append(path);
  }
  return icon;
}
/** What somebody plays on, to be chosen where they are drawn. */
export const instrumentChoice = (): Choice => choice("", "Instrument", Object.keys(INSTRUMENTS).map((name) => [name, name, inWords(name)] as const));
const BEAT_NAMES: Record<string, string> = { "1/4": "quarter notes", "1/2": "half notes", "1/8": "eighth notes", "3/8": "dotted quarters", "1/1": "whole notes" };

/** "Bars 6 to 8", or what of them. */
export function passageText({ bars: [from, to], whole }: Pick<Passage, "bars" | "whole">): string {
  if (from === to) return whole ? `Bar ${from + 1}` : `Part of bar ${from + 1}`;
  return whole ? `Bars ${from + 1} to ${to + 1}` : `From bar ${from + 1} to bar ${to + 1}`;
}

export interface Wanted extends Asked {
  /** Somebody of the band that a style brings is to be heard, or silent. */
  part(key: string): void;
}

export function buildControls(places: { sentence: HTMLElement; status: HTMLElement; last: HTMLElement }, on: Wanted) {
  const foot = strip(places.status, on, { save: "save-wav" });
  const [words, composer] = [el("span", { className: "how" }), el("span", { id: "composer", className: "mono" })];
  const style = choice("style-select", "Accompaniment", [["", "None", "none"], ...STYLE_NAMES.map((name) => [name, name[0]!.toUpperCase() + name.slice(1), STYLE_WORDS[name] ?? name] as const)]);
  style.select.title = "Drums, bass and chords from the chord symbols";
  const band = el("span", { className: "players" });
  places.sentence.append(words, el("span", {}, "Accompaniment: ", style.el), band);
  places.sentence.after(composer);

  const edit = either("edit", "Notation", ["Edit the notation", "Close the notation"]);
  edit.el.setAttribute("aria-controls", "editor-pane");
  const midi = press("Save as MIDI", "save-midi", "A MIDI file with a track for each part");
  const send = press("Send it to the chat", "send", "The notation, as it is now");
  const ask = press("ask about it", "ask-selection-btn", "Send this passage to the chat with a question");
  const letGo = press("let go", "let-go");
  const stage = either("stage-toggle", "The instruments", ["Show the instruments", "Hide the instruments"]);
  const fullscreen = either("fullscreen", "The whole window", ["Fill the window", () => (about.chat ? "Back to the chat" : "Back to the page")]);
  const room = either("room", "Room", ["turn the echo on", "turn the echo off"], "Notes ring out as in a room, or stop dead");
  const sound = choice("soundfont-select", "Sound", (Object.keys(SOUNDFONTS) as (keyof typeof SOUNDFONTS)[]).map((name) => [name, SOUNDFONTS[name].label, SOUND_WORDS[name]] as const));
  const source = el("a", { id: "source-link", className: "press", text: "source and licences", attrs: { href: SOURCE_URL } });

  /** What there is to say something about. */
  const about = { ask: true, files: false, chat: false, window: true, chosen: "" };
  let said = "";
  function arrange(): void {
    const { ask: asks, files, chat, window, chosen: passage } = about;
    [foot.save.el.hidden, midi.hidden, send.hidden, fullscreen.el.hidden] = [!files, !files, !chat, !window];
    const now = JSON.stringify(about);
    if (now === said) return;
    said = now;
    const active = document.activeElement as HTMLElement | null;
    foot.open(...(passage ? [el("span", { className: "passage" }, ...sentence(`${passage}: `, ...(asks ? [ask, ", "] : []), letGo))] : []));
    const words = [edit.el, midi, send, stage.el, fullscreen.el].filter((word) => !word.hidden);
    places.last.replaceChildren(
      el("p", { className: "more" }, ...words),
      el("p", { className: "more mono" }, el("span", {}, "sound: ", sound.el), room.el, source),
      // Whatever has no place in it now can still be asked for by name.
      el("span", { attrs: { hidden: true } }, ...[midi, send, fullscreen.el, ...(asks ? [] : [ask])].filter((b) => b.hidden || b === ask)),
    );
    if (active?.isConnected) active.focus({ preventScroll: true });
  }

  arrange(); // everything has its place on the page from here on, seen or not
  const players = new Map<string, Heard>();
  return {
    foot: foot.el, play: foot.play, seek: foot.ruler.seek, voice: foot.voice, style, loop: foot.loop.el, along: foot.along.el, edit: edit.el, ask, letGo,
    room: room.el, sound, wav: foot.save.el, midi, send, stage: stage.el, fullscreen: fullscreen.el,
    showRange: foot.ruler.range, showPosition: foot.ruler.at, showSaving: foot.showSaving, showNothing: foot.empty,

    offer(what: Partial<Pick<typeof about, "ask" | "files" | "chat" | "window">>) { Object.assign(about, what); arrange(); },
    /** How it is to be played, in the words of whoever wrote it, and who that was. */
    showPiece(how: string, who: string) {
      words.textContent = how;
      words.hidden = !how;
      composer.textContent = who && `Music: ${who}`;
    },
    showRoom: room.show,
    showNotation: edit.show,
    showFullscreen: fullscreen.show,
    showStage: stage.show,
    showAlong: foot.along.show,
    /** What is chosen on the page. */
    showPassage(passage: Passage | null) {
      about.chosen = passage ? passageText(passage) : "";
      arrange();
    },
    /** What goes round: when, and from which bar to which. */
    showLoop(goes: { from: number; to: number; bars: readonly [number, number] } | null) {
      foot.loop.show(Boolean(goes));
      foot.ruler.round(goes && { from: goes.from, to: goes.to, names: [String(goes.bars[0] + 1), String(goes.bars[1] + 1)] });
    },
    showPace(beat: Ratio, beats: number, rate: number) {
      const now = Math.round(beats * rate);
      foot.pace.show([noteSign(beat), el("span", { className: "equals", text: " = " })], now, `Tempo: ${now} ${BEAT_NAMES[`${beat.n}/${beat.d}`] ?? "beats"} a minute`, rate === 1 ? "" : `back to ${Math.round(beats)}`);
    },
    /** The band a style brings: they have no line of music to be named beside. */
    showBand(parts: readonly { key: string; name: string; muted: boolean }[]) {
      band.hidden = !parts.length;
      if (parts.map((p) => p.key).join() !== [...players.keys()].join()) {
        players.clear();
        for (const { key, name } of parts) {
          const one = heard(name);
          one.el.classList.add("part");
          one.el.dataset.part = key;
          one.el.addEventListener("click", () => on.part(key));
          players.set(key, one);
        }
        band.replaceChildren(...[...players.values()].map((p) => p.el));
      }
      for (const { key, muted } of parts) players.get(key)!.show(muted ? "silent" : "heard");
    },
  };
}
export type Controls = ReturnType<typeof buildControls>;
