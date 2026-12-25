/**
 * @file A strip of our own under a line of Strudel's editor.
 *
 * Strudel's own `updateWidgets` will not do: it places a widget BEFORE the end of its line,
 * which opens an empty line under it for the caret, and every evaluation throws away what it
 * did not put there itself.
 *
 * What may be done here was found by trying: scripts/verify-lanes.mjs does the same keys in an
 * editor with strips and in one without.
 *
 * A strip remembers the characters it is about, not a line. Whatever is typed, it stays under
 * the line where they end, and it goes when they are gone.
 */

import { readJs } from "../shared/js";
import type { CodeMirror } from "../strudel/engine";
import type { Range } from "./code";
import type { Edit } from "./mute";
import { SEAMS } from "./seams";

export interface Strip {
  id: string;
  /** The characters it belongs to: from the first, up to but not including `to`. */
  from: number;
  to: number;
  el: HTMLElement;
  /** Its height in px, for the lines that are out of sight. */
  height: number;
  /** What to change in the code when it is pressed; it moves with the text around it. */
  edit: Edit | null;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- the engine gives no types for them */

/** What sounds, for the style sheet: `::highlight(sounding)`. */
const SOUNDING = "sounding";

export interface Strips {
  /** Put these under their lines, and take away what was there. `code` is the text that plays. */
  set(strips: readonly Strip[], code: string): void;
  /** Light these characters of the text that plays, wherever they stand by now. Nothing in the editor is touched for it. */
  light(places: readonly Range[]): void;
  /** Where they are now, after whatever has been typed. */
  now(): readonly Strip[];
  /** A strip's height has changed. */
  measure(): void;
}

/** `covered`: what of the page's edges lies over the code, in px, so that the caret is never brought there. */
export function stripsIn(view: any, { StateField, StateEffect, Decoration, WidgetType, EditorView }: CodeMirror, covered: () => { top: number; bottom: number } = () => ({ top: 0, bottom: 0 })): Strips {

  class StripWidget extends WidgetType {
    constructor(readonly strip: Strip) { super(); }
    eq(other: StripWidget) { return other.strip.el === this.strip.el; }
    /** A box of its own each time it is asked: CodeMirror keeps its books on the element, and one that comes twice confuses them. */
    toDOM() {
      const box = document.createElement("div");
      box.append(this.strip.el);
      return box;
    }
    get estimatedHeight() { return this.strip.height; }
    /** What is pressed in a strip is the strip's own. */
    ignoreEvent() { return true; }
  }

  const under = (doc: any, strips: readonly Strip[]) =>
    Decoration.set(strips.map((strip) => Decoration.widget({ widget: new StripWidget(strip), block: true, side: 1 }).range(doc.lineAt(strip.to).to)), true);

  interface Value {
    strips: readonly Strip[];
    drawn: unknown;
    /** What has been typed since the text that plays: CodeMirror's own record of it. */
    since: any;
  }
  const put = StateEffect.define();
  const field = StateField.define({
    create: (): Value => ({ strips: [], drawn: Decoration.none, since: null }),
    update(value: Value, tr: any): Value {
      let { strips, since } = value;
      if (tr.docChanged) {
        since = since ? since.composeDesc(tr.changes.desc) : tr.changes.desc;
        strips = strips
          .map((s) => ({ ...s, from: tr.changes.mapPos(s.from, 1), to: tr.changes.mapPos(s.to, -1), edit: s.edit && { ...s.edit, from: tr.changes.mapPos(s.edit.from, 1), to: tr.changes.mapPos(s.edit.to, -1) } }))
          .filter((s) => s.from < s.to);
      }
      for (const effect of tr.effects) {
        if (!effect.is(put)) continue;
        strips = (effect.value.strips as Strip[]).filter((s) => s.from < s.to && s.to <= tr.newDoc.length);
        if (tr.newDoc.toString() === effect.value.code) since = null;
      }
      return strips === value.strips && since === value.since ? value : { strips, since, drawn: strips === value.strips ? value.drawn : under(tr.newDoc, strips) };
    },
    provide: (f: unknown) => EditorView.decorations.from(f, (value: any) => value.drawn),
  });

  /** What the author says beside the code is set quieter than the code. And a long chain of calls may break where the next one begins. */
  const asides = (doc: any) => {
    const text: string = doc.toString(), marks: unknown[] = [];
    let at = 0;
    const seams = (to: number) => { for (const m of text.slice(at, to).matchAll(SEAMS)) marks.push(Decoration.mark({ class: "seam" }).range(at + m.index, at + m.index + 1)); };
    for (const { from, to } of readJs(text).notCode) {
      seams(from);
      if (/^\/[/*]/.test(text.slice(from, from + 2))) marks.push(Decoration.mark({ class: "aside" }).range(from, to));
      at = to;
    }
    seams(text.length);
    return Decoration.set(marks, true);
  };
  const quiet = StateField.define({
    create: (state: any) => asides(state.doc),
    update: (value: unknown, tr: any) => (tr.docChanged ? asides(tr.newDoc) : value),
    provide: (f: unknown) => EditorView.decorations.from(f),
  });

  /**
   * Typing over a selection. Where a strip is in it or beside it, Safari deletes the strip
   * itself and loses a line end or makes one, so the letter is put in here, past the same
   * handlers CodeMirror asks (a quote typed over a selection goes round it).
   */
  const typeOver = EditorView.domEventHandlers({
    beforeinput(event: InputEvent, v: any) {
      const { from, to } = v.state.selection.main;
      const text = event.data;
      if (event.inputType !== "insertText" || !text || event.isComposing || from === to || v.state.readOnly || v.state.selection.ranges.length > 1) return false;
      if (!v.state.field(field).strips.length) return false;
      const insert = () => v.state.update(v.state.replaceSelection(text), { userEvent: "input.type", scrollIntoView: true });
      if (!v.state.facet(EditorView.inputHandler).some((handle: any) => handle(v, from, to, text, insert))) v.dispatch(insert());
      event.preventDefault();
      return true;
    },
  });
  view.dispatch({ effects: StateEffect.appendConfig.of([field, quiet, typeOver, EditorView.scrollMargins?.of(covered) ?? []]) });

  const { highlights } = globalThis.CSS as unknown as { highlights?: Map<string, unknown> };
  const lit = highlights && new (globalThis as any).Highlight();
  highlights?.set(SOUNDING, lit);
  return {
    set: (strips, code) => view.dispatch({ effects: put.of({ strips, code }) }),
    light(places) {
      if (!lit) return;
      const since = view.state.field(field).since, { from: top, to: foot } = view.viewport;
      lit.clear();
      for (const place of places) {
        const [from, to] = since ? [since.mapPos(place.from, 1), since.mapPos(place.to, -1)] : [place.from, place.to];
        if (from >= to || from < top || to > foot) continue;
        const [a, b] = [view.domAtPos(from), view.domAtPos(to)], range = document.createRange();
        range.setStart(a.node, a.offset);
        range.setEnd(b.node, b.offset);
        lit.add(range);
      }
    },
    now: () => view.state.field(field, false)?.strips ?? [],
    measure: () => view.requestMeasure(),
  };
}

/**
 * Put other code in the editor, changing only the lines that differ: the caret, the scroll and
 * every strip whose line is still there stay where they are.
 */
export function rewrite(view: any, code: string): void {
  const was: string = view.state.doc.toString(), next = code.replace(/\r\n?/g, "\n");
  if (was === next) return;
  const a = was.split("\n"), b = next.split("\n"), at: number[] = [0];
  for (const line of a) at.push(at.at(-1)! + line.length + 1);
  const changes = differences(a, b).map(([from, to, start, end]) => {
    // Whole lines, each with the line end before it, but for the first, which has none.
    const lines = b.slice(start, end);
    if (from > 0) return { from: at[from]! - 1, to: at[to]! - 1, insert: lines.map((l) => `\n${l}`).join("") };
    if (to < a.length) return { from: 0, to: at[to]!, insert: lines.map((l) => `${l}\n`).join("") };
    return { from: 0, to: was.length, insert: lines.join("\n") };
  });
  view.dispatch({ changes });
}

/** Where two texts differ, line by line: lines `from` up to `to` of the first are `start` up to `end` of the second. */
export function differences(a: readonly string[], b: readonly string[]): [from: number, to: number, start: number, end: number][] {
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const [n, m] = [a.length - tail - head, b.length - tail - head];
  if (!n && !m) return [];
  if (!n || !m || n * m > 250_000) return [[head, head + n, head, head + m]];
  // The longest run of lines that both have, from the end.
  const same = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) same[i]![j] = a[head + i] === b[head + j] ? same[i + 1]![j + 1]! + 1 : Math.max(same[i + 1]![j]!, same[i]![j + 1]!);
  const found: [number, number, number, number][] = [];
  for (let i = 0, j = 0; i < n || j < m; ) {
    if (i < n && j < m && a[head + i] === b[head + j]) { i++, j++; continue; }
    const [from, start] = [i, j];
    while ((i < n || j < m) && !(i < n && j < m && a[head + i] === b[head + j])) j >= m || (i < n && same[i + 1]![j]! >= same[i]![j + 1]!) ? i++ : j++;
    found.push([head + from, head + i, head + start, head + j]);
  }
  return found;
}
