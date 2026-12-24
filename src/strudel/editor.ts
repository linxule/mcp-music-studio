/**
 * @file The text of a pattern: CodeMirror with what Strudel's own editor puts in it, without its
 * Vim and Emacs and the 600 KB of reference that its completions read.
 */
import { closeBrackets } from "@codemirror/autocomplete";
import { redo } from "@codemirror/commands";
import { javascript, javascriptLanguage } from "@codemirror/lang-javascript";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Annotation, Compartment, EditorState, Prec, StateEffect, StateField } from "@codemirror/state";
import { Decoration, drawSelection, EditorView, keymap, lineNumbers, WidgetType } from "@codemirror/view";
import { basicSetup } from "@strudel/codemirror/basicSetup.mjs";
import { flash, flashField } from "@strudel/codemirror/flash.mjs";
import { highlightExtension, highlightMiniLocations, updateMiniLocations } from "@strudel/codemirror/highlight.mjs";
import { sliderPlugin, updateSliderWidgets } from "@strudel/codemirror/slider.mjs";
import { activateTheme, initTheme, theme } from "@strudel/codemirror/themes.mjs";
import { updateWidgets, widgetPlugin } from "@strudel/codemirror/widget.mjs";
import type { Editor, EditorOptions, Hap, Piece } from "./engine.js";
import type { Light } from "./player.js";
import { drawnBy } from "./run.js";

const PLAIN = "strudelTheme";
const BRACKETS = ["(", "[", "{", "'", '"', "<"];
/** On a change that was made by `code = …`, and not by a hand. */
const put = Annotation.define<true>();

export function createEditor(parent: HTMLElement, { code = "", lights = true, onChange, onEvaluate, onStop }: EditorOptions = {}, follow: (light: Light) => () => void): Editor {
  const colours = new Compartment();
  initTheme(PLAIN);
  const key = (name: string, run?: () => void) => ({ key: name, preventDefault: true, run: () => (run?.(), true) });
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: code,
      extensions: [
        colours.of(theme(PLAIN)),
        basicSetup, lineNumbers(), EditorView.lineWrapping, closeBrackets(),
        javascript(), javascriptLanguage.data.of({ closeBrackets: { brackets: BRACKETS } }), syntaxHighlighting(defaultHighlightStyle),
        drawSelection({ cursorBlinkRate: 0 }),
        sliderPlugin, widgetPlugin, flashField, Prec.highest(highlightExtension),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onChange?.(update.state.doc.toString(), !update.transactions.some((it) => it.annotation(put)));
        }),
        Prec.highest(keymap.of([
          ...["Ctrl-Enter", "Mod-Enter", "Alt-Enter"].map((name) => key(name, onEvaluate)),
          ...["Ctrl-.", "Alt-."].map((name) => key(name, onStop)),
          { key: "Ctrl-Shift-z", run: redo },
        ])),
      ],
    }),
  });

  let lit: Hap[] = [];
  const unfollow = !lights ? null : follow((haps, cycle) => {
    const now = haps.filter((hap) => hap.whole && Number(hap.whole.begin) <= cycle && Number(hap.endClipped) >= cycle);
    if (now.length === lit.length && now.every((hap, i) => hap === lit[i])) return;
    lit = now;
    highlightMiniLocations(view, cycle, now);
  });

  return {
    view,
    codemirror: { EditorView, EditorState, StateField, StateEffect, Decoration, WidgetType, Prec, keymap },
    get code() { return view.state.doc.toString(); },
    set code(text) { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, annotations: put.of(true) }); },
    show(piece: Piece | null) {
      // Somebody has typed since: its places are not places in this text.
      if (piece && piece.code !== view.state.doc.toString()) return;
      const { miniLocations, widgets } = piece ? drawnBy(piece) : { miniLocations: [], widgets: [] };
      updateSliderWidgets(view, widgets.filter((widget) => widget.type === "slider"));
      updateWidgets(view, widgets.filter((widget) => widget.type !== "slider"));
      updateMiniLocations(view, miniLocations);
    },
    flash: () => flash(view),
    theme(name) {
      view.dispatch({ effects: colours.reconfigure(theme(name)) });
      activateTheme(name);
    },
    fontSize(px) { view.dom.style.fontSize = `${px}px`; },
    dispose() {
      unfollow?.();
      view.destroy();
    },
  };
}
