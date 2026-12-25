/** @file A piece as an audio buffer, made with the same notes, room and ceiling as live playing. */
import { ROOM, buildRoom } from "../room-reverb.js";
import type { Sound } from "../score/sounds.js";
import { cutOut, renderBit } from "./offline.js";
import type { Piece } from "./player.js";
import { loadAll, type Loads, type Samples } from "./samples.js";
import { chairs, seats } from "./seats.js";
import { ceiling, keptLow, OPEN_SECONDS } from "./ceiling.js";
import { strike } from "./strike.js";

/**
 * `level` is the piece's, from level.ts. `limit: false` for a sound that somebody else will play: then nothing holds it under full scale, or delays it.
 */
export async function render(piece: Piece, samples: Loads & Pick<Samples, "ahead">, { rate = 1, room = true, muted = new Set<number>(), sampleRate = 44_100, limit = true, level = 1 } = {}): Promise<AudioBuffer> {
  const sounds = piece.sounds.filter((s) => !muted.has(s.voice));
  samples.ahead(sounds);
  const tail = room ? ROOM.seconds : 0.6;
  const length = sounds.reduce((last, s) => Math.max(last, (s.at + s.hold - piece.begins) / rate + s.release), (piece.seconds - piece.begins) / rate);
  const before = limit ? Math.ceil(OPEN_SECONDS * sampleRate) : 0, wanted = Math.ceil((length + tail) * sampleRate);
  const ctx = new OfflineAudioContext(2, before + wanted + (limit ? Math.ceil(0.01 * sampleRate) : 0), sampleRate), last = limit ? ceiling(ctx) : null;
  if (last) last.input.gain.value = level;
  const out = buildRoom(ctx, last?.input ?? ctx.destination, { enabled: room }).input;
  const place = chairs(ctx, seats(piece.sounds), () => out);
  const when = (sound: Sound) => before / sampleRate + (sound.at - piece.begins) / rate;
  let next = 0;
  const whole = await renderBit(ctx, async (until) => {
    const some = sounds.slice(next).filter((sound) => when(sound) < until);
    next += some.length;
    await loadAll(samples, some);
    for (const sound of some) {
      const sample = samples.get(sound.program, sound.pitch, sound)!;
      strike(ctx, place(sound.voice, sample.buffer), sample, sound, when(sound), { rate });
    }
    return next < sounds.length;
  });
  if (!last) return whole;
  return (await keptLow(cutOut(whole, before + Math.round(last.late * sampleRate), wanted))).buffer;
}
