// =============================================================================
// Four pieces of the gallery that are only music: an orchestra, a song, a
// string quartet as a sample, and gongs in a tuning of their own. Written on the
// studio's own engine, 23 December 2026. Served as the others are (src/strudel-gallery.ts).
// =============================================================================

/** A backtick, which cannot stand in these strings by itself. */
const T = "`";

export const EIGHT_BARS = String.raw`// EIGHT BARS THAT STAY — a passacaglia for orchestra: one bass line, eight times, and everything that can happen above it
// Read it from the end: the last block is the list of variations. Each says who plays, how loud, and at what tempo.
// Change first: who has the tune in III. The ground, the chords and the tunes are written to fit one another: change one, and look at the others.
const bpm = perMinute => perMinute / 60 / 3            // three beats to a bar
setcps(bpm(56))                                        // where it begins; from there each variation has a tempo of its own (${T}pace${T})

// ── the ground, and what it carries ─────────────────────────────────
const ground = "<d3 c3 bb2 a2 bb2 g2 [e2 a2] d2>"
const chords = "<Dm F Gm A7 Bb Gm [Eh7 A7] Dm>"
const inner  = "<[f3,a3,d4] [f3,a3,c4] [g3,bb3,d4] [g3,a3,c#4] [f3,bb3,d4] [g3,bb3,d4] [[g3,bb3,d4] [g3,a3,c#4]] [f3,a3,d4]>"
const theme  = "<[a4@2 d5] [c5@2 [bb4 a4]] [bb4@2 [c5 d5]] [c#5@2 [e5 d5]] [f5@2 d5] [g5@2 [f5 e5]] [[e5 g5] [f5 e5] [d5 c#5]] [d5@2 ~]>"
const second = "<[[f4 e4] [d4 e4] [f4 g4]] [[a4 g4] f4 [e4 f4]] [[g4 a4] [bb4 a4] g4] [[a4 g4] [f4 e4] [g4 e4]] [[f4 g4] [a4 bb4] [d4 f4]] [[d4 e4] [f4 g4] [bb4 g4]] [[g4 bb4] a4 [g4 e4]] [f4@2 d4]>"
const answer = "<[~ ~ [a5 bb5]] [a5@2 ~] [~ [d6 c6] [bb5 a5]] [a5@2 ~] [~ ~ [bb5 c6]] [d6@2 [c6 bb5]] [[g5 bb5] [d6 c#6] [bb5 a5]] [a5@2 ~]>"
const call   = "<[~ ~ [a4 a4]] [c5@2 [c5 c5]] [d5@2 [d5 d5]] [e5@2 [e5 e5]] [f5@2 [f5 f5]] [g5@2 [f5 g5]] [[bb5 g5] e5 [c#5 e5]] [d5@2 [a4 a4]]>"
// the same in the major, once
const groundMajor = "<d3 c#3 b2 a2 g2 f#2 [e2 a2] d2>"
const chordsMajor = "<D A Bm F#m G D [Em7 A7] D>"
const innerMajor  = "<[f#3,a3,d4] [e3,a3,c#4] [f#3,b3,d4] [f#3,a3,c#4] [g3,b3,d4] [f#3,a3,d4] [[g3,b3,d4] [g3,a3,c#4]] [f#3,a3,d4]>"
const themeMajor  = "<[a4@2 d5] [c#5@2 [b4 a4]] [b4@2 [c#5 d5]] [a4@2 [f#5 e5]] [d5@2 b4] [a5@2 [g5 f#5]] [[g5 f#5] e5 [d5 c#5]] [d5@3]>"

// ── how loud: .gain() is how it is played (a soft note is another recording), .postgain() how loud we hear it
const pp = .3, p = .45, mf = .8, f = 1.3, ff = 1.9
const grow = (from, to, bars = 8) => saw.range(from, to).slow(bars)

// ── who sits where ──────────────────────────────────────────────────
const sits = (name, { pan, room, level = 1 }) => (line, loud) => note(line).s(name).gain(loud).postgain(level).pan(pan).room(room)
const mix = level => all => all.mul(postgain(level))                 // the whole orchestra louder or softer, played as hard as before
const violins    = sits("violin", { pan: .24, room: .3 })
const violins2   = sits("violin", { pan: .36, room: .32 })
const violas     = sits("viola", { pan: .58, room: .32 })
const cellos     = sits("cello", { pan: .68, room: .3, level: 1.5 })
const basses     = sits("contrabass", { pan: .78, room: .3, level: 2.6 })
const section    = sits("strings", { pan: .42, room: .36 })
const plucked    = sits("cello_pizz", { pan: .66, room: .3 })
const pluckedLow = sits("contrabass_pizz", { pan: .7, room: .3, level: 2.2 })
const flute      = sits("flute", { pan: .45, room: .4 })
const oboe       = sits("oboe", { pan: .54, room: .4 })
const clarinet   = sits("clarinet", { pan: .42, room: .4 })
const bassoon    = sits("bassoon", { pan: .58, room: .4 })
const horns      = sits("horn", { pan: .3, room: .5 })
const trumpets   = sits("trumpet", { pan: .62, room: .45 })
const trombones  = sits("trombone", { pan: .7, room: .45 })
const harp       = sits("studio_harp", { pan: .2, room: .4 })
const timpani    = sits("studio_timpani", { pan: .5, room: .45, level: 1.8 })
// Which stroke: 6 swells for four seconds, 11 and 12 are hard ones.
const cymbal = (n, loud) => s("sus_cymbal").n(n).gain(loud).pan(.55).room(.4)

const figure     = (steps, sym, anchor) => n(steps).chord(sym).anchor(anchor).voicing().fmap(v => v.note)    // the chord, picked out note by note
const eighths    = (loud, sym = chords, anchor = "d5") => part => part(figure("[0 2] [1 2] [0 2]", sym, anchor), loud)
const sixteenths = (loud, anchor = "a5") => part => part(figure("[0 1 2 3] [2 1 2 3] [4 3 2 1]", chords, anchor), loud)
const rippling   = (loud, sym = chords) => harp(figure("0 1 2 3 4 5", sym, "d4"), loud)
const pace       = (from, to, bars = 8) => x => x.cps(saw.range(bpm(from), bpm(to)).slow(bars).segment(3))   // beats a minute, from here to there

arrange(
  // I. the line alone
  [8, stack(pluckedLow(ground, p), plucked(ground, p)).apply(mix(2)).apply(pace(56, 56))],
  // II. it is given a harmony
  [8, stack(pluckedLow(ground, p), cellos(ground, pp), section(inner, grow(.22, .34))).apply(mix(1.25)).apply(pace(56, 58))],
  // III. an oboe has the tune
  [8, stack(pluckedLow(ground, p), section(inner, .3), oboe(theme, mf)).apply(pace(58, 60))],
  // IV. the woodwind talk it over
  [8, stack(pluckedLow(ground, p), section(inner, .26), oboe(theme, .6), clarinet(second, .6), flute(answer, .55), rippling(.5)).apply(pace(60, 64))],
  // V. the strings take it
  [8, stack(basses(ground.sub(12), mf), cellos(ground, mf), eighths(grow(.45, .8))(violas), violins(theme, grow(.8, 1.2)), violins2(theme.sub(12), .7), horns(inner, grow(.3, .6)), bassoon(second.sub(12), .6)).apply(mix(.72)).apply(pace(64, 70))],
  // VI. the brass are heard coming
  [8, stack(basses(ground.sub(12), f), cellos(ground, f), eighths(f)(violas), sixteenths(grow(.7, 1.4))(violins), violins2(theme, f), trombones(inner, grow(.4, 1.1)), trumpets(call, grow(.45, 1.2)), oboe(theme, f), clarinet(second.add(12), 1),
            timpani("<d3 [~ ~ d3] ~ a2 ~ ~ a2*6 [d3 ~ a2*4]>", grow(.4, 1.3)), cymbal("<~!7 6>", .9)).apply(mix(.5)).apply(pace(70, 78))],
  // VII. all of them
  [8, stack(basses(ground.sub(12), ff), cellos(ground, ff), trombones(theme.sub(12), ff), horns(theme.sub(12), ff), trumpets("<[d5,a4] [c5,a4] [d5,bb4] [e5,c#5] [f5,d5] [g5,d5] [[g5,d5] [e5,c#5]] [d5,a4]>", f),
            sixteenths(1.5, "a6")(violins), violins2(theme.add(12), ff), violas(inner.ply(6), f), section(inner.add(12), 1.2),
            flute(theme.add(12), ff), oboe(theme.add(12), f), clarinet(second.add(12), f), bassoon(ground, f),
            timpani("<d3*3 [~ ~ a2] [~ ~ d3] a2*6 ~ [~ ~ d3] a2*12 [d3 ~ ~]>", ff), cymbal("<12 ~ ~ ~ 11 ~ ~ ~>", 1.1)).apply(mix(.4)).apply(pace(78, 70))],
  // VIII. and then one violin, in the major
  [8, stack(cellos(groundMajor, .32), section(innerMajor, .22), violins(themeMajor, .55), rippling(.4, chordsMajor), horns("<[~ ~ ~] ~ ~ ~ [d4@3] [f#4@3] [e4@3] [d4@3]>", .26)).apply(mix(1.15)).apply(pace(58, 54))],
  // IX. the last of it
  [4, stack(section("<[f#3,a3,d4] [g3,b3,d4] [f#3,a3,d4,a4] ~>", "<.24 .22 .2 0>").clip("<1 1 1.8 1>"), flute("<a5@3 [b5@2 a5] [a5@3] ~>", .3), harp("<[d3 a3 d4 f#4 a4 d5] [g2 d3 g3 b3 d4 g4] [d3 a3 d4 f#4 a4 d5] ~>", .35), pluckedLow("<d2 g2 d2 ~>", p)).apply(mix(1.4)).apply(pace(52, 40, 4))],
).roomsize(5).roomlp(9000)`;

