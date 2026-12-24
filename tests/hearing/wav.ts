/** @file A WAV file as samples: 16, 24 or 32 bits, or floating point. */
import { readFileSync } from "node:fs";
import type { Audio } from "../../src/hearing/index.js";

export function readWav(path: string): Audio {
  const file = readFileSync(path), view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let [at, count, rate, bits, float] = [12, 0, 0, 0, false];
  while (at + 8 <= file.length) {
    const [id, size] = [file.toString("latin1", at, at + 4), view.getUint32(at + 4, true)];
    if (id === "fmt ") [count, rate, bits, float] = [view.getUint16(at + 10, true), view.getUint32(at + 12, true), view.getUint16(at + 22, true), view.getUint16(at + 8, true) === 3 || (view.getUint16(at + 8, true) === 0xfffe && view.getUint16(at + 32, true) === 3)];
    if (id === "data") {
      const bytes = bits / 8, frames = Math.floor(Math.min(size, file.length - at - 8) / bytes / count);
      const read = float ? (o: number) => view.getFloat32(o, true) : bits === 16 ? (o: number) => view.getInt16(o, true) / 2 ** 15 : bits === 24 ? (o: number) => (view.getInt8(o + 2) * 2 ** 16 + view.getUint16(o, true)) / 2 ** 23 : (o: number) => view.getInt32(o, true) / 2 ** 31;
      return { rate, channels: Array.from({ length: count }, (_, c) => Float32Array.from({ length: frames }, (_, i) => read(at + 8 + (i * count + c) * bytes))) };
    }
    at += 8 + size + (size & 1);
  }
  throw new Error(`${path}: no sound in it`);
}
