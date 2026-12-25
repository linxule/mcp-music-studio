/**
 * @file A note that sounds until it is let go. Strudel's own have their length when they begin, so this one
 * begins very long, through a door of ours that closes when the hand lifts.
 */

/** What is used of Strudel's sound engine. */
export interface SoundEngine {
  getAudioContext(): AudioContext;
  getSound(name: string): { onTrigger: Trigger; data?: { type?: string } } | undefined;
  registerSound(name: string, onTrigger: Trigger, data?: Record<string, unknown>): void;
  superdough(value: Record<string, unknown>, at: number, seconds: number, cps?: number, cycle?: number): Promise<unknown>;
}
interface Handle { node: AudioNode; stop?(at: number): void; nodes?: unknown }
type Trigger = (at: number, value: Record<string, unknown>, ended: () => void, ...rest: unknown[]) => Handle | undefined | Promise<Handle | undefined>;

const NAME = "ms_held";
/** Nobody holds a key for longer. */
const LONGEST = 12;
/** How soon after the press: at once, but not before now. Strudel throws away what is not ready by then, so such a note begins again, with twice the time. */
const SOON = 0.005, TRIES = 6;
/** Nobody waits longer for a key that they have let go. */
const LATEST = 1;

/** One key held down. `length` is how long, once it has been let go; what plays to its end has no `gain` to close. */
interface Door {
  whole: boolean;
  gain: GainNode | null;
  at: number;
  length: number | null;
  /** Strudel has connected it: it is heard. */
  taken: boolean;
  /** Told then: its recording may have been long on its way. */
  heard(): void;
  /** Ends what Strudel did not take. */
  drop?(): void;
}
const doors = new Map<number, Door>();
let serial = 0;
const play = (engine: SoundEngine, ...note: Parameters<SoundEngine["superdough"]>) =>
  Promise.resolve(engine.superdough(...note)).catch((error: unknown) => console.warn("[strudel] a note played by hand:", error));

function close(door: Door, release: number): void {
  if (!door.gain || door.length === null) return;
  door.gain.gain.setTargetAtTime(0, door.at + Math.max(0.03, door.length), Math.max(0.01, release / 4));
}

/** The same note may be held from two places, a letter and the mouse. Struck again it begins again, and it ends when the last of them lets go. */
export class Holds {
  private readonly notes = new Map<string, { hands: number; end?: (() => void) | undefined }>();
  /** `begin` gives back how to end it. Every press wants one `letGo`, with or without a sound. */
  press(key: string, begin: () => (() => void) | undefined): void {
    const note = this.notes.get(key) ?? { hands: 0 }, { end } = note;
    this.notes.set(key, note);
    note.hands++;
    note.end = undefined;
    end?.();
    note.end = begin();
  }
  letGo(key: string): void {
    const note = this.notes.get(key);
    if (!note || --note.hands > 0) return;
    this.notes.delete(key);
    note.end?.();
  }
}

/** Plays `controls`, a note of the piece at whatever pitch it now has, and gives back how to let it go. */
export function hold(engine: SoundEngine, controls: Record<string, unknown>, cps: number, heard = () => {}): () => void {
  const context = engine.getAudioContext(), pressed = context.currentTime;
  const bank = typeof controls.bank === "string" && controls.bank ? `${controls.bank}_` : "", name = `${bank}${controls.s ?? "triangle"}`;
  const sound = engine.getSound(name);
  if (!sound) {
    void play(engine, controls, pressed + SOON, 1, cps, 0);
    return () => {};
  }
  if (!engine.getSound(NAME)) {
    engine.registerSound(NAME, async (from, value, ended, ...rest) => {
      const { heldAs, heldBy, ...own } = value, door = doors.get(heldBy as number);
      const handle = await engine.getSound(heldAs as string)?.onTrigger(from, { ...own, s: heldAs }, () => { doors.delete(heldBy as number); ended(); }, ...rest);
      if (!handle || !door) return handle;
      let { node } = handle;
      if (!door.whole) {
        door.gain = new GainNode(node.context);
        node.connect(door.gain);
        close(door, Number(own.release ?? 0.1));
        node = door.gain;
      }
      // Strudel uses some nodes again, so they are left as they were.
      const plain = () => { delete (node as { connect?: unknown }).connect; };
      node.connect = ((to: AudioNode) => { plain(); door.taken = true; door.heard(); return node.connect(to); }) as AudioNode["connect"];
      door.drop = () => { plain(); handle.stop?.(engine.getAudioContext().currentTime); };
      return { ...handle, node };
    }, { type: "synth" });
  }
  // A recording plays to its end whatever its length in the pattern, unless the pattern clips it. So it does here.
  const whole = sound.data?.type === "sample" && controls.clip === undefined, { bank: _, ...rest } = controls;
  const door: Door = { whole, gain: null, at: 0, length: null, taken: false, heard };
  const begin = async (soon: number, tries: number): Promise<void> => {
    const id = ++serial;
    doors.set(id, door);
    door.at = context.currentTime + soon;
    await play(engine, { ...rest, s: NAME, heldAs: name, heldBy: id }, door.at, whole ? 1 : LONGEST, cps, 0);
    if (door.taken) return;
    door.drop?.();
    doors.delete(id);
    if (tries > 1 && !(door.length !== null && context.currentTime - pressed > LATEST)) await begin(soon * 2, tries - 1);
  };
  void begin(SOON, TRIES);
  return () => {
    door.length ??= context.currentTime - pressed;
    close(door, Number(controls.release ?? 0.1));
  };
}