export const LONG_WAY_ROUND = String.raw`// THE LONG WAY ROUND — a whole song in one pattern: two verses, three choruses, a bridge, an ending
// Read it from the end: the last block is the running order. Above it, who plays; above that, what they know.
// Change first: the tempo, or the order of the sections.
const tempo = 88 / 60 / 4
setcps(tempo)

// Chords: ^7 is a major seventh, h7 half-diminished, -6 a minor sixth.
// ── what the band knows ─────────────────────────────────────────────
const verseChords  = "<G^7 [F#h7 B7b9] Em7 [Dm7 G7] C^7 C-6 [G^7 E7] [Am7 D7sus]>"
const chorusChords = "<C^7 D Bm7 Em7 C^7 A7 [G D7sus] G>"
const bridgeChords = "<Eb^7 F Dm7 Gm7 Eb^7 Cm7 Bm7 [E7sus E7]>"
const endChords    = "<[G D7sus] Em7 [C^7 C-6] [Bm7 E7] [Am7 D7sus] G69>"

const verseTune = ${T}<
  [~  d4 g4 a4 b4  _  _  a4] [~  a4 b4 c5 b4  _  a4 f#4]
  [g4 _  _  e4 _   e4 g4 a4] [b4 a4 _  f4 _   _  ~  d4]
  [e4 _  g4 b4 _   b4 a4 g4] [a4 _  g4 eb4 _  _  ~  ~]
  [~  d4 g4 b4 g#4 _  _  b4] [c5 b4 a4 g4 a4  _  b4 d5]>${T}
const chorusTune = ${T}<
  [e5 _ _ d5 b4 _ g4 _] [a4 _ _ b4 a4 _  f#4 _] [d5 _ _ c5 b4  a4 _  f#4] [g4 _ _ _  ~  e4 g4 b4]
  [e5 _ _ d5 b4 _ d5 _] [g5 _ _ e5 c#5 _ a4 _]  [b4 _ _ a4 g4  _  a4 _]   [g4 _ _ _  _  _  ~  ~]>${T}
const chorusSecond = ${T}<
  [g4 _ _ g4 g4 _ e4 _] [f#4 _ _ g4 f#4 _ d4 _] [f#4 _ _ a4 f#4 f#4 _ d4] [e4 _ _ _  ~  b3 e4 g4]
  [g4 _ _ g4 g4 _ g4 _] [c#5 _ _ c#5 a4 _ g4 _] [g4 _ _ f#4 d4 _  e4 _]   [d4 _ _ _  _  _  ~  ~]>${T}
const bridgeTune = ${T}<
  [~  ~ bb4 c5 d5 _ g5 _] [f5 _ _ c5 _  a4 c5 _]  [d5 _ _ a4 f4 _ a4 _]    [bb4 _ _ _ ~ g4 bb4 d5]
  [g5 _ _ f5 d5 _ bb4 _]  [eb5 _ _ d5 c5 _ g4 _]  [d5 _ _ c#5 b4 _ f#4 _]  [a4 _ b4 _ g#4 b4 c#5 e5]>${T}
const endTune = ${T}<
  [b4 _ _ a4 g4 _ a4 _] [g4 _ _ _ ~ e4 g4 b4] [e5 _ d5 _ eb5 _ d5 c5] [d5 _ _ b4 g#4 _ b4 _]
  [c5 _ b4 _ a4 _ g4 a4] [b4@3 d5@5]>${T}
const celloTune = ${T}<
  [d4@6 e4 d4] [c4 d#4] [e4@6 d4 c#4] [c4 b3] [c4@3 d4] [eb4@3 [d4 c4]] d4 [e4@2 g4 f#4]>${T}

const verseBass  = "<[g1 ~ d2 g2] [f#1 ~ b1 [~ f#1]] [e2 ~ b1 e1] [d2 ~ g1 [~ b1]] [c2 ~ g1 c2] [c2 ~ eb2 g1] [b1 ~ e2 [~ g#1]] [a1 ~ d2 [~ d2]]>"
const chorusBass = "<[c2 ~ [~ g1] c2] [c2 ~ [~ d2] c2] [b1 ~ [~ f#1] b1] [e2 ~ [~ b1] d2] [c2 ~ [~ g1] c2] [c#2 ~ [~ e2] a1] [d2 ~ d2 [~ d1]] [g1 ~ [d2 g1] ~]>"
const bridgeBass = "<[eb2 ~ ~ bb1] [eb2 ~ ~ f2] [d2 ~ ~ a1] [g1 ~ ~ d2] [eb2 ~ ~ bb1] [c2 ~ ~ g1] [b1 ~ ~ f#2] [e2 ~ e1 e1]>"
const endBass    = "<[d2 ~ d2 [~ d1]] [e2 ~ b1 e1] [c2 ~ c2 ~] [b1 ~ e2 ~] [a1 ~ d2 d1] g1>"

// ── who plays ───────────────────────────────────────────────────────
const pick   = "0 [2 3] [1 4] [2 3]"                       // the guitarist's fingers, counted up the chord
const clarinet   = tune => note(tune).s("clarinet").release(.12).gain(.7).postgain(1.3).room(.35).roomsize(3).orbit(2)
const sax     = tune => note(tune).s("alto_sax").release(.15).gain(.5).postgain(1.2).room(.35).orbit(2)
const guitar = (chords, fingers = pick) => n(fingers).chord(chords).anchor("e4").voicing()
  .s("guitar").clip(1.6).release(.3).gain(rand.range(.5, .62)).pan(.76).room(.15).orbit(3)
const keys   = chords => chord(chords).anchor("c5").voicing()                       // struck when the chord changes, unless a rhythm is given
  .s("gm_epiano1:1").release(.25).gain(.32).pan(.24).tremolo(3.5).tremolodepth(.25).room(.15).orbit(3)
const piano  = tune => note(tune).superimpose(add(note(-12))).s("studio_piano").release(.4).gain(.75).postgain(.9).room(.15).orbit(3)
const bass   = line => note(line).s("upright_bass").clip(.95).release(.08).gain(1).postgain(1.6)
const cello   = line => note(line).s("cello").release(.3).gain(.55).postgain(.75).room(.35).orbit(2)
const strings = chords => chord(chords).anchor("a5").voicing().s("strings").attack(.25).release(.5).gain(.3).postgain(.5).room(.35).orbit(2)

const brushes = stack(s("bd ~ [~ bd] ~").gain(.5), s("~ rim ~ rim").gain(.28), s("hh*8").gain("[.7 .4 .9 .4]*2"))
const kit     = stack(s("bd [~ bd] ~ [bd ~]").gain(.75), s("~ sd ~ sd").gain(.5), s("[rd rd]*4").gain("[.8 .4]*4"), s("~ ~ ~ [~ oh]").gain(.3))
const fill    = stack(s("bd ~ ~ ~").gain(.75), s("~ sd [~ sd] [sd sd sd sd]").gain("[.5 .5 .5 [.3 .36 .46 .6]]"))
const crash   = s("<cr ~!15>").gain(.34)                                            // on the first beat of a section

// The number is how many bars. A mask goes round: its bars must add up to the same number.
// ── the song ────────────────────────────────────────────────────────
const chorus   = stack(clarinet(chorusTune), keys(chorusChords).struct("x [~ x] ~ x"), guitar(chorusChords), bass(chorusBass))
const withFill = (beat, bars) => arrange([bars - 1, beat], [1, fill])

arrange(
  [4, guitar("<G^7 G^7 Em7 [Am7 D7sus]>").velocity(.8)],                                                    // a guitar alone
  [8, stack(clarinet(verseTune).velocity(.75), guitar(verseChords).velocity(.85),                               // the story
            stack(bass(verseBass), brushes).velocity(.7).mask("<0!4 1!4>"))],
  [8, stack(chorus, withFill(kit, 8), crash)],                                                              // the chorus
  [2, stack(guitar("<G^7 [Am7 D7sus]>"), bass("<[g1 ~ d2 g2] [a1 ~ d2 ~]>"), brushes).velocity(.7)],
  [8, stack(clarinet(verseTune).velocity(.8), cello(celloTune), guitar(verseChords).velocity(.8), keys(verseChords).velocity(.6),
            bass(verseBass).velocity(.8), withFill(brushes, 8).velocity(.8))],                              // again, with a celloTune
  [8, stack(chorus, sax(chorusSecond), withFill(kit, 8), crash)],
  [8, stack(piano(bridgeTune), keys(bridgeChords).velocity(.7), cello("<g3 a3 f3 [bb3 g3] g3 eb3 d3 [e3 g#3]>"),
            bass(bridgeBass).mask("<0!4 1!4>"), s("rd*4").gain(.5), s("<~!7 [~ ~ sd*4 sd*8]>").gain(saw.range(.1, .6)))],  // somewhere else
  [8, stack(chorus, sax(chorusSecond), strings(chorusChords)).transpose(2).stack(withFill(kit, 8), crash)],              // home, a tone higher
  [6, stack(clarinet(endTune), sax(endTune).sub(note(12)), strings(endChords).velocity("<1 .8 .8 .7 .6 .5>"),
            guitar(endChords, arrange([5, pick], [1, "0 1 2 3 4 5 6 7"])), bass(endBass)).transpose(2)
        .stack(kit.mask("<1 1 1 0 0 0>"), crash)
        .cps("<1!3 .96 [.9 .82 .74 .63] .55>".mul(tempo))],                                                   // slower, and out
).swingBy(.12, 8)`;

