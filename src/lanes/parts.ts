/**
 * @file Which part of the code a sounding note comes from.
 *
 * While a pattern is evaluated, the calls that put parts together say on every note which of
 * their arguments it came through: `.p()`, which is what `$:` and `drums:` become, and `stack`,
 * `arrange` and `cat`. The code says where those arguments stand (code.ts). The two are held
 * against each other call for call, and where they do not agree the notes' own characters
 * decide, or it stays with the whole statement.
 */
import { apart, rootCall, rootName, section, type Call, type Code, type Range, type Statement } from "./code";

/* eslint-disable @typescript-eslint/no-explicit-any -- Strudel ships no types */
type Pattern = any;

/** The way of a note, from the inside out: argument `arg` of the call that ran as number `call`; or the statement that ran as number `run`. */
type Step = { call: number; arg: number } | { run: number };
export const WAY = "studioWay";

interface Run { id: string; muted: boolean; pattern: Pattern }
interface Ran { name: string; args: number; /** Of what puts one part after the other: how many cycles they are together. */ cycles?: number; /** Arguments that were silenced with `.hush()`: what they would play. */ hushed: Map<number, Pattern> }

/** What a run of the code did. */
export interface Trace {
  runs: Run[];
  calls: Ran[];
  /** What a silence would play, if it was made with `.hush()`. */
  was(pattern: Pattern): Pattern | undefined;
}

const isPattern = (value: unknown): value is Pattern => typeof (value as Pattern)?.withContext === "function";
const marked = (pattern: Pattern, step: Step): Pattern => pattern.withContext((context: any) => ({ ...context, [WAY]: [...(context[WAY] ?? []), step] }));

/** Listens to one evaluation at a time. The wrappers do nothing outside of one. */
export class Listener {
  private trace: Trace | null = null;
  private hushed = new WeakMap<object, Pattern>();

  private fresh = (): Trace => ({ runs: [], calls: [], was: (pattern) => (pattern && typeof pattern === "object" ? this.hushed.get(pattern) : undefined) });

  /** The trace fills while the code runs. A second evaluation that begins before the first has ended takes over; the first keeps what it has. */
  begin(): Trace { return (this.trace = this.fresh()); }
  end(trace: Trace): void { if (this.trace === trace) this.trace = null; }

  /** `stack`, `arrange` or `cat`, as the code will see it. */
  combiner = (name: string) => (original: (...args: any[]) => Pattern) => {
    const listener = this;
    return function (this: unknown, ...args: any[]) {
      const { trace } = listener;
      if (!trace) return original.apply(this, args);
      const call = trace.calls.length;
      const ran: Ran = { name, args: args.length, hushed: new Map() };
      if (name !== "stack") ran.cycles = name === "arrange" ? args.reduce((sum, part) => sum + Number(Array.isArray(part) ? part[0] : NaN), 0) : args.length;
      trace.calls.push(ran);
      const through = (value: any, arg: number): any => {
        if (name === "arrange" && Array.isArray(value) && value.length === 2) return [value[0], through(value[1], arg)];
        if (!isPattern(value)) return value;
        const was = listener.hushed.get(value);
        if (was) ran.hushed.set(arg, was);
        return marked(value, { call, arg });
      };
      return original.apply(this, args.map(through));
    };
  };

  /** `Pattern.prototype.p`. */
  register = (original: (id: any) => Pattern) => {
    const listener = this;
    return function (this: Pattern, id: any) {
      const { trace } = listener;
      if (!trace) return original.call(this, id);
      const name = String(id), run = trace.runs.length;
      trace.runs.push({ id: name, muted: /^_|_$/.test(name), pattern: this });
      return original.call(marked(this, { run }), id);
    };
  };

  /** `Pattern.prototype.hush`: a silence that knows what it silenced. */
  hush = (original: () => Pattern) => {
    const listener = this;
    return function (this: Pattern) {
      const quiet = original.call(this);
      if (!listener.trace || !isPattern(quiet)) return quiet;
      const own = quiet.withContext((context: any) => context);
      listener.hushed.set(own, this);
      return own;
    };
  };
}

