/**
 * Property-based tests for share encoding/bounds, HTML-safe JSON embedding,
 * bounded body stream reads, CLI flag parsing, async base64 parity, and
 * recording export size boundaries.
 *
 * Historical bug-fix commits covered:
 * - 75b974b: safeJsonForScript for patterns containing quotes / </script
 * - 4206c6d / 8d13519: share-url pure encoding & numeric bounds clamping
 * - 10f66b6: bound the /share body read (readBodyWithinLimit)
 * - 908ecdc / efacaba: split joined argv tokens, transport hardening (cli-args.ts)
 * - df8fb5d / 9d4a4e4: bytesToBase64Async === bytesToBase64, planRecordingExport 32 MiB boundary
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { safeJsonForScript } from "../../src/shared/safe-json";
import {
  clampShareNumber,
  decodeShareParam,
  encodeShareParam,
  parsePlaySearchParams,
  parseScoreSearchParams,
  playSearchParams,
  scoreSearchParams,
  SHARE_NUMBER_BOUNDS,
  SHARE_PARAM_MAX_BYTES,
  ShareParamError,
  type ShareNumberKey,
} from "../../src/shared/share-url";
import { readBodyWithinLimit } from "../../worker/src/index";
import { parseCliOptions } from "../../src/cli-args";
import { bytesToBase64, bytesToBase64Async } from "../../src/bytes-to-base64";
import { base64Length, planRecordingExport } from "../../src/recording-export";

describe("safeJsonForScript properties", () => {
  it("round-trips JSON.parse identically and emits no raw </script, <, >, &, U+2028, or U+2029", () => {
    const jsonValArb = fc.jsonValue().map((v) =>
      // JSON.stringify turns -0 into "0"
      JSON.parse(JSON.stringify(v)),
    );
    const hostileStrings = fc.oneof(
      fc.string(),
      fc.constant("</script><script>alert(1)</script>"),
      fc.constant("a\u2028b\u2029c & < >"),
    );

    fc.assert(
      fc.property(
        fc.oneof(jsonValArb, fc.record({ code: hostileStrings, tags: fc.array(hostileStrings, { maxLength: 4 }) })),
        (val) => {
          const out = safeJsonForScript(val);
          expect(out).not.toMatch(/<\/script/i);
          expect(out).not.toContain("<");
          expect(out).not.toContain(">");
          expect(out).not.toContain("&");
          expect(out).not.toContain("\u2028");
          expect(out).not.toContain("\u2029");
          expect(JSON.parse(out)).toEqual(val);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("share-url encoding & numeric clamping properties", () => {
  it("encodeShareParam / decodeShareParam round-trips arbitrary UTF-8 within SHARE_PARAM_MAX_BYTES", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 500 }), (s) => {
        const enc = encodeShareParam(s);
        expect(enc).toMatch(/^[A-Za-z0-9_-]*$/);
        expect(decodeShareParam(enc)).toBe(s);
      }),
      { numRuns: 200 },
    );
  });

  it("rejects payloads exceeding SHARE_PARAM_MAX_BYTES with ShareParamError(413)", () => {
    const over = "a".repeat(SHARE_PARAM_MAX_BYTES + 1);
    expect(() => encodeShareParam(over)).toThrowError(ShareParamError);
    try {
      encodeShareParam(over);
    } catch (err) {
      expect((err as ShareParamError).status).toBe(413);
    }
  });

  it("clampShareNumber & URL param round-trips stay within SHARE_NUMBER_BOUNDS", () => {
    for (const key of Object.keys(SHARE_NUMBER_BOUNDS) as ShareNumberKey[]) {
      const b = SHARE_NUMBER_BOUNDS[key];
      const whole = "int" in b && b.int;
      // From one range below to one above, in sixteenths of the range.
      for (const num of [-1e6, 1e6, ...Array.from({ length: 49 }, (_, i) => b.min + ((b.max - b.min) * (i - 16)) / 16)]) {
        const clamped = clampShareNumber(key, num)!;
        expect(clamped).toBeGreaterThanOrEqual(b.min);
        expect(clamped).toBeLessThanOrEqual(b.max);
        if (whole) expect(Number.isInteger(clamped)).toBe(true);
        // …and it is the nearest value allowed. Halves go up.
        const outside = Math.max(b.min - num, num - b.max, 0);
        expect(Math.abs(clamped - num), `${key} ${num}`).toBeLessThanOrEqual(outside + (whole ? 0.5 : 0) + 1e-9);
        if (whole && !outside && num % 1 === 0.5) expect(clamped).toBe(num + 0.5);
      }
      for (const nothing of [Number.NaN, Infinity, -Infinity]) expect(clampShareNumber(key, nothing)).toBeUndefined();
    }
  });

  it("playSearchParams / parsePlaySearchParams and scoreSearchParams / parseScoreSearchParams round-trip", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "binary", minLength: 1, maxLength: 120 }),
        fc.integer({ min: 40, max: 300 }),
        fc.integer({ min: 40, max: 240 }),
        fc.integer({ min: 0, max: 75 }),
        fc.integer({ min: 0, max: 8 }),
        fc.integer({ min: -12, max: 12 }),
        fc.boolean(),
        (code, bpm, tempo, swing, drumIntro, transpose, autoplay) => {
          const playQ = playSearchParams({ code, bpm, autoplay });
          const parsedPlay = parsePlaySearchParams(playQ);
          expect(parsedPlay.code).toBe(code);
          expect(parsedPlay.bpm).toBe(bpm);
          expect(parsedPlay.autoplay).toBe(autoplay ? undefined : false);

          const scoreQ = scoreSearchParams({
            abcNotation: code,
            tempo,
            swing,
            drumIntro,
            transpose,
          });
          const parsedScore = parseScoreSearchParams(scoreQ);
          expect(parsedScore.abcNotation).toBe(code);
          expect(parsedScore.tempo).toBe(tempo);
          expect(parsedScore.swing).toBe(swing);
          expect(parsedScore.drumIntro).toBe(drumIntro);
          expect(parsedScore.transpose).toBe(transpose);
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("readBodyWithinLimit stream cancellation properties", () => {
  it("reads bodies <= maxBytes intact and cancels the stream on the exact chunk crossing maxBytes", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.uint8Array({ minLength: 1, maxLength: 32 }), { minLength: 1, maxLength: 12 }),
        // The limit falls where one chunk ends and the next begins, or a byte to either side.
        fc.nat(12), fc.constantFrom(-1, 0, 1),
        async (chunks, whole, off) => {
          const maxBytes = Math.max(0, chunks.slice(0, whole).reduce<number>((n, c) => n + c.byteLength, off));
          let pulls = 0;
          let cancelled = false;
          let idx = 0;
          const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
              if (idx >= chunks.length) {
                controller.close();
                return;
              }
              pulls++;
              controller.enqueue(chunks[idx++]!);
            },
            cancel() {
              cancelled = true;
            },
          });
          const req = new Request("https://example.test/share", {
            method: "POST",
            body: stream,
            duplex: "half",
          } as RequestInit);

          const totalBytes = chunks.reduce((n, c) => n + c.byteLength, 0);
          if (totalBytes <= maxBytes) {
            const out = await readBodyWithinLimit(req, maxBytes);
            const joined = new Uint8Array(totalBytes);
            let at = 0;
            for (const c of chunks) {
              joined.set(c, at);
              at += c.byteLength;
            }
            expect(out).toBe(new TextDecoder().decode(joined));
            expect(cancelled).toBe(false);
          } else {
            let err: unknown;
            try {
              await readBodyWithinLimit(req, maxBytes);
            } catch (e) {
              err = e;
            }
            expect(err).toBeInstanceOf(ShareParamError);
            expect((err as ShareParamError).status).toBe(413);
            expect(cancelled).toBe(true);
            // Must stop on the crossing chunk, never draining remaining chunks
            let running = 0;
            let expectedPulls = 0;
            for (const c of chunks) {
              expectedPulls++;
              running += c.byteLength;
              if (running > maxBytes) break;
            }
            expect(pulls).toBeLessThanOrEqual(expectedPulls + 1);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("cli-args flag equivalence properties", () => {
  it("parseCliOptions produces identical options for split, =, and joined flag spellings", () => {
    const modeArb = fc.constantFrom("auto", "html", "browser");
    const hostArb = fc.constantFrom("127.0.0.1", "localhost", "::1");
    // "/My Music" too. A name with " --" in it is the one thing that is not promised.
    const dirArb = fc.stringMatching(/^\/?[a-zA-Z0-9][a-zA-Z0-9/_ -]{0,18}[a-zA-Z0-9]$/).filter((dir) => !dir.includes(" --"));

    fc.assert(
      fc.property(modeArb, hostArb, dirArb, fc.boolean(), (mode, host, dir, stdio) => {
        const splitArgs = [
          "node",
          "index.js",
          ...(stdio ? ["--stdio"] : []),
          "--render-mode",
          mode,
          "--host",
          host,
          "--output-dir",
          dir,
        ];
        const eqArgs = [
          "node",
          "index.js",
          ...(stdio ? ["--stdio"] : []),
          `--render-mode=${mode}`,
          `--host=${host}`,
          `--output-dir=${dir}`,
        ];
        const joinedArgs = [
          "node",
          "index.js",
          `${stdio ? "--stdio " : ""}--render-mode ${mode} --host ${host} --output-dir ${dir}`,
        ];

        const oSplit = parseCliOptions(splitArgs);
        const oEq = parseCliOptions(eqArgs);
        const oJoined = parseCliOptions(joinedArgs);
        expect(oEq).toEqual(oSplit);
        expect(oJoined).toEqual(oSplit);
      }),
      { numRuns: 150 },
    );
  });
});

describe("bytesToBase64Async & planRecordingExport bounds", () => {
  it("bytesToBase64Async matches bytesToBase64 across arbitrary byte lengths and slice boundaries", async () => {
    // Up to three slices of 8,190 bytes, and a few bytes more or fewer.
    for (const slices of [0, 1, 2, 3]) for (const more of [-3, -2, -1, 0, 1, 2, 3, 4000]) {
      const bytes = Uint8Array.from({ length: Math.max(0, slices * 8190 + more) }, (_, i) => (i * 31) & 0xff);
      const text = bytesToBase64(bytes);
      expect(await bytesToBase64Async(bytes, async () => {}), `${bytes.length} bytes`).toBe(text);
      expect(base64Length(bytes.length)).toBe(text.length);
    }
  });

  it("planRecordingExport switches cleanly between wav and native at the exact 32 MiB base64 boundary", () => {
    fc.assert(
      fc.property(
        // Half of them within a few samples of the limit, in mono (12,582,890) or stereo (6,291,445).
        fc.oneof(fc.integer({ min: 0, max: 15_000_000 }), fc.integer({ min: 12_582_880, max: 12_582_900 }), fc.integer({ min: 6_291_440, max: 6_291_450 })),
        fc.constantFrom(1, 2),
        fc.constantFrom("audio/webm;codecs=opus", "audio/mp4;codecs=mp4a.40.2", ""),
        (samples, channels, mime) => {
          const plan = planRecordingExport(
            { length: samples, numberOfChannels: channels },
            mime,
          );
          // A WAV is a 44-byte header and two bytes per sample and channel; base64 writes 4 characters for 3 bytes.
          const wavBytes = 44 + samples * channels * 2;
          expect(plan.wavBytes).toBe(wavBytes);
          if (Math.ceil(wavBytes / 3) * 4 <= 33_554_432) {
            expect(plan.format).toBe("wav");
            expect(plan.extension).toBe("wav");
          } else {
            expect(plan.format).toBe("native");
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
