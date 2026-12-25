/**
 * @file The controls of the pattern player, and what each is called. At its foot, always in sight, what most people
 * want to do, and whatever is still open: a change nobody has heard yet, a part just played along. Under the code, the
 * rest. They show what they are told and report what is pressed; they decide nothing.
 */
import { dial, either, foot, playMark, press, sentence, verb, voice } from "../marks/marks.js";
import { clockText } from "../marks/marks.js";
import { SOURCE_URL } from "../source-info.js";
import { el } from "../widget-host.js";

/** A quarter note, which a tempo counts in. */
function quarter(): SVGElement {
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [name, value] of Object.entries({ viewBox: "0 0 7 17", width: "7", height: "17", "aria-hidden": "true", class: "beat" })) icon.setAttribute(name, value);
  icon.innerHTML = `<path d="M7 0H6v11.2a3.3 3.3 0 0 0-1.6-.4C2.2 10.8 0 12.4 0 14.4 0 15.9 1.1 17 2.6 17 4.9 17 7 15.2 7 13.2z"/>`;
  return icon;
}

/** What there is around this player, and what is going on in it. */
export interface Around {
  /** Strudel is there, and code in it. */
  ready: boolean;
  /** Files can be saved. */
  files: boolean;
  /** The piece can be made into a sound file without playing it. */
  renders: boolean;
  /** There is something in it to play with: a fader, a pad, a voice. Then what somebody does with it can be recorded. */
  hands: boolean;
  /** This browser can film the picture. */
  film: boolean;
  chat: boolean;
  /** Some of the code is chosen. */
  chosen: boolean;
  /** A live session: what passing the turn does now, in a word and in a sentence. */
  session: { word: string; what: string } | null;
  window: boolean;
  /** What stands over the code: the band, what the pattern draws, or nothing. */
  shown: "band" | "picture" | null;
  /** The pattern draws something. */
  draws: boolean;
  /** Somebody plays who can be drawn. */
  band: boolean;
  /** Somebody sits at an instrument. */
  along: boolean;
  /** Only what stands over the code is seen, as large as there is room. */
  watching: boolean;
  /** A page for watching: nothing here to change. */
  watchPage: boolean;
  recording: "audio" | "video" | null;
  seconds: number;
  /** There is a recording to save. */
  recorded: boolean;
  /** The text is not what one hears. */
  waits: boolean;
  /** There is something to go back to. */
  back: boolean;
  /** Somebody has played along, and it is not decided yet whether it stays. */
  played: boolean;
  /** What was saved as sound, in words, and the loop alone, if one can have that instead. */
  saved: { what: string; loop: string } | null;
  /** Who made the sounds: in one line, and all that their licences ask for. */
  made: { line: string; full: string[] };
  /** The engine offers own sounds on this device. */
  ownSounds: boolean;
}

const SAVED_MS = 2600;

