/**
 * @file The Strudel guide's topics about music. What is drawn is in strudel-guide-stage.ts and strudel-guide.ts.
 *
 * What a function is called and takes, search-music-docs knows, and what a pattern came out as, the
 * answer to play-live-pattern says. So these say what neither can: which of the many to reach for,
 * and what makes it good. Every example runs, and every number about sound was measured in our own
 * engine (tests/guide-*.test.ts hold the first; the second was done by hand on Strudel 1.4.0).
 *
 * String.raw, so a backslash is a backslash. A backtick is written ${"`"}.
 */
import { STRUDEL_STYLES } from "./strudel-styles.js";

const T = "`";

export const MUSIC_GUIDES = {
  "mini-notation": String.raw`# Mini-notation: rhythm as a string

One string is one cycle, and a cycle is a bar as long as you write bars. What
stands in it shares the bar evenly.

s("bd sd bd sd")              four quarter notes
s("bd ~ sd ~")                ~ is a rest
s("bd [sd sd] bd sd")         [ ] puts several into one place: here two eighths
s("hh*8")                     * repeats within its place, and can change: "hh*<8 16>"
s("bd/2")                     every second bar
s("bd!3 sd")                  ! writes the place again: bd bd bd sd
note("c3@3 e3")               @ holds: three parts, then one; "c3 _ _ e3" is the same
note("<c3 a2 f2 g2>")         < > plays one of them per bar
note("<c3 a2 f2 g2>*2")       two per bar
note("<c3!3 g2>")             three bars of c3, one of g2
s("bd(3,8)")                  3 hits spread over 8 steps: x..x..x.
s("bd(3,8,2)")                the same, begun two steps later
note("{c3 eb3 g3}%8")         8 steps a bar from a row of 3: it turns against the bar
s("hh*8?")                    leaves out half of them, others each time; "?0.2" a fifth (with the 0)
s("[bd|sd|cp]*4")             one of them, at random
s("bd:3")                     the fourth sound of that name
n("0 .. 7").scale("C:major")  0 1 2 3 4 5 6 7
s("bd*4, ~ cp, hh*8")         commas: all at once

## Rhythm comes from the left
What stands first is struck, and what follows only says how:
note("c4 e4 g4 a4").s("piano")    four notes
s("piano").note("c4 e4 g4 a4")    ONE note: s("piano") is struck once a bar, and the others are lost
s("piano*4").note("c4 e4 g4 a4")  four again. Strudel says nothing of it.
n() is a number in a scale or a chord. Without either, n("0 3 5 7").s("piano") is one pitch, four times.

## Space or comma
note("[c4 e4 g4]")                one after another
note("[c4,e4,g4]")                together: a chord
note("<[c4,e4,g4] [f4,a4,c5]>")   a chord per bar

## Count the places
A wrong rhythm is mostly a miscounted one. "[a b c]" is a triplet; three 16ths
and a rest are "[a b c ~]". Write drums in four groups of four and nothing slips:
s("[bd ~ ~ bd] [~ ~ bd ~] [~ ~ bd ~] [~ ~ ~ ~]")
Longer lines go into a backtick string, which may run over several lines, a bar to
a line, inside < >.

## Which quotes
"double" and ${T}backtick${T} strings are patterns: notes, sounds, and every value that
changes. Plain text takes 'single' quotes: addresses, file names, the options of
draw methods, canvas and layer names. In a backtick pattern ${"$"}{...} is NOT filled in: it vanishes, and everything after it.`,

  genres: `# Styles

A style is its tempo, its drums, its bass, and what it leaves out. Below, each in a few
lines, and then one piece in full. Those with an id have such a piece, with form and mix:
get-strudel-guide({ topic: "genres", piece: "techno" }). Read the nearest one before you
write: keep how it is built, and write your own notes.

Drums stand in 16ths, x a hit, a group for each beat.

- house (id house), 118-126 BPM. Kick on every beat, clap on 2 and 4, open hat between the
  beats, a shaker in swung 16ths. Bass in the kick's gaps. Ninth chords, short, off the beat,
  the same rhythm every bar.
- techno (id techno), 128-140. One riff of a few notes that never changes, while its filter does,
  over 32 bars and more. A rumble under the kick. Hardly any chords.
- drum & bass, jungle (id dnb), 165-175. Kick [x... .... ..x. ....], snare on 2 and 4 with quiet
  ones between. Bass and chords at half that speed, long notes. Jungle: a break cut up,
  s("drumloop:5").loopAt(2).slice(16, ...), or one you write for the kit "trio".
- build and drop, dubstep (id drop), 140 felt as 70: snare on 3 only. The build takes the bass
  away; the drop has it, and the tune an octave up.
- lo-fi hip hop (id lofi), 70-90. Kick [x... ...x .x.. ....], snare a little late, hats swung.
  Ninth chords, soft and filtered. A tune with more rests than notes.
- synthwave (id synthwave), 80-118. A drum machine, its snare in a big room, bass in 8ths with its octave,
  arpeggio in 16ths, four plain triads.
- chiptune (id chiptune), 120-180. Two pulses, a triangle, noise. Chords as fast arpeggios.
- afrobeat (id afrobeat), 100-115. Bell, congas, bass and two guitars, each with a pattern of its
  own that leaves room for the others. One or two chords for the whole piece.
- jazz (id jazz), 100-220. Ride [x... x.x. x... x.x.] in triplets, hi-hat on 2 and 4, bass in
  quarters that steps into the next chord, piano short and between the beats.
- ambient (id ambient). No drums. Loops of 5, 7 and 8 bars that never line up, slow attacks.
- cinematic (id cinematic), 70-100. One small motif from the first bar to the last; each section
  adds a voice above the others; a bar of nothing before the largest.
- solo piano, lullaby (id piano), 50-80. A tune in long notes, a hand of broken chords under it
  at half its loudness, a rest after every phrase. A lullaby has three beats and five notes.
- trap, 130-150 felt as 70: clap on 3 only, hats in 8ths with rolls ("hh*8" where one place is
  [hh*3]), few long 808 notes that are bass and kick in one, a dark bell.
- boom bap, 84-96. Kick [x..x ..x. ..x. ....], snare on 2 and 4, hats swung, two bars of piano.
- funk, 96-112. Everybody on beat 1, then holes. Kick [x.x. ..x. ..x. .x..], snare on 2 and 4
  with ghost notes, bass in 16ths on root, octave and seventh, a muted guitar.
- disco, 112-124. House drums played by a person: snare on 2 and 4, bass in octaves, strings.
- reggae, 66-80. Kick and rim together on 2 and 4, nothing on 1, chords short on every off-beat, a round bass
  that leaves beat 1 empty. Dub: take parts away and let the echo play.
- bossa nova, 60-72. Rim [x..x ..x. ..x. .x..], kick [x..x x..x x..x x..x] very soft, bass on root
  and fifth with it, ninth and sixth chords off the beat.
- waltz: a bar has three places. "c2 [e3,g3] [e3,g3]", and setcps(bpm/60/3).

## House in full
${STRUDEL_STYLES[0]!.code}`,

  sounds: String.raw`# Sounds

s() picks a sound, note() or n().scale() its pitch. A name that does not exist is
silent, and you are told of it, in the answer or once it plays.

## Kits: ten of ours, with .bank("trio")
Every kit answers to every drum: bd sd rim cp hh oh cr rd lt mt ht cb sh tb perc, each about as loud as in the
others. Write the beat once and try it on three of them.
  boom       an 808: a deep round kick on G, bd:3 rings for seconds. Hip hop, trap, slow music
  punch      hard, a little dirty, bright cymbals. House, techno
  tin        a small dry rhythm box. Bossa, dub, quiet songs
  dust       those three through an old sampler. Lo-fi, boom bap
  trio       a jazz drummer with sticks, light and open. Jazz, soul, whatever breathes
  garage     big, old and loud. Rock, blues, indie
  hands      cajón, congas, claves, shaker, darbuka. Latin and Arab rhythms, or over any other kit
  junk · opera · sun   bins and rails · Beijing gongs · the solar wind
There are several of each, s("sd:1") is another stroke. On trio, garage and much of opera a low .velocity() is a softer
stroke, another recording; on the others it is the same one, quieter.
A whole loop: s("drumloop:5").loopAt(2), played by hand, :0 to :5; cut up with .slice(16, "0 1 2 3 ...").

## Instruments of ours, for s()
  keys     rhodes parlour (honky-tonk piano) comboorgan (sixties)
  bass     boom_bass (808 in tune: .cut(1)) darkbass (bass guitar)
  strings  twang (electric guitar) zither erhu
  struck   hang glasses tabla
  voices   aah ooh jawharp mouth (pops, lips, a whistle)
  pads     angelpad (five clouds in C minor)
  places   frogs wolves elk workshop staplegun solarwind
  rooms    .ir('chapel') .ir('concerthall'), each with .room(1)
search-music-docs finds more by what they are like ("short bright clap", "dusty kick"), and says of each how
loud it is and how low and high it goes.

## Synths
sine (pure: sub bass), triangle (soft), square (hollow), pulse (with .pw(.1) to .pw(.5): thin to
hollow), sawtooth (bright, the usual start), supersaw (many saws: .unison(5) .detune(.2)
.spread(.8)), sbd (a synthetic kick), white pink brown (noise), crackle (dust, with .density()),
z_sine z_square z_sawtooth z_triangle z_noise z_tan (old games), bytebeat.
A bare oscillator is a test tone. What makes it an instrument:

note("c3 eb3 [g3 bb3] c4").s("sawtooth").decay(.2).lpf(600).lpenv(3).lpdecay(.12)              // pluck
note("c2*8").s("sawtooth").decay(.15).lpf(300).lpenv(4).lpq(9).ftype("ladder")                 // acid
note("<c2 eb2>").s("supersaw").unison(3).detune(.3).lpf(700).hpf(60)                           // reese bass
note("<[c3,eb3,g3] [ab2,c3,eb3]>").s("supersaw").attack(.4).release(.8).lpf(1500).gain(.3)     // pad
note("c4 [e4 g4] b4 g4").s("sine").fm(1.6).fmh(1).fmdecay(.4).fmsustain(.2).decay(1).sustain(.2)   // electric piano
note("<c5 g5 e5>").s("sine").fm(3).fmh(3.5).fmdecay(1).decay(1.5)                              // bell
note("<[c3,e3,g3] [a2,c3,e3]>").s("user").partials([1, .8, .6, .3, 0, .2]).gain(.4)            // organ
note("c1 ~ ~ [~ c1]").s("sine").penv(24).pdecay(.05).decay(.7).distort("1.5:.6")               // 808
note("[c4 g4]*8").s("pulse").pw(.25).decay(.08)                                                // game

## Recorded players
violin g3-e7, viola c3-a6, cello c2-a5, contrabass c1-g4, strings (a section) c2-d6,
violin_pizz viola_pizz cello_pizz pizzicato, upright_bass c1-f#4,
flute b3-c7, oboe bb3-ab6, clarinet d3-c7, bassoon bb1-d5, soprano_sax ab3-eb6, alto_sax c#3-a5,
trumpet e3-eb6, horn a1-f5, trombone e2-c5, tuba c1-c4, guitar e2-b5, xylophone f4-c8;
and with .bank("studio"): piano harp marimba glockenspiel timpani.

note("<[g4@3 a4 b4@4] [d5@6 ~ ~]>").s("violin").velocity("<[.6 .75 .9] .7>").clip(1.05).room(.3)

- One gain is about as loud on all of them; plucked ones are 4 dB softer.
- .velocity() picks a softer or harder recording, so it is how a phrase breathes: rise to its
  highest note and fall from there.
- Bow and breath hold a note. Give them long notes that touch, .clip(1.05), and a rest where a
  player would breathe. Sixteenths by the bar are for pizzicato, piano and mallets.
- One line for each player. For chords take strings, or several players, widest apart at the bottom.
- An .attack() softens the bow; above .3 it is no longer a violin.
- .cut() .chop() .slice() .speed(-1) work on them; .loop() does nothing, a bow holds as long as the note.

## General MIDI, 128 instruments
.s("gm_...") and the same numbers as %%MIDI program in ABC. The useful ones that nobody recorded:
gm_epiano1 (soft) gm_epiano2 gm_harpsichord gm_clavinet gm_celesta gm_music_box gm_vibraphone:3
gm_tubular_bells gm_drawbar_organ gm_rock_organ gm_church_organ gm_accordion gm_harmonica
gm_acoustic_guitar_steel gm_electric_guitar_clean gm_electric_guitar_muted gm_electric_guitar_jazz
gm_distortion_guitar gm_electric_bass_finger gm_electric_bass_pick gm_fretless_bass gm_slap_bass_1
gm_synth_bass_1 gm_string_ensemble_1 gm_synth_strings_1 gm_choir_aahs gm_voice_oohs gm_brass_section
gm_synth_brass_1 gm_tenor_sax gm_baritone_sax gm_recorder gm_pan_flute gm_ocarina gm_pad_warm
gm_pad_new_age gm_pad_halo gm_sitar gm_banjo gm_koto gm_kalimba gm_steel_drums gm_taiko_drum.
They hold as long as the note, and fetch their sound the first time (a second or two).

## Older sounds, still there
Plain bd sd hh oh rim cp cr rd ht mt lt sh cb tb; their hh, rd and sh want a gain above 1. And 71 drum machines,
.bank("RolandTR909") .bank("LinnDrum"): collected from the net, and nobody can say who allowed it. In a piece of
yours take boom for an 808, punch for a 909, tin for a CR-78.

VCSL, instruments from the whole world, free to use:
  keys     steinway kawai fmpiano clavisynth pipeorgan_loud pipeorgan_quiet organ_full
  plucked  harp folkharp psaltery_pluck strumstick dantranh
  winds    sax saxello ocarina harmonica recorder_soprano_sus recorder_alto_sus recorder_tenor_sus didgeridoo
  mallets  balafon kalimba vibraphone tubularbells handbells handchimes wineglass gong
  drums    darbuka cajon conga bongo tom_mallet hihat sus_cymbal, mridangam (dhin dhum ka ki na ta tha thom)
  small    shaker_large tambourine cabasa cowbell woodblock guiro clave agogo belltree triangles sleighbells
Many play an octave above what you write: all winds here but the didgeridoo, everything plucked but harp, balafon,
kalimba, vibraphone, handchimes, wineglass, kawai, pipeorgan_quiet and organ_full; clavisynth two. The drums and the small ones are recorded far too quietly. darbuka, cajon and shaker_large take a gain of 2 beside a
kick; for conga, bongo, cowbell, woodblock, tambourine, cabasa and guiro take the kit hands, where they are at their level. marimba, glockenspiel and timpani are heard only with .bank("studio").
They ring to their own end unless you set .clip(1) or .release(.2).

## Your own sounds (mine, my_*)
The listener can load an audio file or record a few seconds from the microphone.
It stays on their device and is kept there. The first is called mine; each one after that takes my_<title>
("Kitchen door.wav" becomes my_kitchen_door). Use them in s() like any other sound, with no .bank():

s("mine")                                               // one hit per bar
s("my_door ~ mine ~")                                   // several own sounds together
s("mine").slice(4, "0 2 1 3")                           // rearrange four cuts (.splice() keeps them in tempo)
s("mine").slice([0, .25, .52, .78], "0 2 1 3")          // or at detected cut points
note("c3 e3 g3").s("mine")                              // when the sound has a detected pitch

On another device, or without that sound loaded, a plain knock or tone stands in so the rhythm and tune are
still heard. To carry a short recording inside the code itself so the piece works anywhere, including strudel.cc,
put a samples() line with a data URI before the pattern (the player can write this line for you):

samples({ mine: 'data:audio/wav;base64,...' })          // drum or one-shot
samples({ mine: { c4: 'data:audio/wav;base64,...' } })  // pitched, keyed by its root note

When the player shows you code with a carried sound, the audio appears as …(N chars) — keep that line as it is in your update, and the player restores the sound.`,

  effects: String.raw`# Sound shaping and effects

## Filter: where a synth finds its place
.lpf(800)            lets through what is below 800 Hz; pads and basses need it most
.lpq(8)              a whistle at that point, 0 to 20
.lpenv(4)            each note opens it by 4 octaves, and .lpdecay(.15) closes it again
.ftype("24db")       steeper; "ladder" is the acid one
.hpf(150)            clears out what is below; .bpf(900) leaves a band, like a telephone
.djf(.3)             a DJ's knob: under .5 takes the top, over it the bottom, of everything on its .orbit()
.vowel("<a e i o>")  it speaks

## Envelope, in seconds
.decay(.2)                     alone: a pluck that falls to nothing
.attack(.4).release(.8)        a pad. An attack longer than the note never gets loud.
.adsr(".01:.2:.5:.3")          all four, as one string with colons
.clip(.5)                      how much of its place a note fills: short; 1.05 joins them up
.attack(.01).release(.05)      where a synth note clicks

## Movement
A signal is read once for each note, so it moves from note to note:
note("c2*16").s("sawtooth").decay(.1).lpf(tri.rangex(200, 3000).slow(16)).lpq(6)
Inside a long note something must move by itself:
note("<c2 ab1>").s("sawtooth").lpf(500).lfo({ sync: 4, depth: 2 })          // the control before it, 4 times a bar
note("<c2 ab1>").s("supersaw").lpf(300).env({ attack: 1.5, depth: 6 })       // once, slowly
note("<c3 ab2>").s("sawtooth").lpf(1500).tremolosync(8).tremoloshape("square")   // a gate in 8ths
note("<c4 eb4>").s("sawtooth").lpf(1200).vib(5).vibmod(.2).phaser(.4)        // vibrato; phaser counts turns a second
note("<c2 g1>").s("pulse").pwrate(.6).pwsweep(.4).lpf(900)                   // its width swings
Sources: sine cosine saw tri square, isaw (falls), perlin and berlin (wander), rand (jumps). They run from 0 to 1:
sine.range(.2, .8), for frequencies rangex, and .slow(8) for eight bars.

## An echo belongs to the orbit, a room to the note
An orbit is a channel with ONE delay. Two parts on it with different .delaysync() or .delayfeedback()
reset each other's echo at every note. All parts are on orbit 1 until you say otherwise, so a part with
an echo of its own gets .orbit(2), (3) ... Rooms ring on side by side, whatever their size. (Only here:
at strudel.cc an orbit has one room too, and a new size cuts the old one off.)

.room(.3)                      how much goes in; .roomsize(6) how large; .roomlp(3000) how dark
.delay(.35).delaysync(3/16)    echoes a dotted eighth apart, in time at any tempo
.delayfeedback(.6)             how many; from .8 on it does not stop
.delaytime(.2)                 the same in seconds, and so out of time

## The kick makes room
.duckorbit(2) stands ON THE KICK and names the orbit that gives way. Never the kick's own.
stack(
  s("bd*4").bank("punch").duckorbit("2:3").duckattack(.2).duckdepth(.8),
  note("f1*8").s("sawtooth").lpf(400).orbit(2),
  note("<[ab3,c4,eb4] [ab3,db4,f4]>").s("supersaw").lpf(1500).gain(.3).room(.4).orbit(3)
)

## Dirt and punch
.distort("2:.4")               amount and volume: 2 with .4 is about as loud as before
.distort("2:.4:fold")          its kind: soft cubic (mild), diode asym hard (edge), fold sinefold chebyshev (strange)
.crush(5)                      fewer bits; .coarse(6) fewer samples
.transient(.6)                 more attack to a drum; .transient("-.5:.5") more body
.compressor("-20:4:10:.003:.1")   on the whole stack, with .postgain(.7) after it: it gets 1 or 2 dB louder

## Who has the last word
A control later in the line replaces an earlier one, also around a stack: stack(a.room(.5), b).room(.2) gives both .2.
To turn a group down and keep its balance: stack(a, b).mul(postgain(.5)).
The player brings every piece to the same loudness by itself. gain() and postgain() are for the balance between parts.

## Left and right
.pan(.3), .pan(sine.slow(4)), .jux(rev) (the right side backwards), .juxBy(.4, x => x.late(1/16)).
Keep kick, snare and bass in the middle. Any .pan(), .pan(.5) too, makes a mono sound 3 dB
softer, and most are: plain synths, our kits, violin, rhodes. Stereo ones (piano, supersaw) keep their level. The recorded
players have seats of their own, violins left and cellos right, until you pan them.

## FM and pitch
.fm(3) brightness, .fmh(2) the ratio: whole numbers are tones, 3.5 or 1.4 bells. .fmdecay(.2) lets only the
beginning be bright. .penv(12).pdecay(.05) falls into each note from an octave above: drums, lasers.
Strudel has no glide. .penv(3).pattack(.08) slides up into a note from 3 semitones below, .penv(-3) down from above:
note("c3 eb3 g3 f3").s("sawtooth").lpf(900).penv("-5 3 4 -2").pattack(.08)     // from each note to the next

## Samples
.speed(.5) an octave down and half as fast; -1 backwards. .begin(.2).end(.6) a part of it.
.fit() as long as its place; .loopAt(2) two bars; .slice(8, "0 3 2 1") pieces in any order, and splice in
place of slice keeps them in tempo; .chop(8), .striate(8) grains; .cut(1) the next one stops this one (open hats).

## An order of your own
Effects always run in one fixed order. .FX() makes another:
note("c2*4").s("sawtooth").FX(lpf(500), distort("3:.3"), lpf(2500))

## Does nothing in this player
.chorus .amp .leslie .squiz .accelerate .krush .ring .comb .triode .lock: they are TidalCycles' own.`,

  patterns: String.raw`# Patterns: what to reach for

## Feel
s("hh*8").swingBy(1/4, 4)                 holds back every second 8th; 1/3 is a shuffle, 1/6 hardly noticed
s("~ sd ~ sd").late(.012)                 behind the beat, .early() ahead. In cycles: .01 is 20 ms at 120 BPM
s("hh*16").velocity("[1 .4 .7 .4]*4")     accents: the cheapest way from machine to player
s("bd").struct("x ~ ~ x ~ ~ x ~")         a rhythm for whatever stands before it; chords too
A note asks for its .gain() and .lpf() once, as it begins: of "1 .3 1 .3" a chord held for the bar gets the 1
and nothing else. Strike it as often, .struct("x*4"), and it pumps.
s("bd(3,8)")                              spread evenly. (3,8) (5,8) (5,16) (7,16) carry whole styles
s("bd").euclidish(3, 8, sine.slow(8))     the same, wandering between even and exact
s("bd").beat("0,7,10", 16)                on these of 16 steps

## The same, and yet not
.lastOf(4, x => x.ply(2))                 in every fourth bar
.lastOf(8, () => s("sd*4, bd ~ bd ~"))    something else in every eighth: a fill
.firstOf(4, rev), .when("<0 0 1 0>", x => x.fast(2))
.sometimesBy(.2, x => x.ply(2)), .degradeBy(.3), .someCyclesBy(.25, rev)
.iter(4)                                  begins a quarter later each bar
.chunk(4, x => x.ply(2))                  a quarter of it, another one each bar
.scramble(4), .shuffle(4)                 its quarters in any order, with and without repeats
.linger("<1 1 1 .25>")                    a line that is the same every bar: in the fourth, only its first quarter, four times
.ply("<1 1 2 [1 3]>"), .palindrome(), .inside(2, rev)
What stands there is a function: x => x.fast(2), or fast(2). A pattern in its place, .sometimes(gain(.5)), silences everything.

## Chance that you can keep
Every bar of a random line is another one, and none is remembered. .ribbon(13, 2) takes two bars of it from
bar 13 and repeats them: now it is a riff. Try other numbers until it is a good one.
n(irand(8).seg(8)).scale("A3:minor:pentatonic").degradeBy(.3).ribbon(13, 2)
s("hh*16").velocity(perlin.range(.4, 1))      drifts, where rand jumps
note(choose("c3", "eb3", "g3").seg(8))        choose, wchoose, irand and rand begin a line of their own; x.choose(...) picks by the values of x

## Tunes
n("0 2 4 [6 7]").scale("D4:dorian")                   steps of a scale, 0 the root, 7 the octave
n("0 2 4 [6 7]").scale("<D4:dorian G3:mixolydian>")   the same steps over other chords
n("<[0 2] [4 3]>*2").scale("C4:minor").scaleTranspose("<0 -2 1>")   a sequence
n("0 2 4 7").scale("C4:minor").off(1/8, x => x.add(note(12)).velocity(.5))   its echo an octave up
note("c4 eb4 g4").superimpose(x => x.add(note(.08)))  twice, and out of tune: thicker
note("c4 e4").add(note("<0 5 7 0>"))                  moves the riff
note("c4 e4").transpose("<0 5 7 0>")                  the same, and right everywhere: numbers go with numbers, note() with note(),
                                                      and note("c4").add(12) or note("c4".add(note(12))) do nothing
note("c4 eb4 g4 ~").off(1/2, x => x.add(note(7)))     a canon: a second voice, half a bar later and a fifth higher
note("[e5 f5 e5 d5]@2 [d5 e5 d5@6] c5@4").s("flute")  ornaments are written out: a turn, a mordent
note("60 62.4 64.8 67.2 69.6")                        numbers are keys of a piano, 60 is c4, and may lie between them

Scale names: tonic, colon, words with colons between: C:major A:minor D:dorian G:mixolydian E:phrygian F:lydian
C:minor:pentatonic A:minor:blues C:harmonic:minor C:melodic:minor E:phrygian:dominant C:whole:tone C:hirajoshi
C:in-sen C:iwato C:pelog C:persian C:hungarian:minor C:lydian:dominant C:altered C:diminished C:bebop

## Chords
chord("<Dm9 G13 C^9 A7b9>").voicing()                 the notes nearest to the chord before
chord("<C^7 Am7>").voicing().struct("~ x ~ [x x]")    in a rhythm
chord("<C^7 Am7>").voicing().arp("0 1 2 3 2 1 0 2")   broken: 0 is the lowest
n("0 [1 2] 3 2").chord("<C^7 Am7>").voicing()         picked, as a guitar or a harp does it: never a wrong note, on beyond the octave
"<C^7 Am7>".rootNotes(2).note().struct("x ~ x x")     its bass
chord("<C^7 F^7>").anchor("<c4 c5>").voicing()        lower or higher
Names: C Cm C7 Cm7 C^7 (major seventh) C^9 C9 Cm9 C13 C6 C69 Csus C7sus Cadd9 Cm7b5 Co7 C7b9 C7#9 C7b13. Cmaj7, Cmin7,
Cdim and Csus4 are not known, and silent.
A strummed guitar, each string a little later:
const strum = i => n(i).struct("x ~ [x x] [~ x]").chord("<G Em C D>").voicing().late(i * .008)
stack(...[0, 1, 2, 3].map(strum)).s("gm_acoustic_guitar_steel").clip(1.2)

## Who plays when
stack(a, b) together. arrange([8, a], [16, stack(a, b)]) one section after another, each [bars, pattern].
cat(a, b) a bar each. "<verse@4 chorus@2>".pickRestart({ verse: ..., chorus: ... }) sections by name.
In arrange a section begins its patterns at THEIR first bar and, when it comes again, goes on where it stopped: an
8-bar tune in a 4-bar section plays its first half, and its second the next time round. pickRestart begins anew each time. What should run on under the changes stays outside, and the others get a mask:
stack(
  note("{c2 c2 eb2}%8").s("sawtooth").decay(.15).lpf(tri.rangex(200, 3000).slow(32)),
  s("bd*4").mask("<1!12 0!4>"),
  s("~ cp").mask("<0!8 1!8>")
)
A mask goes round by itself, so its bars must add up to its section's: <0!4 1!12> is for 16. Make the section 24 bars
long and leave the mask, and that part drops out again at bar 17.

## Tempo and metre
setcps(bpm/60/4) for four beats in a bar, /3 for three. arrange([1, a], [7/8, b.fast(8/7)]) has a bar
that is an eighth short: write seven steps in b.
.cps("<.5!7 .4>") on a part slows the whole piece down in every eighth bar.
s("hh*4, rim*3") is three against four; "{c2 eb2 g2}%16" a figure of three that drifts through the bar.`,

  craft: String.raw`# Craft: what makes a piece good

## One idea, carried all the way
Say it in a sentence before you write: a figure, a rhythm, a sound, a turn of harmony. Every part serves
it, and it goes somewhere: a loop is where a piece begins, not the piece.

## Groove
- One part says the beat, another plays against it. The bass goes where the kick is not.
- Write the bar of every part under the others, in 16ths. Where all of them hit is an accent;
  where nobody does, it breathes. If every 16th is taken, nothing swings.
- Loud and soft matter more than timing: ghost notes at a third of the loudness, every bar alike.
- One feel for everybody: the same swing on hats, bass and keys, the snare always 10 ms late.
  Random timing is a bad drummer.
- How long a bass note is matters as much as where it is. Shorten it until the kick is clear.
- Repeat two bars until the body knows them, change the last beat of the fourth or eighth, and have
  other drums for the second part: a ride for the hats, a busier kick, congas.

setcps(102/60/4)
stack(
  s("[bd ~ bd ~] [~ ~ bd ~] [~ ~ bd ~] [~ bd ~ ~]").gain(.7),
  s("[~ ~ ~ ~] [sd ~ ~ sd] [~ sd ~ sd] [sd ~ ~ sd]").velocity("[1 1 1 1] [1 1 1 .3] [1 .3 1 .3] [1 1 1 .25]").gain(.55),
  s("hh*16").velocity("[1 .5 .8 .5]*4").gain(1.1),
  note("<[[e2 ~ ~ e2] [~ e3 ~ d3] [~ ~ b2 ~] [d3 ~ e2 ~]] [[e2 ~ ~ e2] [~ e3 ~ d3] [~ ~ g2 g#2] [a2 ~ b2 ~]]>")
    .s("gm_slap_bass_1").clip(.7).gain(1),
  note("[~ ~ [g3,d4] ~] ~ [~ [g3,d4] ~ ~] ~").s("gm_electric_guitar_muted").gain(1.4).pan(.7)
).swingBy(1/8, 8)

## A tune
- Four to eight bars. One bar over and over is a pattern, not a tune.
- A short figure; the same again with another end; something else, higher; the figure again.
- Long notes on notes of the chord, short ones between them. Mostly steps, one leap, one highest
  note and that once. A quarter of the time it is silent.
- Somebody answers it: another instrument, in its rests.

## Harmony
Familiar chords carry: Am F C G, Dm7 G7 C^7, F G Em Am, Cm Ab Eb Bb. Sevenths and ninths make them soft, plain
triads bright. A second part wants chords of its own, and beginning on another one is enough:
  Am F C G, then F G Em Am · Dm9 G13 C^9 Am9, then F^9 E7b13 Am9 D9 · Fm9 Db^9, then Bbm9 Eb9 Ab^9 C7#9
The same tune over other chords is new again. One chord from outside the key, once, is what people remember
(Fm or Bb in C).

## From a loop to a piece
Whole, as a song and as an orchestra: topic 'gallery', pieces 'long-way-round' and 'eight-bars'.
Write the loop. Then write what answers it, with its own chords, tune or bass line: chorus to verse, bridge to
theme, second drop to first. When the first comes back it has changed: an octave higher, a second voice,
fuller chords, other drums. Functions make that short:

setcps(100/60/4)
const drums = stack(s("bd ~ bd ~").gain(.7), s("~ sd ~ sd").gain(.5), s("hh*8").gain("[1.3 .8]*4"))
const band = (names, roots) => stack(
  chord(names).voicing().s("gm_epiano1").gain(.45).room(.3),
  note(roots).struct("x ~ ~ x ~ x ~ ~").s("gm_electric_bass_finger").clip(.8).gain(1.5))
const tune = note("<[e5@3 d5 c5@2 ~ ~] [a4@5 ~ c5 d5] [e5@3 g5 e5@2 ~ ~] [d5@6 ~ ~]>").s("flute").gain(.8).room(.3)
const lift = note("<[a5@3 g5 f5@2 ~ ~] [b5@4 a5 g5@2 ~] [g5@3 e5 b4@2 ~ ~] [c5@5 ~ d5 e5]>").s("flute").gain(.8).room(.3)
const verse = band("<Am7 F^7 C^7 G>", "<a1 f1 c2 g1>"), chorus = band("<F^7 G Em7 Am7>", "<f1 g1 e1 a1>")
arrange(
  [4, verse], [8, stack(verse, drums, tune)], [8, stack(chorus, drums, lift)],
  [4, stack(verse, tune)],                                                     // smaller, before the last time
  [8, stack(chorus, drums, lift, lift.sub(note(12)).s("cello"))]
)

## Build and drop
- A build takes away before it adds: first the bass goes, then the kick. Then it gets fuller and
  higher: a roll that doubles (4, 8, 16), noise and filters that open, and in the last half bar nothing.
- What comes back must have been missing: the low end, the width, the tune.
- The drop is loud because the bar before it was empty, not because its gain is higher.
Whole, in 32 bars: topic 'genres', piece 'drop'.

## Form
- Give it a shape: quiet, build, silence, impact, after. The same strength for 32 bars is wallpaper.
- Begin with the idea, not with eight bars of hi-hat. Every 8 bars something comes, goes or changes,
  with a fill or a gap that says so.
- Before the end there is less, so that the end is more: the drums stop, or the bass, and the tune stays.
- It ends: all stop on the first beat, parts leave in the order they came, or it fades:
  .postgain("<1!4 .7 .45 .25 .1>"). Then it begins again, because nothing stops the player from inside:
  [2, silence] last is a breath, [64, silence] keeps it over.
- Techno turns one riff for minutes, and music to work or sleep to has no events. They live on slow change: a
  filter that takes a minute, loops of different lengths, chance held with .ribbon(), and one new colour halfway.

## Mix
Gains to begin with, measured, for parts that sit well together:
  kick .75 · snare, clap .5 · hh and rd 1 to 1.4, those of a 909 or LinnDrum .2 to .4
  bass: filtered sawtooth 1 to 1.3, sine and triangle .6 to .75, upright_bass .8, gm_electric_bass_finger 1.6
  chords: gm_epiano1 .5, piano .4, supersaw .2, strings .3 · tune: piano .85, synth .4 to .6, a recorded player .7
- Drums are 5 to 10 dB louder than synths at the same gain. Times 1.4 is 3 dB, times 2 is 6.
- The tune is 3 dB over what accompanies it, and that of the chorus no softer than that of the verse: when another
  instrument takes over, look up how loud it is (search-music-docs says).
- A soft piece is soft in touch, not in level: piano or harp alone want a gain of 1.5 to 2, or one has to turn it up.
- Below 120 Hz only the kick and ONE bass, and they take turns: by .duckorbit() or by where the notes are.
  Chords and pads get .hpf(150).
- Two parts in one octave with one kind of sound are heard as one. Move one by an octave, filter it, or pan it.
- Room on what is far away, little on what keeps time, none on the bass.

## With pictures
- One musical thing is one visual thing, all the way through: chord is colour, pitch is height, kick is
  size, section is camera. Follow onEvent, which knows what was played; a.fft knows only how loud.
- The frame may be 380 px wide: lines from 2 px, text from 14 px, titles from 32 px. Something is to be seen
  from the first bar. One or two effects at a time, the big one kept for the drop.

## Before you send it
What does one hear after 5 seconds, after 30, after 60, at the end? If it is the same thing, change the chords or
the tune, not the effects. Then send it. A server on the person's own computer reads the notes and answers who plays
when, what comes back, and what is likely to go wrong; a loop or a clash that it names may be just what you want.
The hosted one checks only that the code can be read, so ask the person what they hear.`,

  tips: String.raw`# Working with the player

## What does not work, and says nothing
- Only the LAST expression plays. setcps(), all(), await initHydra(), samples() and const lines go before it.
  Several parts are one stack(...), or lines that each begin with $: (or a name, drums: and bass:).
- note("c3").add(12) changes nothing: a bare number has no place among controls. .add(note(12)), or .transpose(12).
- .sometimes(gain(.5)) silences the whole piece. These take a function: .sometimes(x => x.gain(.5)).
- "[c4 e4 g4]" is one note after another, "[c4,e4,g4]" a chord.
- Cmaj7 is C^7. An unknown chord, scale or sound is a hole in the music.
- .lpf(800, 10) sets no resonance: every control is a call of its own, .lpf(800).lpq(10).
- .bank("RolandTR909") goes with s("bd"), it is no sound itself.
- samples("github:...") in double quotes is read as a rhythm: "[mini] parse error", or nothing. Single quotes for plain text.
- In a backtick pattern, ${"$"}{...} vanishes, and everything after it. Write the notes out, or join strings outside of it.
- .euclid(3, 8, 1) fails; .euclidRot(3, 8, 1) turns it, and "bd(3,8,1)" does too.
- A sample rings to its own end, however short its note is: .clip(1) stops it there.

## Tempo
setcps(bpm/60/4). The tool's bpm does the same and wins over a plain setcps() in the code, so give one of
them. Where code computes its tempo or changes it on the way, leave bpm out.

## The tool's other parameters
title is shown above the player. visuals gives a picture to code that has none, and theme the colours: topic
'visuals'. autoplay starts at once where the browser allows it; mostly the person presses Play.
Every call makes a new player. To change one that is playing, open it with session: true and use
update-session: the new code comes in on the beat.
The person can edit the code and press Ctrl+Enter. Name the parts (const bass = ...) and leave a number or
two that are worth turning, or slider(.5, 0, 1) in place of one.

## From a score and back
convert-abc-to-strudel makes a pattern of an ABC tune, with its chords. The other way, write C E G c for
note("c4 e4 g4 c5"), and one bar of ABC for each cycle. %%MIDI program 73 is .s("gm_flute").
A score can also be ONE sound: write a quartet, then put a beat under it, or cut it up.

const { bars } = await score('duo', ${T}X:1
M:4/4
L:1/4
K:Am
V:1 name="Violin"
V:2 name="Cello"
[V:1] A c e d | c B A2 |
[V:2] A,2 E,2 | A,,4 |${T})
setcps(90/60/4)
stack(s("duo").loopAt(bars).slice(8, "<[0 1 2 3] [4 5 6 6]>*2"), s("bd ~ bd ~").bank("dust"))

It stands before the pattern. A bar of it is a cycle, and it is played anew at your tempo, in its own key. The
players are there alone too: "duo_violin", "duo_cello". It gives back { bars, cps, parts, problems }; cps is its
own tempo. A third argument takes { style: 'jazz', swing, transpose, cps, room: false }: style adds a band, and with
cps it keeps one tempo and .speed() bends it like a tape. A minute is the longest it can be.
Whole, with a band under it: topic 'gallery', piece 'borrowed-strings'.

More about Strudel: search-music-docs, which has its whole reference, and strudel.cc/learn.`,

  advanced: String.raw`# Advanced: samples, wavetables, chords by the book, more signals

## Samples from elsewhere
One line before the pattern. In the player only these addresses are open:
samples('github:tidalcycles/dirt-samples')      any public repository on GitHub with a strudel.json
samples('shabda:rain:4,bell:2')                 finds sounds on freesound.org by their name
Any other https address is BLOCKED there. Browser-mode only (--render-mode browser), so also a map of your own:
samples({ kick: 'kick/01.wav' }, 'https://example.com/samples/').
Then the names play like any other. They are not checked in the answer: it cannot see what is in there.

## Wavetables
None is built in. A pack from elsewhere comes with samples(), its names begin with wt_, and .bank() names it. .wt(0 to 1) is the
place in the table, .warp() and .warpmode('sync') bend it, .wtenv() moves it inside a note. Movement without a table: a pulse with .pwrate(), .fm() with .fmdecay().

## Old games
z_square, z_sawtooth, z_noise and the others have controls of their own: .slide() .deltaSlide() .zmod() .zcrush().
note("c4 e4 g4").s("z_sawtooth").attack(.01).decay(.1).sustain(0)
note("c2*2").s("z_noise").decay(.2).slide(-2)

## Chords by the book
voicing() takes the notes nearest to .anchor("c5"), under it unless .mode("above") or "duck" or "root" says otherwise.
.dict("lefthand") plays them as a jazz pianist's left hand, without the root.
Voicing dictionaries: "ireal", "ireal-ext", "lefthand", "triads", "guidetones", "legacy". Your own: addVoicings.
Endings that "ireal" knows: ^7 ^9 ^13 ^7#11 6 69 m7 m9 m11 m6 7 9 11 13 7b9 7#9 7b5 7#5 7#11 7b13 7alt 13b9 sus 7sus 9sus
13sus add9 2 5 o o7 h7 m7b5 m^7. A chord over another bass is written as two parts.
Numerals become chords with analyze-harmony: in C minor VI7 is Ab7, and V7/ii, the dominant of ii, is A7.

## One part moves another
s("bd*4").duckorbit(2) is the common case. Any signal can be put on a bus and moved by there:
stack(
  s("one").seg(16).gain(perlin.range(0, 1)).bus(1).dry(0),
  note("<c2 ab1>").s("supersaw").lpf(400).bmod({ b: 1, depth: 3 })
)

## A room from a recording
s("sd*2").room(.6).ir("shaker_large")     any loaded sound as the echo of a place; .irspeed(.5) makes it longer

## Functions of your own
const dub = register('dub', (amount, pat) => pat.delay(amount).delaysync(3/16).delayfeedback(.6))
s("~ rim").dub(.5)`,
} as const;
