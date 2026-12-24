import type { StatusType } from "./state";

interface MissingSoundsHost {
  setStatus(text: string, type?: StatusType): void;
  reportToModel(text: string): void;
  playing(): boolean;
  /** Nothing is wrong any more: away with the line. */
  calm(): void;
}

/** Install lazily at CDN load, reset per evaluation, restore on teardown. */
let setStatus: MissingSoundsHost["setStatus"];
let reportToModel: MissingSoundsHost["reportToModel"];
let playing: MissingSoundsHost["playing"];
let calm: MissingSoundsHost["calm"];

export function initMissingSounds(host: MissingSoundsHost): void {
  ({
    setStatus, reportToModel, playing, calm,
  } = host);
}

// -----------------------------------------------------------------------------
// What a listener would hear as silence, and nothing else would say
//
// A name that nobody knows, a server that does not answer, or a part that fails
// does not stop the pattern: all lights are on and the part is silent. The
// engine tells us of each. Some code writes to the console what it misses, so
// that is watched too, and everything passed through untouched.
// -----------------------------------------------------------------------------

const MISSING_SOUND_RE = /sound\s+(\S+?)\s+not found/i;
/** Said together, and after "Playing…", which would wipe it away. */
const GATHER_MS = 900;
/** A pattern can ask for another name in every bar. */
const MOST_REPORTS = 5;
const NEEDS_NO_SERVER = "sine, triangle, sawtooth, square, supersaw, white";

interface Silent { unknown: Set<string>; unfetched: Set<string>; failed: Set<string> }
const nothing = (): Silent => ({ unknown: new Set(), unfetched: new Set(), failed: new Set() });
/** What the page's line names, and what nobody has been told yet. The page shows how it is now; the model hears each thing once. */
let shown = nothing(), news = nothing(), back = new Set<string>();
let gathering: ReturnType<typeof setTimeout> | null = null;
let reports = 0;
let consoleWatchInstalled = false;

const gather = (): void => { gathering ??= setTimeout(say, GATHER_MS); };
function note(what: keyof Silent, name: string): void {
  if (shown[what].has(name) || news[what].has(name) || reports >= MOST_REPORTS) return;
  news[what].add(name);
  gather();
}
/** A sound that Strudel does not know. */
export function noteMissingSound(name: string): void {
  // say() clips register when they load and report their own failures.
  if (!name.startsWith("say_")) note("unknown", name);
}
export const noteUnfetchedSound = (name: string): void => note("unfetched", name);
/** In the words of whoever failed. */
export const noteProblem = (message: string): void => note("failed", message);
/** It could be fetched after all. Whoever has not heard that it was missing hears nothing. */
export function noteFetchedSound(name: string): void {
  if (news.unfetched.delete(name) || !shown.unfetched.delete(name)) return;
  back.add(name);
  gather();
}

const listed = (names: ReadonlySet<string>) => [...names].join(", ");
const anySound = ({ unknown, unfetched }: Silent) => unknown.size + unfetched.size > 0;
/** The page's line for what is silent now; "" when nothing is. */
function line({ unknown, unfetched, failed }: Silent): string {
  const sounds = [unknown.size && `sound not found: ${listed(unknown)}`, unfetched.size && `could not be fetched, so silent: ${listed(unfetched)}`].filter(Boolean).join("; ");
  return sounds ? `Playing — ${[sounds, listed(failed)].filter(Boolean).join("; ")}` : listed(failed);
}

function say(): void {
  gathering = null;
  const told = news, heard = back;
  news = nothing();
  back = new Set();
  // Somebody has pressed Stop meanwhile, and nothing is silent any more but the player.
  if (!playing() || !(line(told) || heard.size)) return;
  for (const what of ["unknown", "unfetched", "failed"] as const) for (const name of told[what]) shown[what].add(name);
  const now = line(shown);
  now ? setStatus(now, "error") : calm();
  if (line(told)) reports++;
  const { unknown, unfetched, failed } = told;
  reportToModel(`Strudel widget: ${[
    unknown.size && `sound not found: ${listed(unknown)}. The pattern is running, but that part is silent — use a sound name from the guide's 'sounds' topic.`,
    unfetched.size && `these sounds could not be fetched: ${listed(unfetched)}. The pattern is running, but their notes are silent. The code is right; the server that has them does not answer. The player tries again now and then. These need no server: ${NEEDS_NO_SERVER}.`,
    failed.size && `the pattern failed while it played: "${listed(failed)}". The music goes on without what failed.`,
    heard.size && `these sounds could be fetched after all, and are heard from now on: ${listed(heard)}.`,
  ].filter(Boolean).join(" ")}`);
}

/** The music has stopped. What failed can still be read; that some sound was silent says nothing now. True when the page's line is to go. */
export function stopMissingSounds(): boolean {
  // One that has just come may still be in the page's line.
  const { failed } = shown, ours = anySound(shown) || back.size > 0;
  resetMissingSounds();
  if (!ours || !failed.size) return ours;
  shown.failed = failed;
  setStatus(listed(failed), "error");
  return false;
}

/** Console methods as they were before installConsoleWatch(), for teardown. */
const originalConsole: Partial<Record<"log" | "error", (...args: any[]) => void>> = {};

export function installConsoleWatch(): void {
  if (consoleWatchInstalled) return;
  consoleWatchInstalled = true;
  for (const level of ["log", "error"] as const) {
    const original = console[level].bind(console);
    originalConsole[level] = console[level];
    console[level] = (...args: unknown[]) => {
      try {
        const match = MISSING_SOUND_RE.exec(args.map(String).join(" "));
        if (match) noteMissingSound(match[1]);
      } catch { /* never let the watch break logging */ }
      original(...args);
    };
  }
}

/** Hand the console back untouched when the host discards this widget. */
export function removeConsoleWatch(): void {
  if (!consoleWatchInstalled) return;
  consoleWatchInstalled = false;
  for (const level of ["log", "error"] as const) {
    const original = originalConsole[level];
    if (original) console[level] = original;
    delete originalConsole[level];
  }
}

export function resetMissingSounds(): void {
  shown = nothing();
  reports = 0;
  cancelMissingSoundReport();
}

export function cancelMissingSoundReport(): void {
  if (gathering !== null) clearTimeout(gathering);
  gathering = null;
  news = nothing();
  back = new Set();
}
