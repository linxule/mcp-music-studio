// One IPv6 client is one /64, however its address is written (3a6b168).
import { met } from "../helpers/met";
import fc from "fast-check";
import { expect, it } from "vitest";
import { clientBucket } from "../../worker/src/index";

it("every spelling of an address is in the bucket of its first four groups, and no other", () => {
  // Zeros as often as people meet them: `::` stands for a run of them, wherever it is.
  const group = fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 0xff }), fc.integer({ min: 0x100, max: 0xffff }));
  const address = fc.array(group, { minLength: 8, maxLength: 8 });
  const hand = fc.record({ zeros: fc.boolean(), capitals: fc.boolean(), run: fc.nat(), zone: fc.constantFrom("", "%eth0", "%utun3") });
  let early = 0;
  fc.assert(fc.property(address, hand, (groups, { zeros, capitals, run, zone }) => {
    const written = groups.map((g) => g.toString(16).padStart(zeros ? 4 : 1, "0")).map((g) => (capitals ? g.toUpperCase() : g));
    const runs = groups.flatMap((_, from) => groups.map((_, to) => [from, to + 1] as const)).filter(([from, to]) => to > from && groups.slice(from, to).every((g) => !g));
    const [from, to] = runs.length ? runs[run % runs.length]! : [0, 0];
    const text = to ? `${written.slice(0, from).join(":")}::${written.slice(to).join(":")}` : written.join(":");
    if (to && from < 4) early++;
    expect(clientBucket(text + zone), text).toBe(`${groups.slice(0, 4).map((g) => g.toString(16)).join(":")}::/64`);
  }), { numRuns: 500 });
  met({ early }); // `::` begins inside the /64
});
