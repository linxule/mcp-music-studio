/**
 * @file Tactile shelf for the listener's own sounds (`mine`, `my_*`): load a file, drop one onto the
 * player, record a few seconds from the microphone, insert or carry it inside the code, and tell the
 * co-musician what is held here. Pure helpers live at the top; audio lives in the engine (`engine.own`),
 * imported as types only so the widget stays lean.
 */
import { MAX_SOURCE_CHARS } from "../shared/input-bounds";
import { eachNode, readJs, type Node as JsNode } from "../shared/js";
import { coerceSessionSounds, midiToNoteName, type SessionSound } from "../shared/session";
import { oneLine, quoted } from "../shared/theirs";
import type { OwnSound, OwnSoundsApi } from "../strudel/types";
import { el, errorMessage } from "../widget-host";

export { midiToNoteName };

export const CARRY_MAX_ROOM = 48_000;
export const CARRY_HEADROOM = 512;
export const MAX_REPORT_SOUNDS = 8;
export const MAX_REPORT_NOTE_CHARS = 600;
const RECORD_SECONDS = 8;
const DEFAULT_REPORT_DEBOUNCE_MS = 500;
const DEFAULT_RESTORE_TIMEOUT_MS = 2500;

const OWN_WORD_RE = /(?<![\w-])(mine|my_\w+)(?!\w)/gi;
const URL_STRING_RE = /^(?:data:|https?:)/i;
const SOUND_METHODS = new Set(["s", "sound"]);
const PITCH_METHODS = new Set(["note", "freq", "scale", "voicing"]);
const AUDIO_EXT_RE = /\.(?:wav|mp3|m4a|ogg|flac|aac|opus|webm|aif|aiff)$/i;

type AstNode = JsNode & Record<string, unknown>;

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function stringOf(node: AstNode): string | null {
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateElement") {
    const val = node.value as { cooked?: string | null; raw?: string } | undefined;
    return typeof val?.cooked === "string" ? val.cooked : (val?.raw ?? "");
  }
  return null;
}

function inlineSampleNodes(program: JsNode): { names: Set<string>; ranges: Array<{ start: number; end: number }> } {
  const names = new Set<string>();
  const ranges: Array<{ start: number; end: number }> = [];
  eachNode(program, (raw) => {
    const node = raw as AstNode;
    if (node.type !== "CallExpression") return;
    const callee = node.callee as AstNode | undefined;
    const first = (node.arguments as AstNode[] | undefined)?.[0];
    if (callee?.type !== "Identifier" || callee.name !== "samples" || first?.type !== "ObjectExpression") return;
    ranges.push({ start: first.start, end: first.end });
    for (const prop of (first.properties as AstNode[] | undefined) ?? []) {
      if (prop.type !== "Property" || prop.computed) continue;
      const key = prop.key as AstNode | undefined;
      const name = key?.type === "Identifier" ? key.name : key?.type === "Literal" ? key.value : null;
      if (typeof name === "string") names.add(name.toLowerCase());
    }
  });
  return { names, ranges };
}

