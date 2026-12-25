/**
 * @file One superdough with a context to play into: the one that is heard, or one that renders.
 * All of them know the same sounds.
 */
import { getSoundIndex } from "@strudel/core";
import { goes } from "../at-rest.js";
import { createSuperdough, type Superdough } from "virtual:superdough";
import * as heard from "superdough";
import type { Cue, EngineOptions, Hap, Instrument, Note, Others, Piece } from "./engine.js";
import { recordedInstruments } from "./instruments.js";
import { shelfInstruments } from "./sounds/playing.js";
import { SHELF_URL, shelfSounds } from "./sounds/shelf.js";
import { addresses } from "./sounds/addresses.js";
import { loaders, roomUrl } from "./loaders.js";
import maps from "./maps.json";
import { filterOf, orbitOf, type Said } from "./past.js";
import { noteOf } from "./piece.js";
import { impulse, impulses, roomOf } from "./rooms.js";
import { FADE_SECONDS, type Place, Voices } from "./voices.js";

/** A sound as superdough keeps it. */
interface Registered { onTrigger: unknown; data: { type?: string; samples?: unknown; tables?: unknown; fonts?: string[]; [more: string]: unknown } }
/** A call that sets how everything sounds, `setGainCurve(…)`. It is part of the piece, and holds while that plays. */
export type Setting = [name: string, args: unknown[]];
export const SETTINGS = ["setGainCurve", "setMaxPolyphony", "setMultiChannelOrbits", "setDefault", "setDefaultValue", "setDefaultValues", "resetDefaults", "resetDefaultValues", "setVersionDefaults"] as const;

/** Rests, for superdough. */
const NOTHING = new Set(["-", "~", "_"]);
const WORKLETS_MS = 3000;

/** The sounds that are ours, for every superdough there will be. */
const ours = new Map<string, Instrument>();
/** Which of them a sound is, whatever name it goes by. */
const instrumentOf = new WeakMap<object, Instrument>();

function cueOf(note: Note, atSeconds: number, seconds: number, cps: number): Cue {
  return { atSeconds, seconds, pitch: note.pitch, variant: note.variant, cps, controls: note.controls };
}

/** Superdough's, as far as it is used here. */
interface Orbit extends Place {
  output: GainNode; summingNode: GainNode; delayNode?: AudioNode; djfNode?: AudioWorkletNode; level?: ReturnType<typeof loaders.level>;
  rooms?: ReturnType<typeof loaders.rooms>;
  /** Seconds that the longest of its echoes lasts. */
  echo?: number;
  channels: unknown;
  getDjf(value: number, at: number): unknown;
  /** What its filter has been told last. The note that said so may still wait for its sound. */
  filter?: number;
}
interface Controller { nodes: Record<string, Orbit>; buses: Record<string, AudioNode>; output: { channelMerger: ChannelMergerNode; destinationGain: GainNode }; getOrbit(name: string, channels: unknown): Orbit }

/** How often somebody looks whether what stays behind has rung out. */
const LOOK_SECONDS = 1;
/** What is then left of it is faded out. */
const LAST_SECONDS = 0.3;
/** Told so, the processor of a filter ends (scripts/lib/strudel.mjs). It would run for as long as the page is open. */
const ENDED = -1e9;
/** What a code says of filters and echoes. Those are the orbit's, and not the note's. */
const ofOrbits = (code: string) => code.match(/\.(?:djf|delay\w*|dt|dfb|ds)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g)?.join() ?? "";

/** The name of a sound that such a note asks for and nobody has. */
export const missingFrom = (getSound: (name: string) => unknown, note: Note): string | null =>
  NOTHING.has(note.controls.s as string) || getSound(note.sound) ? null : note.sound;

export class Sound {
  readonly output: AudioNode;
  /** Seconds by which the master is behind. */
  readonly late: number = 0;
  private worklets: Promise<void> | null = null;
  /** What sounds now. Not for a rendering, which nobody stops. */
  readonly voices: Voices | null = null;
  /** All that sounds goes through it. */
  private through: GainNode;
  /** The orbits of the piece that came last go through this first. */
  private own: GainNode;
  private readonly controller: Controller;
  /** What plays and since when, and the filters of those of its orbits that are not there yet. */
  private code = "";
  private atSeconds = 0;
  private filters = new Map<string, number>();