export const BORROWED_STRINGS = String.raw`// BORROWED STRINGS — sheet music as a sample: a string quartet, cut up under a beat, and given back whole at the end
// Change first: ${T}higher${T}. It moves key and tempo of the slices and of the band; only the ending stays as it was recorded.
// Or write other bars into the record.

// ── 1. the record: eight bars for string quartet, in D minor, at 70 ─
const record = String.raw${T}X:1
T:Borrowed Strings
M:4/4
L:1/8
Q:1/4=70
%%score [V1 V2 Va Vc]
V:V1 name="Violin I"
V:V2 name="Violin II"
V:Va name="Viola" clef=alto
V:Vc name="Cello" clef=bass
K:Dm
[V:V1] !p!(A2 d4 e f | a4) (g2 f2 | a2 g4 d2) | (e4 d2 ^c2) | !mf!(f2 a4 d'2 | d'4) (b2 g2) | (e4 g2 b2 | a2 g2 !p!^c2 e2) |]
[V:V2] !p!(F4 A4) | (d6 c2 | B6 A2) | (A4 G4) | !mf!(d2 c2 A4) | (g4 d4) | (B4 d4) | (^c2 B2 !p!G4) |]
[V:Va] !p!(D4 C4) | F8 | (D4 F4) | (D4 ^C4) | !mf!(D4 F4) | (G4 B4) | G8 | (G4 !p!E4) |]
[V:Vc] !p!D,6 A,,2 | B,,8 | G,,6 D,2 | A,,8 | !mf!F,6 A,,2 | _E,8 | B,,6 G,,2 | A,,4 !p!A,,2 ^C,2 |]
${T}
const slow = 70 / 60 / 4                                     // the tempo in the ABC, Q:1/4=70, in bars a second
await score('quartet', record, { cps: slow })                 // our own strings play it once, and that is the record

// ── 2. the sampler: the record, faster, a beat at a time ────────────
const higher = 3                                             // semitones; with 3, D minor at 70 becomes F minor at 83
const tape = 2 ** (higher / 12)                            // how fast the tape runs: higher is faster
setcps(slow * tape)
const dust  = x => x.hpf(190).lpf(5200).crush(12).vib(.55).vibmod(.14).attack(.006).release(.05).orbit(2)
// Eight bars of four beats are 32 slices, numbered from 0; what rings on after the last bar is not counted.
// Each sounds until the next one comes.
const cuts  = order => dust(s("quartet").slice(32, order).end(1).speed(tape).clip(1).cut(1)).gain(.95)
const loopA = cuts("<[16@3 17 18@2 16 17] [20@3 20 21@2 22 23] [24@3 25 26@2 24 [~ 26]] [28@2 28 29 30@2 12 13]>")
const loopB = cuts("<[0@3 1 2@2 5 ~] [4@3 4 5@2 6 7] [8@3 9 10@2 24 25] [12@2 ~ 13 14@2 [30 30] 31]>")
const vinyl = s("crackle*2").density(.06).hpf(900).gain(3.5)

// ── 3. the band that found it, written in the key of the record ─────
// Drums: the number is the recording, a higher one is a harder stroke.
const kick  = n("<[6 ~ ~ ~ ~ ~ ~ 4 ~ ~ 7 ~ ~ ~ ~ ~] [6 ~ ~ 3 ~ ~ ~ 5 ~ ~ 7 ~ ~ 2 ~ ~]>").s("bassdrum1").gain(.95).lpf(3500)
  .stack(s("<[bd:3 ~ ~ ~ ~ ~ ~ ~ ~ ~ bd:3 ~ ~ ~ ~ ~]>").gain(.5))
const snare = n("<[~ ~ ~ ~ 16 ~ ~ ~ ~ 8 ~ ~ 17 ~ ~ 9] [~ ~ ~ ~ 17 ~ ~ 8 ~ ~ ~ ~ 16 ~ 10 ~]>").s("snare_modern").gain(1.5).hpf(130)
  .stack(s("~ sd:2 ~ sd:2").gain(.22))
const hats  = n("[8 4 6 5]*4").s("hihat").gain("[1 .5 .8 .6]*4").late(rand.range(0, .008)).cut(2).pan(.6)
const drums = stack(kick, snare, hats).swingBy(.3, 8).crush(11).compressor("-20:4:6:.005:.12").room(.1).roomsize(.7).orbit(3)
const bass  = line => note(line).s("gm_electric_bass_finger:1").clip(.92).release(.05).lpf(1600).gain(.95).transpose(higher).swingBy(.3, 8)
const bassA = bass("<[d1@3 ~ d1 ~ f1 ~] [eb1@3 ~ eb1 ~ g1 bb1] [g1@3 ~ bb1 ~ g1 ~] [a1@3 ~ a0 ~ c#1 e1]>")
const bassB = bass("<[d1@3 ~ d1 ~ a1 f1] [bb1@3 ~ bb1 ~ f1 ~] [g1@3 ~ g1 ~ d1 ~] [a1@3 ~ a0 ~ c#1 e1]>")
const trumpet  = tune => note(tune).transpose(higher).s("gm_muted_trumpet:3").attack(.02).release(.1).vib(5).vibmod(.12).gain(.72).pan(.42)
  .delay(.22).delaysync(3/16).delayfeedback(.35).room(.3).roomsize(3).orbit(4).swingBy(.3, 8)
const tuneA = trumpet("<[~ ~ a4 c5 d5@2 c5 a4] [bb4@3 a4 f4@2 ~ ~] [~ g4 bb4 d5 e5@2 d5 bb4] [c#5@3 bb4 a4@2 ~ ~]>")
const tuneB = trumpet("<[a5@3 f5 d5@2 ~ a4] [g5@2 f5 d5 c5@2 ~ ~] [e5@2 d5 bb4 g4@2 bb4 c#5] [e5 d5 c#5 bb4 a4@2 ~ ~]>")

// ── 4. the order of things ──────────────────────────────────────────
arrange(
  [4, stack(cuts("<0 4 8 12>").lpf(saw.range(700, 4500).slow(4)).cps(slow * tape), vinyl)],          // somebody finds a record
  [8, stack(loopA, drums, vinyl, bassA.mask("<0!4 1!4>"))],
  [8, stack(loopA, drums, vinyl, bassA, tuneA)],
  [8, stack(loopB, drums.sometimesBy(.08, ply(2)), vinyl, bassB, tuneB.mask("<1!4 0!2 1!2>"))],
  [4, stack(drums, vinyl, loopA.mask("<[1 0 0 0] [0 0 1 0] [1 0 0 0] [1 1 0 0]>"), bassA.mask("<1 0 1 0>"))],
  [4, stack(loopA, drums.mask("<1 1 1 [1 0 0 0]>"), vinyl.mask("<1 1 1 [1 1 1 0]>"), bassA, tuneA)],
  [9, s("<quartet ~!8>").gain(1.25).cps(slow)],                                                  // and this is what it was
)`;

