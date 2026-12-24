/**
 * @file From which work a sound is, and nothing more: for a page that names the makers and does not search.
 * Both lists are written by scripts/sounds, origins.json by shelf.mjs and whose.json by index.mjs.
 */
import origins from "./origins.json" with { type: "json" };
import type { SourceId } from "./sources.js";
import others from "./whose.json" with { type: "json" };

type Works = Readonly<Record<string, SourceId>>;
/** A kit as a whole, and besides it those of its drums that are from another work: its own, or borrowed. */
const KITS = origins.kits as Works;
const THINGS = origins.things as Works;

const of = <T>(all: Readonly<Record<string, T>>, name: string): T | undefined => (Object.hasOwn(all, name) ? all[name] : undefined);
const bankOf = (name: string) => name.slice(0, Math.max(0, name.lastIndexOf("_")));

/** The kit of the shelf that a drum is written with, and the work that most of it is from. */
export function kitOf(name: string): { kit: string; from: SourceId } | null {
  const kit = bankOf(name), from = of(THINGS, name) ? undefined : of(KITS, kit);
  return from ? { kit, from } : null;
}

const FONTS: Record<string, SourceId> = { f: "fluid", g: "generaluser" };
let names: Map<string, SourceId> | undefined;
const machines = new Set(others.machines.toLowerCase().split(" "));

/** `hands_ht:2`, `RolandTR808_bd`, `gm_epiano1:3`. Null for what is computed on the spot, and for what nobody here knows. */
export function whoseIs(sound: string): SourceId | null {
  const [, name, number] = /^(.*?)(?::(-?\d+))?$/.exec(sound.toLowerCase()) as unknown as [string, string, string?];
  const own = of(THINGS, name) ?? of(KITS, name) ?? kitOf(name)?.from;
  if (own) return own;
  const fonts = of(others.gm as Record<string, string>, name);
  // Strudel begins again after the last.
  if (fonts) { const i = Number(number ?? 0) % fonts.length; return FONTS[fonts.at(i)!] ?? "gm"; }
  names ??= new Map(Object.entries(others.names).flatMap(([from, all]) => all.split(" ").map((it): [string, SourceId] => [it.toLowerCase(), from as SourceId])));
  return names.get(name) ?? (machines.has(bankOf(name)) ? "machines" : null);
}
