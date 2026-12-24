/**
 * @file What the AI is told once the player has played a piece and measured its sound (src/hearing):
 * what src/ears cannot know from the notes. Bars, parts and decibels, no opinion: a part that nobody
 * hears may be meant, but whoever wrote it should know. The gravest first, a few lines at most.
 *
 * It claims only what it looked at, and whatever fault was found is said: every part that has one is named,
 * and nothing is praised beside it. Left out, because it is no news: a part that sounds whole octaves away
 * (the reading of the notes says that), and the shares of the regions. Parts are known by name, so each
 * needs a name of its own.
 */
import type { Covered, FaultKind, Heard, NoteFault, NotesHeard, PartHeard } from "../hearing/heard.js";
import { held, quoted, several } from "../shared/theirs.js";

/** A part goes under when it does so for this many of the bars it sounds in and this much of them; one with few bars, when nearly all of them do. */
const LONG = 8, MUCH = 1 / 3, NEARLY_ALL = 0.8, FEW = 2;
/** Loudness in LUFS: louder than this is louder than nearly all recorded music, softer needs the volume turned up. Under `NOTHING` a bar is as good as silent. */
const HOT = -8, FAINT = -28, NOTHING = -45;
const QUIET_BARS = 4, FLAT_LU = 1.5, FLAT_BARS = 24, MOST_LINES = 7, MOST_CHARACTERS = 1200;
/** Faults are not cut off there: a player measures fourteen parts, and has only so many words for what can be wrong. This is for whoever hands over more. */
const MOST_OF_ALL = 4000;

/** `bars 1-4, 9 and 2 more places`. */
function barsOf(bars: readonly number[], most = 3): string {
  const runs: [number, number][] = [];
  for (const bar of [...new Set(bars)].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && bar === last[1] + 1) last[1] = bar;
    else runs.push([bar, bar]);
  }
  const more = runs.length - most, one = runs.length === 1 && runs[0]![0] === runs[0]![1];
  return `${one ? "bar" : "bars"} ${runs.slice(0, most).map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(", ")}${more > 0 ? ` and ${more} more place${more > 1 ? "s" : ""}` : ""}`;
}
const name = (part: string) => quoted(part, 40);
const names = (parts: readonly string[]) => (parts.length === 2 ? parts.map(name).join(" and ") : several(parts.map(name), 4));
const loudnessOf = (value: number) => `${value.toFixed(0)} LUFS`;

/** `3 %` of what is heard. A number, and no word for it: whether that is too little, whoever wrote it knows. */
const percent = (share: number) => (share < 0.01 ? "less than 1 %" : `${Math.round(share * 100)} %`);
/** How much of what is heard there a part is, over all the places where it goes under. */
const shareOf = (places: readonly Covered[]) => places.reduce((sum, p) => sum + p.share * Math.max(1, p.bars.length), 0) / places.reduce((sum, p) => sum + Math.max(1, p.bars.length), 0);

/** Who lies over a part, from all the places where it goes under, and by how much. */
function over(places: readonly Covered[]): string {
  const by = new Map<string, number>();
  for (const place of places) for (const who of place.by) by.set(who, (by.get(who) ?? 0) + Math.max(1, place.bars.length));
  const most = [...by].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([who]) => who), under = Math.max(0, ...places.map((place) => place.under));
  if (!most.length) return ", too soft by itself";
  return `, under ${names(most)}${under >= 3 ? `, by up to ${under.toFixed(0)} dB` : ""}`;
}

/** Of the whole, but for silence and clipping, which come first. A new kind of fault does not compile without words. */
const FAULTS: Record<Exclude<FaultKind, "silence" | "clipping">, string> = {
  squeezed: "The limiter holds it down, so what is written louder comes out no louder", hole: "The sound breaks off and comes back",
  broken: "The sound breaks down: a filter or a feedback has run away", "cut off": "It ends while something still sounds", click: "It clicks where no note begins",
  offset: "Its wave stands off its middle, which costs loudness",
};
/** Of one part, after "The sound of …". The gravest first, and that one is said. */
const PART_FAULTS: Record<Exclude<FaultKind, "silence">, string> = {
  broken: "breaks down", clipping: "is cut off at full scale and crackles", hole: "breaks off and comes back", "cut off": "ends while it still sounds", click: "clicks where no note begins",
  squeezed: "is held down by the limiter", offset: "stands off its middle, which costs loudness",
};
const NOTE_FAULTS: Record<NoteFault, string> = { missing: "missing", "wrong pitch": "at another pitch", late: "late", early: "early", doubled: "struck twice", hangs: "still sounding after their end" };