export function buildControls(places: { status: HTMLElement; last: HTMLElement }, onPace: (by: -1 | 0 | 1) => void) {
  const play = playMark("play-btn");
  const bar = el("span"), who = el("span", { id: "session-badge", attrs: { hidden: true } });
  const speaker = voice(places.status, el("span", {}, who, bar));

  const pace = dial("pace", { less: "slower", more: "faster" }, onPace, () => onPace(0));
  const along = verb("play-along", "keys", "Play along", "Sit at an instrument, on your keyboard or on the drawing. What you play can stay");
  const wav = verb("save-wav", "save", "Save", "What you hear, as a sound file");
  const record = verb("record-btn", "record", "Record", "What you hear and do, from now until you stop it");
  const film = verb("video-btn", "record", "Film", "The picture and the sound, from now until you stop it");

  // What is still open. Each of them goes when it is decided.
  const run = press("play the change", "run-btn", "Play the code as it is now (Ctrl or ⌘ with Enter)");
  const undo = press("take it back", "undo-btn", "The code as it was before");
  const keep = press("keep what you played", "keep-btn", "Write it into the code as a line of its own, in time");
  const forget = press("let it go", "forget-btn");
  const recording = press("save the recording", "download-btn");
  const loop = press("", "save-loop", "Cut so that it goes round by itself");
  const ask = press("ask about it", "ask-selection-btn", "Send what is chosen in the code to the chat, with a question");
  const pass = press("", "pass-btn");
  const what = el("span");
  // What goes with the press on it stands before what stays, and the row ends at the edge: no other word slides under the finger.
  const open = {
    chosen: ask,
    played: el("span", {}, ...sentence(keep, ", ", forget)),
    change: run,
    saved: el("span", {}, what, loop),
    recorded: recording,
    pass,
    back: undo,
  };
  const answer = el("p", { className: "answer" }, ...Object.values(open));
  const base = foot(play.el, speaker.el, pace.el, along.el, wav.el, record.el, film.el, answer);

  const midi = press("Save as MIDI", "save-midi", "A MIDI file with a track for each part");
  const sheet = press("Save as sheet music", "save-sheet", "Notes to read, in ABC notation");
  const send = press("Send it to the chat", "send-btn", "Send this code to the chat, with what you changed");
  const end = press("End the session", "end-btn", "Claude can no longer change this player. The music goes on here.");
  const watch = press("", "stage-btn");
  const figure = press("", "viz-btn");
  const fullscreen = either("fullscreen-btn", "The whole window", ["Fill the window", () => (now.chat ? "Back to the chat" : "Back to the page")]);
  const source = el("a", { id: "source-link", className: "press", text: "source and licences", attrs: { href: SOURCE_URL } });
  const line = el("summary"), full = el("ul"), made = el("details", { id: "sounds-made", className: "mono" }, line, full);
  const own = el("div", { className: "own-region" });
  places.last.replaceChildren(
    el("p", { className: "more" }, midi, sheet, send, watch, figure, fullscreen.el, end),
    own,
    made,
    el("p", { className: "more mono" }, source),
  );

  const now: Around = {
    ready: false, files: false, renders: false, hands: false, film: false, chat: false, chosen: false, session: null, window: true, shown: null, draws: false,
    band: false, along: false, watching: false, watchPage: false, recording: null, seconds: 0, recorded: false, waits: false, back: false, played: false, saved: null, made: { line: "", full: [] }, ownSounds: false,
  };
  function show(more: Partial<Around> = {}): void {
    Object.assign(now, more);
    const { ready, files, renders, hands, chat, session, shown, draws, band, watching, watchPage, seconds } = now, changes = !watchPage;
    along.el.hidden = !ready || !changes || shown !== "band";
    along.show(now.along);
    wav.el.hidden = !ready || !files || !renders;
    // A piece that only plays is saved faster than it can be recorded.
    record.el.hidden = !ready || !files || now.recording === "video" || (renders && !hands && !now.recording);
    // Where nothing can be saved, a press says who can.
    film.el.hidden = !ready || !now.film || now.recording === "audio" || (!now.recording && shown !== "picture");
    for (const [one, kind, word] of [[record, "audio", "Record"], [film, "video", "Film"]] as const)
      one.show(now.recording === kind, now.recording === kind ? `Stop ${clockText(seconds)}` : word, now.recording === kind ? "stop" : "record");

    // Heard already, it can only be taken back.
    open.change.hidden = !changes || !now.waits;
    open.back.hidden = !changes || !(now.waits || now.back);
    open.played.hidden = !changes || !now.played;
    open.recorded.hidden = !now.recorded || now.recording !== null;
    open.saved.hidden = !now.saved;
    what.textContent = now.saved ? `${now.saved.what}${now.saved.loop ? ": " : ""}` : "";
    loop.textContent = now.saved?.loop ?? "";
    open.chosen.hidden = !changes || !now.chosen;
    open.pass.hidden = !changes || session === null;
    if (session) [pass.textContent, pass.title] = [session.word, session.what];

    made.hidden = !now.made.line;
    if (line.textContent !== now.made.line) { line.textContent = now.made.line; full.replaceChildren(...now.made.full.map((text) => el("li", { text }))); }
    own.hidden = !ready || !changes || !now.ownSounds;
    midi.hidden = sheet.hidden = !ready || !files || !changes;
    send.hidden = !ready || !chat || session !== null;
    end.hidden = !changes || session === null;
    fullscreen.el.hidden = !now.window;
    watch.hidden = !changes || !(shown || watching);
    watch.textContent = watching ? "Back to the code" : `Watch the ${shown ?? "band"}`;
    watch.setAttribute("aria-pressed", String(watching));
    const thing = draws ? "picture" : "instruments";
    figure.hidden = !changes || watching || !(draws || band);
    figure.textContent = shown ? `Hide the ${thing}` : `Show the ${thing}`;
    figure.setAttribute("aria-pressed", String(shown !== null));
  }
  show();

  // As long as something lies beneath the foot, the page fades out above it.
  new IntersectionObserver(([last]) => base.classList.toggle("over-more", !last!.isIntersecting), { threshold: 0.5 }).observe(places.last);

  let saving: ReturnType<typeof setTimeout> | undefined;
  return {
    foot: base, play,
    /** Where the page is covered from: the foot, or what is open over it. */
    top: () => Math.min(base.getBoundingClientRect().top, ...(answer.checkVisibility() ? [answer.getBoundingClientRect().top] : [])), voice: { ...speaker, is: (name: string) => { who.textContent = name; } }, run, undo, keep, forget, along: along.el, wav: wav.el, loop, midi, sheet,
    record: record.el, video: film.el, save: recording, ask, send, pass, end, watch, figure, fullscreen: fullscreen.el, own,
    show,
    showFullscreen: fullscreen.show,
    /** Where the music is, as the lanes count it. */
    showBar(at: number | null) { bar.textContent = at === null ? "" : `bar ${at + 1}`; },
    showPace(beats: number, written: number) {
      const [is, was] = [Math.round(beats), Math.round(written)];
      pace.show([quarter(), el("span", { className: "equals", text: " = " })], is, `Tempo: ${is} beats a minute`, is === was ? "" : `back to ${was}`);
    },
    showSaving(state: "saving" | "saved" | "") {
      clearTimeout(saving);
      wav.show(state === "saving", { saving: "Saving…", saved: "Saved", "": "Save" }[state]);
      if (state === "saved") saving = setTimeout(() => wav.show(false), SAVED_MS);
    },
  };
}
export type Controls = ReturnType<typeof buildControls>;
