/**
 * @file The ABC as the engine should see it, and the way back to the ABC as written.
 *
 * Some things people write need a small change before parsing. Each change is an
 * edit with a place in the author's text, so every position the engine reports can
 * be turned back into a position the author would recognise.
 */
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

export function applyEdits(abc: string, edits: readonly Edit[]): Source {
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
      const step = steps.findLast((s) => s.start <= offset);
      return !step ? offset : Number.isNaN(step.shift) ? step.at : offset - step.shift;
    },
  };
}

/**
 * Spellings people use and the parser refuses. Quoted text and decorations are
 * matched first, so nothing inside them is touched.
 */
const LOOSE = new RegExp([
  /"[^"]*"|![^!\n]*!/, // left alone
  /(?<chord>\[(?=[^\]]* )\s*[-=_^A-Ga-g][-=_^A-Ga-gxz,'\d/ ]*\])/, // [D3 A3]
  /(?<=[A-Ga-g][,'\d/]*|\]\d*) +(?=-)/, // A2 -|
  /(?<slur>\)+)-/, // (cB)-B
].map((r) => r.source).join("|"), "g");

export function tidy(abc: string): Edit[] {
  const edits: Edit[] = [];
  let at = 0;
  for (const line of abc.split("\n")) {
    if (!/^\s*(?:%|[A-Za-z]:)/.test(line))
      for (const { 0: found, index, groups } of line.matchAll(LOOSE)) {
        const start = at + index;
        if (groups?.chord) for (const space of found.matchAll(/ +/g)) edits.push({ at: start + space.index, remove: space[0].length, insert: "" });
        else if (groups?.slur) edits.push({ at: start, remove: found.length, insert: `-${groups.slur}` });
        else if (/^ +$/.test(found)) edits.push({ at: start, remove: found.length, insert: "" });
      }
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

/** The tune body: after the first `K:` line, up to the blank line that ends the tune. */
function body(abc: string): { from: number; to: number } {
  const key = /^K:.*$/m.exec(abc);
  if (!key) return { from: 0, to: 0 };
  const from = key.index + key[0].length;
  const blank = abc.slice(from).search(/\n[ \t]*(?:\n|$)/);
  return { from, to: blank < 0 ? abc.length : from + blank };
}

/** The stretches of the tune body that each `V:` label opens. */
function parts(abc: string): Part[] {
  const { from, to } = body(abc);
  const labels = [...abc.matchAll(/^V:[ \t]*([^\s%]+).*$|\[V:[ \t]*([^\s\]]+)[^\]\n]*\]/gm)].filter((m) => m.index >= from && m.index < to);
  return labels.map((m, i) => ({ voice: m[1] ?? m[2]!, from: m.index + m[0].length, to: labels[i + 1]?.index ?? to }));
}

/** The systems of the page: a voice that comes round again starts a new one. */
function systems(all: readonly Part[]): Map<string, Part>[] {
  const out: Map<string, Part>[] = [];
  for (const part of all) {
    if (!out.length || out.at(-1)!.has(part.voice)) out.push(new Map());
    out.at(-1)!.set(part.voice, part);
  }
  return out;
}

/**
 * A voice left out of a system is silent there, as on any printed page. The parser
 * would instead play what the voice has next, one system early. `barsIn` counts the
 * bars a voice has between two offsets. Null when no voice is left out.
 */
export function restWhereLeftOut(abc: string, barsIn: (voice: string, from: number, to: number) => number): { edits: Edit[]; rests: { voice: string; bars: number }[] } | null {
  const page = systems(parts(abc));
  const voices = new Set(page.flatMap((s) => [...s.keys()]));
  const edits: Edit[] = [];
  const rests: { voice: string; bars: number }[] = [];
  for (const voice of voices) {
    let missing = 0;
    let total = 0;
    for (const system of page) {
      const part = system.get(voice);
      if (!part) {
        missing += Math.max(...[...system.values()].map((p) => barsIn(p.voice, p.from, p.to)));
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
