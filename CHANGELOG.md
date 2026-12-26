# Changelog

Notable changes per release, newest first. Nearly every release, including those not listed here, also has notes on [GitHub Releases](https://github.com/linxule/mcp-music-studio/releases).

## 0.17.1 — Unreleased

- The Worker and npm now take their widgets and engine packs from one verified
  build. Publishing checks the live bytes. Cached 0.17.0 engine URLs still work.
- Both players declare inline and fullscreen on UI resources as well as at
  initialization for older hosts. The MCP handshake is unchanged.
- Refresh Worker and development dependencies separately from the fast-check 5 migration.

## 0.17.0 — December 26, 2026

**Own Sounds: write patterns with recordings of your own.**

- **Load, drop, or record a sound on your device.** Under the live player, open "your own sounds" to choose an audio file, drag one onto the player, or record up to eight seconds from the microphone. The player trims silence, brings it to the level of the other sounds, measures its pitch and cut points, and keeps it on your device (in IndexedDB) between visits. The first sound is called `mine`; each one after that takes `my_<name>` ("Kitchen door.wav" becomes `my_kitchen_door`).
- **Carry a short sound inside the code.** Press "use in code" to insert `s("mine")` (or a starter line), or "carry in code" to embed the recording as an inline `samples({ mine: 'data:audio/wav;base64,...' })` line within the 64 KB code ceiling so the piece plays on another device or at `strudel.cc` without separate audio hosting. Inline `data:` samples are decoded in memory rather than fetched, so they play under the widget's security policy. Once carried, that line is part of the code and goes wherever the code goes — into a live session (where the AI reads it too), share links, and copies — and the shelf says so when you carry it.
- **A stand-in instead of silence.** When a piece asks for `mine` or `my_*` and that sound is not held here, a plain knock or tone plays in its place so the rhythm and tune are still heard, and the player names what is missing in plain words.
- **The AI hears what you brought.** Live sessions (`get-session`), studio state, and the player's context reports tell the AI which own sounds are on your device (and when you let go of one). The local pattern reader (`src/ears/` and the sealed validator) and the Strudel `sounds` guide recognise `mine` and `my_*` instead of calling them missing sounds. `scripts/verify-own-sounds.mjs` checks the whole path in Chromium, and everything but microphone recording in WebKit.

**Lighter chat players (~764 KB cut across the pair).**

- **Shared, SRI-verified Stage figures pack (`stage-figures-<version>-<hash>.js`).** Instrument geometry (`src/stage/figures/**`) now ships once as a content-addressed, `sha384`-verified script fetched on demand through the generalized `src/shared/verified-script.ts` loader (joining `strudel-<version>-<hash>.js` across both our hosted Worker `/engine/` and `unpkg.com`). Both widgets keep lightweight roster metadata (`src/stage/roster.ts`) inline so seating, names, notation, and playback remain immediate and degrade cleanly when offline or blocked by CSP.
- **Build-time schema projection and zero-dependency MCP UI runtime.** `scripts/build-studio-schemas.mjs` projects canonical studio Zod v4 schemas into static draft-2020-12 JSON Schema (`src/generated/studio-tool-schemas.ts`) validated by `src/shared/json-schema-validate.ts`, and both chat widgets now speak the MCP Apps protocol via `src/shared/mcp-ui-app.ts` (parity-tested against upstream `@modelcontextprotocol/ext-apps` `AppBridge` and Zod v4 in `tests/mcp-ui-protocol-parity.test.ts`). Eliminating `zod` and `@modelcontextprotocol/*` alongside the Stage figures pack cuts `dist/mcp-app.html` from `1,329,674` to `946,989` chars (-382,685) and `dist/strudel-app.html` from `1,108,730` to `727,673` chars (-381,057).
- **Architecture Invariant 8 and packaging lock.** `tests/architecture.test.ts` models Vite's `apart` widget runtime graph to forbid transitive runtime imports of Stage figure modules and `zod` / `@modelcontextprotocol/*` packages in both widgets, `tests/widget-bundle-size.test.ts` locks negative bundle markers and ratchets widget budgets to `965,000` (sheet) and `745,000` (Strudel), and `scripts/check-package.mjs` verifies both build scripts, both SRI asset packs, and clean-room regeneration of generated build artifacts.

## 0.16.1 — December 25, 2026

- **Save gives the whole song.** A pattern of more than 32 bars was saved as its first 16, and never more than two minutes of any. Now the player reads it to its end, also when chance is in it, and saves all of it: as MIDI, as sheet music, and up to seven minutes as sound. When something is longer, it says how much of it you have.
- **A busy page no longer loses a held chord or a loop.** When the browser was held up for a moment, a long note or a loop that should have begun just then was missing until it came round again. Now it joins in, on the beat.
- **The notes light up from the first press.** Where the browser took a moment to start the sound, the notes under the code and the words in it could stay dark for the whole piece, while the music played. Now they follow it from the first note.
- **Turn the band, turn the phone, and everybody is still there.** After a turn by hand, a page that became narrower cut players off, and on a wider one the band stayed small. Now the Stage keeps the side you look from and makes room for all of them.
- **The page stands still under your hand.** In the notation under the bars, a double click and a drag choose what they are on, also where the line lies half out of sight. Whoever scrolls away from what they have just written is left there until they go on.
- **The film plays where you press it.** The picture in the README leads to [a page with the film](https://music-studio.linxule.com/film), also on a phone, and the Chinese README to [the Chinese one](https://music-studio.linxule.com/film/zh). It used to be a file of 72 MB to download first.

## 0.16.0 — December 25, 2026

Ask for music in a chat, and a band comes to play it. [See and hear it](https://music-studio.linxule.com/film).

**You see who plays.** Every part has its own instrument on the Stage, from a violin to a church organ, a sitar and a music box, drawn in ink, in a room you can turn. What sounds is lit, down to the key and the string. Press a name beside the music, and that player rests.

**There is a seat for you.** Press Play along, and your computer keyboard, a MIDI keyboard, the mouse or a finger plays with the band.

**One look for everything.** The sheet player, the live-coding player, shared pages and the front page are made of the same few marks: ink, a serif, and one red for what sounds. What you need most stands on one line at the foot. The icon is new, too: a note of red glass strikes the staff, and its lines give way.

**The live player is new, and so is the engine under it.** Patterns run on our own build of Strudel 1.4.0; it was a ready-made 1.3.0 before.

- **Every line of code has a lane under it** that shows what it plays, and a loudspeaker beside it that lets that player rest.
- **What you play along can stay.** Press "keep what you played", and it stands in the code as a line of its own, `hand:`, in time, even if your hands were a little loose.
- **Somebody else can take a part.** The menu beside a name changes the instrument, also in the code.
- **"take it back" brings back the code as it was**, whoever changed it.
- **Save gives a sound file** of the piece or of its loop, worked out note by note, so nobody has to play it through. MIDI and sheet music are there too.
- **Who made the sounds stands under the piece**, and in the WAV files you save.
- In patterns you have already, three things sound different, and right: two rooms on one `orbit` no longer cut each other off, the echoes of short delay times come when they should, and a chord with `.mode("root")` or `.mode("above")` begins at its anchor or above it, as the word says. It used to begin below: `root` is the same chord an octave higher now, `above` often another inversion. Write `oldroot` or `oldabove` to have the old chord back, note for note. Chords without a mode are as they were.

**Write under the notes.** "Edit the notation" puts the letters of each bar under that bar. Change one, and the staff follows while you type; what sounds is lit in the letters too. Music for several players opens as one text, as before.

**Sounds to write with.** Ten drum kits, four of them computed by us and given away (CC0), and twenty-five instruments, voices, places and rooms, from a staple gun to the solar wind. The recorded players are there for patterns too: `s("violin")`. All are free to use, and some makers ask to be named. [Hear twelve of them](https://music-studio.linxule.com/listen).

**The instruments are real.** Sheet music is played on recordings of real players: piano, guitar, harp, violin, viola, cello and double bass, flute, oboe, clarinet, bassoon, two saxophones, trumpet, trombone, tuba, horn, glockenspiel, marimba, xylophone, timpani and string sections. Most were recorded soft, medium and loud, and the score's dynamics choose between them. The rest of the 128 General MIDI instruments, and the drums, sound as before.

What you will notice:

- **Strings and winds play on the beat.** The old strings spoke about a tenth of a second late and died away in a long note; these hold for as long as the note does.
- **"pizz." and "arco" are played.** 0.15.0 understood them and did nothing.
- **One piece is about as loud as the next.** Each is brought to the same loudness (about -16 LUFS) with a single gain for all of it, before you hear it, or within a few seconds of pressing Play. Loud pieces come down, so a fortissimo stands out again instead of being squeezed flat; soft ones come up by 6 dB at most. Muting a part or changing a bar does not move it, not after Stop and Play either, and a saved file is as loud as what you heard. Only a piece that has grown much louder line by line comes down slowly, so that the limiter does not crush it. Another piece that takes over, or a new version from the AI, brings its own. A piece that waits for your hands is weighed as it sounds untouched; one that speaks, sings or listens to the microphone is as loud as before. This goes for old links as well, so a very loud piece sounds softer than it did.
- **The first note is as loud as the ones after it.** It used to come through muffled, live and in saved files.
- **Players sit from left to right** in the order of the score. Two violins are heard as two.
- **The Stage has a figure for each player**, standing where it is heard. A quartet is four people, not a violin, a viola and a cello, and joining the second violin leaves the first one playing. The staves of a piano (`%%score {R L}`) are one piano. Nothing is lit until you press Play.
- **The Stage is a room, and its instruments are played.** The players sit together on a floor, and you can look at them from every side. Bows draw for as long as a note lasts, sticks and mallets land on the beat, keys go down. The view goes up to whoever plays alone and is back before the others come in. Press an instrument to go up to it yourself, and press its keys, strings or drums there. However you zoom and turn, going out ends at the whole band. It used to leave the picture cut off.
- **Every instrument is drawn as itself.** The Stage knew fourteen, and everybody else borrowed one of them: a sitar was a guitar, a music box a marimba, and a trumpet a keyboard with its name on it. Now there are 72, for the 128 General MIDI sounds and the drums:
  - keys: a grand, an old upright with its front off, a Rhodes, a clavinet, a harpsichord, a celesta, organs from a Hammond with its rotating speaker to a church organ, an accordion and a bandoneon
  - strings: the violin family, a harp, nylon, steel, jazz and electric guitars, basses, a banjo, a sitar, a shamisen, a koto and a dulcimer
  - winds: flute, piccolo, recorders, oboe, English horn, clarinet, bassoon, four saxophones, the brass, a bagpipe, a shanai, a shakuhachi, a pan flute, an ocarina, a tin whistle, a harmonica, and bottles filled to the height that their note needs
  - and things one strikes or turns: timpani, bells, vibraphone, marimba, xylophone, glockenspiel, steel pan, taiko, toms, a kalimba, and a music box whose pins are the notes of your piece
  - a choir is a row of microphones, one for each singer, with the notes of that voice on the page before it. Pads, leads and synthetic brass are played on a synthesizer.
- **They are played the way one plays them.** The keys, holes, valves, strings, pedals and pipes that light are the ones a player would use. Each figure was held against photographs, patents and fingering charts by somebody who had not drawn it. A piccolo is no longer drawn as a flute, a baritone saxophone is as long as its low notes ask, and a bow never plays two strings with a silent one between them.
- **Red is what sounds, and nothing else.** The wood and the brass stay quiet, and on a phone too one sees which key is down. Every usual note of every instrument can be seen from the audience.
- **What is lit is yours to play.** Press the keys, strings or drums that light, on a phone with a finger, and you hear the note that lit them. On a flute, a trombone, a harmonica or a set of toms the same press used to give another note.
- **No beat without a drummer.** What a drum kit does not have is played where a drummer plays it: a clap on the snare, a tambourine on the hi-hat, congas on the toms.
- Two voices of one instrument may play the same note: its string stays lit until the longer one has ended.
- **A voice plays the instrument it is called after.** A quartet written as Vln I, Vln II, Vla and Cello used to be four pianos unless each voice also had a `%%MIDI program` line, which still decides where there is one. The AI is told who plays what.
- **Lines break better on a phone.** The bars of a line that is too wide are shared out evenly, instead of filling each line and leaving one bar over.
- **Nothing falls off the page.** On narrow screens notes could disappear or be drawn twice under very long words, or after a tempo change beside a repeat sign, and some scores never finished drawing. Of 12,000 random scores made to be hard, 0.15.0 damaged 439 and hung on 17; this one damages 4 and hangs on none.
- **A second piece does not wait for the first one.** Press another while the first is still fetching its sounds, and the new one's come first. A recording that is broken or never arrives is replaced or given up, and never keeps a piece waiting.
- **A press on Play stops the wait for sounds**, and shows that it would. The last press wins, whatever was on its way.
- A line written with `&` plays on its voice's instrument, not on a piano.
- `%%barsperstaff` is kept to, where that many bars fit.
- **A saved pattern has what one hears.** Sounds that the code makes itself (`registerSound`) are in the file, and what cannot be in it, a part that plays by MIDI for instance, is named after saving instead of being replaced by another sound. The music no longer stumbles while a file is made.
- An instrument is found by the word people have for it: "saxophone", "harp", "strings" and "violins" used to play a piano, a harpsichord or something else.
- Words under a score are printed and not sung, and the AI is told so before it promises a song.
- **A sound that cannot be fetched is named**, on the page and to the AI. Everything used to light up over a silent part.
- **Stop in a pattern is silent at once**, long notes, rooms and echoes included, and what plays next begins clean. When a new version takes over at the bar, a held note that it still has rings on, a chord ends as it is written, and a drone that is gone from the code ends there. When another piece takes over, the notes of the one before end. Rooms and echoes ring out as they were, behind their own filter and no louder than before, also when you mute the part that they came from. A key you hold yourself sounds until you let it go.
- A tempo you write into a pattern yourself is no longer overruled by the one the AI asked for.
- On the Stage, letters go on playing after you close a view with the keyboard.
- What a listener did just before a live session's player was closed reaches the AI.
- In patterns, `sing()` no longer cuts off a short word with another right behind it, and visuals written after a regular expression are seen.
- Play and Pause do what they say for screen readers too.

**The whole band, for less work.** The same instruments and the same movements.

- **The band moves without a graphics chip too.** Its picture is worked out beside the page and not in its way. Without a chip a duo went from about ten pictures a second to more than fifty, and eight players from nine to nearly sixty.
- **Music plays on when you scroll away.** In Safari it broke up as soon as its player left the window: a sheet played fewer than two of its four notes a second.
- **A chat full of players is quiet when nobody plays.** The clock of a player's sound stops a few seconds after the last note once nobody looks at it any more, and goes again as soon as somebody does. When it gets dark, a player is drawn anew when you look at it, and not all of them at once.
- **An evening of pieces takes no more memory than one.** Recordings that nobody needs any more are let go, in both players: after eight pieces a page holds 130 MB of them and not 575. A file that you have saved is not kept by the player either.
- **A long piece is saved in seconds.** Ten minutes as a WAV file take less than half a minute; before, they had not come after four.
- One stereo note no longer makes the whole part 3 dB louder in a saved file.

**Patterns: the AI is told what it wrote.** The server on your own computer (`npx mcp-music-studio`) now reads every pattern note by note before it answers. The AI learns who plays what under the names in its code, the key and the chords, the form with its bars, and what is likely to go wrong when you listen: a part nobody will hear, a drum line of sixteen steps of which one is played, a tune that got lost on its way, two parts that share one echo and want two. Before, it was told only that the code can be read. The hosted server, as in claude.ai, still says no more than that; what a pattern does there, the player reports once it plays.

**A pattern runs behind a seal before you hear it.** To find out what a pattern plays, a server has to run it, and it is a program that somebody else wrote. 0.15.2 stopped doing that. Now it runs again, inside a second JavaScript (QuickJS) that has no files, no network and nothing else of the computer it is on. Its time and its memory have a limit, and the next pattern finds nothing of the one before. What the pattern itself writes, throws or names stands in quotes in the answer. Where the reader has less than a browser (`Intl`, for one), or a piece replaces a part of the language itself, the answer says that the piece could not be read here, and does not call it a mistake. The hosted server runs no patterns, as before. A piece that would take too long to read to its end is read as far as it goes, and the AI is told how many bars that is.

- **The guides for patterns are written anew**, shorter, with twelve complete pieces in as many styles and four in the gallery that are only music: an orchestra, a whole song, a string quartet cut up under a beat, gongs in a tuning of their own. In a blind comparison of 24 pieces written by the same model on twelve new requests, three readers of the same family preferred those made with the new guide 11 to 1, 11 to 1 and 10 to 2. They read the code; they did not hear it.
- **Everything in Petri Dish and Two Decks is heard.** The bass and the kalimba of the one, and the bass and the kick of the other, had been under the rest since the day they were written: the bass 25 dB. They have a place of their own now, and the two decks are about as loud as each other.
- **So is almost everything in First Light, Lossy Terminal and Duet.** The chords in the drop of the first two were held through a pump that a held note hears only the first step of; they are struck now, and pump. The arpeggio in First Light has an octave of its own. A second kick and a second bass that lay under the first ones, where nobody heard them, are gone.
- **`search-music-docs` answers from Strudel's own reference**, in the version the player has, from our recipes, and from every sound by what it is like ("dusty kick"). It asks nobody else any more: Context7 is gone, and so is its key. What does nothing in this player says so. For a name that the player does not have, such as "moogbass", the answer names what is near it.
- **`convert-abc-to-strudel` keeps all voices**, each on a line of its own. It calls a tune lossless only when the pattern plays the same notes at the same time as the sheet player, and says which bars do not add up. A tune without a tempo gets the sheet player's, and words that are no tune are told so.
- **`analyze-harmony` keeps to the key.** Its progressions are called by the numerals that give them back, in minor too: Am F C G is i-VI-III-VII. Where the key is known, the scale over a chord has the notes of the key, and over the V7 of a minor key it is the fifth mode of harmonic minor.
- What a pattern, a score or a player in a live session writes reaches the AI in quotes and cut short, so it cannot pass for our own words.
- **Sheet music is answered in full.** The AI is told who plays beside the score, why a style has no drums in this metre, and that a tune without a tempo runs at 180. A mark nobody knows, such as `!dolce!`, no longer refuses the whole tune: it is left out, and said with its line.

- **In a terminal, no piece is a dead end.** A short one comes with a link that plays it, as before. For a longer one the AI now offers to store it for you, and does that once you say yes; it used to say that nothing had played, and leave it there.

What was wrong and is put right:

- **No score can keep the reader busy without end.** The hosted server reads the scores of many people, and one that never came to an end kept the others waiting. What asks for more than any music does is given up after a moment now, and nothing of it stays behind.
- **A long note swells, and a last one fades:** a hairpin that begins and ends on one note did nothing, or came out the wrong way round.
- A roll on timpani or on a drum stays on that drum. It used to shake to the one beside it.
- "Double Basses", "Upright Bass" and "Bass Trombone" play what they say, and no longer a piano. A part for a string section is drawn as what it is called: cellos are cellos, however high they play.
- On a slow connection a note that you press is heard when its recording comes.
- **A slash chord converts to code that runs.** `D/F#` became a pattern that failed and took the tune with it; it is a chord and a bass line now. A blues in C is no longer called F major.
- An AI that sent a score under a misspelt name was told that all was well, and you got Twinkle, Twinkle. It is told now, and sends it again.
- Two of the ABC guide's templates taught wrong notes: the blues had no blue note and its band no chords, and the rock tune rubbed against its last chord but one.

For those who install it:

- **`npx mcp-music-studio` fetches one package instead of 186**, 19 MB instead of 74. TypeScript projects that import it need `zod` and `@modelcontextprotocol/server` of their own.
- `--render-mode browser` and `html` give a pattern the whole player too: stage, visuals, controls and recording. The lighter page they used is gone, and an old "Simple player" link opens the full one. That page can join a live session as well, which these two modes used to leave out without a word.
- The live player is 1.1 MB, and Strudel is a file beside it that browsers keep. It comes from our Worker, or from this release's npm package if that does not answer, and the player runs it only if it is the very file it was built with. If neither answers it says so and offers to try again. A player saved with `--render-mode browser` has it inside.
- Patterns may fetch sound files from `paulrosen.github.io`, on shared pages too: the General MIDI recordings that sheet music already plays, for a score inside a pattern. The page's security policy names that one address.
- Audio files never go above -1 dBTP, and begin with their first sound. MIDI files keep the rests at their end.
- A MIDI file has room for fifteen instruments. What there is no room for shares with a part that rests, or the player says which part it is.
- A second tempo is no longer skipped when it comes just after a tuplet that has one inside.
- A tuplet of any length ends exactly when it should, and so does everything after it.
- A sharp tied over a bar line no longer changes the notes of the next layer (`&`) in that bar.
- No more clicks at the start of single notes: now and then one sample of the bare recording came through at full level, in the player's files too.
- `--help` and `--version` say what they should instead of starting a server, and a port that is taken is said to be taken.
- The local server ends when its client has gone. After it had played a pattern, it used to stay behind.
- The recordings are served by the hosted Worker, also to local installs. If they cannot be had, the General MIDI instruments play.

## 0.15.2 — December 23, 2026

**Security: if you run the server on your own computer (`npx mcp-music-studio`), please update.** Versions 0.5.0 to 0.15.1 ran every live pattern once before answering, to tell the AI what it does. The process it ran in did not hold as it should: a pattern written to do harm could reach the computer it ran on. The server does not run patterns any more. It reads them and reports a mistake with its line; only the player runs them. The hosted server never ran patterns and was not affected.

- **To update:** in the settings of your chat program, write `mcp-music-studio@latest` where it says `mcp-music-studio` or names a version, and restart the program. (`npx` keeps a copy of what it once fetched, so without `@latest` you may go on running the old one.) If you installed it globally, update that install.
- **What the answer no longer says:** layers, events per cycle, sounds that do not exist, functions that do not exist, and callbacks that fail. In a chat with the player, the player reports errors, missing sounds and silence once it plays. With `--render-mode browser` or `html` you will hear or see it yourself.
- What the notation engine has to say about a score it stumbles over no longer lands on the line that the client reads.

## 0.15.1 — December 23, 2026

- **Numerals give the right chords in minor keys and modes.** `analyze-harmony` answered `i VI III VII` in D minor with Dm B F# C#; it is Dm Bb F C. Numerals count along the scale of the key now, in `V7/VI` too; a sharp raises a step of it (`#VII`), `bVI`, `vii°` and `viø7` stay what they were, and the answer says how it counted. `♭` and `♯` are read.

## 0.15.0 — December 23, 2026

**Sheet music has a new engine and a new player.** ABC used to be read by abcjs to draw it, again to play it, and by our own code to transpose it, swing it, convert it and check it. Now it is read once. The page, the sound, the checks, the Stage, the converter and both downloads all follow that one reading.

What you will notice:

- **It answers at once.** A style, an instrument, a tempo or a mute changes the music while it plays, instead of rendering the whole tune again. Edits too: the page follows as you type and the music goes on.
- **More of the score is played**: hairpins, trills, turns, mordents, rolls, fermatas, slides and accents, and D.C. and D.S., al Fine or al Coda. Swing and slides are in the MIDI file.
- **Better bands.** The eight styles have full patterns for 4/4 and, where they belong, 3/4 and 6/8. Chord names abcjs guessed wrong are read properly. A count-in works without a style.
- **The AI hears about mistakes.** `play-sheet-music` now reports how much music it read, bars that do not add up, voices that drift apart, hairpins that never close, and marks that are printed but not played.
- **A new page and new controls**, made for phones too: one row to play, one row to shape the sound, the rest under More. Notes are drawn as shapes, so they look the same everywhere.
- Long titles and words at the edge stay on the page, whatever fonts the device has.
- **Tunes people really write are read**: without `X:`, `K:` or `M:`, with `Q:120` or `Q:♩=120`, `"D.C. al Fine"` in plain quotes, curly quotes, indented fields, or a slur that never ends. Words written where a chord goes ("Chorus") are no longer played as one. A score that would hang the parser is stopped after a few seconds and says so; one that asks for more than 5,000 bars or 50,000 notes with its repeats is refused.
- `--render-mode browser` saves the same player as a file, and `html` returns a small page that loads it.

- **It keeps its place and keeps playing.** A looped passage stays the same passage when you edit or transpose the tune. A new instrument or sound bank joins when it has loaded, without a hole. A recording that does not exist, or never arrives, no longer silences the piece.
- **A live session cannot be held up by one lost request**, and nothing is logged twice. Very loud patterns no longer clip.

What changed underneath:

- abcjs is no longer a dependency. abc2svg 1.23.8 is vendored, unmodified, with its source.
- Transposing writes one line, `%%transpose N`, into the tune instead of rewriting every note.
- `/score?classic=1` opens the full player; the separate score page is gone. Patterns keep theirs.
- `search-music-docs` searches the Strudel documentation only. For ABC, `get-music-guide` says exactly what this player plays; the abcjs documentation no longer does.
- A drum part (`%%MIDI channel 10`) stays the drums it is when a tune is transposed, and converts to Strudel as `s("bd sd …")`.
- MCP SDK 2.6, ext-apps 2.2, Vite 8.4, TypeScript 7.

## 0.14.1 — December 8, 2026

- **`sing()` speech analysis is ~100× faster at 48 kHz.** On 24 words over 12 seconds at 48 kHz, `analyseWords()` dropped from `1,084 ms` (multi-harmonic) / `252 ms` (pure sine) to `~11 ms` via radix-4/2 real-pair FFT YIN (16 kHz–decimated 512-point block FFT cross-correlation in `pitchWindows` at 48/16 kHz, 1024-point at 24 kHz, or per-window FFT when hop doesn't divide window at 44.1 kHz), `O(1)` prefix-sum 10 ms RMS energy and early-exit ripple checks, top-12 seam pruning, and a seam-crossing loop pitch check (`5.1e-13 Hz` max deviation verified against `yinDirect`).
- **The Stage renders 3–5× faster and avoids occlusion cycles across all 14 instruments.** Instrument geometry templates (`figureOf`) are cached across renders, and `iso.ts` now uses a two-tier painter's order (hard 3D box occlusion + reachability-guarded Tier-2 soft edges for both `pri` and overlapping equal-`pri` depth ordering + binary min-heap Kahn topological sort), midpoint-bisecting `resolvePartCycles` with unrotated vertex order and curved-quad `strip` ink preserved only on intact faces, `<clipPath>` decal clipping and non-inverting `Box3` bounds, and a symmetric coplanar thin-slab (`z = 0`) depth comparison.
- **Parser, transpose, and live-session splice fixes (uncovered by property tests and Z3):**
  - `src/shared/tempo.ts`: JS lexical scanner now classifies `/` after postfix `++`/`--` and object/function/class expression `}` vs block `}`, tracks `=>` and `function*` generator bindings, and skips rewriting inside `for await (...)` control headers.
  - `src/abc-transpose.ts`: `maskGraceGroups` tracks per-voice inline `[K:...]` key state across newlines (and falls back to `%%MIDI transpose` with a warning when `K:none` contains grace notes), and post-transpose MIDI-interval verification catches upstream `ABCJS.strTranspose` inline-key pitch mis-shifts and falls back to `%%MIDI transpose` on pitch-delta mismatches.
  - `src/shared/splice.ts` & `src/shared/safe-json.ts`: `settle()` recursively settles superseded `before` wrappers in chronological bar order before firing outer hooks; `safeJsonForScript` escapes `\u2028` and `\u2029`.
- **Hosted discovery routes (on `main` since `0.14.0`):** SEP-2127 server card (`/.well-known/mcp/server-card.json`), `/llms.txt`, `/robots.txt`, and a canonical URL on the hosted landing page.
- **Internal deduplication, formal verification, and security updates:** unified server/Worker capability registration (`registerSharedCapabilities`), shared widget host bridge (`src/widget-host.ts`), Stage figure builders, and Playwright verification harness (consolidated across server, Worker, Stage figures, widgets, Playwright harness, and test suites with all tools, prompts, resources, and widget URIs unchanged), 3-phase parallel build (`scripts/build.mjs`, `~0.9 s`), 8 `fast-check` property suites, 19 Z3 SMT theorems and 11 pre-fix witnesses (`bun run prove`), pinned `z3-solver==5.5.0` in CI, and updated `cross-spawn` (`7.1.2`) and `wrangler` (`4.171.1`, `ws` `8.23.1`) so `bun audit` passes cleanly in both root and `worker/`.

## 0.14.0 — November 7, 2026

- **The MCP SDK v2.** Both the npm server and the hosted worker now run on the split v2 packages (`@modelcontextprotocol/server`, `client`, `core` 2.4.0) instead of `@modelcontextprotocol/sdk` 1.x. The tools, prompts, resources and widgets are unchanged, and the hosted `/mcp` endpoint still answers in JSON with the same CORS headers. Clients see these differences, all from the SDK: tool input schemas declare JSON Schema 2020-12 (was draft-07), calling an unknown tool returns a protocol error instead of an error result, and error messages no longer begin with `MCP error -32602:`. For library users, `createServer()` now returns the v2 `McpServer`.
- Local HTTP mode (`--host`, `--allow-origin`): the SDK now also checks the `Origin` header on a loopback bind, so a request from a page that is not allowed is refused by the server (403), not only by the browser. Pages listed with `--allow-origin` still work, and `--allow-origin '*'` still allows every page.
- The hosted worker no longer depends on Cloudflare's `agents` package; its upload is about 2 MB smaller. Security updates: `body-parser`, `qs`, `hono` and `@hono/node-server` (through `express` and the SDK's Node adapter), and `undici` through wrangler 4.158.0. `bun audit` is clean in both packages. Dev tooling: Playwright 1.65.0, which fixes CI's WebKit checks.

## 0.13.0 — October 19, 2026

- **The Stage: watch the band play the score.** A new **Stage** button in the sheet player shows, above the score, one isometric figure per instrument in the tune (each voice's `%%MIDI program`, and a style's chord, bass and drum tracks), drawn in a quiet paper-and-ink look with a little perspective, so near things are larger. As the score plays, what is sounding lights in one accent colour: the piano keys, the string and finger on a violin or cello, the fingering on a flute or clarinet, the drum. The next note is outlined a beat ahead, and a voice muted for practice shows dashed as "your part". Every key, string, hole and drum can be pressed to hear it in that instrument's sound. **Join** an instrument to play its part yourself: its voice goes quiet in the playback and its notes stay lit for you, the computer keyboard plays it — GarageBand's Musical Typing by default (a s d f … white keys, w e t … black, z x octave, c v velocity) or a tracker's two rows for 2½ octaves, mapped by physical key so AZERTY and QWERTZ keyboards work too; held notes ring and chords sound together — the keys show the letters your own keyboard prints, and a MIDI keyboard plays every key where the browser allows Web MIDI. Press an instrument's body to look closer: *hands* frames where the fingers go, *whole* the entire instrument; ⌘/Ctrl-scroll or pinch, double-click, or − + fit zoom, and a drag pans. Instruments are built from real dimensions: an 88-key grand, a Boehm flute and a B♭ clarinet with fingerings checked against two charts each, violin, viola, cello and bass with first-position fingers, guitars, basses, mallets, a tin whistle and a drum kit. The Stage is on by choice and remembered. It adds about 130 KB to the sheet widget. `scripts/verify-score-stage.mjs` checks it in Chromium and WebKit: the band, the lights while playing, mouse and touch presses (a scroll that starts on a key plays nothing), the close-up, zoom and pan.
- Security updates: `proxy-addr` (critical, through `express`, which the HTTP transport uses) and, in the hosted worker, `agents` 0.28 with `@modelcontextprotocol/sdk` 1.32.1 (an OAuth-client advisory in a package the worker carried but does not use). Dev tooling: wrangler 4.151.2, concurrently, source-map-js.

## 0.12.4 — October 4, 2026

- **Fixed: a sung word began with the end of the word before it** — with 0.12.3's held notes every note then re-articulated that fragment ("he… he-llo-llo-llo", as reported). When two words ran together with no pause, the player's search for where a word starts walked back past the previous word; a word now never starts before the previous word's loudest moment. Also fixed: a held vowel that stuttered because its repeated slice fell in loudness (the vowel of "is" dropping into its z). The slice is now judged for even loudness over its exact length, shorter slices (50 and 35 ms) are tried before giving up, and a word with no steady vowel plays once instead of stuttering. `scripts/verify-sing.mjs` now measures the loudness swing inside each held note and fails above 7 dB (the stutter measured 15–22 dB); on "hush now my darling the night is kind" every held word now swings under 7 dB and "still water runs deep" lands within 14 cents.
- Guide and the `lullaby` piece: a held vowel feeds a reverb for the whole note, so a sung line wants a small room (`.room(0.3).roomsize(2)`, gain near 0.9) — a large room turns it into a wash.

## 0.12.3 — October 4, 2026

- **`sing()` holds each word for its whole note.** Until now a sung word lasted as long as it was spoken, so a long note ended early and a line sounded narrated. Now a word's onset plays once and a short slice of its vowel repeats until the note ends (`hold: true`, the default; `hold: false` plays words once, as before). The slice is a whole number of pitch periods from a loud, steady part of the word, joined at zero crossings where the waveform matches, and the word's speed is set from the pitch of that repeating slice rather than of the whole word. Measured in Chromium and WebKit on "still water runs deep" (c4 e4 g4 c5, luna): every word fills its one-second step, and every step lands within 52 cents of its note — closer than the spoken version (energy-weighted median 7–8 cents, from about 24).

## 0.12.2 — October 4, 2026

- **A sung line's octave reaches the model even when the line was still loading.** When a piece with a new `sing()` line is swapped into a running live session, the player reports at once, before the line is measured, so its report said "still loading" and the octave never arrived — get-session had nothing to show (field test). The player now reports such a line again once it is measured (octave chosen, how high the voice speaks, words at the speed limit), and in a session that follow-up is in the log. Measured in Chromium and WebKit: the follow-up reaches get-session within a few seconds of the swap.
- The Singing guide and the `lullaby` piece no longer advise writing the melody near f3–d4: with `octave: 'auto'` the player moves the melody to the voice, so write it in any octave and keep its range within about an octave.

## 0.12.1 — October 4, 2026

- **`sing()` moves the melody to the voice.** By default (`octave: 'auto'`), once a line is measured the whole melody moves up or down by at most one octave, whichever brings its middle closest to how that voice speaks, keeping its shape and never moving a note below 80 Hz. Low voices such as orion used to be asked for more than two octaves of lift and sang their high notes flat. `octave: 0` keeps the notes as written, and `octave: -2` to `2` shifts them exactly. The player's report to the model now says, per sung line, which octave it used, how high the voice speaks, and how many words were too far from the voice to reach their note.
- `sing()` measures a word's spoken pitch across the whole word, weighted by loudness, so the part you hear is the part that lands on the note (the two browser engines used to disagree by up to a semitone on the same word). Known limits: a note far above the voice's speaking range hits the 4× speed cap, and a word whose pitch jumps mid-word is really two notes.

## 0.12.0 — October 4, 2026

- **Record a set as a video.** "Rec video" in the Strudel player records the stage with the sound: Hydra visuals, the piano roll and other drawn layers, and the music after the limiter, up to 5 minutes or 80 MB. It keeps recording when Claude changes the code in a live session, and in a session it also saves a setlist next to the video: when each change came in, on which bar, from whom, and the pattern's first comment. The video downloads as WebM (with its length written in, so players show a timeline) or MP4, depending on the browser. "Record" still records audio only.
- **Watch page.** Add `?watch` to a share link (`/p/<id>?watch`, `/s/<id>?watch`) to show only the stage: the code and editing buttons are hidden, and one tap starts the piece. Fullscreen and recording stay available. Nothing plays before the tap, as on every shared page.
- `scripts/verify-record.mjs` checks both in a real browser and runs in CI in Chromium and WebKit: a 3-second Hydra take decodes to moving, non-blank frames with audible sound and the right length; a take keeps running across a live-session update and comes with its setlist; and the watch pages show the stage only and start on one tap. `scripts/check-share-phone.mjs` checks the watch page at phone size.
- **`sing(line, notes)` — talk-singing.** A new pattern function next to `say()`: the server speaks the line once and finds where each word is, and the player puts each word on a note, sped up or slowed down so its spoken pitch lands on that note. `sing('still water runs deep', "c4 e4 g4 c5")` plays one word per step; `.slow()`, `.gain()`, `.room()` and `stack()` work as with any pattern, and double-quoted notes are mini-notation (`"c4 [d4 e4] ~ g4"`). Measured in Chromium and WebKit on that line: every step came out within 25 cents of its note. Across three lines in three voices, the typical step lands within about 17 cents; a note far above the voice's speaking range (a low voice asked for c5) or a word whose pitch jumps as it is spoken comes out further off. It sounds like a robot singing, not a singer: the voice's character moves with the pitch, a word glides as it did when spoken, and a word lasts as long as it was spoken, so long notes end early. A sung line costs about 2% more of the voice budget than the same line spoken (the server also transcribes it), and lines written as single-quoted strings are prepared while the player loads, as for `say()`. Guide: topic `interactive`, "Singing"; gallery: `lullaby`.
- **Spoken lines are ready sooner.** When a piece with `say('…')` lines is played or sent to a live session through the hosted service, the server starts rendering those lines as soon as the code arrives, while the player is still loading. By the time the player asks for a line it is usually already cached, so a voiced piece no longer waits on speech before it starts. Only lines written as a single-quoted string are rendered ahead (with an optional single-quoted `voice`), at most 8 per call; others render when the player first asks, as before. Lines rendered ahead are charged against the same voice budget, once each.
- If the player asks for a line while the server is still rendering it, the player now waits up to 3 seconds for that render instead of starting a second one. Before, the line was rendered and charged twice. If the first render takes longer, the player renders the line itself, as before.
- **Point at a note.** Click a note on the score to hear it and select its ABC in the source pane. The review tools ("explain this", "suggest an edit") then work on that selection, so you can point instead of typing bar numbers. Shift-click extends the selection. On a phone, a finger that scrolls the score no longer counts as a click.
- **Practice row** under the sheet-music transport. **Loop selection** plays the selected notes over and over, including a stretch that runs to the end of the tune. A score with two or more voices gets one toggle per voice to mute it, and muting keeps your place. The tempo field slows the tune down as before.
- **Fixed: pausing after a jump on the progress bar resumed at the wrong place.** After clicking the progress bar while a tune played, pause and ▶ restarted the audio from where it would have been without the jump (measured: 1.15 s instead of 3.6 s), while the notes lit up at the right place. abcjs's backup timer also stacked up on every such jump (measured: 61 → 306 ticks a second after 14 loop passes). Both are worked around in the widget.
- Gallery: **Still Water — just the music** (`still-water`), a ninth piece with no controls, film or drawing: a 48-bar downtempo track (arrange, per-layer sound design, `.velocity()` ducking, development from one four-bar idea). The gallery index says when to reach for it.
- `bun run usage` (`scripts/usage.mjs`) prints a read-only report of the hosted service for the last week: voice-model calls and characters, Worker requests and errors, live-session time, the voice budget, sessions opened and tool calls. Maintainers run it at each release. See [docs/development.md](docs/development.md#usage-report).
- **Shared scores open in the full player.** A score's link (`/score?a=…`, or a stored `/p/<id>`) now opens the same sheet-music player as in a chat, not a simpler page: edit the ABC in place, change style, instrument and sound bank, the Room toggle, note highlighting, and WAV and MIDI downloads that save real files. Nothing plays until ▶ is pressed. The simpler page is still one click away ("Simple player", or `?classic=1`), and a local browser render still writes it.
- In a browser with WebMCP, a score's page offers the player's tools to the browser's agent, as a pattern's page does: read the score, stage an edit, stop and undo. Playing is offered only after ▶ has been pressed on the page.
- `scripts/verify-share-score.mjs` checks it in a real browser (notation drawn, silent until ▶, audible after, a MIDI file saved) and runs in CI in Chromium and WebKit. `scripts/check-share-phone.mjs` checks the score page at phone size too.

## 0.11.3 — October 4, 2026

- **Spoken lines have a monthly budget instead of a daily cap.** New lines from `say()` are the one thing this service pays for per request. Each new line is now charged its exact price against one monthly budget ($10 at launch, about ten times the busiest day so far), and no single day may use more than a tenth of it. Lines already heard are cached and stay free. When the budget is used up, a piece plays without its new lines and says so. This replaces a cap of 500 new lines a day and an hourly limit per address, which could both be slipped past by requests arriving together. The per-address limit of 12 new lines a minute stays, so one person can't use up everyone's share. `GET /tts/budget` shows how much of the month is spent.
- The local studio page offers `swap-pattern` to browser agents too. The real-browser checks now run in CI, in Chromium and in WebKit (Safari's engine).
- The privacy policy describes the voice budget.

## 0.11.2 — October 4, 2026

- **Fixed — "Unable to reach music studio" right after a release.** claude.ai keeps a connector's tool list for a while, so after a new version went live it asked for the previous version's player address, which no longer existed, and showed an error where the player should be. The tool still ran (a live session even opened), but no player appeared. Every earlier version's address now serves the current player. This has affected each release since 0.10.1, when player addresses started carrying the version.

## 0.11.1 — October 4, 2026

The simple path is simple again. Asking for a song or a beat works exactly as before. The optional extras (shader visuals, music videos, controls, sensors, drawn controls, live sessions and share links) are still there for an AI to find, but each now costs one line instead of a paragraph.

- **About a quarter less for an AI to read before it plays a note.** Every chat that connects reads the server's instructions, tool descriptions and input definitions. That had grown from 12.6k characters in 0.5.0 to 25.1k in 0.11.0, mostly from the optional modules. It is now 18.6k. The instructions put the core first, then name each optional module once, with the guide topic that teaches it.
- **Reviewed for how it reads to an AI.** A separate model walked seven requests through the text, from "a lofi beat" to "a drum machine I can click on", and some discoverability came back where the trim had cost it: the gallery names its pieces again, taps are named, the text says tilt and mic usually work only in the browser player, and that a play result's link already works for anyone. A request for a drum grid now goes straight to the `interactive` topic and the Trade a Beat piece instead of four guide topics. The sheet-music description now says what the person can do with a score: edit it, change the style and instrument, and download WAV or MIDI.
- Play results and the live-session note are shorter.
- **`create-share-link` lists only what a share carries.** It used to repeat the full inputs of both player tools, including the editor theme and the session flag, which a share link drops. That alone was 5.3k characters.
- The guide's `interactive` topic opens with a list of its sections, each marked optional.
- `tests/first-contact.test.ts` sets a budget for that first read and checks that every optional module is still named in it. `scripts/verify-plain.mjs` checks the plain path in a real browser: it plays, and no control strip, stage, session or permission request appears.

## 0.11.0 — October 3, 2026

Pieces can now draw their own controls. Instead of new fixed buttons on the player, the AI draws whatever a piece needs inside the visuals, and the listener and the AI share it.

- **Controls the AI draws: `remember()`.** Pattern code can keep named state, such as which cells of a drum grid are on, that survives every change to the code. A tap that changes it reaches a live session in the piece's own words ("clap on at step 4"), and `get-session` shows the whole state as data. The AI answers with a `merge`, a small edit that lands on the swap's bar on top of the listener's taps and runs once. `openStage()` shows the visuals full-size so taps reach a drawing. The guide's `interactive` topic has the recipe.
- **New gallery piece: Trade a Beat.** A drum grid drawn into the visuals that the listener and the AI play together.
- A tap that changed remembered state is logged once, as that change, not also as a raw tap.
- `openStage()` also works on the classic share page (`?classic=1`), with a Code button and Escape to go back.
- `update-session`'s description now points to `merge` for editing remembered state.
- Reviewed in four rounds by Codex and Kimi; `scripts/verify-remember.mjs` checks the whole loop in a real browser (16 checks), including that a tapped cell actually plays.

## 0.10.2 — October 3, 2026

From a field test of 0.10.1 in the Claude iPhone app and Safari.

- **Fixed — "playing" over "stopped".** When an update reached a stopped player, `get-session` went on saying "rev 1 is loaded in the player, which is stopped", even after Play was pressed and the line above said "playing". It now says Play has started it since. The session log describes the update in the past tense: it arrived while the player was stopped.
- **`update-session` explains a stopped player.** It says there is no landing bar, because a stopped player starts when Play is pressed. If the player said "playing" just before, the reply adds that it stopped in between: someone pressed Stop, or the phone suspended it (an app in the background or a locked screen).
- **A player that has gone quiet is not guessed at.** A playing player checks in at least every 20 seconds. When it has been silent for more than 30, `get-session` says when it last reported playing, and that it is probably suspended, instead of estimating a current bar.
- **Fullscreen works on iPhone.** iPhone Safari has no fullscreen for a page element, so the button did nothing on shared player pages. The player now fills the browser window instead. In a chat whose app keeps the player inline, the player says so instead of doing nothing. Escape leaves fullscreen from inside the player too.
- **Two screens on one session.** Every screen that joins a session answers updates. When a stopped screen answers while another reported "playing", `update-session` now says either could be the case instead of claiming the player stopped.
- **"Ask about selection" replaces the passage panel in chat apps.** The "Work on a passage" panel could send a question but never show an answer there, because chat apps don't call the player's own tools. Chat apps now get one button, shown only while music is selected, that sends the selection and its line numbers to the chat with a question (or copies it where the app can't send messages). In a live session the message reminds the AI it can answer with `update-session`. The full panel stays in the local development host, which does call those tools.
- The dependency audit skips one advisory (`braces`, GHSA-vfj7-8cjw-p6xm) that has no fixed release yet. It comes from a build tool and only reads this project's own build settings.

## 0.10.1 — October 2, 2026

From a field test in claude.ai, where the listen loop ran three full handovers inside one reply.

- **End session.** A button beside Pass closes a live session. The player keeps playing your last pattern; a listening AI is told at once; a later `get-session` or `update-session` says the session was ended; other screens on `/s/<id>` stop; the log is deleted 10 minutes later.
- **Pass says where it goes.** When the AI isn't listening, the button reads "Pass → chat": it logs your turn and also puts a message in the chat, the only way to start the AI's next turn. "Send to chat" is hidden during a live session, where edits are already logged.
- **Fixed — a cached older player.** "tilt is not defined" in claude.ai came from a host still using an older player. Player addresses now carry the version, so a new release reaches every chat. The player reports its version when it joins a session, and `get-session` warns when it is older than the server.
- **Fixed — the reported bar.** `update-session` said "queued for cycle 40" for a swap that started at 48. The player now reports the bar it picks as soon as it picks it, and that is what the tool says.
- **Fixed — "applied at cycle ?"** for a stopped player now reads that the code is loaded and starts when Play is pressed.
- **The README is short now**, with Chinese, French and Japanese versions. Details moved to `docs/` and this changelog.
- The npm package now includes `scripts/build-stage-runtime.mjs`, which the build needs. The privacy policy covers everything a session stores, ending a session, and Cloudflare's own WebMCP script on the domain.

## 0.10.0 — October 2, 2026

Tools on the player itself.

- **The player offers tools to its host.** Every widget now registers MCP Apps
  tools: read the live code (including the human's unsaved edits), set or
  swap it, play, stop and undo. Writes need the widget's `instanceId` and the
  current `revision`, so an agent never overwrites a human edit it hasn't
  read. No chat host calls widget tools yet; the share page and the local
  studio below do.
- **`swap-pattern` changes a playing piece on the bar**: the same quantized
  swap live sessions use (old pattern until the boundary, new from it,
  measured). Any newer edit, swap, session update, Play, Stop or Undo cancels
  a waiting one, and it never plays code someone edited during the wait. A
  bar more than ~12 s away answers "queued" and the state shows when it took
  over. Undo restores the previous code, stopped.
- **Share pages speak WebMCP**: `/play`, `/p/<id>` and `/s/<id>` pass the
  player's tools to an assistant built into the browser (Chromium's WebMCP;
  Codex desktop's built-in browser) — ask it to change the music on the page.
  A shared page still never runs on its own: the assistant can read, stage,
  stop and undo, but Play and swap appear only after Play is pressed on the page.
  Every result is marked untrusted: a shared page's code is the link author's.
- **The local studio** (`bun run studio`, `dev/`): both widgets side by side
  with shared review — select a passage, ask, and the agent explains or
  proposes an edit you preview and apply — plus save/open session files.

## 0.9.2 — October 2, 2026

- **An idle player lets go of its session.** A live-session player that has been stopped and untouched for 30 minutes stops checking in, and its badge says "session paused — press Play to rejoin". Play, an edit, a tap or Pass rejoins, and an update Claude queued in the meantime plays then. Before, a forgotten open tab kept its session alive and its server object awake indefinitely.
- **Speech renders are capped at 500 new lines a day** across everyone (was 4,000). Lines already rendered come from the cache and don't count.

## 0.9.1 — October 2, 2026

- **A Pass that gets no answer says so.** When Claude is listening, Pass hands it the turn without a chat message. If that read never reaches the model (a dropped turn, a host timeout) and nothing comes back on the player within 90 s, the player says so, and the next Pass goes to the chat.
- Dependency refresh (MCP SDK 1.31, ext-apps 2.0.3, agents 0.24). tonal stays at 6.4.3: 6.5.0's package entry points name files it doesn't ship. Published servers bundle tonal and were never affected.

## 0.9.0 — October 2, 2026

The booth, the stage and the room.

- **Listen**: `get-session` with `wait: "pass"` holds until the listener
  presses **Pass**, then returns what they did — so a whole back-to-back set
  runs inside one reply: answer, listen, answer. The player shows "Claude is
  listening", and Pass skips the chat when the AI already heard it
  (measured: 60 ms from press to the AI's read in production).
- **Share links open the full player**: the real widget — stage, Hydra, code,
  controls, recording with a real download — hosted by a page of our own,
  where the microphone and motion sensors can be allowed. `/s/<id>` opens a
  live session on another screen. The old page stays at `?classic=1`.
  Shared pages never start on their own: an old link with `autoplay=1`
  now waits for Play too.
- **Sensors as controls**: `tilt()` and `mic()` follow the device's motion and
  input loudness where the page allows it (permission on the first tap; the
  mic only when a piece asks, analysed locally, never recorded or sent), and
  turn into an xy pad and a fader you play by hand where it doesn't — so a
  piece works in the chat and on a phone alike.
- **Two Decks**: a gallery piece for back-to-back sets — your deck, Claude's
  deck, a crossfader, filters, bass kills and an echo throw.
- **Fixed — worklet sounds were silent until a click**: supersaw, pulse,
  crush, coarse and the DJ filter only loaded on the first mouse press after
  the player loaded, and a `.djf()` silenced everything on its bus. They now
  load before the first note.
- **A master limiter**: with those effects sounding, a glitch piece peaked at
  2.4× full scale (hard clipping); a limiter now keeps every piece near 1.

## 0.8.0 — October 2, 2026

Play together. A live session keeps one player open that the AI can read and
change while the music keeps going — the back-to-back the claude.ai field test
asked for, and the feedback channel it was missing.

- **Live sessions**: `play-live-pattern` with `session: true`. `get-session`
  returns what the player is doing (errors, silence, what is playing) and what
  the listener did — taps, control moves, code they edited and ran, and
  **Pass**, a button that hands the turn back. `update-session` swaps in new
  code on the next bar or phrase, measured to land on the beat, and says
  whether it ran. Works in hosts that give the AI no way to read widget context.
- **Controls**: `fader('rain')`, `pad('drop', { toggle: true })` and
  `xy('wind')` put a strip of real controls on the player. Each is a pattern
  (`.gain(fader('rain'))`) with a `.value` for visuals, and keeps its value
  when the code changes. New gallery piece: **Weather Machine**.
- The privacy policy covers live sessions (kept until 2 hours idle; the
  session id works like a share link).

## 0.7.0 — October 1, 2026

From sound toy to audiovisual instrument. A day of making things in claude.ai
— a short film, a duet with speech, a Game of Life composer — showed that the
widget already was one, and that its worst bugs were silent. This release
fixes those and gives the pieces a runtime, a voice and a guide.

- **Stage runtime**: `cycle()`, `onFrame`, `onEvent`, `onTap` (+ `next(16)`)
  and `say()` in the widget and on share pages. New guide topics `stage`,
  `film`, `interactive`, `craft`, `debugging`, and a `gallery` of complete pieces.
- **Voice**: `say(text, { voice })` returns a pattern playing the words,
  rendered once by the hosted service (Cloudflare Workers AI, 40 synthetic
  voices, cached) — so it is on the beat and identical on every device.
  Browser speech never played in the Claude mobile app.
- **Fixed — frozen clocks**: `H(signal(t => t))` returned 0 forever (a Strudel
  Fraction it misread), freezing any visual built on it at bar 1.
- **Fixed — 22 silent sounds in Chrome, Edge and Electron hosts**: kalimba,
  steinway, kawai, ocarina, the VCSL snares and more. GitHub serves them with a
  header Chromium rejects; they now load from jsDelivr.
- **Fixed — the local validator rejected working audiovisual code** ("window is
  not defined") and the hosted server checked nothing; the hosted server now
  reports syntax errors with their position, and error line numbers point at
  the code the model sent even when `bpm` or `visuals` added lines.
- **Taps that land**: `tap.next(16)` is past what the scheduler has already
  committed, so a tapped note always sounds.
- The privacy policy covers spoken lines.

## 0.6.0 — September 26, 2026

The canonical endpoint is now `https://music-studio.linxule.com/mcp`. Existing
`mcp-music-studio.linxule.workers.dev` connections and shared links continue to work.

Playback no longer stores compositions automatically. Use the new
`create-share-link` tool when you explicitly want to upload a composition for a
30-day link. The hosted privacy policy explains storage, retention, and external
providers. Standalone Strudel pages start only after an intentional Play action.

This release corrects ABC pitch/drum guidance and harmony error reporting, adds
real browser audio and export checks to CI and publishing, and updates development
dependencies. The combined application is now AGPL-3.0-or-later, with the original
MIT notices preserved and editable source/build inputs included in the npm package.
Earlier releases retain their original notices. See [SOURCE.md](SOURCE.md).

## 0.5.14 — September 25, 2026

The local server's pattern check rejected every Strudel pattern written with
`$:` blocks — Strudel's everyday way to run several patterns — as "failed to
evaluate" while the widget played it fine. It now follows the REPL: blocks play
stacked, `_$:` mutes, `S$:` solos, and the result counts the blocks as layers.
A pattern ending in a Hydra line no longer hangs the check. The release film,
*Rest*, was made with the studio itself — the score drawn by abcjs, the song a
single Strudel file with its arrangement in the code — and the tools that shot
it are in [`scripts/showcase/film/`](scripts/showcase/film/).
[0.5.14](https://github.com/linxule/mcp-music-studio/releases/tag/v0.5.14)

## 0.5.13 — September 25, 2026

The sheet widget's **Room** button showed as a blank blue box while on: its
label was drawn in the same blue as its pressed background (0.5.10–0.5.12).
It now reads like the Edit toggle, white on blue.
[0.5.13](https://github.com/linxule/mcp-music-studio/releases/tag/v0.5.13)

## 0.5.12 — September 25, 2026

Tested on a phone, then opened up. Scrolling a conversation no longer starts
music, and a tune autoplays once per tool call instead of on every rebuild;
Strudel code wraps. Sheet music rings out — a softer note release and a light
Room echo, in the widget, WAV downloads and share links. Strudel visuals gain
layers, hand-drawn `onPaint` art, inline visuals and sliders, and pitch-driven
Hydra shaders, and share links now match the widget. Details:
[0.5.9](https://github.com/linxule/mcp-music-studio/releases/tag/v0.5.9) ·
[0.5.10](https://github.com/linxule/mcp-music-studio/releases/tag/v0.5.10) ·
[0.5.11](https://github.com/linxule/mcp-music-studio/releases/tag/v0.5.11) ·
[0.5.12](https://github.com/linxule/mcp-music-studio/releases/tag/v0.5.12).

## 0.5.6 — September 14, 2026

Dependency and compatibility maintenance: audited dependency locks, ext-apps v2
widgets, the SDK v1-compatible worker adapter, and validated worker startup.
The seven tools, music features and UI controls retain their existing behavior.
Builds now synchronize the MCP Registry metadata with the package version, and
publishing waits for the npm package to propagate before registry registration.