  private constructor(private readonly s: Superdough, readonly context: BaseAudioContext, master: EngineOptions["master"]) {
    const { output } = (this.controller = s.getSuperdoughAudioController() as Controller);
    output.channelMerger.disconnect();
    this.through = this.lead();
    this.own = this.stage();
    if (!(context instanceof OfflineAudioContext)) this.voices = new Voices(context);
    if (master) {
      const between = master(context);
      // Only from the loudspeaker: the page may listen here already.
      output.destinationGain.disconnect(context.destination);
      output.destinationGain.connect(between.input);
      this.output = between.output;
      this.late = between.late ?? 0;
    } else this.output = output.destinationGain;
  }

  /** The level of the piece that came last. What rings of those before keeps its own. */
  get level(): AudioParam { return this.own.gain; }

  private lead(): GainNode {
    const through = new GainNode(this.context);
    through.connect(this.controller.output.destinationGain);
    return through;
  }
  /** Where orbits come together that are made from now on. */
  private stage(): GainNode {
    const { output } = this.controller, own = new GainNode(this.context);
    output.channelMerger = new ChannelMergerNode(this.context, { numberOfInputs: output.channelMerger.numberOfInputs });
    output.channelMerger.connect(own).connect(this.through);
    return own;
  }
  /** All that sounds stays behind, in the orbits and at the level that it has, and whoever plays next gets new ones. Gives back what stays. */
  private behind(): { orbits: Orbit[]; own: GainNode } {
    const { own, controller } = this, orbits = Object.values(controller.nodes);
    controller.nodes = {};
    this.own = this.stage();
    return { orbits, own };
  }
  /** Its output may be that of the orbit that came after it, and stays. */
  private end({ summingNode, delayNode, djfNode, rooms }: Orbit): void {
    for (const node of [summingNode, delayNode, djfNode]) node?.disconnect();
    rooms?.clear();
    djfNode?.parameters.get("value")!.setValueAtTime(ENDED, this.context.currentTime);
  }

  /** Silence, at once: notes, rooms and echoes, and what has been given ahead and not begun. The way out stays, for others listen there. */
  silence(): void {
    const { context, through, controller } = this, { buses } = controller, now = context.currentTime, over = now + FADE_SECONDS;
    through.gain.setValueAtTime(1, now);
    through.gain.linearRampToValueAtTime(0, over);
    this.voices?.endAll(over);
    controller.buses = {};
    this.through = this.lead();
    const { orbits } = this.behind();
    setTimeout(() => {
      through.disconnect();
      for (const orbit of orbits) this.end(orbit);
      for (const bus of Object.values(buses)) bus.disconnect();
    }, 10 * FADE_SECONDS * 1000);
  }

