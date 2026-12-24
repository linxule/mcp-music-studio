/** @file A part that was played, as a line of its own at the end of the code, sounding as it did under the hand. */
import type { Code, Edit } from "../lanes";
import { readJs } from "../shared/js";
import type { Note as Heard } from "../strudel/engine";
import type { Beat } from "./beat";
import { inTime, written, type Struck } from "./played";

/** One press on an instrument: the note of the piece it was made to sound like, and at which pitch. */
export interface Press extends Omit<Struck, "word"> {
  like: Heard;
  /** Null for a drum. */
  pitch: number | null;
  /** As hard as the piece plays it: 1. */
  velocity: number;
  /** Which time the piece was started. */
  run?: number;
}

/** What belongs to the one note and not to its sound, or to the parts around it. The orbit is the sound's: on another it would have another part's room. */
const NOT_SOUND = /^(?:note|freq|s|n|bank|velocity|duration|clip|cps|cycle|id|label|color|cut|analyze|fft|ftype|duck\w*|_.*)$/;
/** As people write them. */
const SHORT: Record<string, string> = { cutoff: "lpf", resonance: "lpq", hcutoff: "hpf", hresonance: "hpq", bandf: "bpf", bandq: "bpq" };
const number = (value: number) => String(Number(value.toPrecision(3)));
const quoted = (text: string) => (/["\\\n]/.test(text) ? JSON.stringify(text) : `"${text}"`);

/** `.gain(0.5).lpf(800)`: what stays the same from note to note. */
function chain(controls: Heard["controls"]): string {
  return Object.entries(controls).flatMap(([name, value]) => {
    if (NOT_SOUND.test(name) || !/^[a-z]\w*$/i.test(name)) return [];
    if (typeof value === "number" && Number.isFinite(value)) return [`.${SHORT[name] ?? name}(${number(value)})`];
    return typeof value === "string" && /^[\w.:-]+$/.test(value) ? [`.${SHORT[name] ?? name}(${quoted(value)})`] : [];
  }).join("");
}

const NAMES = { sharp: ["c", "c#", "d", "d#", "e", "f", "f#", "g", "g#", "a", "a#", "b"], flat: ["c", "db", "d", "eb", "e", "f", "gb", "g", "ab", "a", "bb", "b"] };
/** As the rest of the code spells them; flats, if it does not say. */
export function noteWord(pitch: number, code = ""): string {
  const count = (sign: RegExp) => code.match(sign)?.length ?? 0;
  const names = count(/\b[a-g]#-?\d?/gi) > count(/\b[a-g]b-?\d/gi) ? NAMES.sharp : NAMES.flat, midi = Math.round(pitch);
  return `${names[((midi % 12) + 12) % 12]!}${Math.floor(midi / 12) - 1}`;
}

const nameOf = ({ controls, sound }: Heard) => (typeof controls.s === "string" ? controls.s : sound);
const drumWord = (like: Heard) => `${nameOf(like)}${like.variant ? `:${like.variant}` : ""}`;

/** What stands behind the notes: all of the sound but its name. */
function soundOf({ controls, variant }: Heard, held: boolean): string {
  const bank = typeof controls.bank === "string" && controls.bank ? `.bank(${quoted(controls.bank)})` : "";
  // A piece that cuts its notes cuts these too: where the hand let go, or a drum as it does there.
  const cut = typeof controls.clip === "number" ? `.clip(${held ? 1 : number(controls.clip)})` : "";
  return `${held && variant ? `.n(${variant})` : ""}${bank}${chain(controls)}${cut}`;
}

/** The line for what one player played. The drums of a kit share one, if they sound alike; the beat they were played in, they share always. */
export function linesOf(presses: readonly Press[], cps: number, code = "", { beats = 4, cpm = null }: Partial<Beat> = {}): string[] {
  const [first] = presses;
  if (!first) return [];
  const held = first.pitch !== null, speed = cpm === null ? 1 : cpm / 60 / cps;
  const sounds = new Map<string, Press[]>();
  if (held) sounds.set(soundOf(first.like, held), [...presses]);
  else for (const p of presses) { const sound = soundOf(p.like, held); sounds.set(sound, [...(sounds.get(sound) ?? []), p]); }
  const all = [...sounds.values()], word = (p: Press) => (held ? noteWord(p.pitch!, code) : drumWord(p.like));
  // Two kits may both have a "bd": which of them goes before the word while the time is found.
  const struck = all.flatMap((some, i) => some.map((p) => ({ from: p.from * speed, to: p.to * speed, word: `${i} ${word(p)}` }))).sort((a, b) => a.from - b.from);
  const t = inTime(struck, cps * speed, beats)!, swing = t.swing ? `.swingBy(${Math.abs(t.swing - 1 / 3) < 0.01 ? "1/3" : t.swing}, ${t.steps / 2})` : "";
  return [...sounds].flatMap(([sound, some], i) => {
    const mine = t.notes.filter((n) => n.word.startsWith(`${i} `)).map((n) => ({ ...n, word: n.word.slice(`${i} `.length) }));
    if (!mine.length) return [];
    const softly = Math.round((some.reduce((sum, p) => sum + p.velocity, 0) / some.length) * 20) / 20, notes = quoted(written({ ...t, notes: mine }, held));
    return `${held ? `note(${notes}).s(${quoted(nameOf(first.like))})` : `s(${notes})`}${sound}${swing}${softly < 1 ? `.velocity(${softly})` : ""}${t.shift ? `.late(${t.shift})` : ""}${cpm === null ? "" : `.cpm(${number(cpm)})`}`;
  });
}

/** `.p('drums')`, `.d1`: it has said by itself that it plays. */
const NAMES_ITSELF = /\.(?:p\s*\(|[dp][1-9]\b)/;

/** What a line is called, so that one can talk about it: "hand", "hand2", whichever the code does not have yet. */
function* handsIn(text: string): Generator<string, never> {
  for (let n = 1; ; n++) {
    const name = n > 1 ? `hand${n}` : "hand";
    if (!new RegExp(`(?:\\b|_)${name}\\b`).test(text)) yield name;
  }
}

/**
 * What to change in the code so that these lines play as well. Parts with labels play together, and as soon as there
 * is one, a last line without a label is silent: so that gets one. Null where there is nothing to put a label on.
 */
export function addLines({ text, bare, statements }: Code, lines: readonly string[]): Edit[] | null {
  const last = statements.at(-1), end = bare.trimEnd().length, edits: Edit[] = [];
  if (last && !statements.some((s) => s.kind === "label") && !NAMES_ITSELF.test(bare)) {
    if (last.kind !== "expression") return null;
    edits.push({ from: last.from, to: last.from, insert: "$: " });
  }
  // Behind a remark at the end of the last line, not in it, however many lines it goes on for.
  const { notCode } = readJs(text), endOfLine = (from: number) => { const to = text.indexOf("\n", from); return to < 0 ? text.length : to; };
  let at = endOfLine(end);
  for (let inside = true; inside;) {
    const remark = notCode.find((r) => r.from < at && at < r.to);
    inside = remark !== undefined;
    if (remark) at = endOfLine(remark.to);
  }
  const names = handsIn(bare);
  return [...edits, { from: at, to: at, insert: `${text.trim() ? "\n" : ""}${lines.map((line) => `${names.next().value}: ${line}`).join("\n")}` }];
}
