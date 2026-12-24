/**
 * @file The engine's markup → a page we made ourselves.
 *
 * ABC arrives in links from strangers, and the engine pastes parts of it into its
 * markup. So its SVG is parsed where nothing runs, and a new page is built from the
 * few elements and attributes real music uses. Nothing else is carried over, and
 * the result is never a string again. Music symbols become shapes, so the page needs
 * no font, and its style is in page.css.
 */
import { GLYPHS } from "./glyphs.js";

const SVG = "http://www.w3.org/2000/svg";
const MUSIC_SIZE = 24;

const NUMBERS = /^[-+\d.,\s]+$/;
const PAINT = /^(#[\da-f]{3,8}|[a-z]+|rgba?\([\d.,%\s]+\))$/i;
const ALLOWED: Record<string, RegExp> = {
  x: NUMBERS, y: NUMBERS, dy: NUMBERS, viewBox: NUMBERS, textLength: NUMBERS, "stroke-width": NUMBERS, "stroke-dasharray": NUMBERS,
  width: /^[\d.]+(px|%)?$/, height: /^[\d.]+(px|%)?$/, d: /^[-+\d.,\seMmLlHhVvCcSsQqTtAaZz]+$/,
  transform: /^((translate|scale|rotate|skewX)\([-+\d.,\s]+\)\s*)+$/,
  fill: PAINT, stroke: PAINT, color: PAINT, "text-anchor": /^(start|middle|end)$/, lengthAdjust: /^\w+$/,
};
/** The HTML parser keeps SVG's capitals; these are the elements music is made of. */
const ELEMENTS = new Set(["svg", "g", "path", "text", "tspan", "rect"]);
/** Line widths and the like, all defined in page.css. Everything else in a class is dropped. */
const LINES = /^(stroke|box|b(th)?W|sl(th|tn)?W|sldW|sW|d[A-Z]?W)$/;

interface Font {
  size: number;
  music: boolean;
  /** The engine's face for whatever is not words to sing or to read: chord symbols and directions. */
  sans: boolean;
  italic: boolean;
}
/** How a text is set: a chord symbol in the mono face, everything else in the text face, a direction leaning. Nothing is bold: neither face is. */
interface Face { kind: "chord" | "word" | null; size: number; italic: boolean }
const CHORD = /^[A-G][#b♯♭]?(maj|min|m|dim|aug|sus|add|[\d()/+°ø-]|[A-G][#b♯♭]?)*$/;
function faceOf(text: string, { sans, size, italic }: Font): Face {
  if (!sans) return { kind: null, size, italic };
  return CHORD.test(text.trim()) ? { kind: "chord", size: size * 0.875, italic: false } : { kind: "word", size: size * 1.08, italic: true };
}

/** `.f3{font:italic 12.0px text,serif}`, the only part of its style sheets we read. */
function fontsIn(styles: string, fonts: Map<string, Font>): void {
  for (const [, name, words, size, family] of styles.matchAll(/\.(f\d+)\w*\{font:([a-z ]*?)([\d.]+)px ([^}]*)\}/g))
    fonts.set(name!, { size: Number(size), music: /^music/.test(family!), sans: /sans/.test(family!), italic: /italic|oblique/.test(words!) });
}

/** Noteheads, accidentals and rests: what is a note, among all that is printed near it. */
const isOfNote = (code: number) => (code >= 0xe0a0 && code <= 0xe0ff) || (code >= 0xe260 && code <= 0xe2ff) || (code >= 0xe4e0 && code <= 0xe4ff);
const ofNotes = new WeakSet<Element>();
/** A music symbol, its origin at (x, y). */
function glyph(code: string, x: number, y: number, size: number): SVGElement | null {
  const point = code.codePointAt(0)!;
  const outline = GLYPHS[point.toString(16)]?.[1];
  if (!outline) return null;
  const shape = document.createElementNS(SVG, "path");
  if (isOfNote(point)) ofNotes.add(shape);
  if (point >= 0xe520 && point <= 0xe54f) shape.setAttribute("class", "loud");
  shape.setAttribute("d", outline);
  shape.setAttribute("transform", `translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${size / 1000})`);
  return shape;
}
const advance = (code: string, size: number) => ((GLYPHS[code.codePointAt(0)!.toString(16)]?.[0] ?? 0) * size) / 1000;

let ruler: CanvasRenderingContext2D | null | undefined;
let families = { text: "", mono: "" };
/** The faces page.css sets words in, asked of the page itself. */
function readFamilies(): void {
  const style = getComputedStyle(document.documentElement);
  families = { text: style.getPropertyValue("--text") || "serif", mono: style.getPropertyValue("--mono") || "monospace" };
}
function widthOf(text: string, { kind, size, italic }: Face): number {
  ruler ??= document.createElement("canvas").getContext("2d");
  if (!ruler) return text.length * size * 0.5;
  ruler.font = `${italic ? "italic " : ""}${size}px ${kind === "chord" ? families.mono : families.text}`;
  return ruler.measureText(text).width;
}

export interface Page {
  /** One per line of music, and one for each block of text. */
  lines: SVGSVGElement[];
  /** By the note's `id`: the box over it and its noteheads. */
  notes: Map<number, SVGElement[]>;
}

export function buildPage(markup: string[]): Page {
  readFamilies();
  const fonts = new Map<string, Font>();
  const notes: Page["notes"] = new Map();
  /** Shapes the engine draws once and refers to by name, a staff for instance, sometimes from another line. */
  const named = new Map<string, Element>();
  const plain: Font = { size: 16, music: false, sans: false, italic: false };

  const fontOf = (from: Element, inherited: Font): Font => {
    const own = [...from.classList].map((c) => fonts.get(c)).find(Boolean) ?? inherited;
    const size = /font-size:([\d.]+)px/.exec(from.getAttribute("style") ?? "")?.[1];
    return size ? { ...own, size: Number(size) } : own;
  };

  const copyAttributes = (from: Element, to: SVGElement) => {
    for (const { name, value } of from.attributes) if (ALLOWED[name]?.test(value)) to.setAttribute(name, value);
    const lines = [...from.classList].filter((c) => LINES.test(c));
    if (lines.length) to.setAttribute("class", lines.join(" "));
  };
  const dress = (text: SVGElement, { kind, size, italic }: Face) => {
    text.setAttribute("font-size", String(+size.toFixed(2)));
    if (kind) text.setAttribute("class", kind);
    text.setAttribute("font-style", italic ? "italic" : "normal");
  };

  /** Symbols at the places listed: `<text x="1,2,3" y="4,5,6">abc</text>`. */
  const symbols = (from: Element, to: Element, font: Font) => {
    const [xs, ys] = ["x", "y"].map((name) => (from.getAttribute(name) ?? "0").split(",").map(Number)) as [number[], number[]];
    const codes = [...(from.textContent ?? "")].filter((c) => c !== "\n");
    const anchor = from.getAttribute("text-anchor");
    const width = codes.reduce((sum, c) => sum + advance(c, font.size), 0);
    let [x, y] = [0, 0];
    codes.forEach((code, i) => {
      x = xs[i] ?? x;
      y = ys[i] ?? y;
      if (i === 0) x -= anchor === "middle" ? width / 2 : anchor === "end" ? width : 0;
      const shape = Number.isFinite(x + y) ? glyph(code, x, y, font.size) : null;
      if (shape) {
        if (from.hasAttribute("transform") && ALLOWED.transform!.test(from.getAttribute("transform")!)) {
          const turned = document.createElementNS(SVG, "g");
          turned.setAttribute("transform", from.getAttribute("transform")!);
          turned.append(shape);
          to.append(turned);
        } else to.append(shape);
      }
      x += advance(code, font.size);
    });
  };

  /** Words with a symbol among them, as in "♩ = 100": measured and set piece by piece. */
  const mixture = (from: Element, to: Element, font: Font) => {
    const pieces: { text: string; font: Font }[] = [];
    const gather = (node: Node, inherited: Font) => {
      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) pieces.push({ text: child.textContent!.replace(/\s+/g, " ").replace(/^ \. ?/, ". "), font: inherited });
        else if (child instanceof Element) gather(child, fontOf(child, inherited));
      }
    };
    gather(from, font);
    const wide = pieces.map((p) => (p.font.music ? [...p.text].reduce((sum, c) => sum + advance(c, p.font.size), 0) : widthOf(p.text, faceOf(p.text, p.font))));
    const total = wide.reduce((a, b) => a + b, 0);
    const anchor = from.getAttribute("text-anchor");
    let x = parseFloat(from.getAttribute("x") ?? "0") - (anchor === "middle" ? total / 2 : anchor === "end" ? total : 0);
    const y = parseFloat(from.getAttribute("y") ?? "0");
    if (!Number.isFinite(x + y)) return;
    pieces.forEach((piece, i) => {
      if (piece.font.music) {
        let at = x;
        for (const code of piece.text) {
          const shape = glyph(code, at, y - 1, piece.font.size);
          if (shape) to.append(shape);
          at += advance(code, piece.font.size);
        }
      } else if (piece.text.trim()) {
        const text = document.createElementNS(SVG, "text");
        text.setAttribute("x", x.toFixed(1));
        text.setAttribute("y", String(y));
        dress(text, faceOf(piece.text, piece.font));
        text.textContent = piece.text;
        to.append(text);
      }
      x += wide[i]!;
    });
  };

  const copy = (from: Element, to: Element, inherited: Font) => {
    for (const node of from.children) {
      const tag = node.localName;
      if (tag === "style") { fontsIn(node.textContent ?? "", fonts); continue; }
      if (node.namespaceURI !== SVG) continue;
      const font = fontOf(node, inherited);
      if (tag === "defs") {
        for (const shape of node.children) if (shape.id) named.set(shape.id, shape);
        continue;
      }
      if (tag === "use") {
        const shape = named.get((node.getAttribute("xlink:href") ?? node.getAttribute("href") ?? "").slice(1));
        // A name inside a named shape is not followed, so nothing can refer to itself.
        if (!shape || shape.localName === "use" || shape.querySelector("use")) continue;
        const placed = document.createElementNS(SVG, "g");
        const [x, y] = ["x", "y"].map((name) => Number(node.getAttribute(name) ?? 0));
        if (Number.isFinite(x! + y!) && (x || y)) placed.setAttribute("transform", `translate(${x},${y})`);
        const only = document.createElementNS(SVG, "g");
        only.append(shape.cloneNode(true));
        copy(only, placed, font);
        to.append(placed);
        continue;
      }
      if (!ELEMENTS.has(tag)) continue;
      if (tag === "text") {
        if (font.music && !node.children.length) { symbols(node, to, font); continue; }
        if ([...node.querySelectorAll("tspan")].some((t) => fontOf(t, font).music)) { mixture(node, to, font); continue; }
        const text = document.createElementNS(SVG, "text");
        copyAttributes(node, text);
        dress(text, faceOf(node.textContent ?? "", font));
        words(node, text, font);
        to.append(text);
        continue;
      }
      if (node.id) named.set(node.id, node);
      const made = document.createElementNS(SVG, tag);
      copyAttributes(node, made);
      const id = tag === "rect" && /^n(\d+)$/.exec(node.getAttribute("class") ?? "")?.[1];
      if (id) {
        made.dataset.note = id;
        made.dataset.at = String(Number(node.getAttribute("data-at")) || 0);
        notes.set(Number(id), [...(notes.get(Number(id)) ?? []), made]);
      }
      copy(node, made, font);
      to.append(made);
    }
  };
  const words = (from: Element, to: SVGElement, font: Font) => {
    for (const node of from.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) to.append(node.textContent!);
      else if (node instanceof Element && node.localName === "tspan") {
        const span = document.createElementNS(SVG, "tspan");
        copyAttributes(node, span);
        dress(span, faceOf(node.textContent ?? "", fontOf(node, font)));
        words(node, span, fontOf(node, font));
        to.append(span);
      }
    }
  };

  const lines = markup.flatMap((text) => {
    const page = new DOMParser().parseFromString(text, "text/html");
    return [...page.querySelectorAll("svg")].filter((svg) => !svg.parentElement?.closest("svg")).map((from) => {
      for (const style of from.querySelectorAll("style")) fontsIn(style.textContent ?? "", fonts);
      const svg = document.createElementNS(SVG, "svg");
      copyAttributes(from, svg);
      svg.setAttribute("fill", "currentColor");
      copy(from, svg, fontOf(from, { ...plain, music: true, size: MUSIC_SIZE }));
      claimHeads(svg, notes);
      keepIn(svg);
      return svg;
    });
  });
  return { lines, notes };
}

