/** @file A piece as an audio buffer, made with the same notes, room and ceiling as live playing. */
import { ROOM, buildRoom } from "../room-reverb.js";
import type { Piece } from "./player.js";
import type { Samples } from "./samples.js";
import { ceiling, strike } from "./strike.js";

const RATE = 44100;

export async function render(piece: Piece, samples: Samples, { rate = 1, room = true, muted = new Set<number>() } = {}): Promise<AudioBuffer> {
  const sounds = piece.sounds.filter((s) => !muted.has(s.voice));
  await Promise.all(sounds.map((s) => samples.load(s.program, s.pitch)));
  const tail = room ? ROOM.seconds : 0.6;
  const length = sounds.reduce((last, s) => Math.max(last, (s.at + s.hold - piece.begins) / rate + s.release), (piece.seconds - piece.begins) / rate);
  const ctx = new OfflineAudioContext(2, Math.ceil((length + tail) * RATE), RATE);
  const out = buildRoom(ctx, ceiling(ctx).input, { enabled: room }).input;
  for (const sound of sounds) strike(ctx, out, samples.get(sound.program, sound.pitch)!, sound, (sound.at - piece.begins) / rate, { rate });
  return ctx.startRendering();
}