function ownMatchesInString(value: string, inline: ReadonlySet<string>, seen: Set<string>, out: string[]): void {
  if (URL_STRING_RE.test(value.trimStart())) return;
  for (const match of value.matchAll(OWN_WORD_RE)) {
    const name = match[1]!.toLowerCase();
    if (!inline.has(name) && !seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
}

/**
 * Conservative scan for own sound names (`mine`, `my_*`) quoted inside strings in `code`.
 * Ignores comments, unquoted identifiers, data/http URLs, and names defined inline via `samples({ ... })`.
 */
export function findOwnNames(code: string): string[] {
  const seen = new Set<string>(), out: string[] = [];
  const { program, notCode } = readJs(code);
  if (program) {
    const { names: inline, ranges } = inlineSampleNodes(program);
    eachNode(program, (raw) => {
      if (ranges.some((r) => raw.start >= r.start && raw.end <= r.end)) return;
      const text = stringOf(raw as AstNode);
      if (text) ownMatchesInString(text, inline, seen, out);
    });
    return out;
  }
  const inline = new Set<string>();
  for (const m of code.matchAll(/\bsamples\s*\(\s*\{([\s\S]*?)\}\s*\)/g)) {
    for (const k of m[1]!.matchAll(/(?:^|[,{]\s*)(?:['"])?(mine|my_\w+)(?:['"])?\s*:/gi)) inline.add(k[1]!.toLowerCase());
  }
  for (const { from, to } of notCode) {
    const slice = code.slice(from, to), quote = slice[0];
    if (quote !== "'" && quote !== '"' && quote !== "`") continue;
    ownMatchesInString(slice.endsWith(quote) && slice.length >= 2 ? slice.slice(1, -1) : slice.slice(1), inline, seen, out);
  }
  return out;
}

function callName(callee: AstNode | undefined): string | null {
  if (!callee) return null;
  if (callee.type === "Identifier" && typeof callee.name === "string") return callee.name;
  if (callee.type === "MemberExpression" && !callee.computed) {
    const prop = callee.property as AstNode | undefined;
    if (prop?.type === "Identifier" && typeof prop.name === "string") return prop.name;
  }
  return null;
}

function argsMentionName(args: AstNode[] | undefined, wordRe: RegExp): boolean {
  if (!args?.length) return false;
  let found = false;
  for (const arg of args) {
    eachNode(arg, (raw) => {
      if (found) return;
      const text = stringOf(raw as AstNode);
      if (text && wordRe.test(text)) found = true;
    });
    if (found) return true;
  }
  return false;
}

/**
 * Whether `code` plays `name` with pitch notes (e.g. `note("c3 e3").s("mine")`), as opposed to
 * unpitched percussion/slicing (`s("mine*4")`).
 */
export function isTunedForOwn(code: string, name: string): boolean {
  const key = name.trim().toLowerCase();
  if (!key) return false;
  const wordRe = new RegExp(`(?<![\\w-])${escapeRegExp(key)}(?!\\w)`, "i");
  const { program } = readJs(code);
  if (program) {
    let tuned = false;
    eachNode(program, (raw, parent) => {
      if (tuned || raw.type !== "CallExpression") return;
      const p = parent as AstNode | null;
      if (p?.type === "MemberExpression" && p.object === raw) return;
      let hasSound = false, hasPitch = false;
      for (let cur: AstNode | undefined = raw as AstNode; cur?.type === "CallExpression"; ) {
        const callee = cur.callee as AstNode | undefined, fn = callName(callee);
        if (fn && SOUND_METHODS.has(fn) && argsMentionName(cur.arguments as AstNode[] | undefined, wordRe)) hasSound = true;
        if (fn && PITCH_METHODS.has(fn)) hasPitch = true;
        cur = callee?.type === "MemberExpression" ? (callee.object as AstNode | undefined) : undefined;
      }
      if (hasSound && hasPitch) tuned = true;
    });
    return tuned;
  }
  const soundRe = new RegExp(`(?:^|[.\\s(])(?:s|sound)\\s*\\([^)]*['"\`][^'"\`]*${escapeRegExp(key)}[^'"\`]*['"\`]`, "i");
  return code.split(/\r?\n/).some((line) => soundRe.test(line) && /\b(?:note|freq|scale|voicing)\s*\(/.test(line));
}

/** Remove any whole line generated by `engine.own.carry` for `name`, leaving the rest untouched. */
export function stripCarryLine(code: string, name: string): string {
  const re = new RegExp(
    `^[ \\t]*samples\\(\\{\\s*(?:['"]?)${escapeRegExp(name)}(?:['"]?):\\s*(?:'data:[^']*'|\\{\\s*[a-g][sb#]?-?\\d+:\\s*'data:[^']*'\\s*\\})\\s*\\}\\);?[ \\t]*$`,
    "i",
  );
  return code.replace(/\r\n?/g, "\n").split("\n").filter((line) => !re.test(line)).join("\n");
}

/** Characters available for carrying `name` inline while staying strictly below `MAX_SOURCE_CHARS`. */
export function carryRoom(code: string, name: string): number {
  return Math.max(0, Math.min(CARRY_MAX_ROOM, MAX_SOURCE_CHARS - stripCarryLine(code, name).length - CARRY_HEADROOM));
}

/** Replace any previous carry line for `name` and prepend the new `line`. */
export function applyCarryLine(code: string, name: string, line: string): string {
  const rest = stripCarryLine(code, name);
  if (!rest) return line;
  return `${line.endsWith(";") ? line : `${line};`}\n${rest}`;
}

/** Empty/whitespace code → starter `line`; non-empty → `s("<name>")` at cursor/selection. */
export function insertOwnUse(
  code: string,
  selection: { from: number; to: number } | null,
  sound: Pick<OwnSound, "name" | "line">,
): { from: number; to: number; insert: string; next: string } {
  if (!code.trim()) return { from: 0, to: code.length, insert: sound.line, next: sound.line };
  const from = selection ? Math.max(0, Math.min(code.length, selection.from)) : code.length;
  const to = selection ? Math.max(from, Math.min(code.length, selection.to)) : from;
  const insert = `s("${sound.name}")`;
  return { from, to, insert, next: code.slice(0, from) + insert + code.slice(to) };
}

export function toSessionSounds(list: readonly OwnSound[]): SessionSound[] {
  return coerceSessionSounds(
    list.map(({ name, title, seconds, pitch, cuts, from, line }) => ({
      name, title, seconds, pitch, cuts: cuts.length, from, line,
    })),
  );
}

export const toSessionSound = (sound: OwnSound): SessionSound => toSessionSounds([sound])[0]!;

function soundSummary(sound: Pick<OwnSound, "name" | "title" | "from" | "seconds" | "pitch" | "cuts" | "line">, includeStarter: boolean): string {
  const bits = [sound.title ? `${sound.from} ${quoted(sound.title, 32)}` : sound.from, `${sound.seconds.toFixed(1)} s`];
  if (sound.pitch !== null) bits.push(`pitched ${midiToNoteName(sound.pitch)}`);
  if (sound.cuts.length > 1) bits.push(`${sound.cuts.length} cuts`);
  return `${oneLine(sound.name, 32)} (${bits.join(", ")}${includeStarter && sound.line ? `; starter: ${quoted(sound.line, 60)}` : ""})`;
}

/** Bounded model-context note for `reportEvaluation` (≤ 8 sounds, ≤ 600 chars, "" when nothing to say). */
export function formatOwnSoundsNote(held: readonly OwnSound[], code: string): string {
  const heldNames = new Set(held.map((s) => s.name.toLowerCase()));
  const missing = findOwnNames(code).filter((name) => !heldNames.has(name));
  if (!held.length && !missing.length) return "";
  const missingPart =
    missing.length === 1
      ? `uses ${quoted(missing[0], 32)}, which is not held here: a knock stands in`
      : missing.length > 1
        ? `uses ${missing.slice(0, 4).map((n) => quoted(n, 32)).join(", ")}${missing.length > 4 ? ", …" : ""}, which are not held here: knocks stand in`
        : "";
  if (!held.length) return missingPart.slice(0, MAX_REPORT_NOTE_CHARS);

  const render = (count: number, starter: boolean): string => {
    const extra = held.length - count;
    const heldPart = `own sounds on the listener's device: ${held.slice(0, count).map((s) => soundSummary(s, starter)).join(", ")}${extra > 0 ? ` (+${extra} more)` : ""}`;
    return missingPart ? `${heldPart}; ${missingPart}` : heldPart;
  };
  for (const starter of [true, false]) {
    for (let n = Math.min(held.length, MAX_REPORT_SOUNDS); n >= 1; n--) {
      const text = render(n, starter);
      if (text.length <= MAX_REPORT_NOTE_CHARS) return text;
    }
  }
  const fallback = render(1, false);
  return fallback.length <= MAX_REPORT_NOTE_CHARS ? fallback : `${fallback.slice(0, MAX_REPORT_NOTE_CHARS - 1).trimEnd()}…`;
}

/** One-shot plain-spoken model report when the listener adds or removes own sounds. */
export function formatOwnSoundChangeReport(added: readonly OwnSound[], removed: readonly string[]): string {
  const parts: string[] = [];
  for (const sound of added.slice(0, 4)) {
    const verb = sound.from === "microphone" ? "recorded" : "loaded";
    const starter = sound.line ? ` Starter: ${quoted(sound.line, 80)}.` : "";
    parts.push(`The listener ${verb} their own sound ${soundSummary(sound, false)}. Use s("${oneLine(sound.name, 32)}") in code.${starter}`);
  }
  if (added.length > 4) parts.push(`(+${added.length - 4} more added.)`);
  if (removed.length === 1) parts.push(`The listener let go of their own sound ${quoted(removed[0], 32)}.`);
  else if (removed.length > 1) parts.push(`The listener let go of their own sounds ${removed.slice(0, 4).map((n) => quoted(n, 32)).join(", ")}${removed.length > 4 ? ", …" : ""}.`);
  if (!parts.length) return "";
  const full = `Strudel widget: ${parts.join(" ")}`;
  return full.length <= MAX_REPORT_NOTE_CHARS ? full : `${full.slice(0, MAX_REPORT_NOTE_CHARS - 1).trimEnd()}…`;
}

/** Short report when a sound is carried inline — never includes the base64 line itself. */
export const formatCarryReport = (name: string, lineLength: number): string =>
  `Strudel widget: carried '${oneLine(name, 40)}' in the code (${Math.max(1, Math.round(lineLength / 1024))} kB)`;

export const isAudioFile = (file: { type?: string; name?: string }): boolean =>
  (typeof file.type === "string" && file.type.startsWith("audio/")) ||
  (typeof file.name === "string" && AUDIO_EXT_RE.test(file.name));

/** Plain title for a microphone recording: "Recording, 14:32". */
export const recordingTitle = (now = new Date()): string =>
  `Recording, ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

function formatMeta(sound: OwnSound): string {
  const parts = [`${sound.seconds.toFixed(1)} s`];
  if (sound.pitch !== null) parts.push(midiToNoteName(sound.pitch));
  if (sound.cuts.length > 1) parts.push(`${sound.cuts.length} cuts`);
  if (sound.shortened) parts.push("shortened");
  return parts.join(" · ");
}

const sameSound = (a: OwnSound, b: OwnSound): boolean =>
  a.name === b.name && a.title === b.title && a.from === b.from && a.seconds === b.seconds &&
  a.pitch === b.pitch && a.cuts.length === b.cuts.length && a.line === b.line;

/**
 * Tracks the own-sounds list last sent to a live session so an empty joining screen
 * does not overwrite another device's held sounds, while non-empty joins and later
 * add/remove transitions still log.
 */
export function createOwnSoundsSessionLog(send: (list: SessionSound[]) => void) {
  let last = JSON.stringify([]);
  const publish = (list: SessionSound[]): void => {
    const key = JSON.stringify(list);
    if (key === last) return;
    last = key;
    send(list);
  };
  return {
    reset(initial: SessionSound[] = []): void {
      last = JSON.stringify([]);
      publish(initial);
    },
    publish,
  };
}

// ------------------------------------------------------------------ tactile UI

export interface OwnSoundsHost {
  mount: HTMLElement;
  dropTarget: HTMLElement;
  getCode(): string;
  getSelection(): { from: number; to: number } | null;
  applyEdit(edit: { from: number; to: number; insert: string; selectEnd?: boolean }): void;
  reportToModel(text: string): void;
  onSessionSounds(list: SessionSound[]): void;
  watchPage: boolean;
  /** Button helper from `src/marks/marks.ts` (`press`); falls back to an equivalent `<button class="press">`. */
  press?(text: string, id?: string, title?: string): HTMLButtonElement;
  prefersReducedMotion?(): boolean;
  reportDebounceMs?: number;
  restoreTimeoutMs?: number;
}

export interface OwnSoundsPanel {
  attach(api: OwnSoundsApi): void;
  prepareFor(code: string): Promise<void>;
  reportNote(code: string): string;
  sessionSounds(): SessionSound[];
  dispose(): void;
}

const defaultPress = (text: string, id = "", title = ""): HTMLButtonElement =>
  el("button", { className: "press", text, ...(id ? { id } : {}), ...(title ? { title } : {}), attrs: { type: "button" } });

function rowButton(
  makePress: (text: string, id?: string, title?: string) => HTMLButtonElement,
  label: string,
  cls: string,
  ariaLabel: string,
  title: string,
  onClick: () => void,
): HTMLButtonElement {
  const btn = makePress(label, "", title);
  btn.classList.add(cls);
  btn.setAttribute("aria-label", ariaLabel);
  btn.addEventListener("click", onClick);
  return btn;
}

export function createOwnSoundsPanel(host: OwnSoundsHost): OwnSoundsPanel {
  const makePress = host.press ?? defaultPress;
  const debounceMs = host.reportDebounceMs ?? DEFAULT_REPORT_DEBOUNCE_MS;
  const restoreTimeoutMs = host.restoreTimeoutMs ?? DEFAULT_RESTORE_TIMEOUT_MS;

  let api: OwnSoundsApi | null = null;
  let unsubscribe: (() => void) | null = null;
  let restorePromise: Promise<void> | null = null;
  let finishRestore: (() => void) | null = null;
  let restoring = false, warnedNotKept = false, recordingBusy = false, disposed = false;
  let prevSounds = new Map<string, OwnSound>();
  let lastStandInNotice = "", lastReportedChange = "";
  let reportTimer: ReturnType<typeof setTimeout> | null = null;
  const pendingAdded = new Map<string, OwnSound>(), pendingRemoved = new Set<string>();
  let recordingAbort: AbortController | null = null;
  let dragDepth = 0;

  let detailsEl: HTMLDetailsElement | null = null;
  let countEl: HTMLElement | null = null;
  let fileInput: HTMLInputElement | null = null;
  let loadBtn: HTMLButtonElement | null = null;
  let recordBtn: HTMLButtonElement | null = null;
  let meterEl: HTMLElement | null = null;
  let levelEl: HTMLElement | null = null;
  let shelfEl: HTMLUListElement | null = null;
  let hintEl: HTMLElement | null = null;
  let noticeEl: HTMLElement | null = null;
  const cleanups: Array<() => void> = [];

  const setNotice = (message: string): void => { if (noticeEl) noticeEl.textContent = message; };

  const setLevel = (level: number): void => {
    if (!levelEl) return;
    const clamped = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0));
    levelEl.style.transform = `scaleX(${host.prefersReducedMotion?.() ? Math.round(clamped * 4) / 4 : clamped})`;
    levelEl.dataset.level = clamped.toFixed(2);
  };

  const cancelReportTimer = (): void => {
    if (reportTimer !== null) { clearTimeout(reportTimer); reportTimer = null; }
  };

  const scheduleChangeReport = (): void => {
    cancelReportTimer();
    reportTimer = setTimeout(() => {
      reportTimer = null;
      const message = formatOwnSoundChangeReport([...pendingAdded.values()], [...pendingRemoved]);
      pendingAdded.clear();
      pendingRemoved.clear();
      if (message && message !== lastReportedChange) host.reportToModel((lastReportedChange = message));
    }, debounceMs);
  };

  const noteAdded = (sound: OwnSound): void => {
    pendingRemoved.delete(sound.name);
    pendingAdded.set(sound.name, sound);
    scheduleChangeReport();
  };

  const noteRemoved = (name: string): void => {
    if (pendingAdded.delete(name)) {
      if (!pendingAdded.size && !pendingRemoved.size) cancelReportTimer();
      return;
    }
    pendingRemoved.add(name);
    scheduleChangeReport();
  };

  const repaint = (): void => {
    const list = api ? api.list() : [], mic = api?.canListen() ?? false;
    if (countEl) countEl.textContent = list.length ? ` (${list.length})` : "";
    if (recordBtn) recordBtn.hidden = !mic;
    if (hintEl) {
      hintEl.hidden = list.length > 0;
      hintEl.textContent = mic
        ? "Drop an audio file onto the player, load one, or record a few seconds."
        : "Drop an audio file onto the player or load one.";
    }
    shelfEl?.replaceChildren(
      ...list.map((sound) =>
        el(
          "li",
          { className: "own-row", attrs: { "data-own": sound.name } },
          el("code", { className: "own-name", text: sound.name }),
          el("span", { className: "own-title", text: sound.title }),
          el("span", { className: "own-meta mono", text: formatMeta(sound) }),
          el(
            "span",
            { className: "own-row-actions" },
            rowButton(makePress, "use in code", "own-use", `Use ${sound.name} in code`, `Put ${sound.name} in the code`, () => handleUse(sound)),
            rowButton(makePress, "carry in code", "own-carry", `Carry ${sound.name} in code`, `Embed ${sound.name} in the code`, () => handleCarry(sound)),
            rowButton(makePress, "let go", "own-remove", `Let go of ${sound.name}`, `Remove ${sound.name} from this device`, () => void handleRemove(sound.name)),
          ),
        ),
      ),
    );
  };

  const syncFromApi = (): void => {
    if (!api) return;
    const list = api.list(), nextMap = new Map(list.map((s) => [s.name, s]));
    if (!restoring) {
      for (const sound of list) {
        const prev = prevSounds.get(sound.name);
        if (!prev || !sameSound(prev, sound)) noteAdded(sound);
      }
      for (const name of prevSounds.keys()) if (!nextMap.has(name)) noteRemoved(name);
    }
    prevSounds = nextMap;
    repaint();
    host.onSessionSounds(toSessionSounds(list));
  };

  const addBytes = async (title: string, bytes: ArrayBuffer, from: "file" | "microphone"): Promise<void> => {
    if (!api || disposed) return;
    try {
      const wasRestoring = restoring;
      const added = await api.add(title, bytes, from);
      if (disposed) return;
      if (wasRestoring) noteAdded(added);
      if (detailsEl) detailsEl.open = true;
      if (added.kept === false && !warnedNotKept) {
        warnedNotKept = true;
        setNotice("It will be gone when this page closes — this browser cannot keep sounds between visits.");
      } else if (noticeEl?.textContent) {
        setNotice("");
        lastStandInNotice = "";
      }
    } catch (error) {
      if (!disposed) setNotice(errorMessage(error));
    }
  };

  const addFileList = async (files: Iterable<File>, audioOnly: boolean): Promise<void> => {
    for (const file of files) {
      if (audioOnly && !isAudioFile(file)) continue;
      try {
        await addBytes(file.name, await file.arrayBuffer(), "file");
      } catch (error) {
        if (!disposed) setNotice(errorMessage(error));
      }
    }
  };

  const handleUse = (sound: OwnSound): void => {
    const edit = insertOwnUse(host.getCode(), host.getSelection(), sound);
    if (edit.next.length > MAX_SOURCE_CHARS) {
      setNotice(`"${sound.name}" does not fit inside the code limit — try shorter code.`);
      return;
    }
    host.applyEdit({ from: edit.from, to: edit.to, insert: edit.insert, selectEnd: true });
  };

  const handleCarry = (sound: OwnSound): void => {
    if (!api) return;
    const code = host.getCode(), room = carryRoom(code, sound.name);
    const carried = room > 0 ? api.carry(sound.name, room, { tuned: isTunedForOwn(code, sound.name) }) : null;
    if (!carried) {
      setNotice(`"${sound.name}" is too long to carry in the code — try a shorter sound.`);
      return;
    }
    const next = applyCarryLine(code, sound.name, carried.line);
    if (next.length > MAX_SOURCE_CHARS) {
      setNotice(`"${sound.name}" does not fit inside the code limit — try a shorter sound.`);
      return;
    }
    host.applyEdit({ from: 0, to: code.length, insert: next, selectEnd: false });
    const kb = Math.max(1, Math.round(carried.line.length / 1024));
    setNotice(
      `Carried "${sound.name}" in the code (~${kb} kB). It travels with the code: in a live session the AI reads it too, and share links carry it. Delete that line to take it out.`,
    );
    host.reportToModel(formatCarryReport(sound.name, carried.line.length));
  };

  const handleRemove = async (name: string): Promise<void> => {
    if (!api || disposed) return;
    const index = api.list().findIndex((s) => s.name === name);
    try {
      const wasRestoring = restoring;
      await api.remove(name);
      if (disposed) return;
      if (wasRestoring) noteRemoved(name);
    } catch (error) {
      if (!disposed) setNotice(errorMessage(error));
      return;
    }
    const rows = shelfEl?.querySelectorAll<HTMLElement>("li[data-own]");
    (rows?.[Math.min(index, rows.length - 1)]?.querySelector<HTMLButtonElement>(".own-remove") ?? loadBtn)?.focus();
  };

  const handleRecordClick = async (): Promise<void> => {
    if (!api || disposed) return;
    if (recordingAbort) { recordingAbort.abort(); return; }
    if (recordingBusy) return;
    const controller = (recordingAbort = new AbortController());
    recordingBusy = true;
    if (recordBtn) { recordBtn.textContent = "Stop"; recordBtn.setAttribute("aria-pressed", "true"); }
    if (meterEl) meterEl.hidden = false;
    setLevel(0);
    try {
      const bytes = await api.listen({ seconds: RECORD_SECONDS, onLevel: setLevel, until: controller.signal });
      recordingAbort = null;
      await addBytes(recordingTitle(), bytes, "microphone");
    } catch (error) {
      if (!disposed) setNotice(errorMessage(error));
    } finally {
      recordingAbort = null;
      recordingBusy = false;
      setLevel(0);
      if (meterEl) meterEl.hidden = true;
      if (recordBtn) { recordBtn.textContent = "Record a sound"; recordBtn.setAttribute("aria-pressed", "false"); }
    }
  };

  if (!host.watchPage) {
    fileInput = el("input", { id: "own-file", attrs: { type: "file", accept: "audio/*,.wav,.mp3,.m4a,.ogg,.flac", hidden: true } });
    fileInput.addEventListener("change", () => {
      const files = fileInput?.files ? Array.from(fileInput.files) : [];
      if (fileInput) fileInput.value = "";
      if (files.length) void addFileList(files, false);
    });
    loadBtn = makePress("Load a sound", "own-load", "Choose an audio file from this device");
    loadBtn.addEventListener("click", () => fileInput?.click());
    recordBtn = makePress("Record a sound", "own-record", "Record up to 8 seconds from the microphone");
    recordBtn.hidden = true;
    recordBtn.setAttribute("aria-pressed", "false");
    recordBtn.addEventListener("click", () => void handleRecordClick());
    levelEl = el("span", { id: "own-level" });
    meterEl = el("span", { className: "own-meter", attrs: { hidden: true, "aria-hidden": "true" } }, levelEl);
    shelfEl = el("ul", { id: "own-shelf", className: "own-shelf" });
    hintEl = el("p", { className: "own-hint mono" });
    countEl = el("span", { className: "own-count mono" });
    detailsEl = el(
      "details",
      { id: "own-sounds", className: "own-sounds" },
      el("summary", { className: "own-summary" }, "your own sounds", countEl),
      el("div", { className: "own-actions" }, fileInput, loadBtn, recordBtn, meterEl),
      shelfEl,
      hintEl,
    );
    noticeEl = el("p", { id: "own-notice", className: "own-notice mono", attrs: { role: "status", "aria-live": "polite" } });
    host.mount.replaceChildren(detailsEl, noticeEl);

    const hasAudioDrag = (dt: DataTransfer | null): boolean =>
      Boolean(dt && (dt.items?.length
        ? Array.from(dt.items).some((item) => item.kind === "file" && (!item.type || item.type.startsWith("audio/")))
        : dt.files?.length && Array.from(dt.files).some(isAudioFile)));
    const setDrop = (on: boolean) => void host.dropTarget.classList.toggle("own-drop", on);
    const onEnter = (e: DragEvent) => { if (api && hasAudioDrag(e.dataTransfer)) { dragDepth++; setDrop(true); } };
    const onOver = (e: DragEvent) => {
      if (!api || !hasAudioDrag(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      setDrop(true);
    };
    const onLeave = () => { if ((dragDepth = Math.max(0, dragDepth - 1)) === 0) setDrop(false); };
    const onDrop = (e: DragEvent) => {
      dragDepth = 0;
      setDrop(false);
      if (!api) return;
      const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files).filter(isAudioFile) : [];
      if (!files.length) return;
      e.preventDefault();
      void addFileList(files, true);
    };
    for (const [ev, fn] of [["dragenter", onEnter], ["dragover", onOver], ["dragleave", onLeave], ["drop", onDrop]] as const) {
      host.dropTarget.addEventListener(ev, fn as EventListener);
      cleanups.push(() => host.dropTarget.removeEventListener(ev, fn as EventListener));
    }
    cleanups.push(() => setDrop(false));
  }

  return {
    attach(nextApi: OwnSoundsApi): void {
      if (disposed) return;
      finishRestore?.();
      finishRestore = null;
      unsubscribe?.();
      api = nextApi;
      prevSounds = new Map(api.list().map((s) => [s.name, s]));
      unsubscribe = api.onChange(syncFromApi);
      repaint();
      restoring = true;
      const settled = api.restore().catch(() => [] as OwnSound[]).then(() => {
        if (api === nextApi) restoring = false;
        if (api === nextApi && !disposed) {
          prevSounds = new Map(api.list().map((s) => [s.name, s]));
          repaint();
          host.onSessionSounds(toSessionSounds(api.list()));
        }
      });
      let timeout: ReturnType<typeof setTimeout> | undefined;
      restorePromise = Promise.race([
        settled,
        new Promise<void>((resolve) => {
          const done = () => {
            if (api === nextApi) restoring = false;
            resolve();
          };
          finishRestore = done;
          timeout = setTimeout(done, restoreTimeoutMs);
        }),
      ]).finally(() => { if (timeout !== undefined) clearTimeout(timeout); });
    },

    async prepareFor(code: string): Promise<void> {
      if (!api || disposed) return;
      await restorePromise;
      const current = api;
      if (!current || disposed) return;
      const names = findOwnNames(code), sentence = names.length ? current.standIn(names) : null;
      if (sentence) {
        if (sentence !== lastStandInNotice) setNotice((lastStandInNotice = sentence));
      } else if (lastStandInNotice) {
        if (noticeEl?.textContent === lastStandInNotice) setNotice("");
        lastStandInNotice = "";
      }
    },

    reportNote: (code: string) => formatOwnSoundsNote(api ? api.list() : [], code),
    sessionSounds: () => (api ? toSessionSounds(api.list()) : []),

    dispose(): void {
      disposed = true;
      recordingAbort?.abort();
      recordingAbort = null;
      cancelReportTimer();
      unsubscribe?.();
      unsubscribe = null;
      for (const cleanup of cleanups.splice(0)) cleanup();
      api = null;
      finishRestore?.();
      finishRestore = null;
    },
  };
}
