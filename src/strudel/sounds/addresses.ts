/**
 * @file Where the recordings lie that this page knows by name, and what each is called there: a piece may load the same
 * lists again, or some of their files under names of its own, and they are still the same recordings.
 */
import maps from "../maps.json" with { type: "json" };
import { SHELF_URL, shelfSounds } from "./shelf.js";

let known: Map<string, string[]> | undefined;
/** `bd:1` by the address of its file. */
export function addresses(): ReadonlyMap<string, string[]> {
  return (known ??= new Map([...maps.packs, { _base: SHELF_URL, ...shelfSounds }].flatMap((pack) => {
    const { _base, ...sounds } = pack as unknown as Record<string, string[] | Record<string, string | string[]>> & { _base: string };
    return Object.entries(sounds).flatMap(([name, files]) =>
      (Array.isArray(files) ? [files] : Object.values(files)).flatMap((some) => [some].flat().map((file, i): [string, string[]] => [_base + file, [`${name}:${i}`]])));
  })));
}