/** Where notes can stand: a statement, a declaration, or an argument with lines of its own. */
export interface Place extends Range {
  id: string;
  kind: "label" | "const" | "argument" | "expression";
  /** The author's own word for it. */
  name: string | null;
  statement: Statement;
  /** The expression that plays: what is silenced when the place is. */
  body: Range;
}

export interface Placed {
  /** The place of a note of the running pattern. */
  of(context: any): Place;
  /** Whether all that this code plays is found here. If not, silencing it would silence some of what stands elsewhere. */
  whole(place: Place): boolean;
  /** Places that are silent because the code says so, with what they would play. */
  silent: { place: Place; pattern: Pattern }[];
}

/** A label without what silences it (`_drums:`) or makes it play alone (`S$:`): it is still the same part. */
const wordOf = (s: Statement) => s.name?.replace(/^S(?=[$_A-Z])|^_|_$/g, "") || s.kind;
const contains = (range: Range, at: number) => range.from <= at && at < range.to;
const NOWHERE: Range = { from: 0, to: 0 };

/** A call as it ran: which argument in the code each of its arguments was. */
interface Match { call: Call; argument(ran: number): number | null }

/** The call in the code for each one that ran, or null where that cannot be told. */
function matchCalls(code: Code, ran: readonly Ran[]): (Match | null)[] {
  const spread = (call: Call) => call.args.flatMap((a, i) => (code.text.startsWith("...", a.from) ? [i] : []));
  const same = (call: Call, r: Ran) => call.name === r.name && (call.args.length === r.args || spread(call).length > 0);
  const match = (call: Call, r: Ran): Match => {
    const [first, second] = spread(call), more = r.args - call.args.length;
    if (first === undefined) return { call, argument: (i) => i };
    return { call, argument: (i) => (i < first ? i : second !== undefined ? null : i > first + more ? i - more : first) };
  };
  const found: (Match | null)[] = ran.map(() => null);
  const sure = code.calls.filter((c) => !c.loose);
  // Written once, run once, in the same order: nothing to guess.
  if (sure.length === code.calls.length) return ran.length === sure.length && sure.every((c, i) => same(c, ran[i]!)) ? sure.map((c, i) => match(c, ran[i]!)) : found;
  // Some run now and then. The others keep their order, so they can be found among all that ran, if in one way only.
  const first: number[] = [], last: number[] = [];
  for (let i = 0, k = 0; i < ran.length && k < sure.length; i++) if (same(sure[k]!, ran[i]!)) first[k++] = i;
  for (let i = ran.length - 1, k = sure.length - 1; i >= 0 && k >= 0; i--) if (same(sure[k]!, ran[i]!)) last[k--] = i;
  if (first.length === sure.length) sure.forEach((c, k) => { if (first[k] === last[k]) found[first[k]!] = match(c, ran[first[k]!]!); });
  return found;
}

/** The statement for each `.p()` that ran. A label inside a loop has the loop's place, and so has every note it made. */
function matchRuns(code: Code, runs: readonly Run[]): (Statement | null)[] {
  const found: (Statement | null)[] = runs.map(() => null);
  for (const id of new Set(runs.map((run) => run.id))) {
    const mine = runs.flatMap((run, i) => (run.id === id ? [i] : []));
    const word = id.replace(/[^\w]/g, "\\$&");
    const inside = new RegExp(`(?<![\\w$.])${word}\\s*:`), called = new RegExp(`\\.p\\(\\s*(['"\`])${word}\\1\\s*\\)`);
    const holds = code.statements.filter((s) => (s.kind === "label" ? s.name === id : s.kind === "other" ? inside.test(code.bare.slice(s.from, s.to)) : called.test(code.text.slice(s.from, s.to))));
    const loops = holds.filter((s) => s.kind === "other");
    if (loops.length > 1 || (!loops.length && holds.length !== mine.length)) continue;
    const loop = loops.length ? holds.indexOf(loops[0]!) : holds.length, after = holds.length - 1 - loop;
    mine.forEach((run, k) => { found[run] = holds[k < loop ? k : k >= mine.length - after ? k - mine.length + holds.length : loop] ?? null; });
  }
  return found;
}