/** Something to say. What `must` be said is a fault; the rest gives way to it when there is much. */
interface Line { says: string; must?: boolean }
function fitting(lines: readonly Line[], room: number): string[] {
  const kept = [...new Map(lines.map((line) => [line.says, line])).values()];
  let left = 0;
  while (kept.length > MOST_LINES || kept.reduce((sum, { says }) => sum + says.length + 3, 0) > room) {
    const last = kept.findLastIndex(({ must }) => !must);
    if (last < 0) break;
    kept.splice(last, 1);
    left++;
  }
  return [...kept.map(({ says }) => says), ...(left ? [`And ${left} more of less weight.`] : [])];
}

/** Null when nothing was heard long enough to say anything. */
export function describeHeard(heard: Heard | null): string | null {
  if (!heard || heard.seconds < 1) return null;
  const { loudness, course, covered, faults } = heard, lines: Line[] = [];
  /** All of them by name, however many. */
  const called = (part: PartHeard) => name(part.name), all = (names: readonly string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]!);
  /** Of a long piece only the beginning, on a phone: silence about the end is no praise. */
  const only = heard.of && heard.of > heard.seconds + 1 ? `the first ${Math.round(heard.seconds)} s of ${Math.round(heard.of)}` : null, span = `${only ?? `${Math.round(heard.seconds)} s`}${course.length ? `, ${barsOf(course.map((bar) => bar.bar))}` : ""}`;
  if (loudness.integrated === null || faults.some((fault) => fault.kind === "silence")) return `Measured in the player (${span}): no sound came out at all.`;
  /** Where a fault of the whole is. */
  const tell = (kind: FaultKind, says: string) => {
    const places = faults.filter((fault) => fault.kind === kind), where = places.flatMap((fault) => fault.bars);
    if (places.length) lines.push({ says: `${says}${where.length ? ` (${barsOf(where)})` : ""}.`, must: true });
  };

  // A voice of rests is nobody, and one that comes in later was not heard yet: only of who had something to play is silence a fault.
  const silent = heard.parts.filter((part) => part.faults.some((fault) => fault.kind === "silence")), sounding = heard.parts.filter((part) => part.loudness.integrated !== null && !silent.includes(part)), due = silent.length + sounding.length;
  if (silent.length) lines.push({ says: `Nothing is heard of ${all(silent.map(called))}, though ${silent.length > 1 ? "their" : "its"} notes are played.`, must: true });
  tell("clipping", "It is cut off at full scale and crackles");
  // What lies inside one part is not among the faults of the whole.
  const gravest = new Map(sounding.map((part) => [part, Object.keys(PART_FAULTS).find((kind) => part.faults.some((fault) => fault.kind === kind))]));
  for (const [kind, says] of Object.entries(PART_FAULTS)) {
    const those = sounding.filter((part) => gravest.get(part) === kind), where = those.flatMap((part) => part.faults.flatMap((fault) => (fault.kind === kind ? fault.bars : [])));
    if (those.length) lines.push({ says: `The sound of ${all(those.map(called))} ${says}${where.length ? ` (${barsOf(where)})` : ""}.`, must: true });
  }
  const quiet = course.filter((bar) => bar.loudness === null || bar.loudness < NOTHING);
  if (quiet.length >= QUIET_BARS) lines.push({ says: `Next to nothing is heard in ${barsOf(quiet.map((bar) => bar.bar))}.` });

  let sometimes = false;
  for (const part of due > 1 ? sounding : []) {
    const places = covered.filter((c) => c.part === part.name);
    if (!places.length) continue;
    // Bar by bar as they are heard: a repeat counts twice, and a rest is no bar of its own, though a place runs on through it.
    const sounds = part.course.flatMap((bar, i) => (bar.loudness === null || !course[i] ? [] : [course[i]]));
    const gone = sounds.filter((bar) => places.some((c) => bar.at >= c.from - 0.05 && bar.at < c.to - 0.05));
    const all = gone.length >= sounds.length * NEARLY_ALL;
    if (gone.length >= FEW && (all || (gone.length >= LONG && gone.length >= sounds.length * MUCH))) lines.push({ says: `${name(part.name)} is ${percent(shareOf(places))} of what is heard ${gone.length === sounds.length ? "wherever it plays" : `in ${barsOf(gone.map((bar) => bar.bar))}`}${over(places)}.` });
    else sometimes = true;
  }
  for (const part of sounding) lines.push(...wrong(part).map((says) => ({ says, must: true })));
  // What few of its notes do: of each part once, all kinds of it, the gravest first.
  const some = sounding.flatMap((part) => {
    const its = part.notes?.faults.filter((note) => note.fault !== "missing" || !manyGone(part.notes!)) ?? [], kinds = Object.keys(NOTE_FAULTS).filter((kind) => its.some((note) => note.fault === kind)) as NoteFault[], bars = its.flatMap((note) => note.bar ?? []);
    return !its.length ? [] : `${called(part)} (${kinds.map((kind) => NOTE_FAULTS[kind]).join(" or ")}${bars.length ? `, ${barsOf(bars, 1)}` : ""})`;
  });
  if (some.length) lines.push({ says: `Single notes are not as written: ${all(some)}.`, must: true });
  for (const [kind, says] of Object.entries(FAULTS)) tell(kind as FaultKind, says);
  if (loudness.integrated > HOT) lines.push({ says: "It is very loud: most recorded music lies between -14 and -9 LUFS." });
  if (loudness.integrated < FAINT) lines.push({ says: "It is very soft: most recorded music lies between -14 and -9 LUFS." });
  const levels = course.flatMap((bar) => bar.loudness ?? []);
  if (levels.length >= FLAT_BARS && Math.max(...levels) - Math.min(...levels) < FLAT_LU) lines.push({ says: `All ${levels.length} bars${levels.length < course.length ? " that sound" : ""} are equally loud, within ${FLAT_LU} dB.` });
  const phone = due > 1 ? sounding.filter((part) => part.left >= 0.15 && part.leftOnPhone < 0.03) : [];
  if (phone.length) lines.push({ says: `On a phone's loudspeaker nothing is left of ${names(phone.map((p) => p.name))}.` });

  // On a slow device there is time for the whole and not for each part, and then nobody knows how the parts stand to each other.
  const unknown = heard.parts.length ? "" : "Its parts could not be measured one by one on this device, so whether each of them is heard is not known.";

  const head = `Measured in the player (${span}; ${loudnessOf(loudness.integrated)})`;
  if (!lines.length) {
    const there = due > 1 && course.length ? `every part is heard${sometimes ? ", if not in every bar," : ""} and ` : "";
    return `${head}: ${there}nothing crackles, clicks or breaks off${only ? ". The rest was not measured" : ""}.${unknown && ` ${unknown}`}`;
  }
  return held([`${head}:`, ...[...fitting(lines, MOST_CHARACTERS - head.length - unknown.length - 40), ...(unknown ? [unknown] : [])].map((line) => `- ${line}`)].join("\n"), MOST_OF_ALL);
}

const goneOf = ({ faults }: NotesHeard) => faults.filter((note) => note.fault === "missing");
/** Of a part that has lost so many it is said how many. */
const manyGone = (notes: NotesHeard) => goneOf(notes).length >= 4 && goneOf(notes).length * 10 >= notes.told;

/** What one part does that nobody wrote, all through it. */
function wrong({ name: part, notes }: PartHeard): string[] {
  if (!notes) return [];
  const out: string[] = [], gone = goneOf(notes), far = Math.abs(notes.off);
  if (notes.off % 12) out.push(`${name(part)} sounds ${far} semitone${far === 1 ? "" : "s"} too ${notes.off > 0 ? "high" : "low"} throughout.`);
  if (manyGone(notes)) out.push(`${gone.length} notes of ${name(part)} do not come out${gone.some((n) => n.bar !== null) ? ` (${barsOf(gone.flatMap((n) => n.bar ?? []))})` : ""}.`);
  return out;
}
