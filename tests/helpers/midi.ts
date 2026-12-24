import { expect } from "vitest";

/** Reads a MIDI file back: every note with its time in seconds. (Also checked once against Python's mido.) */
export function readMidi(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer);
  const word = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  expect([word(0), view.getUint32(4), view.getUint16(8)]).toEqual(["MThd", 6, 1]);
  const perQuarter = view.getUint16(12);
  const tempi: { tick: number; perTick: number }[] = [];
  const notes: { track: number; channel: number; program: number; pitch: number; bent: number; tick: number; velocity: number; until?: number; moved?: boolean }[] = [];
  const names: string[] = [], ends: number[] = [];
  let metre: [number, number] | null = null;
  let at = 14;
  let track = 0;
  const played: { tick: number; track: number; status: number; first: number; second: number }[] = [];
  for (; at < bytes.length; track++) {
    expect(word(at)).toBe("MTrk");
    const end = at + 8 + view.getUint32(at + 4);
    at += 8;
    let tick = 0;
    const number = () => { let n = 0; for (;;) { const b = bytes[at++]!; n = n * 128 + (b & 127); if (b < 128) return n; } };
    while (at < end) {
      tick += number();
      const status = bytes[at++]!;
      if (status === 0xff) {
        const kind = bytes[at++]!;
        const length = number();
        if (kind === 0x03) names.push(new TextDecoder().decode(bytes.subarray(at, at + length)));
        if (kind === 0x58) metre = [bytes[at]!, 2 ** bytes[at + 1]!];
        if (kind === 0x2f) ends.push(tick);
        if (kind === 0x51) tempi.push({ tick, perTick: ((bytes[at]! << 16) | (bytes[at + 1]! << 8) | bytes[at + 2]!) / 1e6 / perQuarter });
        at += length;
      } else if (status >> 4 === 0xc) played.push({ tick, track, status, first: bytes[at++]!, second: 0 });
      else played.push({ tick, track, status, first: bytes[at++]!, second: bytes[at++]! });
    }
    at = end;
  }
  // As a synthesizer hears it: all tracks at once, and one instrument, one bend and one of each key to a channel.
  const programs = new Map<number, number>(), bends = new Map<number, number>(), on = new Map<string, (typeof notes)[number]>();
  for (const { tick, track, status, first, second } of played.sort((a, b) => a.tick - b.tick || a.track - b.track)) {
    // Two drummers may strike the same drum.
    const channel = status & 15, key = `${channel === 9 ? track : ""} ${channel} ${first}`;
    if (status >> 4 === 0xc) programs.set(channel, first);
    if (status >> 4 === 0xe) {
      bends.set(channel, ((first + 128 * second - 0x2000) / 0x1fff) * 24);
      for (const n of on.values()) if (n.channel === channel) n.moved = true;
    }
    if (status >> 4 === 8) { on.get(key)!.until = tick; on.delete(key); }
    if (status >> 4 === 9) {
      expect(on.has(key) && on.get(key)!.tick < tick, "a key struck while it is down").toBe(false);
      const n = { track: track - 1, channel, program: channel === 9 ? 128 : programs.get(channel) ?? 0, pitch: first, bent: bends.get(channel) ?? 0, tick, velocity: second };
      notes.push(n);
      on.set(key, n);
    }
  }
  expect(on.size, "notes left hanging").toBe(0);
  expect(view.getUint16(10)).toBe(track);
  const seconds = (tick: number) => tempi.reduce((sum, t, i) => sum + Math.max(0, Math.min(tick, tempi[i + 1]?.tick ?? Infinity) - t.tick) * t.perTick, 0);
  return { names, metre: metre as [number, number] | null, ends: ends.map(seconds), notes: notes.map((n) => ({ ...n, at: seconds(n.tick), to: seconds(n.until!) })) };
}
export const readBack = (bytes: Uint8Array) => readMidi(bytes).notes;
