/** @file Bytes to base64, and names for downloaded files. */
import { describe, expect, it } from "vitest";
import { bytesToBase64, sanitizeFileStem } from "../src/bytes-to-base64";
import { audioBufferToWavBytesAsync } from "../src/wav-encoder";

describe("bytesToBase64", () => {
  it("encodes an empty buffer to an empty string", () => {
    expect(bytesToBase64(new Uint8Array(0))).toBe("");
  });

  it("matches Buffer's base64 for arbitrary bytes", () => {
    const bytes = new Uint8Array(1024);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37 + 11) % 256;
    expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
  });

  it("survives buffers larger than the 8KB chunk size", () => {
    const bytes = new Uint8Array(70_000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256;
    const encoded = bytesToBase64(bytes);
    expect(encoded).toBe(Buffer.from(bytes).toString("base64"));
    expect(Buffer.from(encoded, "base64")).toEqual(Buffer.from(bytes));
  });

  it("still backs the WAV encoder", async () => {
    // 1-channel, 4-frame buffer of silence — enough to prove the plumbing.
    const fake = {
      numberOfChannels: 1,
      sampleRate: 44100,
      length: 4,
      getChannelData: () => new Float32Array(4),
    } as unknown as AudioBuffer;
    const wav = Buffer.from(bytesToBase64(await audioBufferToWavBytesAsync(fake)), "base64");
    expect(wav.subarray(0, 4).toString("latin1")).toBe("RIFF");
    expect(wav.subarray(8, 12).toString("latin1")).toBe("WAVE");
  });
});

describe("sanitizeFileStem", () => {
  it("keeps safe characters and collapses the rest", () => {
    expect(sanitizeFileStem("Studio fixture 01")).toBe("Studio_fixture_01");
    expect(sanitizeFileStem("my-tune_v2")).toBe("my-tune_v2");
  });

  it("strips path traversal and separators", () => {
    expect(sanitizeFileStem("../../etc/passwd")).toBe("etc_passwd");
    expect(sanitizeFileStem("a/b\\c")).toBe("a_b_c");
  });

  it("falls back when nothing usable is left", () => {
    expect(sanitizeFileStem("   ")).toBe("music");
    expect(sanitizeFileStem("///", "score")).toBe("score");
  });

  it("caps the length", () => {
    expect(sanitizeFileStem("a".repeat(200))).toHaveLength(80);
  });
});
