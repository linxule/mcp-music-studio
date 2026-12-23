// One IPv6 client is one /64, however its address is written (3a6b168).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { clientBucket } from "../../worker/src/index";

describe("clientBucket IPv6 /64 canonical equivalence", () => {
  const hextetArb = fc.integer({ min: 0, max: 0xffff });

  function formatHextet(v: number, padded: boolean, upper: boolean): string {
    const s = padded ? v.toString(16).padStart(4, "0") : v.toString(16);
    return upper ? s.toUpperCase() : s;
  }

  it("maps compressed, expanded, mixed-case, and %zone variants of the same /64 to the identical bucket", () => {
    fc.assert(
      fc.property(
        fc.tuple(hextetArb, hextetArb, hextetArb, hextetArb),
        fc.tuple(hextetArb, hextetArb, hextetArb, hextetArb),
        fc.tuple(hextetArb, hextetArb, hextetArb, hextetArb),
        fc.constantFrom("", "%eth0", "%en0", "%utun3"),
        (prefix, host1, host2, zone) => {
          const expanded = [...prefix, ...host1]
            .map((h) => formatHextet(h, true, true))
            .join(":");
          const compressedZeroTail = `${prefix.map((h) => formatHextet(h, false, false)).join(":")}::${formatHextet(host2[3], false, false)}${zone}`;
          // Also test :: inside the /64 prefix when prefix[2] === 0
          const b1 = clientBucket(expanded);
          const b2 = clientBucket(compressedZeroTail);
          expect(b1).toBe(b2);
          expect(b1.endsWith("::/64")).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("handles :: compression inside the first 4 hextets identically to full expansion", () => {
    fc.assert(
      fc.property(
        hextetArb,
        hextetArb,
        hextetArb,
        (a, b, tail) => {
          const full = `${formatHextet(a, true, false)}:0000:0000:${formatHextet(b, true, true)}:0000:0000:0000:${formatHextet(tail, true, false)}`;
          const comp = `${formatHextet(a, false, true)}::${formatHextet(b, false, false)}:0:0:0:${formatHextet(tail, false, false)}%eth1`;
          expect(clientBucket(full)).toBe(clientBucket(comp));
        },
      ),
      { numRuns: 150 },
    );
  });
});
