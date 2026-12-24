// =============================================================================
// ABC Guide — comprehensive reference for AI systems
// Extracted from server.ts for shared use by local server + Cloudflare Worker.
// =============================================================================

export const ABC_GUIDE_TOPICS = [
  "instruments",
  "drums",
  "abc-syntax",
  "arrangements",
  "genres",
  "styles",
  "midi-directives",
] as const;

export type AbcGuideTopic = (typeof ABC_GUIDE_TOPICS)[number];

export const ABC_GUIDES: Record<AbcGuideTopic, string> = {
  instruments: `# General MIDI Instruments

Use %%MIDI program N in ABC notation to set the instrument for a voice.
The instrument parameter on play-sheet-music sets the default for the main voice.

## Piano & Chromatic Percussion (0-15)
0 Acoustic Grand Piano | 1 Bright Acoustic Piano | 4 Electric Piano 1 | 6 Harpsichord
8 Celesta | 9 Glockenspiel | 10 Music Box | 11 Vibraphone | 12 Marimba | 13 Xylophone

## Organ (16-23)
16 Hammond Organ | 19 Church Organ | 20 Reed Organ | 21 Accordion | 22 Harmonica

## Guitar (24-31)
24 Acoustic Guitar (Nylon) | 25 Acoustic Guitar (Steel) | 26 Electric Guitar (Jazz)
27 Electric Guitar (Clean) | 29 Overdriven Guitar | 30 Distortion Guitar

## Bass (32-39)
32 Acoustic Bass | 33 Electric Bass (Finger) | 34 Electric Bass (Pick) | 36 Slap Bass

## Strings (40-49)
40 Violin | 41 Viola | 42 Cello | 43 Contrabass | 44 Tremolo Strings
45 Pizzicato Strings | 46 Orchestral Harp | 48 String Ensemble 1

## Brass (56-63)
56 Trumpet | 57 Trombone | 58 Tuba | 59 Muted Trumpet | 60 French Horn
61 Brass Section

## Reed (64-71)
64 Soprano Sax | 65 Alto Sax | 66 Tenor Sax | 67 Baritone Sax
68 Oboe | 69 English Horn | 70 Bassoon | 71 Clarinet

## Pipe (72-79)
73 Flute | 74 Recorder | 75 Pan Flute | 76 Blown Bottle | 78 Whistle | 79 Ocarina

## Synth (80-103)
80 Square Lead | 81 Sawtooth Lead | 88 New Age Pad | 89 Warm Pad | 94 Halo Pad

## Ethnic (104-111)
104 Sitar | 105 Banjo | 106 Shamisen | 107 Koto | 108 Kalimba
109 Bagpipe | 110 Fiddle | 111 Shanai

## Percussive (112-119)
114 Steel Drums | 115 Woodblock | 116 Taiko Drum

## Instrument Combos That Work Well
- Jazz combo: Piano(0) + Acoustic Bass(32) + Drums
- Rock band: Electric Guitar(27) + Electric Bass(33) + Drums
- Classical: Violin(40) + Cello(42) + Piano(0)
- Folk: Acoustic Guitar(25) + Flute(73) + Violin(40)
- Latin: Acoustic Guitar(24) + Acoustic Bass(32) + Flute(73)
- Brass ensemble: Trumpet(56) + Trombone(57) + French Horn(60) + Tuba(58)
- String quartet: Violin(40) + Violin(40) + Viola(41) + Cello(42)`,

  drums: `# Drum Patterns

## Adding Drums to ABC
Use %%MIDI drum in your ABC notation. Syntax:
  %%MIDI drum <pattern> <notes...> <velocities...>

Pattern characters: d=drum hit, z=rest
Notes: MIDI percussion numbers (see below)
Velocities: 0-127 (volume for each hit)
Supply one note and one velocity per d hit, in separate lists. A z rest takes
NO note or velocity placeholder. If the counts do not match, no drums play.

Also set: %%MIDI drumon (enable) and optionally %%MIDI drumoff (disable)

## Key Percussion Notes
35 Acoustic Bass Drum | 36 Bass Drum 1 | 38 Acoustic Snare | 40 Electric Snare
42 Closed Hi-Hat | 44 Pedal Hi-Hat | 46 Open Hi-Hat | 49 Crash Cymbal 1
51 Ride Cymbal | 53 Ride Bell | 54 Tambourine | 56 Cowbell
75 Claves | 76 Hi Wood Block

## Ready-to-Use Patterns

### Rock (4/4)
%%MIDI drumon
%%MIDI drum dddd 36 42 38 42 90 70 100 70

### Jazz Swing (4/4)
%%MIDI drumon
%%MIDI drum dzddzd 51 51 51 42 80 60 80 50

### Bossa Nova (4/4)
%%MIDI drumon
%%MIDI drum dddddddd 36 76 38 76 36 76 38 76 80 50 70 50 80 50 70 50

### Waltz (3/4)
%%MIDI drumon
%%MIDI drum dzz 36 90

### Shuffle (4/4)
%%MIDI drumon
%%MIDI drum ddddzd 42 42 38 42 42 60 60 100 60 60

### Reggae (4/4)
%%MIDI drumon
%%MIDI drum zdzd 42 38 60 90

### March (4/4)
%%MIDI drumon
%%MIDI drum dddd 38 38 38 38 100 60 80 60

### Latin (4/4)
%%MIDI drumon
%%MIDI drum dddddddd 36 75 42 75 36 75 38 75 90 60 50 60 90 60 100 60

## Tips
- Use %%MIDI drumoff to stop drums at a specific point
- A pattern of any length is stretched to fill one bar, or %%MIDI drumbars N bars
- For bars of count-in before the melody, use the tool's drumIntro parameter:
  the style's drums play them, or a click if there is no style
- A drum pattern in the tune replaces the style's drums
- Longer patterns allow more rhythmic detail (e.g., 8 chars for 4/4 = eighth-note resolution)`,

  "abc-syntax": `# ABC Notation Quick Reference

## Header (required)
X:1            % tune number
T:Title        % title
M:4/4          % time signature (also 3/4, 6/8, C for common time)
L:1/4          % default note length (1/4=quarter, 1/8=eighth)
Q:1/4=120      % tempo in BPM
K:C            % key signature (C, G, D, Am, Em, Bb, etc.)

## Notes
C D E F G A B  % middle C (C4, MIDI 60) through B4
c d e f g a b  % C5 through B5, one octave above
C, D, E,       % C3 D3 E3 (comma = down one octave)
c' d' e'       % C6 D6 E6 (apostrophe = up one octave)

## Accidentals
^C = C sharp | _C = C flat | =C = C natural

## Note Lengths (relative to L: value)
C    = 1 unit     C2  = 2 units    C4  = 4 units
C/2  = half unit  C/4 = quarter    C3/2 = dotted

## Rests
z = rest (same length rules: z2, z/2, etc.)

## Bars and Structure
|     bar line           |: :| repeat
|1    first ending       |2   second ending
||    double bar         |]   final bar

## Chords and Harmony
[CEG]   simultaneous notes (chord voicing)
"C"     guitar chord symbol (placed above staff, plays with gchord)
"Am7"   jazz chord (renders above, plays accompaniment)
"^Verse"  text annotation above the staff ("_text" below); display only.
          Put section labels on the first bar of a line and keep them short:
          text starting in a line's last bar runs past the right edge.

## Ties and Slurs
C-C    tie (same pitch)
(CDE)  slur (different pitches)

## Tuplets
(3CDE  triplet    (5CDEFG  quintuplet

## Dynamics and Articulations
!p! !pp! !f! !ff! !mf! !mp! !sfz!    dynamics
!<(! !<)!  !>(! !>)!                  hairpins, opening and closing
.C = staccato   !accent!  !tenuto!  !marcato!  !fermata!
!trill! !mordent! !uppermordent! !turn! !roll! (~C)   ornaments
All of these are played, not only printed.

## Lyrics
w: Twin-kle twin-kle lit-tle star
Under the line of notes they belong to: a space or a hyphen for each note, _ holds a syllable over
one more note, * leaves a note out. They are PRINTED, not sung: say so to whoever asked for a song.
In a pattern, sing() does sing: get-strudel-guide, topic 'interactive'.

## Multi-Voice
V:1 name="Melody" clef=treble
%%MIDI program 73
C D E F | G A B c |
V:2 name="Bass" clef=bass
%%MIDI program 32
C,2 G,2 | C,2 G,2 |

## Repeats and Navigation
|: ... :|       simple repeat
|1 ... :|2 ...  first/second endings

!D.C.alfine! !fine!                back to the beginning, stop at Fine
!D.S.alcoda! !segno! !dacoda! !coda!   back to the segno, then leap to the coda
Each jump is made once, and repeats are not taken again after it. Put D.C., D.S.
and Fine on the bar line they belong to: GABc !fine!|

## Transposing
%%transpose 2 in the header, before K:, moves the whole tune up 2 semitones:
notes, key signature, chord symbols and sound together.`,

  arrangements: `# Arrangement Patterns

## Two-Voice: Melody + Bass
X:1
T:Two Voice Example
M:4/4
L:1/4
K:C
V:1 name="Melody" clef=treble
%%MIDI program 73
E G A G | E C D2 |
V:2 name="Bass" clef=bass
%%MIDI program 32
C,2 G,2 | A,2 G,2 |

## Melody + Chord Symbols (auto-accompaniment)
When you include "chord" symbols like "C", "Am", "G7" above notes,
the player adds bass and chords under them.

Use these MIDI directives to control accompaniment:
%%MIDI gchord fzcz     % chord pattern (f=bass, z=rest, c=chord)
%%MIDI chordprog 0     % instrument for chords (0=piano)
%%MIDI bassprog 32     % instrument for bass (32=acoustic bass)
%%MIDI chordvol 70     % chord volume (0-127)
%%MIDI bassvol 80      % bass volume (0-127)

Example:
X:1
T:With Accompaniment
M:4/4
L:1/4
K:C
%%MIDI gchord fzcz
%%MIDI chordprog 24
%%MIDI bassprog 32
%%MIDI chordvol 70
%%MIDI bassvol 80
"C"E G c G | "Am"A c e c | "F"F A c A | "G"G B d B |

## Volume Balancing Guidelines
- Melody: 100-127 (loudest)
- Chords: 60-80 (supporting)
- Bass: 70-90 (foundational)
- Drums: controlled by velocity in drum pattern

## Directive Placement
Global directives (drums, gchord, bassprog, chordprog) go BEFORE any V: lines,
right after the K: line. They apply to the whole tune. Per-voice directives
(program, channel) go inside each voice block.

## Per-Voice Instrument Assignment
V:1
%%MIDI program 73
%%MIDI channel 1
V:2
%%MIDI program 42
%%MIDI channel 2
V:3
%%MIDI program 32
%%MIDI channel 3

A voice called after an instrument plays on it: V:1 name="Vln I", V:2 name="Cello",
V:3 name="Bb Clarinet". A program line still decides where there is one.

## Bowed or plucked
"^pizz." above a note has a violin, viola, cello or double bass pluck from there on;
"^arco" goes back to the bow.

## Where they sit
Solo strings, brass and winds sit from left to right in the order of the score. Everyone
else is in the middle. There is no directive for it.`,

  genres: `# Genre Templates

Complete, working ABC examples. Use as starting points for composition.

## Jazz Standard
X:1
T:Blue Afternoon
M:4/4
L:1/8
Q:1/4=140
K:Bb
%%MIDI program 0
%%MIDI gchord fzcz
%%MIDI chordprog 0
%%MIDI bassprog 32
%%MIDI bassvol 80
%%MIDI chordvol 65
"Bbmaj7"d2 f2 d2 Bc | "Eb7"_e2 g2 e2 cB | "Dm7"d2 f2 a2 fd | "G7"g2 f2 e2 dc |
"Cm7"c2 e2 g2 ec | "F7"f2 e2 d2 cB | "Bbmaj7"d4 f4 | "Bbmaj7"d6 z2 |]

## 12-Bar Blues
X:1
T:Easy Blues
M:4/4
L:1/8
Q:1/4=100
K:G
%%MIDI program 27
%%MIDI gchord fzczfzcz
%%MIDI chordprog 27
%%MIDI bassprog 33
"G7"G2 _B=B d2 =f2 | "G7"d2 _B=B G4 | "G7"G2 _B=B d2 =f2 | "G7"g2 =fd _B=B G2 |
"C7"c2 _e=e g2 _b2 | "C7"g2 _e=e c4 | "G7"G2 _B=B d2 =f2 | "G7"d2 _B=B G4 |
"D7"d2 fa c'2 a2 | "C7"g2 _e=e c2 _B2 | "G7"G2 _B=B d2 =f2 | "D7"d4 z4 |]

## Folk Song
X:1
T:Morning Meadow
M:3/4
L:1/8
Q:1/4=108
K:D
%%MIDI program 25
"D"D2 F2 A2 | "G"B4 A2 | "A"c2 B2 A2 | "D"F4 D2 |
"Bm"B,2 D2 F2 | "G"G4 F2 | "A"E2 F2 E2 | "D"D6 |]

## Classical Minuet
X:1
T:Minuet in G
M:3/4
L:1/4
Q:1/4=120
K:G
V:1 clef=treble
%%MIDI program 40
d | "G"G A B | "C"A G F | "G"G B d | "D"A2
d | "G"B G B | "Am"A F A | "D7"G F E | "G"D2 |]
V:2 clef=bass
%%MIDI program 42
z | G,2 z | C,2 z | G,2 z | D,2
z | G,2 z | A,2 z | D,2 z | G,,2 |]

## Rock
X:1
T:Power Drive
M:4/4
L:1/8
Q:1/4=130
K:Em
%%MIDI program 29
"Em"e2 e2 e2 fg | "Em"e2 d2 B2 A2 | "C"c2 c2 c2 de | "D"d2 c2 B2 A2 |
"Em"e2 e2 g2 e2 | "Am"a2 g2 e2 d2 | "B7"B2 ^d2 f2 d2 | "Em"e4 z4 |]

## Bossa Nova
X:1
T:Gentle Wave
M:4/4
L:1/8
Q:1/4=130
K:C
%%MIDI program 24
%%MIDI gchord fzcfzc
%%MIDI chordprog 24
%%MIDI bassprog 32
%%MIDI bassvol 85
%%MIDI chordvol 65
"Cmaj7"e2 g2 c'2 ge | "Dm7"f2 a2 d'2 af | "G7"d2 g2 b2 gd | "Cmaj7"e4 c4 |
"Am7"c2 e2 a2 ec | "Dm7"d2 f2 a2 fd | "G7"B2 d2 g2 dB | "Cmaj7"c6 z2 |]

## Lullaby
X:1
T:Starlight Dreams
M:3/4
L:1/4
Q:1/4=72
K:F
%%MIDI program 10
"F"C F A | "Bb"B2 A | "C7"G E C | "F"F3 |
"Dm"D F A | "Bb"B2 G | "C7"E G c | "F"F3 |]`,

  styles: `# Style Presets

Set the style parameter to add drums, bass and chords. The bass and chords
follow the chord symbols ("C", "Am7") above the melody; a tune without any gets
the drums alone. A chord lasts until the next symbol; "N.C." silences the band's
chords.

Each style has a pattern for the metres listed. In another metre the bass and
chords play a plain pattern, without drums.

| Style     | Metres             | Drums                               | Bass             | Chords               |
|-----------|--------------------|-------------------------------------|------------------|----------------------|
| rock      | 2/4 4/4 3/4 6/8 12/8 | kick, backbeat snare, eighth hats   | electric (33)    | clean guitar (27)    |
| jazz      | 2/4 4/4 3/4        | ride, pedal hat, feathered kick     | walking upright (32) | piano (0)        |
| bossa     | 2/4 4/4            | kick, cross-stick clave, light hats | upright (32)     | nylon guitar (24)    |
| waltz     | 3/4                | soft kick on 1, hats on 2 and 3     | upright (32)     | piano (0), oom-pah-pah |
| march     | 2/4 4/4 3/4 6/8 12/8 | bass drum and snare                 | tuba (58)        | brass section (61)   |
| reggae    | 2/4 4/4            | one drop on beat 3, offbeat hats    | electric (33)    | offbeat guitar (27)  |
| folk      | 2/4 4/4 3/4 6/8 12/8 | soft kick, a shaker in 4/4          | upright (32)     | steel guitar (25), strummed |
| classical | 2/4 4/4 3/4 6/8 12/8 | none                                | cello (42)       | strings (48), held   |

Jazz sounds best with swing: 60 to 66.

Your own %%MIDI lines win over the style, wherever you write them: gchord,
drum, bassprog, chordprog, bassvol, chordvol, drumoff, gchordoff.`,

  "midi-directives": `# MIDI Directives Reference

Place these in your ABC notation to control playback. Each directive starts with %%MIDI.

## Instrument
%%MIDI program <0-127>          Set instrument for current voice
%%MIDI channel <1-16>           Set MIDI channel (10 = percussion)

## Accompaniment (requires chord symbols in notation)
%%MIDI gchord <pattern>         Chord pattern: f=bass, c=chord, z=rest
%%MIDI chordprog <0-127>        Instrument for chord accompaniment
%%MIDI bassprog <0-127>         Instrument for bass line
%%MIDI chordvol <0-127>         Chord volume
%%MIDI bassvol <0-127>          Bass volume
%%MIDI gchordon                 Enable chord accompaniment
%%MIDI gchordoff                Disable chord accompaniment

The pattern is stretched to fill the bar. b plays bass and chord together; G H I
J K pick single notes of the chord from the lowest up (g h i j k: an octave
higher); a number lengthens (f2c).

Common gchord patterns:
  fzcz       = bass-rest-chord-rest (4/4 standard)
  fzczfzcz   = bass-rest-chord-rest x2 (4/4 busy)
  fzfz       = bass-rest-bass-rest (4/4 minimal)
  fzz        = bass-rest-rest (3/4 waltz)
  fcc        = bass-chord-chord (3/4 oom-pah-pah)
  zcfz       = rest-chord-bass-rest (reggae)
  fzcfzc     = bass-rest-chord-bass-rest-chord (bossa)

## Drums
%%MIDI drumon                   Enable drums
%%MIDI drumoff                  Disable drums
%%MIDI drum <pattern> <notes...> <velocities...>
%%MIDI drumbars <n>             Pattern length in bars (default 1)
(Count-in bars are the drumIntro tool parameter, not a directive.)

## Transpose
%%MIDI transpose <n>            Move the sound by n semitones, not the page
                                (for both, %%transpose <n> before K:)

## Dynamics
%%MIDI beat <a> <b> <c> <n>     First-beat, strong-beat, weak-beat volumes (0-127)
All four integers are required; n is not used, write 1.
%%MIDI beat 100 90 80 1
%%MIDI beataccents              Accent the beats (default)
%%MIDI nobeataccents            Even emphasis

## Example: Full Setup
%%MIDI program 73
%%MIDI drumon
%%MIDI drum dddd 36 42 38 42 90 70 100 70
%%MIDI gchord fzcz
%%MIDI chordprog 0
%%MIDI bassprog 32
%%MIDI chordvol 70
%%MIDI bassvol 80`,
};
