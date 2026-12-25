/**
 * @file What a composer who cannot hear needs to be told before anyone plays it:
 *       bars that do not add up, voices that drift apart, marks left open.
 *
 * Every finding names the voice and bar, quotes the ABC, and says how far off
 * it is. Conventions of real tunes are not findings: a pickup, a bar split by a
 * repeat or double bar, a last bar that gives the pickup its beats back.
 */
import { quoted, theirs } from "../shared/theirs.js";
import { ZERO, add, compare, equal, format, sub, type Ratio } from "./ratio.js";
import type { Score, ScoreBar, ScoreVoice } from "./read.js";
import { DRUMS, KIT } from "../sound/gm.js";

export interface Finding {
  kind: "drift" | "bar" | "ending" | "mark" | "drum" | "lyric";
  voice: number;
  bar?: number;
  message: string;
}

const STRUCTURAL = /:|\|\||\|\]|\[\||\]/;

/** May this bar be short? It opens or closes a section, or is half of a split bar. */
function mayBeShort(bars: ScoreBar[], i: number): boolean {
  const bar = bars[i]!;
  return (
    i === 0 || i === bars.length - 1 || Boolean(bar.ending) ||
    STRUCTURAL.test(bar.open) || STRUCTURAL.test(bar.close)
  );
}

function name(score: Score, v: number): string {
  if (score.voices.length === 1) return "";
  const voice = score.voices[v]!;
  return `voice ${theirs(voice.id, 24)}${voice.name && voice.name !== voice.id ? ` (${theirs(voice.name, 32)})` : ""}, `;
}

const quote = (score: Score, bar: ScoreBar): string => {
  return quoted(score.abc.slice(bar.span.start, bar.span.end), 60);
};

/** "1/4" as a musician says it. */
function size(x: Ratio): string {
  const names: Record<string, string> = { "1": "a whole note", "1/2": "a half note", "1/4": "a quarter note", "1/8": "an eighth note", "1/16": "a sixteenth note" };
  const text = format(x);
  return names[text] ?? `${text} of a whole note`;
}

function checkBars(score: Score, voice: ScoreVoice, v: number, out: Finding[]): void {
  voice.bars.forEach((bar, i) => {
    if (!bar.meter || equal(bar.length, bar.meter)) return;
    const over = compare(bar.length, bar.meter) > 0;
    if (!over && mayBeShort(voice.bars, i)) return;
    const by = over ? sub(bar.length, bar.meter) : sub(bar.meter, bar.length);
    out.push({
      kind: "bar", voice: v, bar: i,
      message: `${name(score, v)}bar ${i + 1} is ${size(by)} too ${over ? "long" : "short"} for its metre: ${quote(score, bar)}`,
    });
  });
}

/** Bars of the same number must take the same time in every voice, or everything after them slides. */
function checkDrift(score: Score, out: Finding[]): void {
  const lead = score.voices[0]!;
  score.voices.slice(1).forEach((voice, k) => {
    const v = k + 1;
    if (!voice.bars.length || !lead.bars.length || voice.over !== null) return;
    // A voice brought in by a later %%score begins part-way through.
    const skip = Math.max(0, lead.bars.findIndex((bar) => equal(bar.at, voice.bars[0]!.at)));
    const shared = Math.min(lead.bars.length - skip, voice.bars.length);
    for (let i = 0; i < shared; i++) {
      const [a, b] = [lead.bars[i + skip]!, voice.bars[i]!];
      if (equal(a.length, b.length)) continue;
      const late = sub(b.length, a.length);
      const by = late.n < 0n ? sub(ZERO, late) : late;
      out.push({
        kind: "drift", voice: v, bar: i,
        message:
          `${name(score, v)}bar ${i + 1} is ${size(by)} ${late.n > 0n ? "longer" : "shorter"} than the same bar in ` +
          `${name(score, 0).replace(/, $/, "")}, so the voices are apart from there on: ${quote(score, b)}`,
      });
      return; // the first one explains the rest
    }
    const end = (x: ScoreVoice) => add(x.bars.at(-1)!.at, x.bars.at(-1)!.length);
    if (lead.bars.length - skip !== voice.bars.length && !equal(end(lead), end(voice)))
      out.push({
        kind: "ending", voice: v,
        message: `${name(score, v).replace(/, $/, "")} has ${voice.bars.length} bars and ${name(score, 0).replace(/, $/, "")} has ${lead.bars.length}, so they do not end together.`,
      });
  });
}