  /**
   * Another code plays from this moment on, and sounds as it does by itself. What still rings, a chord, a room, an echo, stays
   * behind with the filter, the echo and the level that it has: a filter that opens over it, or the level of a softer piece,
   * would bring it out at full height. Only a note that the new code has as well is heard as that has it.
   * After `another` piece this goes for everything. After a version, which has the level of the one before, it goes for the
   * orbits where the filter or the echo is another one; the others go on.
   */
  arrive(piece: Piece, said: Said, atSeconds: number, cps: number, another: boolean): void {
    const { controller } = this, { nodes } = controller, changes = ofOrbits(this.code) !== ofOrbits(piece.code);
    this.code = piece.code;
    this.filters = new Map(said.filters);
    this.atSeconds = atSeconds;
    if (another) {
      const { orbits, own } = this.behind();
      this.leave(orbits, () => own.disconnect());
    } else for (const [name, orbit] of Object.entries(nodes)) {
      // While nobody knows, the filter is what it was.
      const filter = said.filters.get(name) ?? (said.all ? undefined : orbit.filter);
      if (filter === orbit.filter && !(changes && (filter !== undefined || orbit.delayNode))) {
        // What a room was told last was the business of the notes before.
        orbit.rooms?.forget();
        this.filters.delete(name);
        continue;
      }
      if (filter !== undefined) this.filters.set(name, filter);
      const next = new (orbit.constructor as new (context: BaseAudioContext) => Orbit)(this.context);
      // The output is for both, and so is a duck.
      Object.assign(next, { output: orbit.output, channels: orbit.channels, level: (orbit.level ??= loaders.level(orbit.output.gain)) });
      next.summingNode.disconnect();
      next.summingNode.connect(orbit.output);
      nodes[name] = next;
      this.begin(name);
      this.leave([orbit]);
    }
    this.voices?.change(said, atSeconds, cps, another, (note, place) => {
      const name = orbitOf(note);
      controller.getOrbit(name, (place as Orbit).channels);
      return this.begin(name)!;
    });
  }
  /** An orbit that has just been made gets the filter that the piece has set by then. */
  private begin(name: string): Orbit | undefined {
    const orbit = this.controller.nodes[name], filter = this.filters.get(name);
    if (orbit && filter !== undefined) {
      this.filters.delete(name);
      orbit.getDjf((orbit.filter = filter), this.atSeconds);
    }
    return orbit;
  }
  /** A filter is the orbit's and not the note's. It stands from then on, though the note itself may come too late to be heard. */
  private put(name: string, filter: number, atSeconds: number): void {
    const orbit = this.controller.nodes[name];
    if (orbit) orbit.getDjf((orbit.filter = filter), atSeconds);
    else this.filters.set(name, filter);
  }
  /** What was said of filters while nobody was handed any notes, from this moment on. The note before may still have its own to come. */
  passed(filters: ReadonlyMap<string, number>, atSeconds: number): void {
    for (const [name, filter] of filters) this.put(name, filter, Math.max(atSeconds, this.context.currentTime));
  }
  /** What stays behind goes when it has rung out: its notes, its rooms and its echoes. */
  private leave(orbits: readonly Orbit[], over = () => {}): void {
    const { context, voices, atSeconds } = this;
    let sounds = atSeconds + LOOK_SECONDS;
    const look = () => {
      const now = context.currentTime;
      if (!voices || context.state === "closed") return;
      // While the clock stands, nothing rings out.
      if (context.state !== "running") return void goes(context).then(look);
      if (orbits.some((orbit) => voices.ringIn(orbit, atSeconds))) sounds = Math.max(sounds, now);
      if (now <= sounds + Math.max(0, ...orbits.map(({ rooms, echo = 0 }) => Math.max(echo, rooms?.ring() ?? 0)))) return void setTimeout(look, LOOK_SECONDS * 1000);
      for (const { summingNode } of orbits) summingNode.gain.setTargetAtTime(0, now, LAST_SECONDS / 5);
      setTimeout(() => {
        for (const orbit of orbits) this.end(orbit);
        over();
      }, LAST_SECONDS * 1000);
    };
    look();
  }

  /** The one that is heard. The names in the code are its functions. */
  static heard(master: EngineOptions["master"]): Sound {
    return new Sound(heard, heard.getAudioContext(), master);
  }

  /** Another, with all the sounds there are at this moment. */
  static into(context: BaseAudioContext, master: EngineOptions["master"]): Sound {
    const s = createSuperdough(loaders);
    s.setLogger(() => {});
    s.setAudioContext(context);
    registerAll(s);
    const known = heard.soundMap.get() as Record<string, Registered>, own = { ...s.soundMap.get() } as Record<string, Registered>;
    const names = new Map(Object.entries(standard).map(([name, sound]) => [sound, name]));
    for (const [name, sound] of Object.entries(known)) {
      const { type, samples, tables } = sound.data;
      if (sound === standard[name] || type === "ours") continue;
      if (type === "sample") s.registerSampleSource(name, samples, sound.data);
      else if (type === "wavetable") s.registerWaveTable(name, tables, sound.data);
      // Another word for one of the standard sounds, or one that the code itself registered.
      else s.soundMap.setKey(name, own[names.get(sound)!] ?? movedTo(context, sound));
    }
    return new Sound(s, context, master);
  }

