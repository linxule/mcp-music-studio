/**
 * @file Who made the sounds that a piece uses: a quiet line for under the player, and the same in full
 * for wherever a rendered file goes. Many of them ask for nothing but to be named.
 */
import type { Note } from "../engine.js";
import { sourceOf, type SourceId } from "./sources.js";
import { kitOf, whoseIs } from "./whose.js";

const headingOf = (id: SourceId): string => { const { title, by, short = by, licence } = sourceOf(id); return licence === null ? `from ${title}` : `by ${short}`; };

/** What people call it: `trio_bd` is of the trio, where `same` says that the one is as the other, and `gm_acoustic_bass` an acoustic bass. */
function called(sound: string, from: SourceId, same: (from: SourceId, whole: SourceId) => boolean): string {
  const kit = kitOf(sound);
  // What a kit has borrowed is called by its own name.
  if (kit) return same(from, kit.from) ? kit.kit : sound;
  if (from === "machines") return sound.slice(0, sound.lastIndexOf("_"));
  return from === "shelf" ? sound : sound.replace(/^gm_epiano\d$/, "electric piano").replace(/^(gm|studio)_/, "").replace(/_\d$/, "").replaceAll("_", " ");
}

/** The sounds of a piece's notes, and the rooms they are in, by what is written: for a piece of our own, read where nothing plays. Where something does, the engine knows (`Sounds.taken`). */
export const soundsOf = (notes: Iterable<Pick<Note, "sound" | "variant" | "controls">>): string[] => [...new Set([...notes].flatMap(({ sound, variant, controls: { ir } }) => [`${sound}:${Math.round(variant)}`, ...(typeof ir === "string" ? [ir] : [])]))];

/** The names under each heading, in the order in which the piece brings them. What is computed on the spot and what is one's own has none. */
function under<K>(sounds: Iterable<string>, heading: (from: SourceId) => K): [K, string[]][] {
  const all = new Map<K, string[]>();
  for (const written of sounds) {
    const [sound = "", said] = written.split("@"), from = (said as SourceId | undefined) ?? whoseIs(sound);
    if (!from) continue;
    const name = called(sound.replace(/:-?\d+$/, ""), from, (one, other) => heading(one) === heading(other)), names = all.get(heading(from)) ?? [];
    all.set(heading(from), names.includes(name) ? names : [...names, name]);
  }
  return [...all];
}

/** "Sounds: rhodes by Jeff Learman; trio by Virtuosity and Austin McMahon", from the names of the notes; "" when there is nobody to name. */
export function soundsLine(sounds: Iterable<string>): string {
  const parts = under(sounds, headingOf).map(([who, names]) => `${names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(", ")} ${who}`);
  return parts.length ? `Sounds: ${parts.join("; ")}` : "";
}

/** A line for each work with all that a licence asks for: what, who, on which terms, where, and in the maker's words if there are any. */
export const soundsInFull = (sounds: Iterable<string>): string[] => under(sounds, (id) => id).map(([id, names]) => {
  const { title, by, licence, link, asks } = sourceOf(id);
  return `${names.join(", ")}: ${title}${asks ? `, ${asks}` : ""}, ${licence === null ? "no licence is known" : `${by}, ${licence}`}, ${link}`;
});