function checkDrums(score: Score, voice: ScoreVoice, v: number, out: Finding[]): void {
  const absent = (p: number) => p < KIT[0] || p > KIT[1];
  const note = voice.notes.find((n) => n.program === DRUMS && n.pitches.some(absent));
  if (note) out.push({
    kind: "drum", voice: v, bar: note.bar,
    message: `${name(score, v)}bar ${note.bar + 1} has a drum that is not in the kit (key ${note.pitches.find(absent)}; it goes from ${KIT[0]} to ${KIT[1]}), so it is silent.`,
  });
}

function checkMarks(score: Score, voice: ScoreVoice, v: number, out: Finding[]): void {
  const open = new Map<string, number>();
  const pairs: Record<string, string> = { "crescendo": "hairpin", "diminuendo": "hairpin", "<": "hairpin", ">": "hairpin", "~": "slide", "-": "slide" };
  // What is still open ends first, and then another may begin, and end as well: on a long note that swells.
  for (const note of voice.notes)
    for (const kind of new Set(note.marks.flatMap((mark) => pairs[mark.slice(0, -1)] ?? []))) {
      const of = (side: string) => note.marks.filter((mark) => mark.endsWith(side) && pairs[mark.slice(0, -1)] === kind).length;
      let ends = of(")");
      if (ends && open.delete(kind)) ends--;
      if (of("(")) {
        if (ends) ends--;
        else open.set(kind, note.bar);
      }
      if (ends) out.push({ kind: "mark", voice: v, bar: note.bar, message: `${name(score, v)}bar ${note.bar + 1} ends a ${kind} that never began.` });
    }
  for (const [kind, bar] of open)
    out.push({ kind: "mark", voice: v, bar, message: `${name(score, v)}the ${kind} begun in bar ${bar + 1} never ends.` });
}

/** Written without spaces between the syllables, as nobody would think to, a whole song in these scripts is one word under one note. */
const SYLLABLES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/gu;
function checkLyrics(score: Score, voice: ScoreVoice, v: number, out: Finding[]): void {
  const heaped = voice.notes.find((note) => note.lyrics.some((word) => (word.match(SYLLABLES)?.length ?? 0) >= 5)), word = heaped?.lyrics.find((w) => (w.match(SYLLABLES)?.length ?? 0) >= 5);
  if (heaped) out.push({ kind: "lyric", voice: v, bar: heaped.bar, message: `${name(score, v)}bar ${heaped.bar + 1} has ${quoted(word, 24)} under one note. In w: a space goes between syllables: each then stands under its own note.` });
}

/** Words that somebody sent instead of a tune, and what gives them away: no line of a header, and more signs that mean nothing than notes. */
export function notATune(score: Score): string | null {
  if (/^[ \t]*(?:[A-Z]:|%%)/m.test(score.abc)) return null;
  const strange = score.problems.filter((p) => p.offset !== undefined), notes = score.voices.reduce((sum, voice) => sum + voice.notes.length, 0);
  if (!strange.length || strange.length < notes) return null;
  const signs = [...new Set(strange.map((p) => score.abc.charAt(p.offset!)))].slice(0, 4).map((sign) => quoted(sign, 4));
  return `That is not ABC notation: line ${strange[0]!.line ?? 1} has characters that are no notes (${signs.join(", ")}). A tune has a header, such as X:1, M:4/4, L:1/8 and K:C on lines of their own, and its notes after it: get-music-guide, topic 'abc-syntax'.`;
}

export function checkScore(score: Score): Finding[] {
  if (!score.voices.length) return [];
  const out: Finding[] = [];
  checkDrift(score, out);
  const drifting = new Set(out.map((f) => `${f.voice}:${f.bar}`));
  score.voices.forEach((voice, v) => {
    const bars: Finding[] = [];
    if (voice.over === null) checkBars(score, voice, v, bars);
    out.push(...bars.filter((f) => !drifting.has(`${v}:${f.bar}`)));
    checkMarks(score, voice, v, out);
    checkDrums(score, voice, v, out);
    checkLyrics(score, voice, v, out);
  });
  return out.sort((a, b) => (a.bar ?? 1e9) - (b.bar ?? 1e9) || a.voice - b.voice);
}