export const TWO_HANDS = String.raw`// TWO HANDS, ONE LINE — bronze keys in a tuning of their own; two players share one fast line, each has every other tone
// Change first: ${T}cents${T}. All the keys follow, with five tones or with seven; only the recorded gong does not.
const bpm = perMinute => perMinute / 60 / 4
setcps(bpm(56))

// ── the tuning: five tones to the octave, and only the first is on a piano ─
const cents  = [0, 125, 270, 675, 795]                         // a semitone on a piano is 100
const octave = 1212                                            // a little wide, as such keys are tuned
const lowest = 277.2                                           // hertz of tone 0; the tones are counted from there
const size   = cents.length                                    // so many tones up it is the same tone again, an octave higher
const hz = tone => { const up = Math.floor(tone / size); return lowest * 2 ** ((octave * up + cents[tone - up * size]) / 1200) }
// Every instrument is two, one a few hertz higher than the other: that is the shimmer.
const bronze = (tones, shimmer) => stack(tones.fmap(t => ({ freq: hz(t) })), tones.fmap(t => ({ freq: hz(t) + shimmer })))

// ── the metal: a bar rings at 1, 2.756 and 5.404 times its pitch ────
const keys = (tones, ring, bright, shimmer = 6.5) => bronze(tones, shimmer).s("sine").attack(.001).decay(ring).sustain(0).release(.12)
  .fm(bright).fmh(2.756).fmdecay(ring / 7).fmsustain(0).fmi20(bright * .6).fmh2(5.404).fmdecay2(ring / 16).fmsustain2(0).room(.14).roomsize(2.5)
const gangsa  = tones => keys(tones, .55, 2.2).gain(.3).stack(keys(tones.add(size), .4, 1.9).gain(.17))
const calung  = tones => keys(tones.sub(size), 1.8, .5, 5).gain(.24).pan(.45)
const jegogan = tones => keys(tones.sub(2 * size), 4.5, .22, 3).clip(1.5).gain(.24).pan(.55)
const gender  = tones => keys(tones, 1.6, .9).gain(.24)
const deep = hz(-2 * size - 1), high = hz(-size - 2)
const gong    = when => s("sine").struct(when).freq(deep).superimpose(x => x.freq(deep + 1.6)).attack(.02).decay(7).sustain(0).release(.5)
  .fm(.9).fmh(1.48).fmdecay(1.2).fmsustain(.15).penv(.6).pdecay(.3).clip(3).gain(.34).stack(s("gong:2").struct(when).gain(.5).lpf(4000)).room(.2).roomsize(2.5)
const kempur  = when => s("sine").struct(when).freq(high).attack(.01).decay(2.5).sustain(0).fm(.7).fmh(1.52).fmdecay(.5).fmsustain(0).clip(2).gain(.2).pan(.6)

// ── the tune, and the line over it that nobody plays alone: tones, not notes ─
const pokok = "<[3 4 3 1] [2 1 2 0]>", pokokB = "<[0 2 3 4] [3 1 2 0]>"
const line  = "<[8 7 8 9 8 7 8 9 7 8 9 8 7 6 7 6] [7 6 5 6 7 6 7 6 7 5 6 7 6 5 6 5]>"
const lineB = "<[5 6 7 6 7 8 7 6 8 7 8 9 8 9 10 9] [8 9 8 7 6 7 6 5 7 6 7 8 7 6 5 6]>"
const left  = whole => gangsa(whole.filterValues(t => t % 2 === 0)).pan(.18)      // one player has the even tones,
const right = whole => gangsa(whole.filterValues(t => t % 2 !== 0)).pan(.82)      // the other the odd ones
const both  = whole => stack(left(whole), right(whole))

const drums = busy => stack(
  n("<[0 ~ ~ 1 ~ ~ 0 ~ ~ 1 ~ 0 ~ ~ 1 ~] [0 ~ 1 ~ ~ 0 ~ 1 ~ ~ 0 ~ 1 0 ~ 0]>").add(n(2)).s("darbuka").speed(.8).gain(.5).pan(.42),
  n("<[~ 0 1 ~ 0 1 ~ 0 1 ~ 0 ~ 1 0 ~ 1] [~ 1 ~ 0 1 ~ 0 ~ 1 0 ~ 1 ~ ~ 0 ~]>").add(n(6)).s("darbuka").speed(.9).gain(.42).pan(.58)).degradeBy(1 - busy)
const cymbals = n("[8 6 4 6]*4").s("hihat").gain("[.7 .3 .45 .3]*4").clip(.5).pan(.5)
const reyong  = chords => keys(chords.struct("<[x ~ ~ x ~ ~ x ~ ~ x ~ x ~ ~ x ~] [x ~ x ~ ~ x ~ x ~ ~ x ~ x x ~ x]>"), .16, 1.8).gain(.16)
const gongs   = stack(gong("<x ~>"), kempur("<~ [~ ~ x ~]>"))                        // a round is two bars: the deep one begins it
const stop    = x => x.mask("<1 1 1 [1!6 0!2]>")                                   // who is in it breaks off, for a quarter of the last bar in four
const hits    = keys("<~ ~ ~ [~!4 [[0,3,5,8] ~ ~ [0,3,5,8]] [~ ~ [0,3,5,8] ~] ~ ~]>", .5, 2).gain(.2)

// ── time bends: so many beats a minute, from here to there ──────────
const bend = (from, to, bars) => x => x.cps(saw.range(bpm(from), bpm(to)).slow(bars))
const wave = x => x.velocity(sine.range(.55, 1.1).slow(4))                         // it swells every four bars

// The number is how many bars. A mask goes round: its bars must add up to the same number, or to a part of it.
arrange(
  [4,  stack(gender("<[3@2 [4 3] [1 ~]] [2 [1 2] 0@2] [5 [4 5] 3 [4 3]] [2 [4 2] [1 2] 0]>").room(.35), gong("<x ~>")).cps(bpm(56))],
  [8,  stack(calung(pokok).apply(bend(58, 66, 8)), jegogan(pokok.segment(2)), gender(pokok.add(size)).velocity(.6), gongs, drums(.35).velocity(.6).mask("<0!4 1!4>"))],
  [8,  stack(calung(pokok).apply(bend(66, 132, 8)), jegogan(pokok.segment(2)), both(line).velocity(saw.range(.35, .9).slow(8)), gongs, drums(.7).velocity(.8))],
  [16, stack(calung(pokok).cps(bpm(138)), stop(stack(jegogan(pokok.segment(2)), wave(both(line)), drums(1), cymbals.mask("<0!4 1!12>"))), hits, gongs)],
  [8,  stack(calung(pokokB).velocity(.7).cps(bpm(138)), left(lineB).velocity(.5).mask("<1!4 0!4>"), right(lineB).velocity(.5).mask("<0!4 1!4>"), gong("<x ~>"), drums(.6).velocity(.6))],
  [16, stack(calung(pokokB).apply(bend(138, 152, 16)), stop(stack(jegogan(pokokB.segment(2)), wave(both(lineB)), reyong("[3,5,8]"), drums(1), cymbals)), hits, gongs)],
  [4,  stack(calung(pokok).apply(bend(150, 60, 4)), jegogan(pokok.segment(2)), both(line).velocity(saw.range(.9, .4).slow(4)), gong("<x ~>"), drums(.6).velocity(.7))],
  [4,  stack(gender("<[3@2 [4 3] [1 ~]] [2 [1 2] 0@2] [0 ~ ~ ~] ~>").room(.35), jegogan("<3 2 0 ~>"), gong("<x ~ x ~>")).cps("<53 48 43 43>".fmap(bpm))],
)`;