/**
 * The engine places words by letter widths of its own; the font that is here may be
 * wider. Words that would leave the page move in, and shrink if they are longer than it.
 */
function keepIn(svg: SVGSVGElement): void {
  const across = Number(svg.getAttribute("viewBox")?.split(/[\s,]+/)[2]);
  if (!across) return;
  for (const text of svg.querySelectorAll("text")) {
    let [left, scale] = [0, 1];
    for (let g = text.parentElement; g && g !== (svg as Element); g = g.parentElement) {
      const [, x, s] = /^translate\(\s*(-?[\d.]+)[^)]*\)(?:\s*scale\(([\d.]+)\))?$/.exec(g.getAttribute("transform") ?? "translate(0)") ?? [];
      left = Number(x) + left * Number(s ?? 1);
      scale *= Number(s ?? 1);
    }
    const x = Number(text.getAttribute("x"));
    const size = Number(text.getAttribute("font-size"));
    if (!Number.isFinite(left + x) || text.hasAttribute("transform") || text.querySelector("tspan")) continue;
    const kind = text.classList.contains("chord") ? "chord" : null;
    let wide = scale * widthOf(text.textContent!, { kind, size, italic: text.getAttribute("font-style") === "italic" });
    if (wide > across) {
      text.setAttribute("font-size", ((size * across) / wide).toFixed(2));
      wide = across;
    }
    const anchor = text.getAttribute("text-anchor");
    const starts = left + scale * x - (anchor === "middle" ? wide / 2 : anchor === "end" ? wide : 0);
    const by = Math.max(0, Math.min(starts, across - wide)) - starts;
    if (Math.abs(by) > 0.05) text.setAttribute("x", (x + by / scale).toFixed(1));
  }
}

