import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { signed } from "../src/strudel/sounds/signed";
import { soundsInFull } from "../src/strudel/sounds/used";
import { met } from "./helpers/met";

/** A small WAV as src/wav-encoder.ts writes it, with this many bytes of sound. */
function wav(bytes: number): Uint8Array {
  const out = new Uint8Array(44 + bytes).map((_, i) => (i < 44 ? 0 : i % 251)), view = new DataView(out.buffer), write = (at: number, text: string) => out.set(new TextEncoder().encode(text), at);
  write(0, "RIFF"); view.setUint32(4, 36 + bytes, true); write(8, "WAVEfmt "); view.setUint32(16, 16, true); write(36, "data"); view.setUint32(40, bytes, true);
  return out;
}
/** The parts of a RIFF file, as any reader finds them: by their lengths. */
function parts(file: Uint8Array): Record<string, Uint8Array> {
  const view = new DataView(file.buffer, file.byteOffset), found: Record<string, Uint8Array> = {};
  expect(view.getUint32(4, true)).toBe(file.length - 8);
  let at = 12;
  while (at < file.length) { const name = new TextDecoder().decode(file.subarray(at, at + 4)), length = view.getUint32(at + 4, true); found[name] = file.subarray(at + 8, at + 8 + length); at += 8 + length + (length % 2); }
  expect(at).toBe(file.length);
  return found;
}

describe("a sound file that says who made its sounds", () => {
  it("holds the lines and the same sound, whatever their lengths", () => {
    const seen = { odd: 0, wide: 0 };
    fc.assert(fc.property(fc.integer({ min: 0, max: 400 }), fc.array(fc.string({ unit: "grapheme", minLength: 1, maxLength: 60 }).filter((s) => !s.includes("\0")), { minLength: 1, maxLength: 4 }), (bytes, lines) => {
      const before = wav(bytes), { data, LIST } = parts(signed(before, lines));
      expect(data).toEqual(before.subarray(44));
      const length = new DataView(LIST!.buffer, LIST!.byteOffset + 8).getUint32(0, true), text = new TextDecoder().decode(LIST!.subarray(12, 12 + length));
      expect(new TextDecoder().decode(LIST!.subarray(0, 8))).toBe("INFOICMT");
      expect(text).toBe(`${lines.join("\n")}\0`);
      if (length % 2 && bytes % 2) seen.odd++;
      if (text.length < length) seen.wide++;
    }));
    met(seen);
  });

  it("is left alone when there is nobody to name", () => {
    const before = wav(8);
    expect(signed(before, soundsInFull(["sine", "white"]))).toBe(before);
  });
});
