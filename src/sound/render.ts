/** @file A piece as an audio buffer, made with the same notes, room and ceiling as live playing. */
import { ROOM, buildRoom } from "../room-reverb.js";
import type { Piece } from "./player.js";
import { loadAll, type Samples } from "./samples.js";
import { chair, seats } from "./seats.js";
import { ceiling, keptLow, OPEN_SECONDS } from "./ceiling.js";
import { strike } from "./strike.js";

/**
 * `level` is the piece's, from level.ts. `limit: false` for a sound that somebody else will play: then nothing holds it under full scale, or delays it.
 */
export async function render(piece: Piece, samples: Pick<Samples, "get" | "load">, { rate = 1, room = true, muted = new Set<number>(), sampleRate = 44_100, limit = true, level = 1 } = {}): Promise<AudioBuffer> {
  const sounds = piece.sounds.filter((s) => !muted.has(s.voice));
  await loadAll(samples, sounds);
  const tail = room ? ROOM.seconds : 0.6;
  const length = sounds.reduce((last, s) => Math.max(last, (s.at + s.hold - piece.begins) / rate + s.release), (piece.seconds - piece.begins) / rate);
  const before = limit ? Math.ceil(OPEN_SECONDS * sampleRate) : 0, wanted = Math.ceil((length + tail) * sampleRate);
  const ctx = new OfflineAudioContext(2, before + wanted + (limit ? Math.ceil(0.01 * sampleRate) : 0), sampleRate), last = limit ? ceiling(ctx) : null;
  if (last) last.input.gain.value = level;
  const out = buildRoom(ctx, last?.input ?? ctx.destination, { enabled: room }).input;
  const seated = seats(piece.sounds), places = new Map([...new Set(sounds.map((s) => s.voice))].map((voice) => [voice, chair(ctx, seated.get(voice) ?? 0, out)]));
  for (const sound of sounds) strike(ctx, places.get(sound.voice)!, samples.get(sound.program, sound.pitch, sound)!, sound, before / sampleRate + (sound.at - piece.begins) / rate, { rate });
  const whole = await ctx.startRendering();
  if (!last) return whole;
  const first = before + Math.round(last.late * sampleRate), cut = new AudioBuffer({ numberOfChannels: 2, sampleRate, length: wanted });
  for (const c of [0, 1]) cut.copyToChannel(whole.getChannelData(c).subarray(first, first + wanted), c);
  return (await keptLow(cut)).buffer;
}