/** Its heads, and the accidentals before them, light up with a note. Each belongs to the nearest box it lies under. */
function claimHeads(svg: SVGSVGElement, notes: Page["notes"]): void {
  const boxes = [...svg.querySelectorAll<SVGElement>(":scope > rect[data-note]")].map((box) => {
    const [x, y, h] = ["x", "y", "height"].map((name) => Number(box.getAttribute(name))) as [number, number, number];
    // A head's origin is its left edge.
    return { parts: notes.get(Number(box.dataset.note))!, x, head: x + Number(box.dataset.at) - 3.7, top: y - 1, bottom: y + h + 1 };
  });
  const shapes = [...svg.querySelectorAll<SVGElement>(":scope > path[transform]")].filter((shape) => ofNotes.has(shape)).flatMap((shape) => {
    const [, x, y] = /^translate\(([-\d.]+),([-\d.]+)\)/.exec(shape.getAttribute("transform")!) ?? [];
    return x ? [{ shape, x: Number(x), y: Number(y) }] : [];
  });
  const claim = (among: typeof boxes, room: number) => {
    for (const { shape, x, y } of shapes) {
      const over = among.filter((b) => x >= b.x - room && x <= b.head + 8.2 && y >= b.top && y <= b.bottom);
      if (over.length) over.reduce((a, b) => (Math.abs(b.head - x) < Math.abs(a.head - x) ? b : a)).parts.push(shape);
    }
  };
  claim(boxes, 1);
  // A head moved aside for another voice stands just left of its box.
  claim(boxes.filter((b) => b.parts.length < 2), 7);
}