export function placesOf(code: Code, trace: Trace, pattern: Pattern): Placed {
  const calls = matchCalls(code, trace.calls), statements = matchRuns(code, trace.runs);
  const known = new Map<string, Place>();
  const declared = new Map(code.statements.filter((s) => s.kind === "const").map((s) => [s.name!, s]));
  const last = code.statements.at(-1);
  const place = (id: string, make: () => Omit<Place, "id">): Place => {
    let it = known.get(id);
    if (!it) known.set(id, (it = { id, ...make() }));
    return it;
  };
  const ofStatement = (s: Statement): Place => {
    const word = wordOf(s), twins = code.statements.filter((o) => o.kind === s.kind && wordOf(o) === word);
    return place(`${word}${twins.length > 1 && twins[0] !== s ? ` ${twins.indexOf(s) + 1}` : ""}`, () => ({
      from: s.from, to: s.to, statement: s, body: s.body,
      kind: s.kind === "label" || s.kind === "const" ? s.kind : "expression",
      name: s.name && !/^\W*$/.test(word) ? word : null,
    }));
  };
  /** `way`: the statement, and the argument taken at each call on the way here. */
  const ofArgument = (way: string, { statement }: Place, call: Call, arg: number): Place => place(way, () => {
    const range = call.args[arg]!;
    return { ...range, kind: "argument", name: null, statement, body: section(code, range) };
  });

  /** Whether a declaration sounds as it stands: `s("bd*4")` does; a bare `note("c e g")`, or a function, waits for whoever uses it. */
  const sounds = (s: Statement, guard = 0): boolean => {
    if (/^(?:async\s+)?(?:\([^)]*\)|[\w$]+)\s*=>|^function\b/.test(code.bare.slice(s.body.from, s.body.to))) return false;
    if (/(?<![\w$])(?:s|sound|say|sing)\s*\(/.test(code.bare.slice(s.body.from, s.body.to))) return true;
    const from = declared.get(rootName(code, s.body) ?? "");
    return !!from && guard < 8 && sounds(from, guard + 1);
  };

  /** The declaration that a statement, or an argument, is only another word for. */
  const leads = (s: Statement): Statement | undefined => {
    const from = declared.get(rootName(code, s.body) ?? "");
    const named = s.kind === "const" || (s.kind === "label" && !/^\W*$/.test(wordOf(s)));
    return from && !named && (rootCall(code, from.body) || (s.kind === "expression" && sounds(from))) ? from : undefined;
  };
  const leadsOn = (call: Call, arg: number): Statement | undefined => {
    const from = declared.get(rootName(code, section(code, call.args[arg]!)) ?? "");
    return from && (sounds(from) || !(call.args.length === 1 || apart(code.text, call.args))) ? from : undefined;
  };

  /**
   * Down from the statement that plays, along the way the note came. A part that has a name
   * stands where it was given one, next to the notes that are written there; any other, on the
   * line it has to itself. Those that share a line stand together.
   */
  const passed = new Set<string>();
  const walk = (start: Statement, step: (call: Call) => number | null): Place => {
    let at = ofStatement(start), body = start.body, way = at.id;
    const go = (to: Place) => (passed.add(at.id), (at = to));
    const name = leads(start);
    if (name) go(ofStatement(name)), (body = name.body), (way = at.id);
    for (let guard = 0; guard < 24; guard++) {
      const call = rootCall(code, body), arg = call && step(call);
      if (!call || arg === null || !call.args[arg]) return at;
      const alone = apart(code.text, call.args), from = leadsOn(call, arg);
      body = section(code, call.args[arg]!);
      way += ` › ${arg}`;
      if (from && from !== at.statement) go(ofStatement(from)), (body = from.body), (way = at.id);
      else if (alone) go(ofArgument(way, at, call, arg));
    }
    return at;
  };

  const played: Statement = last && last.kind !== "other" ? last : { ...NOWHERE, kind: "expression", name: null, named: null, ...last, body: last ?? NOWHERE };
  const byWay = (way: readonly Step[]): Place | null => {
    const run = way.find((s): s is { run: number } => "run" in s);
    const root = run ? statements[run.run] : trace.runs.length ? null : played;
    if (!root) return null;
    const args = new Map<Call, number | null>();
    for (const s of way) if ("call" in s) { const m = calls[s.call]; if (m) args.set(m.call, m.argument(s.arg)); }
    return walk(root, (call) => args.get(call) ?? null);
  };

  /** Where the calls could not be matched: the last argument with a line of its own that has one of the note's characters in it. */
  const byCharacters = (at: Place, locations: readonly { start: number }[]): Place => {
    let way = at.id;
    for (let guard = 0; guard < 24; guard++) {
      const call = rootCall(code, at.body);
      if (!call || !apart(code.text, call.args)) return at;
      const arg = call.args.findLastIndex((range) => locations.some(({ start }) => contains(range, start)));
      if (arg < 0) return at;
      passed.add(at.id);
      at = ofArgument((way += ` › ${arg}`), at, call, arg);
    }
    return at;
  };

  /**
   * Everywhere a declaration is another word for what plays, by where that word stands. Only where notes are followed
   * to: a declaration whose notes stay with the line that uses it may use others in turn, and those notes are not theirs.
   */
  const words = new Set<number>(), followed = new Set<Statement>();
  const follow = (s: Statement): void => {
    if (followed.has(s)) return;
    followed.add(s);
    const inside = (body: Range): void => {
      const call = rootCall(code, body);
      call?.args.forEach((range, arg) => {
        const part = section(code, range), from = leadsOn(call, arg);
        if (from) words.add(part.from), follow(from);
        else inside(part);
      });
    };
    inside(s.body);
  };
  for (const s of code.statements) {
    if (s.kind === "other" || s.kind === "const") continue;
    const from = leads(s);
    if (from) words.add(s.body.from), follow(from);
    else follow(s);
  }
  const whole = (place: Place): boolean => {
    if (passed.has(place.id)) return false;
    if (place.statement.kind !== "const") return true;
    const { name, from, to } = place.statement, uses = code.bare.matchAll(new RegExp(`(?<![\\w$.])${name!.replaceAll("$", "\\$")}(?![\\w$])`, "g"));
    return [...uses].every(({ index }) => (from <= index && index < to) || words.has(index));
  };

  const cache = new Map<string, Place>();
  const of = (context: any): Place => {
    const way: Step[] = context?.[WAY] ?? [], locations: { start: number }[] = context?.locations ?? [];
    const unsure = !way.length || way.some((s) => "call" in s && !calls[s.call]);
    const key = JSON.stringify(way) + (unsure ? locations.map((l) => l.start).join() : "");
    let found = cache.get(key);
    if (!found) {
      const at = byWay(way);
      const start = at ?? ofStatement(code.statements.findLast((s) => s.kind !== "const" && s.kind !== "other" && locations.some(({ start }) => contains(s, start))) ?? played);
      cache.set(key, (found = unsure ? byCharacters(start, locations) : start));
    }
    return found;
  };

  const silent: Placed["silent"] = [];
  trace.runs.forEach((run, i) => { if (run.muted && statements[i]) silent.push({ place: ofStatement(statements[i]!), pattern: run.pattern }); });
  // Where a silenced argument would stand, if a note came through it alone.
  trace.calls.forEach((ran, i) => {
    const call = calls[i]?.call, root = call && code.statements.find((s) => contains(s, call.from));
    if (!root) return;
    for (const [arg, pattern] of ran.hushed) {
      const to = calls[i]!.argument(arg);
      const place = walk(root, (c) => (c === call ? to : contains(c, call.from) ? c.args.findIndex((a) => contains(a, call.from)) : null));
      if (code.text.slice(place.from, place.to).includes(".hush(")) silent.push({ place, pattern });
    }
  });
  const was = trace.was(pattern);
  if (was && !trace.runs.length) silent.push({ place: ofStatement(played), pattern: was });
  return { of, whole, silent };
}
