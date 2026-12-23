/** @file A performance as a standard MIDI file: what is heard, swing, repeats, band and all. */
import type { Performance } from "../score/perform.js";
import { soundsOf, type Sound } from "../score/sounds.js";

/** Divides by everything a tune is likely to use. */
const PER_QUARTER = 960;
const DRUM_CHANNEL = 9;
const CENTRE = 0x2000;

const text = (s: string) => [...new TextEncoder().encode(s)];
const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];
/** MIDI's variable-length numbers: seven bits to a byte. */
function varlen(n: number): number[] {
  const bytes = [n & 127];
  while ((n >>= 7) > 0) bytes.unshift((n & 127) | 128);
  return bytes;
}
const meta = (kind: number, data: number[]) => [0xff, kind, ...varlen(data.length), ...data];

interface Event {
  tick: number;
  /** At one tick: settings, then notes ending, then notes starting. */
  order: number;
  bytes: number[];
}

function track(events: Event[]): number[] {
  let now = 0;
  const body = events.toSorted((a, b) => a.tick - b.tick || a.order - b.order).flatMap(({ tick, bytes }) => {
    const wait = varlen(tick - now);
    now = tick;
    return [...wait, ...bytes];
  });
  body.push(0, ...meta(0x2f, []));
  return [...text("MTrk"), ...u32(body.length), ...body];
}

export function toMidi(performance: Performance, title = ""): Uint8Array<ArrayBuffer> {
  const { tempo, begins, voices } = performance;
  const wholeAt = (seconds: number) => {
    const t = tempo.findLast((c) => c.seconds <= seconds) ?? tempo[0]!;
    return t.whole + (seconds - t.seconds) / t.secondsPerWhole;
  };
  const first = wholeAt(begins);
  const tick = (seconds: number) => Math.round((wholeAt(seconds) - first) * 4 * PER_QUARTER);

  const conductor: Event[] = [
    { tick: 0, order: 0, bytes: meta(3, text(title)) },
    ...tempo.map((t, i) => ({
      tick: i ? tick(t.seconds) : 0, order: 0,
      bytes: meta(0x51, u32(Math.min(0xffffff, Math.round((t.secondsPerWhole / 4) * 1e6))).slice(1)),
    })),
  ];
  const sounds = soundsOf(performance);
  const melodic = voices.map((_, v) => v).filter((v) => sounds.some((s) => s.voice === v && s.program !== 128));
  const tracks = voices.map((voice, v) => {
    const mine = sounds.filter((s) => s.voice === v);
    const channel = (melodic.indexOf(v) + 16) % 15;
    const events: Event[] = [{ tick: 0, order: 0, bytes: meta(3, text(voice.name)) }];
    let program = -1;
    let bend = 0;
    mine.forEach((s: Sound, i) => {
      const drum = s.program === 128;
      const ch = drum ? DRUM_CHANNEL : channel >= DRUM_CHANNEL ? channel + 1 : channel;
      const from = tick(s.at);
      // The same key struck again ends the one before it.
      const again = mine.find((n, k) => k > i && n.pitch === s.pitch && n.at > s.at);
      const to = Math.max(from + 1, Math.min(tick(s.at + s.hold), again ? tick(again.at) : Infinity));
      if (!drum && s.program !== program) events.push({ tick: from, order: 1, bytes: [0xc0 | ch, (program = s.program)] });
      const key = Math.floor(s.pitch);
      if (key < 0 || key > 127) return;
      const wanted = Math.round((s.pitch - key) * (CENTRE / 2));
      if (wanted !== bend) events.push({ tick: from, order: 1, bytes: [0xe0 | ch, (CENTRE + (bend = wanted)) & 127, (CENTRE + wanted) >> 7] });
      const velocity = Math.min(127, Math.max(1, Math.round(s.gain * 96)));
      events.push({ tick: from, order: 3, bytes: [0x90 | ch, key, velocity] }, { tick: to, order: 2, bytes: [0x80 | ch, key, 0] });
    });
    return track(events);
  });
  return Uint8Array.from([...text("MThd"), ...u32(6), ...u16(1), ...u16(tracks.length + 1), ...u16(PER_QUARTER), ...track(conductor), ...tracks.flat()]);
}
