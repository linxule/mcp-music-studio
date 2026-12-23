# Sheet music (ABC notation)

Write a score, see it drawn, hear it played.

## Playing

- **All 128 General MIDI instruments**, found by name (`"sax"` gives Soprano Sax, and the result says so). When the score picks its own instrument (`%%MIDI program`), the menu shows it; choosing another replaces it in the first voice
- **Eight styles**: rock, jazz, bossa, waltz, march, reggae, folk, classical. One parameter adds drums, bass and chords from the chord symbols, with patterns made for 4/4, 3/4 and 6/8 where the style has them
- **What is written is played**: dynamics and hairpins, accents, staccato, trills, turns, mordents, rolls, grace notes, fermatas, repeats and endings. D.C. and D.S. are printed but not played, and the result says so when a score has them
- **Swing** is the share of the beat given to its first half: 50 is straight, 66 a triplet, 75 the most. **Count-in** (`drumIntro`) is up to 8 bars, on the style's drums, or a click without a style
- **Transposing** moves the notes, the key signature, the chord symbols and the sound together. In the ABC it is one line, `%%transpose 2`, which you can see and change
- **The light follows the sound**, on swung beats and through fermatas too, and the page scrolls to keep the playing line in view. Scroll by hand and it steps aside

## Working on it

- **The page appears as the AI writes it**
- **Edit** opens the ABC beside the page. The page follows as you type and the music goes on; a mistake is explained with its line, while the last good page stays
- **Click a note** to hear it and select its ABC, so "explain this" or "change this" can point at it. Shift-click a second note to choose everything between
- **Loop** plays what is chosen round and round, or the whole tune if nothing is. The tempo buttons slow it down without changing the pitch
- **Parts**: press one to mute it. The WAV leaves it out too
- **The Stage** shows the band above the score: one instrument per sound (an 88-key grand, flute, clarinet, the violin family, guitars, basses, mallets, whistle, drums), built to real proportions, lighting what plays and outlining what comes next. Press any key, string, hole or drum to hear it; press an instrument to look closer. **Join** an instrument to play its part yourself: its voice goes quiet, its notes stay lit for you, and the computer keyboard or a MIDI keyboard plays it

## Sound and files

- **Three sound banks**, under More, and a light **Room** so that notes ring out instead of stopping dead
- **WAV** is what you hear, at the tempo you hear it. **MIDI** has a track for each part, with the band, the swing and the dynamics
- **Checked before it plays**: the result tells the AI about bars that do not add up, voices that drift apart, hairpins that never end, and marks that are not played

The seven topics of `get-music-guide` cover instruments, drums, ABC syntax, arrangements, genres, styles and MIDI directives.

---

[← Back to the README](https://github.com/linxule/mcp-music-studio/blob/main/README.md)
