# Sheet music (ABC notation)

Write a score, see it drawn, hear it played.

## Playing

- **All 128 General MIDI instruments**, found by name (`"sax"` gives Soprano Sax, and the result says so). Every player has a menu under their figure. It shows the instrument they have, also when the score picks it (`%%MIDI program`), and gives them another
- **Eight styles**: rock, jazz, bossa, waltz, march, reggae, folk, classical. One parameter adds drums, bass and chords from the chord symbols, with patterns made for 4/4, 3/4 and 6/8 where the style has them
- **What is written is played**: dynamics and hairpins, accents, staccato, trills, turns, mordents, rolls, grace notes, fermatas, repeats and endings, D.C. and D.S. al Fine or al Coda
- **Swing** is the share of the beat given to its first half: 50 is straight, 66 a triplet, 75 the most. **Count-in** (`drumIntro`) is up to 8 bars, on the style's drums, or a click without a style
- **Transposing** moves the notes, the key signature, the chord symbols and the sound together. In the ABC it is one line, `%%transpose 2`, which you can see and change
- **The light follows the sound**, on swung beats and through fermatas too, and the page scrolls to keep the playing line in view. Scroll by hand and it steps aside

## Working on it

- **The page appears as the AI writes it**
- **Edit the notation** puts the ABC of each bar under that bar. Music for several players opens as one text. The page follows as you type and the music goes on; a mistake is explained with its line, while the last good page stays
- **Press a note** to select its ABC, so "explain this" or "change this" can point at it. If nothing is playing, you hear it too. Press a second note in the same part, with the mouse or a finger, to choose everything between
- **Loop** plays what you have chosen round and round. With nothing chosen, a tune of up to eight bars goes round whole; of a longer one it takes four bars, from the bar you pressed last or around where the music is. Drag either end to make the loop longer or shorter, or press another place in the music to move it there. **slower** and **faster** change the tempo and leave the pitch alone
- **Press a name beside the music** and that player rests. The file you save leaves them out too
- **The Stage** shows the band above the score: one figure for each part (an 88-key grand, the violin family, harp, guitars, basses, flute, oboe, English horn, clarinet, bassoon, saxophones, whistle, trumpet, trombone, horn, tuba, mallets, drums), as they sit in a room: a quartet in its half circle, a band with piano, bass and drums. An instrument that has no figure yet, an accordion say, is a keyboard with its name on it. They are built to real proportions, and they play: bows draw for as long as a note lasts, sticks and mallets land on the beat, keys go down. What sounds is lit. The view goes closer to somebody who plays alone for a while, and is back when the others come in. A quartet is four players; a piano on two staves is one, and `%%score {RH LH}` says so. Press an instrument to go up to it: there you can press any key, string, hole, valve or drum to hear it, and its next note is outlined a beat ahead. Drag to look from another side; pinch, ⌘/Ctrl-scroll or + and − to come closer; every way out leads back to the whole band. Press **Play along** to take somebody's place: that part goes quiet, its notes stay lit for you, and you play it with the computer keyboard, a finger, the mouse or a MIDI keyboard. The page keeps your own staff in sight

## Sound and files

- **Real instruments**: piano, guitar, harp, strings, winds, brass, mallets and timpani are recordings of real players, most of them soft, medium and loud, and strings are plucked where the score says "pizz." They sound on the beat, hold for as long as the note does, and sit from left to right. A voice called "Vln I" or "Clarinet in Bb" plays on that instrument
- **Three sets of sounds** to choose from below the score, and a light echo you can turn off, so that notes ring out as in a room or stop dead
- **Save** gives you a WAV file of what you hear, at the tempo you hear it. **Save as MIDI** gives a track for each part, with the band, the swing and the dynamics
- **Checked before it plays**: the result tells the AI about bars that do not add up, voices that drift apart, hairpins that never end, and marks that are not played
- **Listened to when it plays**: the player works out in your browser how the piece sounds, for example whether every part can be heard, and tells the AI in words. The sound itself stays in your browser

The seven topics of `get-music-guide` cover instruments, drums, ABC syntax, arrangements, genres, styles and MIDI directives.

---

[← Back to the README](https://github.com/linxule/mcp-music-studio/blob/main/README.md)
