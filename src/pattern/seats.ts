/**
 * @file Who is who after the code has changed. A player is known by the place of their part and by
 * their instrument, and either may change under whoever has sat down there. The part is still the same:
 * the same words if something changed elsewhere, the same place if its own words did.
 */
import type { Lane, Page } from "../lanes";
import type { Player } from "../stage/stage-model";

type Who = Pick<Player, "id" | "program" | "parts">;

const words = (page: Page, lane: Lane) => page.reading.code.text.slice(lane.from, lane.to);

/** The lane that is this one's in the new code. */
function laneAfter(lane: Lane, before: Page, now: Page): Lane | undefined {
  const said = words(before, lane), twins = before.lanes.filter((l) => words(before, l) === said), same = now.lanes.filter((l) => words(now, l) === said);
  // Of two that say the same, the first stays the first.
  return same[Math.min(twins.indexOf(lane), same.length - 1)] ?? now.lanes.find((l) => l.id === lane.id) ?? now.lanes.find((l) => l.name === lane.name);
}

/** For everybody who has another id now, the new one. */
export function successors(were: readonly Who[], before: Page, are: readonly Who[], now: Page): Map<string, string> {
  const out = new Map<string, string>();
  for (const who of were) {
    const parts = before.lanes.filter((l) => who.parts.includes(l.id)).flatMap((l) => laneAfter(l, before, now)?.id ?? []);
    const shares = (p: Who) => 2 * parts.filter((id) => p.parts.includes(id)).length + Number(p.program === who.program);
    const heir = are.filter((p) => parts.some((id) => p.parts.includes(id))).sort((a, b) => shares(b) - shares(a))[0] ?? are.find((p) => p.program === who.program);
    if (heir && heir.id !== who.id) out.set(who.id, heir.id);
  }
  return out;
}
