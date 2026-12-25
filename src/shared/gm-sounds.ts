/** @file What Strudel calls the General MIDI instruments. Its own file, so that a widget can have the names without the converter. */

/**
 * GM program number → Strudel soundfont name, indexed by program (0–127).
 *
 * ABC's `%%MIDI program 73` and Strudel's `gm_flute` name the same instrument;
 * without this table a flute part converted to a piano with nothing said about
 * it. The names are Strudel's own spellings — several differ from the GM
 * caption (program 0 is `gm_piano`, not `gm_acoustic_grand_piano`; 4 is
 * `gm_epiano1`; 23 is `gm_bandoneon`) — and a test checks every one of them
 * against the pinned REPL bundle's sound list.
 */
export { GM_PROGRAM_SOUNDS } from "../core/gm-catalog.js";
