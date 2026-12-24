/**
 * @file The ABC as the engine should see it, and the way back to the ABC as written.
 *
 * Some things people write need a small change before parsing. Each change is an
 * edit with a place in the author's text, so every position the engine reports can
 * be turned back into a position the author would recognise.
 */
import { countWhile } from "./search.js";
import { signIn } from "./unroll.js";

export interface Edit {
  /** Offset in the author's ABC. */
  at: number;
  remove: number;
  insert: string;
}

export interface Source {
  text: string;
  /** An offset in `text`, as an offset in the author's ABC. */
  origin(offset: number): number;
}

/** Typographic characters, each for the plain one it stands for, so no offset moves. */
const TYPESET: Record<string, string> = { "“": '"', "”": '"', "„": '"', "‘": "'", "’": "'", "–": "-", "—": "-", "\u00a0": " ", "\u202f": " ", "\u2009": " ", "｜": "|" };
const plain = (abc: string) => abc.replace(/[“”„‘’–—\u00a0\u202f\u2009｜]/g, (c) => TYPESET[c]!);

export function applyEdits(author: string, edits: readonly Edit[]): Source {
  const abc = plain(author);
  const sorted = edits.toSorted((a, b) => a.at - b.at);
  /** From `start` in the new text on, the author's offset is `offset - shift`. */
  const steps: { start: number; at: number; shift: number }[] = [];
  let text = "";
  let from = 0;
  for (const { at, remove, insert } of sorted) {
    text += abc.slice(from, at);
    steps.push({ start: text.length, at, shift: NaN }); // inside the insertion: the place it was made
    text += insert;
    from = at + remove;
    steps.push({ start: text.length, at: from, shift: text.length - from });
  }
  text += abc.slice(from);
  return {
    text,
    origin(offset) {
      const step = steps[countWhile(steps, (s) => s.start <= offset) - 1];
      return !step ? offset : Number.isNaN(step.shift) ? step.at : offset - step.shift;
    },
  };
}

/**
 * Put ahead of every key change. The engine remembers a note's accidental to the end
 * of the bar, even one that came from the key, and would play the old key's C sharp
 * under a new key printed without one. On this word engine.ts makes it forget those.
 */
export const KEY_ENDS = "key-ends";

/**
 * Spellings people use and the parser refuses. Quoted text and decorations are
 * matched first, so nothing inside them is touched.
 */