  /** Superdough's own processors. A frame may allow one kind of address and not the other. */
  ready(): Promise<void> {
    return (this.worklets ??= (async () => {
      const module = this.s.WORKLETS as string, { audioWorklet } = this.context;
      const blob = URL.createObjectURL(new Blob([module], { type: "text/javascript" }));
      const loading = audioWorklet.addModule(`data:text/javascript;charset=utf-8,${encodeURIComponent(module)}`).catch(() => audioWorklet.addModule(blob));
      await Promise.race([loading, new Promise((resolve) => setTimeout(resolve, WORKLETS_MS))]).finally(() => URL.revokeObjectURL(blob));
    })().catch((error: unknown) => {
      this.worklets = null;
      throw error;
    }));
  }

  set(settings: readonly Setting[]): void {
    const { s } = this;
    s.resetDefaults();
    s.resetDefaultValues();
    s.setGainCurve((gain: number) => gain);
    s.setMaxPolyphony(s.DEFAULT_MAX_POLYPHONY);
    s.setMultiChannelOrbits(false);
    for (const [name, args] of settings) s[name](...args);
  }

  /** The name of a sound that a note asks for and nobody has. */
  missing(note: Note): string | null { return missingFrom((name) => this.s.getSound(name), note); }

  /** Asked for in the way in which `play` chooses, for a name says nothing of what a piece has put behind it. */
  taken(note: Note, cps: number): string[] {
    const { s } = this, { FX } = note.controls, at = (url: string | null) => addresses().get(url ?? "") ?? [];
    const rooms = [note.controls, ...(Array.isArray(FX) ? (FX as Note["controls"][]) : [])].filter(({ room, ir }) => Number(room) > 0 && ir !== undefined);
    const sound = s.getSound(note.sound) as Registered | undefined, cue = cueOf(note, 0, (note.to - note.from) / cps, cps), called = sound && names().get(sound);
    const own = !sound ? [] : sound.data.type === "sample" ? at(s.getSampleInfo({ ...cue.controls, s: note.sound }, sound.data.samples).url)
      : sound.data.type === "soundfont" && called ? [`${called}:${getSoundIndex(cue.variant, sound.data.fonts!.length)}`]
      : instrumentOf.get(sound)?.takes?.(cue) ?? [];
    return [...own, ...rooms.flatMap(({ ir, i }) => at(roomUrl(s.getSound(ir) as Registered | undefined, i)))];
  }

  /** Rooms are made while the music goes on, and are silent until they are there. Rendering can wait for them. */
  async rooms(): Promise<void> {
    await Promise.race([impulses(), new Promise((resolve) => setTimeout(resolve, WORKLETS_MS))]);
  }

  play(note: Note, atSeconds: number, cps: number): Promise<void> {
    // Superdough writes on what it is given, and a pattern may hand out the same object at every turn.
    const value = { ...note.controls };
    const played = this.s.superdough(value, atSeconds, (note.to - note.from) / cps, cps, note.from);
    // Its orbit is there now, and its voice will be when its sound is.
    const name = orbitOf(note), orbit = this.begin(name), filter = filterOf(note);
    if (filter !== null) this.put(name, filter, atSeconds);
    this.voices?.expect(value, note, orbit);
    return played;
  }

  /** Fetch and decode what a note plays, and the room it is in. Without the room it plays all the same. */
  async load(note: Note, cps: number): Promise<void> {
    const { room, ir, i } = note.controls, url = ir !== undefined && roomUrl(this.s.getSound(ir) as Registered | undefined, i);
    const there = !(Number(room) > 0) ? null : url ? loaders.sample(url, this.context) : ir === undefined ? impulse(roomOf(note.controls), this.context.sampleRate) : null;
    await load(this.s, note.sound, cueOf(note, 0, (note.to - note.from) / cps, cps)).finally(() => there?.catch(() => {}));
  }
}

/** The code's own sounds know one context, the one they get when they ask. Whoever asks only after waiting for something gets the wrong one, and the note fails. */
function movedTo(context: BaseAudioContext, sound: Registered): Registered {
  const play = sound.onTrigger as (...args: unknown[]) => unknown, live = heard.getAudioContext();
  return { ...sound, onTrigger(...args: unknown[]) {
    loaders.instead.set(live, context);
    try { return play(...args); } finally { loaders.instead.delete(live); }
  } };
}

