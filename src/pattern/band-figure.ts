/** @file The band over the code: the Stage, playing from the lanes, and played by hand with the sounds of the piece. */
import type { Sight } from "../at-rest";
import { Band, type Edit, type Page } from "../lanes";
import { wordFor } from "../lanes/words";
import { choice, type Choice } from "../marks/marks";
import { INSTRUMENTS } from "../music-logic";
import { GM_PROGRAM_SOUNDS } from "../shared/gm-sounds";
import { DRUMS } from "../sound/gm";
import { rosterOf } from "../stage/roster";
import { inWords } from "../stage/stage-model";
import { StageView } from "../stage/stage-view";
import type { Note } from "../strudel/engine";
import { el } from "../widget-host";
import { Holds } from "./held";
import type { Press } from "./new-line";
import { otherSound, soundIn } from "./other-sound";
import { successors } from "./seats";
import { lateBy } from "./when";

/** What a computer keyboard is most like. */
const hasKeys = (p: Performer) => { const { kind, together } = rosterOf(p); return together && kind !== "drums"; };
const MIDDLE_C = 60;
/** The drums of General MIDI that a kit may have. */
const KIT = [35, 59] as const;
type Performer = ReturnType<Band["players"]>[number];
/** What the Stage gives a key that cannot tell how hard it was pressed. Such a note is as loud as the piece's own. */
const PLAIN = 90;

export interface BandHost {
  /** The cycle that is heard now; null when nothing is. */
  cycle(): number | null;
  cps(): number;
  /** Is there a sound of this name? */
  has(sound: string): boolean;
  /** Somebody pressed a key or a drum: a note like this one, at this pitch. Gives back how to let it go. */
  strike(like: Note, pitch: number | null, velocity: number): () => void;
  /** These may be struck next: fetch what they sound with. */
  fetch(notes: Note[]): void;
  /** And has let it go again, while the piece went on. */
  played(player: string, press: Press): void;
  /** Somebody has chosen another instrument: what to change in the code `of` which the lanes are. False when the text is another by now. Without this there is nothing to choose. */
  change?(edits: Edit[], of: string): boolean;
  /** Somebody has sat down at an instrument, or got up. */
  sits(on: boolean): void;
  sight?: Sight;
}

export class BandFigure {
  private band = new Band();
  /** A cycle in seconds, as the notes on the Stage were counted. */
  private length = 2;
  private at = 0;
  private begun = false;
  private running = false;
  /** How often it has been started: what is played along belongs to one of them. */
  private run = 0;
  private page: Page | null = null;
  private readonly menus = new Map<string, { is: string; now: string; menu: Choice }>();
  private players: Performer[] = [];
  private readonly down = new Holds();
  private readonly stage: StageView;
  readonly el: HTMLElement;

  constructor(private readonly host: BandHost) {
    this.stage = new StageView({
      position: () => {
        const cycle = host.cycle();
        if (cycle !== null && !this.running) this.run++;
        this.running = cycle !== null;
        if (cycle !== null) [this.at, this.begun] = [cycle, true];
        return { t: this.at * this.length, running: cycle !== null, begun: this.begun, dark: true };
      },
      noteOn: (program, pitch, velocity = PLAIN, whose?: string) => this.down.press(`${whose} ${program} ${pitch}`, () => {
        const [player, like] = this.whoPlays(program, pitch, whose) ?? [];
        if (!player || !like) return;
        const at = program === DRUMS ? null : pitch, hard = Math.min(1, velocity / PLAIN), from = this.meant(), release = host.strike(like, at, hard), { run } = this;
        return () => {
          const to = this.meant();
          release();
          if (from !== null && to !== null && to >= from && run === this.run) host.played(player.id, { like, pitch: at, velocity: hard, from, to, run });
        };
      }),
      noteOff: (program, pitch, whose?: string) => this.down.letGo(`${whose} ${program} ${pitch}`),
      warm: (program, low, high) => this.warm(program, low, high),
      // Nobody has to be silent for it: one plays with them, and what one plays can stay as a part of its own.
      join: (player) => {
        if (player?.program === DRUMS) this.warm(DRUMS, ...KIT);
        host.sits(player !== null);
      },
      // Called as its lane is, or by its instrument where one can choose another.
      menu: (player) => this.choose(player) ?? el("span", { text: player.label }),
      sight: host.sight,
    });
    this.el = this.stage.el;
  }

