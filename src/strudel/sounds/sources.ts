/**
 * @file Who made the sounds, and what they allow. Read at the source on 23 December 2026, the text and not only
 * the tag. What is on the shelf was cut, made equally loud and put in tune by us (scripts/sounds/cut.py).
 * A sound without a licence plays, as it always has; it is never put forward before one that has.
 */

import works from "./works.json" with { type: "json" };

export interface Source {
  /** What it is, for somebody who sees its name for the first time. */
  title: string;
  by: string;
  /** Who that is in half a line, where it is more than a name. */
  short?: string;
  /** As its maker gives it; null where nobody has said. */
  licence: string | null;
  /** The same for machines, where SPDX has a name for it. */
  spdx?: string;
  link: string;
  /** The sentence itself that allows it, word for word, and where it stands. A tag beside a recording has been wrong before. */
  says?: string;
  where?: string;
  /** The licence asks for the maker's name wherever the sound goes. */
  credit?: boolean;
  /** In what words its maker wants to be credited, where they said so. */
  asks?: string;
  /** What is to be known about it besides. */
  note?: string;
}

export const SOURCES = {
  shelf: {
    title: "Music Studio's own sounds", by: "Music Studio", licence: "CC0 1.0", spdx: "CC0-1.0", link: "https://github.com/linxule/mcp-music-studio/tree/main/scripts/sounds",
    says: "They are given to everybody under CC0 1.0: use them in anything, for money or not, no credit needed.",
    where: "https://github.com/linxule/mcp-music-studio/blob/main/worker/static/sounds/1/LICENSE",
    note: "Computed, nobody's recording is in them. Use them in anything, no credit needed. That is for the sounds; the scripts that compute them are AGPL-3.0-or-later like the rest of the code.",
  },
  // What the shelf is cut from: one entry for each work that scripts/sounds/get.py fetches, under the name of its folder.
  ...works,
  studio: {
    title: "Recorded instruments of Music Studio", by: "Lawrence Fritts, University of Iowa; Versilian Studios (Sam Gossner)", short: "the University of Iowa and Versilian Studios", licence: "free for any use; CC0 1.0",
    link: "https://theremin.music.uiowa.edu/MIS.html",
  },
  vcsl: { title: "Versilian Community Sample Library", by: "Versilian Studios (Sam Gossner)", short: "Versilian Studios", licence: "CC0 1.0", spdx: "CC0-1.0", link: "https://github.com/sgossner/VCSL" },
  uzu: {
    title: "uzu-drumkit", by: "Mot4i, Switch Angel, Ludens", short: "Mot4i, Switch Angel and Ludens", licence: "Unlicense", spdx: "Unlicense", link: "https://github.com/tidalcycles/uzu-drumkit",
  },
  amen: {
    title: "\"Amen, Brother\" by The Winstons (1969)", by: "The Winstons", licence: null, link: "https://github.com/tidalcycles/uzu-drumkit/tree/main/brk",
    note: "The break of the record. It lies in uzu-drumkit, under a licence that only The Winstons could have given.",
  },
  piano: { title: "Salamander Grand Piano", by: "Alexander Holm", licence: "CC BY 3.0", spdx: "CC-BY-3.0", link: "https://archive.org/details/SalamanderGrandPianoV3", credit: true },
  mridangam: { title: "Mridangam samples", by: "Arthur Carabott, played by Harishankar V Menon", short: "Arthur Carabott and Harishankar V Menon", licence: "CC BY-SA 4.0", spdx: "CC-BY-SA-4.0", link: "https://github.com/yaxu/mrid", credit: true },
  synth: { title: "Strudel's own synthesisers", by: "the makers of Strudel", licence: "no recording", link: "https://strudel.cc/learn/synths/" },
  fluid: { title: "FluidR3 GM soundfont", by: "Frank Wen", licence: "MIT", spdx: "MIT", link: "https://github.com/Jacalz/fluid-soundfont/blob/master/original-files/COPYING", credit: true },
  generaluser: {
    title: "GeneralUser GS soundfont", by: "S. Christian Collins", licence: "its own: free for music, private or commercial", link: "https://schristiancollins.com/generaluser",
    note: "Its maker is not sure of the origin of every sample, and says so.",
  },
  gm: {
    title: "General MIDI soundfonts, collected as WebAudioFont", by: "several", licence: null, link: "https://github.com/felixroos/webaudiofontdata",
    note: "Aspirin, JCLive, Chaos and a few single instruments: nobody states their terms. Of most instruments there is a variant from one of the two that do.",
  },
  machines: {
    title: "tidal-drum-machines", by: "unknown", licence: null, link: "https://github.com/geikha/tidal-drum-machines/issues/2",
    note: "Collected from links in music forums; its keeper knows of no copyrighted pack in it, and cannot be sure.",
  },
  dirt: { title: "Dirt-Samples", by: "mostly unknown", licence: null, link: "https://github.com/tidalcycles/Dirt-Samples/issues/19" },
  kahn: {
    title: "Numbers 0-20", by: "Tim Kahn", licence: "CC BY 4.0", spdx: "CC-BY-4.0", link: "https://freesound.org/people/tim.kahn/packs/4372/", credit: true,
    says: "Attribution 4.0: https://creativecommons.org/licenses/by/4.0/", where: "https://github.com/tidalcycles/Dirt-Samples/blob/master/num/_readme_and_license.txt",
    note: "Dirt-Samples has them twice, and the licence lies beside the others, in `num`: compared wave by wave, they are the same recordings.",
  },
} as const satisfies Record<string, Source>;

export type SourceId = keyof typeof SOURCES;
export const sourceOf = (id: SourceId): Source => SOURCES[id];
