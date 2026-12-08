import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ABCJS from "abcjs";

const FIXTURE_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "fixtures",
  "abc",
);

export function readAbcFixture(name: string): string {
  return fs.readFileSync(path.join(FIXTURE_DIR, name), "utf-8");
}

export function abcFixtureCorpus(includeInvalid = false): Array<readonly [string, string]> {
  return fs
    .readdirSync(FIXTURE_DIR)
    .filter((name) => name.endsWith(".abc") && (includeInvalid || !name.startsWith("10-")))
    .sort()
    .map((name) => [name, readAbcFixture(name)] as const);
}

export function walkAbcElements(abc: string): Array<Record<string, any>> {
  const tune = ABCJS.parseOnly(abc)[0];
  const elements: Array<Record<string, any>> = [];
  for (const line of tune?.lines ?? []) {
    for (const staff of line.staff ?? []) {
      for (const voice of staff.voices ?? []) {
        for (const el of voice as Array<Record<string, any>>) {
          elements.push(el);
        }
      }
    }
  }
  return elements;
}

export function noteSpans(abc: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (const el of walkAbcElements(abc)) {
    if (
      el.el_type === "note" &&
      typeof el.startChar === "number" &&
      typeof el.endChar === "number"
    ) {
      spans.push([el.startChar, el.endChar]);
    }
  }
  return spans;
}

export function keyOf(abc: string): string {
  const key = ABCJS.parseOnly(abc)[0].getKeySignature();
  const acc = key.acc ?? "";
  return `${key.root}${acc === "natural" ? "" : acc}`;
}

export function pitchesOf(abc: string): number[] {
  const pitches: number[] = [];
  for (const el of walkAbcElements(abc)) {
    for (const note of el.pitches ?? []) {
      pitches.push(note.pitch as number);
    }
  }
  return pitches;
}

export function gracesOf(abc: string): number[] {
  const out: number[] = [];
  for (const el of walkAbcElements(abc)) {
    for (const g of (el.gracenotes as { pitch: number }[] | undefined) ?? []) {
      out.push(g.pitch);
    }
  }
  return out;
}
