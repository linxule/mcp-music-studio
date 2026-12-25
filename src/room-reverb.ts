/**
 * @file Room: a light reverb under everything that sounds.
 *
 * The impulse response is generated, not fetched: decaying stereo noise from a fixed
 * seed, so a page needs no other origin and every run, live or into a file, hears the
 * same room. Turning it off moves only the wet level.
 */
import {
  ROOM,
  impulseResponseChannels,
  type RoomSettings,
} from "./room-settings";
import { ceiling } from "./sound/ceiling";

export { ROOM, ROOM_PREF_KEY, impulseResponseChannels, seededRandom, type RoomSettings } from "./room-settings";

function impulseResponse(ctx: BaseAudioContext, settings: RoomSettings): AudioBuffer {
  const [left, right] = impulseResponseChannels(ctx.sampleRate, settings);
  const buffer = ctx.createBuffer(2, left.length, ctx.sampleRate);
  buffer.getChannelData(0).set(left);
  buffer.getChannelData(1).set(right);
  return buffer;
}

export interface RoomGraph {
  /** Connect sources here. */
  input: GainNode;
  /** The wet path's level; 0 turns the room off. */
  wet: GainNode;
  /** Without its buffer it is empty: whoever renders one room after another empties each. */
  convolver: ConvolverNode;
}

/** input → output (dry), and input → pre-delay → convolver → lowpass → wet → output. */
export function buildRoom(
  ctx: BaseAudioContext,
  output: AudioNode,
  { enabled = true, settings = ROOM }: { enabled?: boolean; settings?: RoomSettings } = {},
): RoomGraph {
  const input = ctx.createGain();
  input.connect(output);

  const preDelay = ctx.createDelay(1);
  preDelay.delayTime.value = settings.preDelayMs / 1000;
  const convolver = ctx.createConvolver();
  convolver.buffer = impulseResponse(ctx, settings);
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = settings.lowpassHz;
  const wet = ctx.createGain();
  wet.gain.value = enabled ? settings.wet : 0;

  input.connect(preDelay);
  preDelay.connect(convolver);
  convolver.connect(lowpass);
  lowpass.connect(wet);
  wet.connect(output);
  return { input, wet, convolver };
}

/**
 * The live room for the widget. Built lazily, once per AudioContext, and left
 * connected: an idle convolver costs next to nothing.
 */
export class LiveRoom {
  private graphs = new WeakMap<BaseAudioContext, RoomGraph & { level: AudioParam; output: AudioNode }>();
  private level = 1;
  private enabled: boolean;

  constructor(enabled = true, private readonly settings: RoomSettings = ROOM) {
    this.enabled = enabled;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** Where everything that sounds on `ctx` goes in. */
  inputFor(ctx: AudioContext): AudioNode { return this.graphFor(ctx).input; }
  /** Where it all comes out, with what rings in the room. */
  outputOf(ctx: AudioContext): AudioNode { return this.graphFor(ctx).output; }
  private graphFor(ctx: AudioContext) {
    let graph = this.graphs.get(ctx);
    if (!graph) {
      const { input, output } = ceiling(ctx);
      input.gain.value = this.level;
      graph = { ...buildRoom(ctx, input, { enabled: this.enabled, settings: this.settings }), level: input.gain, output };
      this.graphs.set(ctx, graph);
    }
    return graph;
  }

  /** The level of the piece, for all that sounds in here (src/sound/level.ts). */
  setLevel(gain: number, ctx?: AudioContext | null): void {
    this.level = gain;
    const level = ctx && this.graphs.get(ctx)?.level;
    // While the clock stands nothing sounds, and the first note finds it done.
    if (level) ctx.state === "running" ? level.setTargetAtTime(gain, ctx.currentTime, 0.01) : level.setValueAtTime(gain, ctx.currentTime);
  }

  /** Turn the wet path on or off; `ctx` is the one playing, if any. */
  setEnabled(enabled: boolean, ctx?: AudioContext | null): void {
    this.enabled = enabled;
    const graph = ctx ? this.graphs.get(ctx) : undefined;
    if (!graph || !ctx) return;
    // A short glide, so switching mid-note doesn't click.
    graph.wet.gain.setTargetAtTime(enabled ? this.settings.wet : 0, ctx.currentTime, 0.03);
  }
}
