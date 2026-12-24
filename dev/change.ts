/** @file What is heard where one code takes over from another, rendered and not waited for: the player's own parts, on a clock that stands still while they work. */
import type { Piece } from "../src/strudel/engine";
import { Even } from "../src/strudel/even";
import { Past } from "../src/strudel/past";
import { noteOf } from "../src/strudel/piece";
import { Sound } from "../src/strudel/sound";
import { LATENCY, Transport } from "../src/strudel/transport";
import { Voices } from "../src/strudel/voices";

/** `at` is a cycle, and `own` what the player is told. All of them have one cycle a second. */
export interface Turn { piece: Piece; at?: number; own?: boolean; level: number }
const EVERY = 0.1, RATE = 24_000;

/** From the first note on. Without a limiter, which would hide what is too loud. */
export async function changed(turns: readonly Turn[], seconds: number): Promise<Float32Array> {
  const context = new OfflineAudioContext(2, Math.ceil((seconds + 0.2) * RATE), RATE), notes: Promise<void>[] = [];
  const plain = (on: BaseAudioContext) => { const input = new GainNode(on); input.connect(on.destination); return { input, output: input }; };
  const sound = Object.assign(Sound.into(context, plain), { voices: new Voices(context) });
  await sound.ready();
  sound.set([]);
  let tick = () => {};
  const transport = new Transport({
    now: () => context.currentTime, clearInterval() {}, setInterval: (it) => (tick = it),
    onNote: (hap, at, cps) => { const note = noteOf(hap, null, false); if (note) notes.push(sound.play(note, at, cps)); },
  });
  const level = ({ code }: Piece) => turns.find(({ piece }) => piece.code === code)!.level;
  const even = new Even({ levels: { known: level, of: async (piece) => level(piece) }, guess: async (piece) => level(piece), loudness: async () => null, cps: () => 1, seen: async () => {}, gain: () => ({ param: sound.level, now: context.currentTime }) });
  for (const { piece, at, own } of turns) {
    const entry = await even.enter(piece, { playing: transport.playing, waits: at !== undefined, own });
    // As in src/strudel/player.ts.
    const past = new Past(piece, 1);
    await past.look(at ?? 0);
    transport.play(piece, { at, onArrive(cycle, due) { const another = entry.another(due); sound.arrive(piece, past.at(cycle), due, transport.cps, another); entry.arrive(due, another); } });
  }
  const given = async () => { await Promise.all(notes.splice(0)); await sound.rooms(); };
  await given();
  const go = (at: number) => void context.suspend(at).then(async () => { tick(); await given(); if (at + EVERY < seconds) go(at + EVERY); await context.resume(); });
  go(EVERY);
  const [left, right] = await context.startRendering().then((all) => [all.getChannelData(0), all.getChannelData(1)]);
  // The transport begins a hundredth of a second after it is told to.
  return left!.map((x, i) => (x + right![i]!) / 2).subarray(Math.round((LATENCY + 0.01) * RATE));
}