const LOOSE = new RegExp([
  /(?<said>"[^"]*")|![^!\n]*!/, // left alone
  /(?<chord>\[(?=[^[\]]* )\s*[-=_^A-Ga-g][-=_^A-Ga-gxz,'\d/ ]*\])/, // [D3 A3]
  /(?<! ) +(?=-)(?<=(?:[A-Ga-g][,'\d/]*|\]\d*) +)/, // A2 -|
  /(?<!\))(?<slur>\)+)-/, // (cB)-B
  /(?<key>\[K:)/,
  /\[Q:(?<pace>[^\]]*)\]/,
].map((r) => r.source).join("|"), "g");

const FIELD = /^\s*(?:%|[A-Za-z]:)/;

const NOTE_SIGNS: Record<string, string> = { "\u{1D15D}": "1/1", "\u{1D15E}": "1/2", "♩": "1/4", "\u{1D15F}": "1/4", "♪": "1/8", "\u{1D160}": "1/8" };

/**
 * A tempo as people put it, as the engine wants it: `120`, `120bpm`, `ca. 120`, `♩.=60`,
 * `1/4=120-132`, `C=100` (quarter notes) and `C3=40` (three of the tune's own unit).
 * Null when it is fine as it is, or says no number.
 */
function mendedTempo(said: string, [n, d]: [number, number]): string | null {
  const text = said.replace(/%.*/, "");
  if (/^\s*("[^"]*"\s*)?((\d+\/\d+\s+)*\d+\/\d+\s*=\s*\d+(\.\d+)?\s*)?("[^"]*"\s*)?$/.test(text)) return null;
  const words = text.match(/"[^"]*"/g) ?? [];
  const bare = text.replace(/"[^"]*"/g, " ");
  const pace = (/=[^\d=]*(\d+(?:\.\d+)?)/.exec(bare) ?? /(?<![\d/])(\d{2,3}(?:\.\d+)?)(?![\d/])/.exec(bare))?.[1];
  if (!pace) return null;
  const [, sign, dot] = new RegExp(`(${Object.keys(NOTE_SIGNS).join("|")})\\s*(\\.?)`, "u").exec(bare) ?? [];
  const [top, bottom] = (sign ? NOTE_SIGNS[sign]! : /\d+\/\d+/.exec(bare)?.[0] ?? "1/4").split("/").map(Number) as [number, number];
  const units = Number(/C(\d+)\s*=/i.exec(bare)?.[1]);
  const beat = units ? `${units * n}/${d}` : dot ? `${top * 3}/${bottom * 2}` : `${top}/${bottom}`;
  return `${words.join(" ")}${beat}=${pace}`;
}

/** `X:` starts a tune and `K:` ends its header. Without them nothing is read, so they are put where they belong. */
function frame(abc: string): Edit[] {
  const edits: Edit[] = [];
  const first = abc.search(/\S/);
  if (first < 0) return edits;
  if (!/^[ \t]*X:/m.test(abc)) edits.push({ at: abc.lastIndexOf("\n", first) + 1, remove: 0, insert: "X:1\n" });
  if (!/^[ \t]*K:/m.test(abc)) {
    let at = 0;
    for (const line of abc.split("\n")) {
      if (line.trim() && !FIELD.test(line)) return [...edits, { at, remove: 0, insert: "K:C\n" }];
      at += line.length + 1;
    }
  }
  return edits;
}

/**
 * Directives that pick tunes or voices by a pattern. One with repeats in it can be made to run for hours, and
 * finds nothing here (scripts/build-engine.mjs), so it is left out; one that merely names something is left alone.
 */
const PICKS_BY_PATTERN = /^\s*(?:%%|I:)\s*(?:select|tune|voice)\b.*[(*+?{\\[]/;
/** A macro, or a letter with a meaning of its own, that stands for a page of music each time it is there. */
const HEAPED = /^\s*(?:%%\s*abc )?(?:[mU+]:|%%\s*user\b).{300}/;

export function tidy(author: string): Edit[] {
  const abc = plain(author);
  const edits = frame(abc);
  const starts = abc.search(/\S/), ends = endOfTune(abc, Math.max(0, starts));
  let keyed = 0;
  let unit: [number, number] = [1, 8];
  let at = 0;
  for (const line of abc.split("\n")) {
    // A blank line would end the tune: as a remark it does not.
    if (!line.trim() && at > starts && at < ends) edits.push({ at, remove: 0, insert: "%" });
    const indent = /^\s+(?=%%|[A-Za-z]:)/.exec(line);
    if (/^\s*K:/.test(line) && keyed++) edits.push({ at, remove: 0, insert: `I:${KEY_ENDS}\n` });
    if (PICKS_BY_PATTERN.test(line) || HEAPED.test(line)) edits.push({ at, remove: 0, insert: "% " });
    else if (indent) edits.push({ at, remove: indent[0].length, insert: "" });
    const [tempo, lead, said] = /^(\s*Q:)(.*)$/.exec(line) ?? [];
    const pace = tempo && mendedTempo(said!, unit);
    if (pace) edits.push({ at: at + lead!.length, remove: said!.length, insert: pace });
    const length = /^\s*L:\s*(\d+)(?:\s*\/\s*(\d+))?/.exec(line);
    if (length) unit = [Number(length[1]), Number(length[2] ?? 1)];
    if (length && !length[2]) edits.push({ at: at + length[0].length, remove: 0, insert: "/1" });
    // `K:perc` and an empty `K:` name no key. The engine cannot transpose from nowhere.
    const nowhere = keyed === 1 ? /^\s*K:\s*(?![A-G]|H[Pp]|none)/.exec(line) : null;
    if (nowhere) edits.push({ at: at + nowhere[0].length, remove: 0, insert: "C " });
    if (!FIELD.test(line))
      for (const { 0: found, index, groups } of line.matchAll(LOOSE)) {
        const start = at + index;
        if (groups?.chord) for (const space of found.matchAll(/ +/g)) edits.push({ at: start + space.index, remove: space[0].length, insert: "" });
        // "Fine" and "D.C. al Fine" are directions, not chords in F and in D.
        else if (groups?.said) { if (signIn(groups.said)) edits.push({ at: start + 1, remove: 0, insert: "^" }); }
        else if (groups?.pace) {
          const pace = mendedTempo(groups.pace, unit);
          if (pace) edits.push({ at: start + 3, remove: groups.pace.length, insert: pace });
        }
        else if (groups?.key) edits.push({ at: start, remove: 0, insert: `[I:${KEY_ENDS}]` });
        else if (groups?.slur) edits.push({ at: start, remove: found.length, insert: `-${groups.slur}` });
        else if (/^ +$/.test(found)) edits.push({ at: start, remove: found.length, insert: "" });
      }
    at += line.length + 1;
  }
  return edits;
}

/** The same music without its slurs, for a page the engine cannot finish with them. */
export function withoutSlurs(abc: string): Edit[] {
  const edits: Edit[] = [];
  let at = 0;
  for (const line of plain(abc).split("\n")) {
    if (!FIELD.test(line))
      for (const { 0: found, index } of line.matchAll(/"[^"]*"|![^!\n]*!|\[[A-Za-z]:[^\]]*\]|\((?!\d)|\)/g))
        if (found === "(" || found === ")") edits.push({ at: at + index, remove: 1, insert: "" });
    at += line.length + 1;
  }
  return edits;
}

interface Part {
  voice: string;
  /** Where its label ends, and where the next label begins. */
  from: number;
  to: number;
}

/** What goes on with a tune: a field that may stand between bars, a directive, or bars. Words may have a bar line between them too, and letters that are no notes. */
const goesOn = (line: string) =>
  /^\s*(?:\[?[IKLMPQRTUVWrw]:|%%)/.test(line) || (line.includes("|") && !/[h-tw]/.test(line.replace(/"[^"]*"|![^!]*!|\+[^+]*\+|\[[A-Za-z]:[^\]]*\]|%.*$/g, "")));

/**
 * Where the tune ends: at a blank line. But whoever leaves a line free between two voices has ended nothing, so
 * it has to be followed by something else than music.
 */
function endOfTune(abc: string, from: number): number {
  /** The first of the free lines since the last that says something. */
  let free: number | null = null, at = from;
  for (const line of abc.slice(from).split("\n")) {
    if (at > from) {
      if (/^[ \t]*$/.test(line)) free ??= at - 1;
      else if (free !== null && line.trim() && !/^\s*%(?!%)/.test(line)) {
        if (!goesOn(line)) return free;
        free = null;
      }
    }
    at += line.length + 1;
  }
  return free ?? abc.length;
}

/** The tune body: after the first `K:` line, to the end of the tune. */
function body(abc: string): { from: number; to: number } {
  const key = /^K:.*$/m.exec(abc);
  if (!key) return { from: 0, to: 0 };
  const from = key.index + key[0].length;
  return { from, to: endOfTune(abc, from) };
}

/** The stretches of the tune body that each `V:` label opens. */
function parts(abc: string): Part[] {
  const { from, to } = body(abc);
  const labels = [...abc.matchAll(/^V:[ \t]*([^\s%]+).*$|\[V:[ \t]*([^\s\]]+)[^[\]\n]*\]/gm)].filter((m) => m.index >= from && m.index < to);
  return labels.map((m, i) => ({ voice: m[1] ?? m[2]!, from: m.index + m[0].length, to: labels[i + 1]?.index ?? to }));
}

/** The systems of the page: a voice that comes round again starts a new one, and so does one that belongs above the last, where they have an order. */
function systems(all: readonly Part[], order: readonly string[]): Map<string, Part>[] {
  const out: Map<string, Part>[] = [];
  let last = "";
  for (const part of all) {
    if (!out.length || out.at(-1)!.has(part.voice) || order.indexOf(part.voice) < order.indexOf(last)) out.push(new Map());
    out.at(-1)!.set(part.voice, part);
    last = part.voice;
  }
  return out;
}

/** The voices in the order in which the text first names them, above the music or in it. */
export const voicesNamed = (abc: string): string[] => [...new Set([...abc.matchAll(/^V:[ \t]*([^\s%]+)|\[V:[ \t]*([^\s\]]+)/gm)].map((m) => m[1] ?? m[2]!))];

/**
 * A voice left out of a system is silent there, as on any printed page. The parser
 * would instead play what the voice has next, one system early. `barsIn` counts the
 * bars a voice has between two offsets, and `order` is that of the voices on the page,
 * if it is kept. Null when no voice is left out.
 */
export function restWhereLeftOut(abc: string, barsIn: (voice: string, from: number, to: number) => number, order: readonly string[]): { edits: Edit[]; rests: { voice: string; bars: number }[] } | null {
  const page = systems(parts(abc), order);
  const longest = page.map((system) => Math.max(...[...system.values()].map((p) => barsIn(p.voice, p.from, p.to))));
  const voices = new Set(page.flatMap((s) => [...s.keys()]));
  const edits: Edit[] = [];
  const rests: { voice: string; bars: number }[] = [];
  for (const voice of voices) {
    let missing = 0;
    let total = 0;
    for (const [i, system] of page.entries()) {
      const part = system.get(voice);
      if (!part) {
        missing += longest[i]!;
        continue;
      }
      if (missing) edits.push({ at: firstMusic(abc, part), remove: 0, insert: `Z${missing}|` });
      total += missing;
      missing = 0;
    }
    if (missing) edits.push({ at: body(abc).to, remove: 0, insert: `\n[V:${voice}]Z${missing}|` });
    if (total + missing) rests.push({ voice, bars: total + missing });
  }
  return edits.length ? { edits, rests } : null;
}

/** Past any directive or field lines, to where the notes begin. */
function firstMusic(abc: string, part: Part): number {
  let at = part.from;
  for (const line of abc.slice(part.from, part.to).split("\n")) {
    if (/\S/.test(line) && !/^\s*(?:%|[A-Za-z]:)/.test(line)) return at + line.search(/\S/);
    at += line.length + 1;
  }
  return part.to;
}

/**
 * The tune moved by some semitones, as a line of its own in the header, where whoever
 * edits it can see it, change it or take it out.
 */
export function transposed(abc: string, by: number): string {
  if (!by) return abc;
  const body = abc.search(/^K:/m);
  const written = /^%%transpose[ \t]+([-+]?\d+)[ \t]*(\n|$)/m.exec(body < 0 ? abc : abc.slice(0, body));
  const total = by + Number(written?.[1] ?? 0);
  const line = total ? `%%transpose ${total}\n` : "";
  // Without one, it goes under the tune's number.
  const number = /^X:.*\n/m.exec(abc);
  const at = written?.index ?? (number ? number.index + number[0].length : 0);
  return abc.slice(0, at) + line + abc.slice(at + (written?.[0].length ?? 0));
}
