# Third-party notices

Music Studio includes and uses third-party software. Their own notices and licenses
continue to apply. The build collects the license texts and metadata of every package it
bundles, and of their dependencies, in `dist/THIRD_PARTY_LICENSES.txt`; npm ships that file.
The exact dependency versions and integrity hashes are in `bun.lock` and
`worker/bun.lock`. Build tools and the Worker runtime dependencies are installed
separately under their respective licenses.
One upstream packaging exception is recorded in [LICENSES/chord-voicings.txt](LICENSES/chord-voicings.txt):
`chord-voicings@0.0.1` declares ISC but ships no standalone license notice.

## Original application

The original Sheet Music Server example is copyright 2025 Anthropic, PBC, under
the MIT license. Existing Music Studio MIT notices include copyright 2026 Xule Lin.
The complete original notice is preserved in [LICENSES/MIT.txt](LICENSES/MIT.txt).

## Strudel

The live player, the server's checks and the rendering of patterns are built with Strudel 1.4.0:
`@strudel/core`, `draw`, `hydra`, `mini`, `pattern`, `tonal` and `transpiler` 1.3.0, `@strudel/codemirror`,
`midi`, `soundfonts` and `webaudio` 1.4.0, `@strudel/edo` 0.2.0 and `superdough` 1.4.0, with the editor
packages of Strudel's own lockfile. These are AGPL-3.0-or-later.
See [Strudel's integration guidance](https://strudel.cc/technical-manual/project-start/).

Preferred source, build scripts, dependency lockfile, and contributor notices:
[Strudel source archive at ef38980b1219891f536a756d5a16a15596c106e8](https://codeberg.org/uzu/strudel/archive/ef38980b1219891f536a756d5a16a15596c106e8.tar.gz).
This is the commit of the `@strudel/repl@1.4.0`, `superdough@1.4.0` and `@strudel/core@1.3.0` tags.
The 183 module files of the 13 installed packages were compared with this archive and are the
same, byte for byte; published package manifests differ through publishing transformations.
The gitHead in npm's metadata of `core` and `pattern` is `0e26d4e741500f5bae35b023608f062a794905c2`;
it is not the same identifier as the release tag. These identifiers must not be
treated as interchangeable. When upgrading Strudel, recheck these source references.

**Modified by Music Studio, December 2026.** The build changes five files on their way into the player, by the
rules in `CHANGES` in [scripts/lib/strudel.mjs](scripts/lib/strudel.mjs), which say why:
`superdough/sampler.mjs`, `superdough/wavetable.mjs`, `superdough/superdough.mjs` and `@strudel/soundfonts/fontloader.mjs`
fetch sounds and rooms through our loader (`src/strudel/loaders.ts`), superdough also tells it of each voice, so that it can be
ended before its time (`src/strudel/voices.ts`), and `superdough/superdoughoutput.mjs` schedules
ducking ahead of time (`src/strudel/duck.ts`) and gives each room of an orbit a reverb of its own (`src/strudel/rooms.ts`,
after reverbGen.js, copyright 2014 Alan deLespinasse, Apache License 2.0, which superdough contains).
The same script builds superdough into a function that can be called more than once, and
[scripts/build-strudel.mjs](scripts/build-strudel.mjs) makes one file of all of it, `strudel-<version>-<hash>.js`, which our Worker serves and the npm package has. Strudel's `repl`,
scheduler and `<strudel-editor>` are not used: `src/strudel/` takes their place.

For the server on your own computer, `@strudel/core`, `mini`, `tonal` and `transpiler` are bundled into one script, `dist/sealed.txt`
(`scripts/build-sealed.mjs`), and run inside QuickJS. There, `fraction.js` is replaced by `src/sealed/fraction.ts`, and
`src/sealed/shorter.ts` puts shorter ways to the same results in the place of some of Strudel's functions.

Strudel's bundled dependencies retain the notices in that source tree and its package manifests.

## Other runtime software and assets

- [QuickJS](https://bellard.org/quickjs/), copyright 2017-2021 Fabrice Bellard and Charlie Gordon, as WebAssembly (`dist/quickjs.wasm`) from
  [quickjs-emscripten](https://github.com/justjake/quickjs-emscripten) 0.32.0, copyright 2019-2024 Jake Teton-Landis: both MIT
  (texts in `dist/THIRD_PARTY_LICENSES.txt`). That server runs patterns in it.
- [abc2svg 1.23.8](https://chiselapp.com/user/moinejf/repository/abc2svg), copyright 2014-2026 Jean-François Moine: LGPL-3.0-or-later. Its source is in `vendor/abc2svg/` as it was published; the build puts a counter into each of its loops (`scripts/build-engine.mjs`).
  Its unmodified source and licence texts are in [vendor/abc2svg](vendor/abc2svg/README.md); the music font it embeds is under
  the SIL Open Font License 1.1 ([text](vendor/abc2svg/OFL.txt)), and so are the outlines taken from it (`src/page/glyphs.ts`). Our adaptations are in `src/score/engine.ts`.
- The faces of the pages, embedded in them: cut down by `scripts/build-faces.py` from the [Google Fonts](https://github.com/google/fonts) copies
  and renamed "Studio Text", "Studio Title" and "Studio Mono". All under the SIL Open Font License 1.1:
  EB Garamond, copyright 2017 The EB Garamond Project Authors ([text](LICENSES/OFL-EBGaramond.txt));
  Cormorant Garamond, copyright 2015 the Cormorant Project Authors ([text](LICENSES/OFL-CormorantGaramond.txt));
  IBM Plex Mono, copyright 2017 IBM Corp. ([text](LICENSES/OFL-IBMPlexMono.txt)).
- [abcjs](https://github.com/paulrosen/abcjs), copyright 2009-2026 Paul Rosen and Gregory Dyke: MIT ([text](LICENSES/abcjs.txt)).
  It is no longer part of the application. Three tables come from it: how late each instrument of the lightweight sound bank
  speaks (`src/sound/samples.ts`), the plain chord backing for each metre (`src/score/band.ts`), and the pace of tempo words such as
  "Allegro" (`src/score/metre.ts`).
- The instruments on the Stage are drawn by our own code (`src/stage`). How they are built up and what they look like was learned from
  three MIT-licensed works ([text](LICENSES/figures.txt)): [iso-figure](https://github.com/MrBongoC/ai-iso-skill), copyright 2026 Tolga Cohce
  (flat drawings laid on a plane in space); [Colorfigures](https://april-zhu.com/colorfigures), copyright April Zhu (rounded extrusions,
  tones for each material); [Anatomy](https://github.com/wheresryan22/anatomy), copyright 2026 Ryan (paper and ink, form carried by lines).
- [MCP SDK and Apps](https://github.com/modelcontextprotocol/ext-apps): MIT; original notices are collected with installed dependencies.
- [Hydra synth 1.4.0 source](https://github.com/ojack/hydra-synth/tree/c3ba80bd82f096e0ef7a9b7022e72c04162c25c4): AGPL-3.0; loaded on request for visual presets. This is the package's recorded source revision; its upstream source and license apply.
- [Tonal](https://github.com/tonaljs/tonal): MIT; installed version recorded in the lockfile.
- Recorded instruments for sheet music (listed in `src/sound/recordings.json`). They were cut into single notes, tuned, evened out and
  encoded by `scripts/recordings/build.py`. The Worker serves them; npm does not ship them.
  - Piano, guitar, solo strings, winds, brass and mallets: the [University of Iowa Musical Instrument Samples](https://theremin.music.uiowa.edu/MIS.html),
    recorded by Lawrence Fritts and offered since 1997 to be "downloaded and used for any projects, without restrictions".
  - Harp, timpani and string sections: [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) by Versilian Studios (Sam Gossner), CC0.
- Sounds that patterns play. The player fetches them from where their makers put them; neither npm nor the Worker ships them.
  Their terms are separate from the app's license. `src/strudel/sounds/sources.ts` has the same list for the player.
  - Piano: [Salamander Grand Piano V3](https://archive.org/details/SalamanderGrandPianoV3) by Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
  - Mridangam: [samples](https://github.com/yaxu/mrid) copyright Arthur Carabott 2022, performed by Harishankar V Menon,
    [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  - Orchestral and world instruments: [VCSL](https://github.com/sgossner/VCSL) by Versilian Studios (Sam Gossner), CC0.
  - The kit that plays when none is named: [uzu-drumkit](https://github.com/tidalcycles/uzu-drumkit) by Mot4i, Switch Angel and Ludens, Unlicense. The break in it, `brk`,
    is from "Amen, Brother" by The Winstons (1969): that licence was not theirs to give.
  - Drum machines ([tidal-drum-machines](https://github.com/geikha/tidal-drum-machines)) and a few of
    [Dirt-Samples](https://github.com/tidalcycles/Dirt-Samples): neither has a license, and their keepers say that they do not know where all of it
    comes from. The spoken numbers among them were recorded by [Tim Kahn](https://freesound.org/people/tim.kahn/packs/4372/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  - General MIDI: [midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts) and
    [WebAudioFont](https://github.com/surikov/webaudiofontdata), made from several soundfonts. Two state their terms: [FluidR3 GM](https://github.com/Jacalz/fluid-soundfont/blob/master/original-files/COPYING)
    by Frank Wen, MIT, and [GeneralUser GS](https://schristiancollins.com/generaluser) by S. Christian Collins, free for music, private or commercial.
    Of the others (Aspirin, JCLive, Chaos and single instruments) nobody has stated any; the index says which variant is from which.
  - For any sample URL supplied in a pattern, its source repository says what it allows.
- The shelf: kits, instruments, places and rooms that Music Studio serves itself; npm does not ship them. `src/strudel/sounds/shelf.ts` says which is
  from whom, and the player names them under a piece that uses them. The terms were read at each source on 23 December 2026.
  - Music Studio's own: the drum machines `boom`, `punch`, `tin` and `dust`, the bass `boom_bass` and the room `chapel`. They are computed by
    `scripts/sounds/machines.py` and `chapel.py`; nobody's recording is in them. They are given to everybody under
    [CC0 1.0](LICENSES/CC0-1.0.txt): use them in anything, no credit needed. That is for the sounds; the scripts are AGPL-3.0-or-later like the rest of the code.
  - All others were cut from the recordings below, put in tune and made equally loud by `scripts/sounds/cut.py`.
  - Under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/):
    - `rhodes`: cut from [jRhodes3c](https://github.com/sfzinstruments/jlearman.jRhodes3c) by Jeff Learman, based on [jRhodes3d](https://github.com/sfzinstruments/jlearman.jRhodes3d).
    - `opera`: [Beijing Opera Percussion Instrument Dataset](https://doi.org/10.5281/zenodo.1285212) by Mi Tian, Ajay Srinivasamurthy, Mark Sandler and Xavier Serra (its own readme says CC BY 3.0).
    - `sun`, `solarwind`: [Solar Sample Pack I](https://doi.org/10.5281/zenodo.20171838) by Robert Alexander, made from public-domain data of NASA spacecraft. NASA has not endorsed it, nor this.
    - `concerthall`: [Spatial Room Impulse Responses at Detmold University of Music](https://doi.org/10.5281/zenodo.4116247) by Sebastia V. Amengual Gari, Banu Sahin, Dusty Eddy and Malte Kob.
    - `staplegun`, `workshop`: [Sounds of Changes](https://www.soundsofchanges.eu/sounds/) ([terms](https://www.soundsofchanges.eu/use-the-sounds/)), recorded by Konrad Gutkowski:
      [staple gun](https://www.soundsofchanges.eu/sound/staple-gun-wooden-box/), [thickness planer](https://www.soundsofchanges.eu/sound/thickness-planer-wooden-box/),
      [pendulum saw](https://www.soundsofchanges.eu/sound/pendulum-saw-wooden-box/), [circular saw](https://www.soundsofchanges.eu/sound/circular-saw-cutting-edges-wooden-box/),
      [compressor](https://www.soundsofchanges.eu/sound/industrial-piston-compressor-wooden-box/).
  - Under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), recorded for Richard Boulanger and One Laptop per Child,
    "[released under a CC BY license](https://creativecommons.org/2008/03/27/85-gb-of-cc-licensed-samples-for-the-olpc/)" as Creative Commons announced:
    - Berklee College of Music, "[offered to all computer musicians](https://college.berklee.edu/berklee-musicians-donate-files-olpc-initiative)": `aah`, `ooh` and `mouth` from [volume 5](https://archive.org/details/Berklee44v5); `junk` from [volume 12](https://archive.org/details/Berklee44v12),
      its shaker and `jawharp` from [volume 1](https://archive.org/details/Berklee44v1).
    - `tabla`: [OpenPathMusic](https://archive.org/details/OpenPathMusic44V1). `drumloop`: [Eshan Khadaroo](https://archive.org/details/EshanKhadaroo).
  - Public domain (CC0, Unlicense, or a work of the US government), with thanks:
    - `trio`: [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums), recorded at Virtuosity Musical Instruments, Boston, played by Austin McMahon.
    - `garage`, `darkbass`, `comboorgan`, `twang`, `zither`, `erhu`: D. Smolken of Karoryfer Lecolds, the guitar recorded by Brian Wood ([Big Rusty Drums](https://github.com/sfzinstruments/karoryfer.big-rusty-drums),
      [Black And Blue Basses](https://github.com/sfzinstruments/karoryfer.black-and-blue-basses), [Caveman Cosmonaut](https://github.com/sfzinstruments/karoryfer.caveman-cosmonaut),
      [Black And Green Guitars](https://github.com/sfzinstruments/karoryfer.black-and-green-guitars), [Hungarian zither](https://github.com/sfzinstruments/hungarian_zither), [erhu](https://github.com/sfzinstruments/aliexpress-erhu)).
    - `hands`, `parlour`, `hang`, `glasses`: Xavimart, Gonzalo, Roberto and Piotr Barcz for the FreePats project; claves and congas first recorded by Versilian Studios ([World Percussion](https://github.com/freepats/world-percussion), [Piano FB](https://github.com/freepats/old-piano-FB),
      [Hang in D minor](https://github.com/freepats/hang-D-minor), [Glasses of water](https://github.com/freepats/glass)).
    - `angelpad`: [Switch Angel's pads](https://github.com/switchangel/pad).
    - `wolves`, `frogs`, `elk`: [Yellowstone Sound Library](https://www.nps.gov/yell/learn/photosmultimedia/soundlibrary.htm), National Park Service.

This notice describes the application's dependencies; it does not claim ownership
of or impose a software license on users' music.
