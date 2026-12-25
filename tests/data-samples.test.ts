import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bytesToBase64 } from "../src/bytes-to-base64";
import { loaders, Unfetched } from "../src/strudel/loaders";
import { carried } from "../src/strudel/sounds/carry";

/** Tiny BaseAudioContext stub that records every ArrayBuffer handed to decodeAudioData. */
function fakeContext() {
  const received: Uint8Array[] = [];
  const context = {
    decodeAudioData: async (bytes: ArrayBuffer) => {
      const copy = new Uint8Array(bytes.slice(0));
      received.push(copy);
      return { length: copy.byteLength, numberOfChannels: 1 } as unknown as AudioBuffer;
    },
  } as unknown as BaseAudioContext;
  return { context, received };
}

/** Minimal 44-byte WAV header carrying a custom sample rate so rateOf() can read it. */
function miniWav(rate: number, payload: number[]): Uint8Array {
  const bytes = new Uint8Array(44 + payload.length);
  const view = new DataView(bytes.buffer);
  const put = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  put(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  put(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  put(36, "data");
  view.setUint32(40, payload.length, true);
  bytes.set(payload, 44);
  return bytes;
}

describe("CSP-safe data: URL sample loading", () => {
  const fetchSpy = vi.fn(() => {
    throw new Error("fetch() must never be called for data: URLs");
  });

  beforeEach(() => {
    fetchSpy.mockClear();
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    loaders.problem = () => {};
  });

  it("decodes base64 data: URLs in memory without calling fetch, and caches through kept", async () => {
    const original = miniWav(22_050, [0, 1, 2, 127, 128, 254, 255]);
    const url = `data:audio/wav;base64,${bytesToBase64(original)}`;
    const { context, received } = fakeContext();

    const first = await loaders.sample(url, context);
    const second = await loaders.sample(url, context);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(second).toBe(first);
    expect(received).toHaveLength(1);
    expect([...received[0]!]).toEqual([...original]);
    // Must not store the raw data: URL string itself as a decoded-cache property key.
    expect(Object.prototype.hasOwnProperty.call(loaders.decoded, url)).toBe(false);
  });

  it("handles carried() output, uppercase schemes, media-type parameters, whitespace, and percent-encoded padding", async () => {
    const sound = { rate: 16_000, channels: [new Float32Array(1600).fill(0.25)], pitch: null };
    const line = carried("mine", sound, 60_000)!.line;
    const carriedUrl = /'(data:[^']+)'/.exec(line)![1]!;
    const expectedCarried = Uint8Array.from(atob(carriedUrl.split(",")[1]!), (c) => c.charCodeAt(0));

    const { context, received } = fakeContext();
    await loaders.sample(carriedUrl, context);
    expect([...received[0]!]).toEqual([...expectedCarried]);

    const raw = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x00, 0x80, 0xff]);
    const b64 = bytesToBase64(raw);
    const variants = [
      `DATA:AUDIO/WAV;BASE64,${b64}`,
      `Data:audio/wav;rate=22050;charset=utf-8; base64,${b64.slice(0, 4)}\n ${b64.slice(4)}`,
      `data:;base64,${b64.replace(/=/g, "%3D")}`,
    ];
    for (const variant of variants) {
      const { context: ctx, received: got } = fakeContext();
      await loaders.sample(variant, ctx);
      expect([...got[0]!]).toEqual([...raw]);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("decodes percent-encoded and plain non-base64 data: URLs (including raw binary bytes)", async () => {
    const { context, received } = fakeContext();
    await loaders.sample("data:audio/wav,RIFF%00%80%fe%ffWAVE", context);
    await loaders.sample("data:audio/wav;charset=utf-8,hello%20world%25", context);
    await loaders.sample("data:,plainASCII", context);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect([...received[0]!]).toEqual([0x52, 0x49, 0x46, 0x46, 0x00, 0x80, 0xfe, 0xff, 0x57, 0x41, 0x56, 0x45]);
    expect(new TextDecoder().decode(received[1]!)).toBe("hello world%");
    expect(new TextDecoder().decode(received[2]!)).toBe("plainASCII");
  });

  it("loads wavetables (table()) and rooms (room()) from data: URLs without fetch", async () => {
    const wav = miniWav(32_000, [10, 20, 30, 40]);
    const tableUrl = `data:audio/wav;base64,${bytesToBase64(wav)}`;
    const seenRates: number[] = [];
    const seenTableBytes: Uint8Array[] = [];
    vi.stubGlobal("OfflineAudioContext", class {
      constructor(_ch: number, _len: number, rate: number) { seenRates.push(rate); }
      async decodeAudioData(bytes: ArrayBuffer) {
        const copy = new Uint8Array(bytes.slice(0));
        seenTableBytes.push(copy);
        return { length: copy.byteLength, numberOfChannels: 1 } as unknown as AudioBuffer;
      }
    });

    const tableBuf = await loaders.table(tableUrl);
    expect(tableBuf).toBeTruthy();
    expect(seenRates).toEqual([32_000]);
    expect([...seenTableBytes[0]!]).toEqual([...wav]);

    const roomWav = miniWav(44_100, [5, 6, 7, 8]);
    const roomUrl = `data:audio/wav;base64,${bytesToBase64(roomWav)}`;
    const { context, received } = fakeContext();
    expect(loaders.room({ data: { samples: [roomUrl] } }, 0, context)).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const roomBuf = loaders.room({ data: { samples: [roomUrl] } }, 0, context);
    expect(roomBuf).toBeTruthy();
    expect([...received[0]!]).toEqual([...roomWav]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects malformed data: URLs with a plain-spoken, truncated error and never calls fetch", async () => {
    const { context } = fakeContext();
    await expect(loaders.sample("data:audio/wav;base64", context)).rejects.toThrow(/missing comma/i);
    await expect(loaders.sample("data:audio/wav;base64,!!!not-base64!!!", context)).rejects.toThrow(/invalid base64/i);
    await expect(loaders.sample("data:audio/wav;base64,A", context)).rejects.toThrow(/invalid base64/i);
    await expect(loaders.sample("data:audio/wav,%ZZ", context)).rejects.toThrow(/percent-encoding/i);
    await expect(loaders.sample("data:audio/wav,abc%2", context)).rejects.toThrow(/percent-encoding/i);

    // Multi-hundred-KB malformed data: URL must be truncated in any error message.
    const hugeBroken = `data:audio/wav;base64,${"!".repeat(100_000)}`;
    let message = "";
    try {
      await loaders.sample(hugeBroken, context);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("…");
    expect(message.length).toBeLessThan(120);
    expect(message).not.toContain("!".repeat(50));

    // Unfetched also truncates long data: URLs in its message.
    const unfetched = new Unfetched(hugeBroken, "blocked");
    expect(unfetched.message).toContain("…");
    expect(unfetched.message.length).toBeLessThan(120);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