async function load(s: Superdough, name: string, cue: Cue): Promise<unknown> {
  const sound = s.getSound(name) as Registered | undefined, context = s.getAudioContext();
  if (!sound) return;
  const { data } = sound;
  if (data.type === "sample") return loaders.sample(s.getSampleInfo({ ...cue.controls, s: name }, data.samples).url, context);
  if (data.type === "wavetable") return loaders.table(s.getCommonSampleInfo({ ...cue.controls, s: name }, data.tables).url);
  if (data.type === "soundfont") return s.getFontPitch(data.fonts![getSoundIndex(cue.variant, data.fonts!.length)], cue.pitch ?? 48, context);
  return instrumentOf.get(sound)?.load?.(cue, othersOf(s));
}

const othersOf = (s: Superdough): Others => ({
  load: (name, cue) => load(s, name, cue),
  async play(name, { atSeconds, seconds, pitch, variant, cps, controls }) {
    const { onTrigger } = (s.getSound(name) ?? {}) as { onTrigger?: (at: number, value: object, onEnded: () => void, cps: number) => Promise<{ node: AudioNode; stop?(at: number): void; nodes?: { source?: AudioScheduledSourceNode[] } } | undefined> };
    let done!: () => void;
    const ended = new Promise<void>((resolve) => (done = resolve));
    const { freq: _, ...value } = controls;
    const voice = await onTrigger?.(atSeconds, { ...value, s: name, n: variant, note: pitch, duration: seconds }, done, cps);
    return voice ? { out: voice.node, stop: (at) => voice.stop?.(at), ended, sources: voice.nodes?.source ?? [] } : null;
  },
});

/** All that Strudel's own page has: it fetches the lists at every start, we have them here. */
function registerAll(s: Superdough): void {
  s.registerSynthSounds();
  s.registerZZFXSounds();
  s.registerSoundfonts();
  for (const pack of [...maps.packs, { _base: SHELF_URL, ...shelfSounds }]) {
    const { _base, ...sounds } = pack as Record<string, unknown>;
    void s.samples(sounds, _base, { prebake: true });
  }
  void s.aliasBank({ ...maps.aliases });
  for (const [name, instrument] of ours) addTo(s, name, instrument);
}
const instruments = [...recordedInstruments(heard as never), ...shelfInstruments(heard as never, (url) => loaders.sample(url, heard.getAudioContext()))];
for (const [name, instrument] of instruments) ours.set(name, instrument);
registerAll(heard);
/** As they are before any code has put others in their place. */
const standard = { ...heard.soundMap.get() } as Record<string, Registered>;
let called: Map<Registered, string> | undefined;
/** What a standard sound is called at home. Its first name is the longest, and the others are short for it. */
const names = () => (called ??= new Map(Object.entries(standard).reverse().map(([name, sound]) => [sound, name])));

/** Under which superdough keeps a sound, and a pattern asks for it: "Our Bell" is `our_bell`. */
function keyOf(name: string): string { return name.toLowerCase().replace(/\s+/g, "_"); }
function addTo(s: Superdough, name: string, instrument: Instrument): void {
  s.registerSound(name, async (atSeconds: number, value: Record<string, unknown>, onEnded: () => void, cps: number) => {
    const seconds = Number(value.duration), hap = { value, whole: { begin: 0, end: 0 }, endClipped: 0, context: {} } as unknown as Hap;
    const voice = await instrument.play(cueOf(noteOf(hap, null, false)!, atSeconds, seconds, cps), s.getAudioContext(), othersOf(s));
    if (!voice) return undefined;
    void voice.ended.then(onEnded, onEnded);
    return { node: voice.out, stop: (at: number) => voice.stop(at), nodes: { source: voice.sources ?? [] } };
  }, { type: "ours", prebake: true });
  instrumentOf.set(s.getSound(keyOf(name)) as object, instrument);
}

/** From now on every superdough has it. */
export function register(name: string, instrument: Instrument): void {
  ours.set(keyOf(name), instrument);
  addTo(heard, name, instrument);
}
