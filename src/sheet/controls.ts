/** @file The controls above the page. They show what they are told and report what is pressed; they decide nothing. */
import { INSTRUMENTS, SOUNDFONTS, STYLE_NAMES } from "../music-logic.js";
import { el } from "../widget-host.js";

const PLAY = "M8 5.5v13a1 1 0 0 0 1.52.86l10.5-6.5a1 1 0 0 0 0-1.72l-10.5-6.5A1 1 0 0 0 8 5.5z";
const PAUSE = "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z";
/** Stands for a program the score asks for that has no name in the menu. */
export const FROM_SCORE = "__score__";

const button = (id: string, text: string, title: string, attrs: Record<string, string> = {}) =>
  el("button", { id, className: "chip", text, title, attrs: { type: "button", ...attrs } });
const toggle = (id: string, text: string, title: string) => button(id, text, title, { "aria-pressed": "false" });

function menu(id: string, label: string, options: [value: string, text: string][], shown = true) {
  const select = el("select", { id, attrs: { "aria-label": label } });
  for (const [value, text] of options) select.append(el("option", { text, attrs: { value } }));
  return { select, chip: el("label", { className: "chip" }, ...(shown ? [el("span", { className: "control-label", text: label })] : []), select) };
}

/** Seconds as a clock: 1:04, and -0:03 while counting in. */
export function clockText(seconds: number): string {
  const whole = Math.floor(Math.abs(seconds) + (seconds < 0 ? 0.999 : 0));
  return `${seconds < 0 && whole ? "-" : ""}${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function buildControls(places: { transport: HTMLElement; toolbar: HTMLElement; more: HTMLElement; parts: HTMLElement }) {
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "path");
  const picture = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  picture.setAttribute("viewBox", "0 0 24 24");
  picture.append(icon);
  const play = el("button", { id: "play", className: "play", attrs: { type: "button" } });
  play.append(picture);
  const at = el("span", { id: "clock", className: "clock", text: "0:00" });
  const length = el("span", { id: "length", className: "clock", text: "0:00" });
  const seek = el("input", { id: "seek", className: "seek", attrs: { type: "range", min: "0", max: "1", step: "0.01", value: "0", "aria-label": "Position" } });

  const style = menu("style-select", "Style", [["", "None"], ...STYLE_NAMES.map((name): [string, string] => [name, name[0]!.toUpperCase() + name.slice(1)])]);
  style.chip.title = "Drums, bass and chords from the chord symbols. With None, chord symbols still play plainly.";
  const instrument = menu("instrument-select", "Instrument", Object.keys(INSTRUMENTS).map((name) => [name, name]), false);
  const fromScore = el("option", { attrs: { value: FROM_SCORE, disabled: true, hidden: true } });
  instrument.select.prepend(fromScore);
  const slower = el("button", { text: "−", title: "Slower", attrs: { type: "button", "aria-label": "Slower" } });
  const faster = el("button", { text: "+", title: "Faster", attrs: { type: "button", "aria-label": "Faster" } });
  const pace = el("button", { id: "pace", className: "pace", attrs: { type: "button" } });
  const loop = toggle("loop", "Loop", "Play it round and round: the notes you have chosen, or all of it");
  const stage = toggle("stage-toggle", "Stage", "Watch the instruments play, and play along");
  const edit = toggle("edit", "Edit", "Edit the ABC notation");
  edit.setAttribute("aria-controls", "editor-pane");
  const more = toggle("more-toggle", "More", "Sound, room, downloads and sending to chat");
  more.setAttribute("aria-controls", places.more.id);
  const fullscreen = el("button", { id: "fullscreen", className: "fullscreen", text: "⛶", title: "Fullscreen", attrs: { type: "button", "aria-pressed": "false" } });
  fullscreen.setAttribute("aria-label", "Fullscreen");
  places.toolbar.append(style.chip, instrument.chip, el("div", { className: "chip tempo", attrs: { role: "group", "aria-label": "Tempo" } }, slower, pace, faster), loop, stage, edit, more);
  places.transport.append(play, at, seek, length, fullscreen);

  const sound = menu("soundfont-select", "Sound", Object.entries(SOUNDFONTS).map(([value, font]) => [value, font.label]));
  const room = toggle("room", "Room", "Notes ring out as in a room instead of stopping dead");
  const wav = button("save-wav", "Save audio", "Download what you hear, as WAV");
  const midi = button("save-midi", "Save MIDI", "Download it as MIDI, a track for each part");
  const send = button("send", "Send to chat", "Send this notation to the chat");
  places.more.append(sound.chip, room, wav, midi, send);
  more.addEventListener("click", () => {
    places.more.hidden = !places.more.hidden;
    more.setAttribute("aria-pressed", String(!places.more.hidden));
  });

  const press = (control: HTMLElement, on: boolean) => control.setAttribute("aria-pressed", String(on));
  let partKey = "";
  let pressed: (index: number) => void = () => {};
  return {
    play, seek, style: style.select, instrument: instrument.select, instrumentChip: instrument.chip, fromScore, slower, faster, pace, loop, stage, edit, fullscreen,
    sound: sound.select, room, wav, midi, send, press,

    showPlaying(on: boolean) {
      icon.setAttribute("d", on ? PAUSE : PLAY);
      play.setAttribute("aria-label", on ? "Pause" : "Play");
      play.dataset.playing = String(on);
    },
    showRange(from: number, to: number) {
      seek.min = String(from);
      seek.max = String(Math.max(to, from + 0.01));
      length.textContent = clockText(to);
    },
    showPosition(t: number) {
      const text = clockText(t);
      if (at.textContent !== text) {
        at.textContent = text;
        seek.setAttribute("aria-valuetext", text);
      }
      seek.value = String(t);
      seek.style.setProperty("--done", `${((t - Number(seek.min)) / (Number(seek.max) - Number(seek.min))) * 100}%`);
    },
    showPace(beats: number, rate: number) {
      pace.textContent = `${Math.round(beats * rate)} bpm`;
      pace.title = rate === 1 ? "As written" : `${Math.round(rate * 100)}% of the written tempo. Press to go back to it.`;
    },
    showParts(parts: { name: string; muted: boolean }[], onToggle: (index: number) => void) {
      const key = parts.map((p) => p.name).join("\n");
      pressed = onToggle; // the buttons may stay while what they stand for changes
      if (key !== partKey) {
        partKey = key;
        places.parts.replaceChildren(...parts.map((part, i) => {
          const chip = el("button", { className: "chip part", text: part.name, attrs: { type: "button" } });
          chip.addEventListener("click", () => pressed(i));
          return chip;
        }));
      }
      places.parts.hidden = parts.length < 2;
      [...places.parts.children].forEach((chip, i) => {
        press(chip as HTMLElement, !parts[i]!.muted);
        (chip as HTMLElement).title = parts[i]!.muted ? `${parts[i]!.name} is muted. Press to hear it.` : `Mute ${parts[i]!.name}`;
      });
    },
  };
}
export type Controls = ReturnType<typeof buildControls>;