  /** The cycle that was heard when the hand did what the page has only now come round to. */
  private meant(): number | null {
    const cycle = this.host.cycle();
    return cycle === null ? null : Math.max(0, cycle - lateBy() * this.host.cps());
  }
  private whoPlays(program: number, pitch: number, whose?: string): readonly [Performer, Note] | undefined {
    for (const p of this.players) {
      const like = (whose === undefined ? p.program === program : p.id === whose) && this.band.voice(p, pitch, this.host.has);
      if (like) return [p, like];
    }
    return undefined;
  }
  /** So that the first press of a key is no later than the second. */
  private warm(program: number, low: number, high: number): void {
    const keys = Array.from({ length: high - low + 1 }, (_, i) => low + i);
    this.host.fetch(keys.flatMap((pitch) => {
      const [, like] = this.whoPlays(program, pitch) ?? [];
      return !like ? [] : program === DRUMS ? [like] : [{ ...like, pitch, controls: { ...like.controls, note: pitch } }];
    }));
  }

  /** What a player plays on, to be chosen where they are drawn, if the code of all of their parts names it once. */
  private choose({ id, program, parts }: Pick<Performer, "id" | "program" | "parts">): HTMLElement | null {
    const { page, host } = this, lanes = page?.lanes.filter((l) => parts.includes(l.id)) ?? [];
    if (!page || !host.change || program === DRUMS || lanes.length !== parts.length || !otherSound(page.reading.code, lanes, 0)) return null;
    const is = soundIn(page.reading.code, lanes[0]!)!.name, known = this.menus.get(id);
    // It may have been chosen away from, and taken back since: it says what is heard.
    if (known?.is === is) {
      if (known.menu.select.value !== known.now) known.menu.set(known.now);
      return known.menu.el;
    }
    // What Strudel makes itself, a sawtooth, is none of the instruments: then it stands first.
    // Strudel has one piano where General MIDI has four: a name that would sound like one before it is not there to choose.
    const names = Object.keys(INSTRUMENTS).filter((name) => GM_PROGRAM_SOUNDS.indexOf(GM_PROGRAM_SOUNDS[INSTRUMENTS[name]!]!) === INSTRUMENTS[name]), now = names.find((name) => GM_PROGRAM_SOUNDS[INSTRUMENTS[name]!] === is) ?? "";
    const menu = choice("", "Instrument", [...(now ? [] : [["", wordFor(is.replace(/:.*/, ""), true).word] as const]), ...names.map((name) => [name, name, inWords(name)] as const)]);
    menu.set(now);
    menu.select.addEventListener("change", () => {
      const { page } = this, mine = page?.lanes.filter((l) => parts.includes(l.id)) ?? [], edits = page && otherSound(page.reading.code, mine, INSTRUMENTS[menu.select.value] ?? -1);
      if (!edits || !this.host.change?.(edits, page.reading.code.text)) menu.set(now);
    });
    this.menus.set(id, { is, now, menu });
    return menu.el;
  }

  /** Sit down at the instrument one is looking at, or at the keys that lie nearest to the middle; or get up. */
  playAlong(on: boolean): void {
    const far = (p: Performer) => Math.abs((p.low + p.high) / 2 - MIDDLE_C), nearest = (some: Performer[]) => some.sort((a, b) => far(a) - far(b))[0];
    const { players } = this, who = this.stage.closeTo ?? nearest(players.filter((p) => hasKeys(p))) ?? nearest(players.filter((p) => p.program !== DRUMS)) ?? players[0];
    this.stage.setJoined(on ? who?.id ?? null : null);
    // The button stands outside of the Stage, which hears only the keys pressed in it.
    if (this.along) this.el.focus({ preventScroll: true });
  }
  get along(): boolean { return this.stage.joinedPart !== null; }

  /** Is there anybody to be seen? */
  get there(): boolean { return this.players.length > 0; }

  /** What the lanes show now. A piece of its own begins with people of its own. */
  show(page: Page, title: string, fresh: boolean): void {
    const { page: before, players: were } = this;
    if (fresh) this.band = new Band();
    this.page = page;
    this.length = 1 / this.host.cps();
    // A name of its own only beside another word: "keys: electric piano", but not "keys: keys".
    this.players = this.band.players(page.lanes, this.length).map((p) => ({ ...p, named: this.choose(p) !== null }));
    // Whoever has sat down stays at their part, whatever it is called now and whatever it is played on.
    this.stage.setPlayers(this.players, title, this.length / 4, fresh && before ? successors(were, before, this.players, page) : undefined);
    for (const id of this.menus.keys()) if (!this.players.some((p) => p.id === id)) this.menus.delete(id);
    this.wake();
  }

  clear(): void {
    this.band = new Band();
    this.players = [];
    this.begun = false;
    this.stage.setPlayers([], "");
  }

  setVisible(on: boolean): void {
    this.stage.setVisible(on);
    this.el.hidden = !on || !this.there;
  }

  dispose(): void {
    this.stage.dispose();
  }

  /** The music has begun: do not wait for the next look. */
  wake(): void { if (this.stage.visible) this.stage.wake(); }
}
