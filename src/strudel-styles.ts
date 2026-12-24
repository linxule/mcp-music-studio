/**
 * @file A complete piece for each style: form, groove and mix, and nothing to look at. get-strudel-guide
 * hands them out one at a time (topic 'genres', `piece`), and the topic itself prints one of them.
 *
 * Each was rendered through our own engine and its parts were balanced by what was measured there:
 * -11 to -20 LUFS over the whole piece, and nothing further than 3 dB over full scale before the player's limiter.
 * tests/guide-styles.test.ts runs them and reads what src/ears says of them.
 */
export interface StylePiece { id: string; title: string; code: string }

export const STRUDEL_STYLES: readonly StylePiece[] = [
  {
    id: "house",
    title: "Deep house",
    code: `// Deep house, 122 BPM. The kick pushes the chords aside; the bass answers in its gaps. In the break the chords go somewhere else and an organ sings.
setcps(122/60/4)
const kick = s("bd*4").bank("punch").gain(.65).duckorbit("2:3").duckattack(.2).duckdepth(.7)
const clap = s("~ cp ~ cp").bank("punch").gain(.6).room(.2).orbit(4)
const hats = s("[~ oh]*4").bank("punch").clip(.5).gain(.7)
const shaker = s("hh*16").bank("punch").gain("[.6 .3 .9 .45]*4").swingBy(1/5, 8)
const bass = roots => note(roots).add(note("0 0 12 <0 7>")).struct("[~ x] [~ ~ x x] [~ x] [~ ~ x ~]")
  .s("sawtooth").lpf(500).lpenv(2).lpdecay(.15).decay(.3).sustain(.3).gain(1).orbit(2)
const chords = names => stack(
  chord(names).voicing().struct("[~ x] [~ ~ ~ x] ~ [~ ~ x ~]").s("gm_epiano1").clip(.7).gain(.5).delay(.3).delaysync(3/16),
  chord(names).voicing().s("supersaw").attack(.4).release(.8).lpf(sine.range(500, 2200).slow(16)).hpf(200).gain(.18)
).room(.3).orbit(3)
const organ = note("<[~ c5@2 bb4] [~ db5@2 bb4] [~ c5 ~ g4] [ab4@2 g4 ~]>").s("gm_drawbar_organ").clip(.9).gain(.9).delay(.35).delaysync(3/16).room(.4).orbit(5)
const home = "<Fm9 Fm9 Db^9 C7#9>", away = "<Bbm9 Eb9 Ab^9 [Db^9 C7#9]>"
arrange(
  [8, stack(kick, hats, bass("<f1 f1 db2 c2>"))],
  [16, stack(kick, clap, hats, shaker, bass("<f1 f1 db2 c2>"), chords(home))],
  [8, stack(clap, shaker, chords(away), organ)],                                          // the floor drops out
  [8, stack(kick, clap, hats, shaker, bass("<f1 f1 db2 c2>"), chords(home))],
  [16, stack(kick, clap, hats, shaker, bass("<bb1 eb2 ab1 [db2 c2]>"), chords(away), organ)]
)`,
  },
  {
    id: "techno",
    title: "Techno",
    code: `// Techno, 134 BPM. One riff that never changes: six notes over sixteen steps turn it round, and the filter takes 32 bars to open. After the break a chord moves over it.
// The riff runs through; mask says when the others are there. In arrange the sweep would begin again with every section.
setcps(134/60/4)
const kick = s("bd:2*4").bank("punch").distort("1.2:.7").gain(.55).duckorbit(2).duckattack(.15)
const rumble = note("f1*16").s("triangle").velocity("[0 .5 .8 1]*4").distort("2:.4").lpf(140).gain(.7).orbit(2)
const riff = note("{f2 f2 ab2 f3 f2 eb3}%16").s("sawtooth").decay(.12)
  .lpf(tri.rangex(260, 2600).slow(64)).lpq(8).lpenv(2).lpdecay(.09).ftype("ladder").gain(1).orbit(2)
const hat = s("[~ hh]*4").bank("punch").gain(1.2)
const ticks = s("rim(5,16)").bank("punch").gain(.35).pan(sine.slow(3)).delay(.4).delaysync(3/16).orbit(3)
const clap = s("~ cp ~ cp").bank("punch").gain(.55).room(.3).orbit(4)
const ride = s("rd*4").bank("punch").gain(.8)
const stab = note("<[ab3,c4,eb4,g4]!4 [ab3,db4,f4,g4]!2 [g3,bb3,eb4,f4]!2>").struct("[~ ~ ~ x] [~ ~ x ~] ~ [~ x ~ ~]")
  .s("supersaw").decay(.14).lpf(1600).lpenv(2).lpdecay(.1).gain(.55).delay(.45).delaysync(3/16).delayfeedback(.55).room(.4).orbit(5)
stack(
  riff,
  stack(kick, rumble).mask("<1!32 0!4 1!28>"),              // four bars without a kick, where the riff is brightest
  hat.mask("<0!8 1!24 0!4 1!28>"),
  ticks.mask("<0!16 1!48>"),
  clap.mask("<0!16 1!16 0!4 1!28>"),
  ride.mask("<0!36 1!20 0!8>"),
  stab.mask("<0!34 1!30>")
)`,
  },
  {
    id: "dnb",
    title: "Drum & bass",
    code: `// Drum & bass, 172 BPM. The drums run at full speed and the bass at half. The second time the bass goes to other chords and a tune comes over it.
setcps(172/60/4)
const drums = s(\`<
  [bd ~ ~ ~ sd ~ ~ sd ~ sd bd ~ sd ~ ~ sd]
  [bd ~ ~ ~ sd ~ ~ sd ~ ~ bd ~ sd ~ sd ~]
  [bd ~ ~ ~ sd ~ ~ sd ~ sd bd ~ sd ~ ~ sd]
  [bd ~ bd ~ sd ~ ~ sd bd ~ ~ sd ~ sd sd*2 sd]>\`)
  .velocity("[1 .3 .5 .3 1 .3 .3 .2 .4 .25 1 .3 1 .3 .4 .25]").gain(.6).hpf(80)
const hats = s("hh*8").gain("[1.2 .7]*4").pan(.4)
const ride = s("~ rd ~ rd").bank("punch").gain(.9)
const sub = line => note(line).s("triangle").attack(.01).release(.08).lpf(400).gain(.75)
const reese = line => note(line).s("supersaw").unison(3).detune(.3).lpf(sine.range(500, 1600).slow(8)).hpf(150).gain(.5)
const pad = names => chord(names).voicing().s("strings").attack(.5).release(1.5).gain(.3).room(.5).roomsize(6).orbit(2)
const first = stack(sub("<[g1@3 ~ g1 ~ f1 ~] [eb1@4 ~ ~ d1@2] [g1@3 ~ bb1@2 c2 ~] [eb2@4 ~ d2 ~ d1]>"), reese("<g2 eb2 g2 [eb2 d2]>"))
const second = stack(sub("<[c2@3 ~ c2 ~ bb1 ~] [eb1@4 ~ ~ eb2@2] [f1@3 ~ a1@2 c2 ~] [d1@4 ~ d2 ~ f#1]>"), reese("<c3 eb2 f2 d2>"))
const tune = note("<[~ ~ g5@3 f5 eb5@2] [d5@5 ~ ~ bb4] [~ ~ a5@3 g5 f5@2] [f#5@4 ~ d5 ~ ~]>")
  .s("violin").attack(.05).release(.3).gain(.5).delay(.35).delaysync(3/16).room(.5).roomsize(6).orbit(3)
arrange(
  [8, stack(pad("<Gm9 Eb^7 Gm9 [Cm7 D7b9]>"), hats, drums.hpf(saw.range(1500, 200).slow(8)))],
  [16, stack(drums, hats, first)],
  [8, stack(pad("<Cm9 Eb^9 F9 D7b9>"), tune, ride)],
  [16, stack(drums, hats, ride, second, pad("<Cm9 Eb^9 F9 D7b9>"), tune.mask("<0!8 1!8>"))],
  [8, stack(drums, hats, first, pad("<Gm9 Eb^7 Gm9 [Cm7 D7b9]>"))]
)`,
  },
  {
    id: "drop",
    title: "A build and a drop",
    code: `// A drop, 140 BPM, half-time. What hits is what was missing: no bass for sixteen bars, half a bar of nothing, then all of it.
// The second drop keeps the hook and moves the chords under it.
setcps(140/60/4)
const hook = "<[f4 ~ ab4 ~ c5 ~ ~ bb4] [~ ab4 ~ f4 eb4 ~ ~ ~]>"
const pluck = note(hook).s("supersaw").decay(.2).lpf(1800).gain(.9).delay(.35).delaysync(3/16).room(.4).orbit(3)
const pad = names => chord(names).voicing().s("supersaw").attack(.3).release(.5).lpf(900).gain(.2).room(.4).orbit(3)
const roll = s("<sd*2 sd*2 sd*4 sd*4 sd*8 sd*8 sd*16 [sd*16 ~]>").gain(saw.range(.1, .4).slow(8)).hpf(300)
const riser = s("white").seg(1).lpf(saw.rangex(300, 9000).slow(8)).hpf(200).gain(saw.range(.03, .4).slow(8)).mask("<1!7 [1 0]>")
const drums = stack(
  s("<[bd ~ ~ ~] [bd ~ ~ bd] [bd ~ ~ ~] [bd [~ bd] ~ ~]>").gain(.8).duckorbit(2).duckattack(.15),
  s("~ ~ sd ~").bank("punch").gain(.6).room(.2).orbit(4), s("~ ~ cp ~").gain(.45).room(.2).orbit(4),
  s("hh*8, <~ [~ ~ ~ hh*6]>").gain("[1.2 .7]*4").pan(.55), s("<cr ~!7>").gain(.6))
const low = line => stack(
  note(line).s("supersaw").unison(3).detune(.2).lpf(300).lpenv("<4 [2 5]>").lpdecay(.2).lpq(6).distort("2:.35").hpf(90).gain(.9),
  note(line).s("sine").attack(.005).release(.05).gain(.55)).orbit(2)
const lead = note(hook).add(note(12)).s("supersaw").decay(.2).lpf(4000).gain(.9).room(.3).orbit(3)
const build = stack(pluck.hpf(saw.range(100, 1200).slow(8)), roll, riser).mask("<1!7 [1 0]>")
arrange(
  [8, stack(pluck, pad("<Fm9 Db^7>"))],
  [8, build],
  [16, stack(drums, low("<[f1@3 f1 ~ ab1 ~ c2] [f1@2 ~ eb1@2 ~ f1 eb1]>"), lead)],
  [8, stack(pluck.slow(2), pad("<Db^7 Eb Fm9 Ab^7>"))],
  [8, build],
  [16, stack(drums, low("<[db1@3 db1 ~ f1 ~ ab1] [eb1@2 ~ eb1@2 ~ g1 bb1] [f1@3 f1 ~ ab1 ~ c2] [ab1@2 ~ ab1@2 ~ g1 eb1]>"), lead, pad("<Db^7 Eb Fm9 Ab^7>").gain(.3))]
)`,
  },
  {
    id: "lofi",
    title: "Lo-fi hip hop",
    code: `// Lo-fi, 78 BPM. Ninth chords, a drummer who drags behind the beat, and a tune that leaves every second bar empty. In the middle a piano takes other chords.
setcps(78/60/4)
const chords = names => chord(names).voicing().struct("<[x ~ ~ x ~ ~ ~ ~] [x ~ ~ ~ ~ x ~ ~]>").s("gm_epiano1")
  .clip(1.6).lpf(1500).vib(.7).vibmod(.12).late(.012).gain(.5).room(.3).orbit(2)
const kick = s("<[bd ~ ~ ~ ~ ~ ~ bd ~ bd ~ ~ ~ ~ ~ ~] [bd ~ ~ ~ ~ ~ bd ~ ~ bd ~ ~ ~ ~ bd ~]>").bank("dust").swingBy(1/4, 8).gain(.55)
const snare = s("~ sd ~ sd").bank("dust").late(.014).gain(.42).room(.15).orbit(3)
const hats = s("hh*8").bank("dust").gain("[.8 1.4]*4").swingBy(1/4, 4)
const drums = stack(kick, snare, hats)
const bass = line => note(line).s("upright_bass").swingBy(1/4, 4).clip(.9).lpf(1200).gain(1.3)
const tune = n("<[~ 4 7 ~ 6 4 ~ ~] ~ [~ 2 4 ~ 1 2 ~ ~] ~>").scale("D4:dorian").s("gm_vibraphone:3")
  .swingBy(1/4, 4).gain(.65).delay(.3).delaysync(3/16).room(.4).orbit(4)
const answer = note("<[~ e5 ~ c5 ~ a4 ~ ~] [~ d5 ~ b4 g#4 ~ ~ ~] [~ c5 ~ b4 ~ g4 ~ ~] [~ a4 ~ f#4 ~ ~ e4 ~]>").s("piano")
  .swingBy(1/4, 4).late(.01).clip(1.5).lpf(2500).gain(.8).room(.3).orbit(5)
const vinyl = s("crackle*2").density(.2).gain(1.2)
const home = stack(chords("<Dm9 G13 C^9 Am9>"), bass("<[d2@3 ~ ~ d2 a1 ~] [g1@3 ~ ~ g1 b1 ~] [c2@3 ~ ~ c2 e2 ~] [a1@3 ~ ~ a1 c2 ~]>"))
const away = stack(chords("<F^9 E7b13 Am9 D9>"), bass("<[f1@3 ~ ~ f1 c2 ~] [e2@3 ~ ~ e2 b1 ~] [a1@3 ~ ~ a1 e2 ~] [d2@3 ~ ~ d2 a1 c#2]>"))
arrange(
  [4, stack(vinyl, chords("<Dm9 G13 C^9 Am9>"))],
  [4, stack(vinyl, home, drums)],
  [8, stack(vinyl, home, drums, tune)],
  [8, stack(vinyl, away, drums, answer)],
  [8, stack(vinyl, home, drums, tune)],
  [4, stack(vinyl, away, answer)]
)`,
  },
  {
    id: "synthwave",
    title: "Synthwave",
    code: `// Synthwave, 100 BPM. Eighths in the bass, sixteenths in the arpeggio, a snare in a big room. The chorus has its own chords, and the lead goes up for it.
setcps(100/60/4)
const kick = s("bd ~ bd ~").bank("punch").gain(.6)
const snare = s("~ sd ~ sd").bank("punch").gain(.45).room(.5).roomsize(3).orbit(2)
const hats = s("hh*8").bank("punch").gain("[.8 1.3]*4")
const toms = s("<~!7 [~ ~ ht*2 [mt lt]]>").bank("boom").gain(.35).room(.4).orbit(2)
const drums = stack(kick, snare, hats, toms)
const bass = roots => note("[0 0 12 0]*2").add(note(roots)).s("sawtooth").lpf(600).lpenv(1.5).lpdecay(.1).decay(.2).sustain(.4).gain(1.3)
const arp = names => chord(names).voicing().arp("0 1 2 1 3 2 1 2 0 1 2 1 3 2 1 0").add(note(12)).s("square")
  .decay(.12).lpf(sine.range(900, 3500).slow(8)).gain(.5).delay(.35).delaysync(3/16).pan(sine.range(.3, .7).slow(2)).orbit(3)
const pad = names => chord(names).voicing().s("supersaw").attack(.2).release(.6).lpf(1400).gain(.2).room(.4).orbit(5)
const lead = line => note(line).s("sawtooth").attack(.02).release(.15).vib(5).vibmod(.15).lpf(2800).gain(.4).delay(.3).delaysync(3/8).orbit(4)
const verse = "<Am F C G>", chorus = "<F G Em Am>"
const sung = lead("<[e5@3 ~ d5 c5@2 ~] [a4@5 ~ c5 d5] [e5@3 ~ g5 e5@2 ~] [d5@6 ~ ~]>")
const lifted = lead("<[a5@3 ~ g5 f5@2 ~] [b5@4 ~ a5 g5@2] [g5@3 ~ e5 b4@2 ~] [c5@5 ~ d5 e5]>")
arrange(
  [4, stack(arp(verse), pad(verse))],
  [4, stack(drums, bass("<a1 f1 c2 g1>"), arp(verse))],
  [8, stack(drums, bass("<a1 f1 c2 g1>"), arp(verse), sung)],
  [8, stack(drums, bass("<f1 g1 e1 a1>"), arp(chorus), pad(chorus), lifted)],
  [4, stack(pad(verse), sung)],
  [8, stack(drums, bass("<f1 g1 e1 a1>"), arp(chorus), pad(chorus), lifted, lifted.sub(note(12)).gain(.25))]
)`,
  },
  {
    id: "chiptune",
    title: "Chiptune",
    code: `// Chiptune, 150 BPM. Four voices and no more, as on the old machines: two pulses, a triangle, noise. Chords are arpeggios too fast to follow.
setcps(150/60/4)
const lead = note("<[e5 ~ b4 c5 d5 ~ c5 b4] [a4 ~ a4 c5 e5 ~ d5 c5] [b4 ~ ~ c5 d5 ~ e5 ~] [c5 ~ a4 ~ a4 ~ ~ ~]>")
  .s("pulse").pw("<.25 .25 .5 .125>").decay(.18).sustain(.35).release(.03).vib(6).vibmod(.1).gain(.9)
const chords = note("<[e4 g#4 b4]*8 [a3 c4 e4]*8 [e4 g#4 b4]*8 [a3 c4 e4]*8>").s("pulse").pw(.125).decay(.05).gain(.5)
const bass = note("0 12 0 12 0 12 0 12").add(note("<e2 a2 e2 a2>")).s("triangle").clip(.7).gain(.7)
const drums = stack(
  note("c2 ~ ~ c2 ~ ~ c2 ~").s("triangle").penv(24).pdecay(.05).decay(.1).gain(1),      // a kick is a triangle that falls
  s("~ white ~ <white [white white*2]>").decay(.09).hpf(1200).gain(.5),
  s("white*8").decay("[.02 .02 .02 .06]*2").hpf(6000).gain(.35))
const bridge = note("<[f5 ~ a5 g5 f5 ~ e5 ~] [~ c5 e5 d5 c5 ~ b4 ~] [~ f5 a5 g5 f5 ~ e5 ~] [e5 ~ d5 ~ b4 ~ ~ ~]>").s("pulse").pw(.5).decay(.2).sustain(.3).gain(.9)
const under = stack(note("<[a3 d4 f4]*8 [a3 c4 e4]*8 [a3 d4 f4]*8 [g#3 b3 e4]*8>").s("pulse").pw(.125).decay(.05).gain(.5),
  note("0 12 0 12 0 12 0 12").add(note("<d2 a2 d2 e2>")).s("triangle").clip(.7).gain(.7))
arrange([8, stack(lead, chords, bass, drums)], [8, stack(bridge, under, drums)], [8, stack(lead, lead.add(note(12)).late(1/16).gain(.35), chords, bass, drums)])`,
  },
  {
    id: "afrobeat",
    title: "Afrobeat",
    code: `// Afrobeat, 108 BPM. Nobody plays the whole rhythm: bell, drums, bass and guitars each leave holes for the others. Then the chords move, and a marimba answers the horns.
setcps(108/60/4)
const bell = s("cb(5,16,2)").gain(.35).pan(.7)
const shaker = s("sh*16").gain("[1.2 .5 .9 .5]*4")
const kick = s("bd ~ ~ bd ~ ~ bd ~ ~ ~ bd ~ ~ ~ bd ~").gain(.6)
const snare = s("~ ~ ~ ~ rim ~ ~ sd ~ rim ~ ~ rim ~ ~ sd").velocity("[1 1 1 1 1 1 1 .5]*2").gain(.55)
const conga = s("~ ~ ht ~ ~ ~ mt mt ~ ~ ht ~ ~ mt ~ ~").velocity(rand.range(.6, 1)).gain(.4).pan(.3)
const drums = stack(bell, shaker, kick, snare, conga)
const bass = line => note(line).s("gm_electric_bass_finger").clip(.8).gain(1.6)
const riff = bass("<[e2 ~ ~ e2 ~ g2 ~ ~ a2 ~ ~ ~ b2 ~ d3 ~] [e2 ~ ~ e2 ~ g2 ~ ~ a2 ~ g2 ~ e2 ~ ~ ~]>")
const walk = bass("<[c2 ~ ~ c2 ~ e2 ~ ~ g2 ~ ~ ~ a2 ~ b2 ~] [d2 ~ ~ d2 ~ f#2 ~ ~ a2 ~ ~ ~ f#2 ~ d2 ~] [b1 ~ ~ b1 ~ d2 ~ ~ f#2 ~ ~ ~ a2 ~ f#2 ~] [e2 ~ ~ e2 ~ g2 ~ ~ b2 ~ a2 ~ g2 ~ e2 ~]>")
const guitar = note("[~ ~ b4 ~ d5 ~ ~ e5 ~ ~ d5 ~ b4 ~ ~ a4]").s("gm_electric_guitar_muted").gain(2).pan(.25)
const chop = chords => note(chords).struct("~ ~ x ~ ~ ~ x x ~ ~ x ~ ~ ~ x ~").s("gm_electric_guitar_clean").clip(.35).gain(.7).pan(.75)
const brass = line => note(line).s("gm_brass_section").clip(.9).gain(.75).room(.2)
const call = brass("<[~ ~ ~ ~ ~ ~ e5 ~ d5 ~ b4 ~ d5@3 ~] ~ [~ ~ ~ ~ ~ ~ e5 ~ g5 ~ e5 ~ d5 ~ b4 ~] ~>").add(note("0,-5"))
const lift = brass("<[[e4,g4,c5]@6 ~ ~ [g4,c5,e5]@3 ~ ~ ~ ~ ~] [[f#4,a4,d5]@6 ~ ~ [a4,d5,f#5]@3 ~ ~ ~ ~ ~] ~ ~>")
const marimba = note("<~ ~ [~ ~ f#5 ~ d5 ~ b4 d5 ~ ~ e5 ~ f#5 ~ a5 ~] [g5 ~ e5 ~ b4 ~ d5 e5 ~ ~ ~ ~ ~ ~ ~ ~]>").s("marimba").bank("studio").gain(1.5).pan(.4).room(.2)
arrange(
  [4, stack(bell, shaker, guitar)], [4, stack(bell, shaker, guitar, riff, kick)],
  [16, stack(drums, riff, guitar, chop("<[g3,b3,e4] [a3,c#4,e4]>"), call.mask("<0!8 1!8>"))],
  [16, stack(drums, walk, guitar, chop("<[g3,c4,e4] [f#3,a3,d4] [f#3,b3,d4] [g3,b3,e4]>"), lift, marimba)],
  [8, stack(drums, riff, guitar, chop("<[g3,b3,e4] [a3,c#4,e4]>"), call)]
)`,
  },
  {
    id: "jazz",
    title: "Jazz trio",
    code: `// Jazz trio, 138 BPM. The ride carries the time, the bass walks to the next chord by a half step, the piano answers off the beat. The bridge goes a third up and back.
setcps(138/60/4)
const ride = s("rd [rd ~ rd] rd [rd ~ rd]").velocity("[1 [.8 0 .6]]*2").gain(1.4)
const pedal = s("~ hh ~ hh").gain(1.2)
const kit = stack(ride, pedal)
const bass = line => note(line).s("upright_bass").clip(.95).gain(.8)
const comp = names => chord(names).voicing().struct("<[~ [~ ~ x] ~ ~] [x ~ ~ [~ ~ x]] [~ x ~ ~] [~ [~ ~ x] ~ x]>")
  .s("piano").clip(.7).gain(.4).room(.2)
const right = line => line.s("piano").clip(.95).late(.01).velocity(rand.range(.7, 1)).gain(.85).room(.2)
const home = stack(comp("<Dm9 G13 C^9 A7b13>"), bass("<[d2 f2 a2 ab2] [g2 f2 d2 db2] [c2 e2 g2 bb2] [a2 g2 e2 eb2]>"))
const bridge = stack(comp("<Fm9 Bb13 Eb^9 [Dm7b5 G7b9]>"), bass("<[f2 ab2 c3 b2] [bb2 ab2 f2 e2] [eb2 g2 bb2 eb2] [d2 ab2 g2 eb2]>"))
const solo = right(n(\`<
  [~ [0 ~ 2] [4 ~ 6] [7 ~ 6]] [[8 ~ 5] 3 ~ ~]
  [~ [4 ~ 5] 7 [~ ~ 4]] [[2 ~ 0] [~ ~ 1] 2@2]>\`).scale("<D4:dorian G4:mixolydian C4:major A3:phrygian:dominant>"))
const over = right(note(\`<
  [~ [eb5 ~ c5] [ab4 ~ g4] [f4 ~ ab4]] [[g4 ~ d5] c5 ~ ~]
  [~ [bb4 ~ d5] [g5 ~ f5] [d5 ~ bb4]] [[c5 ~ ab4] f4 b4 [~ ~ ab4]]>\`))
arrange([4, stack(kit, home)], [8, stack(kit, home, solo)], [4, stack(kit, bridge, over)], [4, stack(kit, home, solo)],
  [8, stack(pedal, home)],                                               // the piano rests its right hand, the bass is heard
  [4, stack(kit, bridge, over)], [8, stack(kit, home, solo)])`,
  },
  {
    id: "ambient",
    title: "Ambient",
    code: `// Ambient, in D. Loops of 5, 7 and 8 bars meet again after 280, so nobody hears a loop.
setcps(60/60/4)
const drone = note("d2,a2").s("sawtooth").attack(2).release(3).lpf(sine.range(200, 600).slow(11)).gain(.3).room(.6).roomsize(8)
const bells = note("<[~ a4] ~ [e5 ~ ~ d5] ~ [~ ~ f#5 ~]>").s("gm_celesta").clip(3).gain(.3)
  .room(.7).delay(.5).delaysync(3/16).delayfeedback(.6)
const voices = note("<[d4,f#4] ~ [e4,a4] [b3,f#4] ~ [a3,e4] ~>").s("gm_choir_aahs").attack(1.2).release(2.5).gain(.45).room(.7)
const cello = note("<d3 ~ ~ b3 ~ g3 ~ a3>").s("cello").attack(.8).release(2).gain(.5).room(.5)
const air = s("white").attack(2).release(2).hpf(800).lpf(perlin.range(1500, 6000).slow(4)).gain(.05).pan(perlin.slow(3))
stack(drone, bells, voices, cello, air)`,
  },
  {
    id: "cinematic",
    title: "A trailer that builds",
    code: `// A trailer that builds, 90 BPM, D minor. It begins with two notes; every eight bars one more voice and a higher one. Then everything again, a step up.
setcps(90/60/4)
const triads = "<[d3,f3,a3] [bb2,d3,f3] [f3,a3,c4] [c3,e3,g3]>", theme = "<d4 [f4 e4] c4 [e4@3 g4] a4 [f4 g4] a4 c5>"
const tick = note("d5*8").s("pizzicato").gain("[.65 .4]*4").room(.4)
const motto = note("<[d4 ~ f4 ~] ~>").s("piano").gain(.7).room(.6)
const pulse = note(triads).arp("[0 1 2 1]*4").s("strings").clip(.7).gain("[.7 .4 .5 .4]*4").room(.4)
const low = note("<d2 bb1 f2 c2>").s("contrabass").release(.4).gain(.9).room(.4)
const drums = s("<[lt ~ ~ lt ~ ~ lt ~] [lt ~ ~ lt ~ lt lt lt]>").gain(.5).room(.5).roomsize(5).orbit(2)
const horns = note(theme).s("horn").release(.5).gain(.75).room(.4)
const violins = note(theme).add(note(12)).s("violin").attack(.1).release(.6).gain(.6).room(.4)
const choir = note(triads).add(note(12)).s("gm_choir_aahs").attack(.3).release(1).gain(.4).room(.5)
const boom = s("bd,cr").gain(.6).mask("<1 0!7>").room(.6).orbit(2)
const blow = note("d1,d2").s("supersaw").distort("2:.3").lpf(900).release(1).gain(.5).mask("<1 0!7>").room(.6).orbit(2)
const rise = s("white").seg(1).lpf(saw.rangex(300, 9000).slow(7)).gain(saw.range(.02, .3).slow(7))
const all = stack(tick, pulse, low, horns, violins, choir, blow)
arrange(
  [8, stack(tick, motto)],
  [8, stack(tick, pulse, low)],
  [8, stack(tick, pulse, low, drums, horns)],
  [7, stack(pulse.hpf(saw.range(80, 900).slow(7)), drums.fast(2), horns, rise)],
  [1, silence],                                                 // the breath before
  [8, stack(all, drums, boom)],
  [8, stack(all.transpose(2), drums.fast(2), boom)],       // E minor: the same, and it lifts
  [4, stack(motto, low).transpose(2)]
)`,
  },
  {
    id: "piano",
    title: "Solo piano",
    code: `// Solo piano, 66 BPM, D minor. A phrase, the same phrase with another end, something higher, and the phrase again. After every phrase it breathes.
setcps(66/60/4)
const tune = note(\`<
  [a4@3 g4 f4@4] [d4@6 ~ f4] [c5@3 bb4 a4@4] [g4@6 ~ ~]
  [a4@3 g4 f4@4] [d4@6 ~ f4] [c5@3 bb4 a4@4] [e4@5 ~ ~ a4]
  [d5@3 c5 bb4@4] [a4@6 ~ a4] [bb4@3 a4 g4@2 f4@2] [e4@6 ~ ~]
  [a4@3 g4 f4@4] [d4@6 ~ f4] [c5@3 bb4 a4@4] [e4@3 g4 f4@2 e4@2]
  d4 [~@6 a5@2] d5 ~>\`).velocity("[.95 .8 .85 .75]").clip(1.05).gain(1.5)
const left = note(\`<
  [d2 a2 f3 a2 d3 a2 f3 a2]    [bb1 f2 d3 f2 bb2 f2 d3 f2] [f2 c3 a3 c3 f3 c3 a3 c3]   [c2 g2 e3 g2 c3 g2 e3 g2]
  [d2 a2 f3 a2 d3 a2 f3 a2]    [bb1 f2 d3 f2 bb2 f2 d3 f2] [f2 c3 a3 c3 f3 c3 a3 c3]   [a1 e2 c#3 e2 a2 e2 c#3 e2]
  [g1 d2 bb2 d2 g2 d2 bb2 d2]  [d2 a2 f3 a2 d3 a2 f3 a2]   [g1 d2 bb2 d2 e2 bb2 d3 bb2] [a1 e2 c#3 e2 a2 e2 c#3 e2]
  [d2 a2 f3 a2 d3 a2 f3 a2]    [bb1 f2 d3 f2 bb2 f2 d3 f2] [f2 c3 a3 c3 f3 c3 a3 c3]   [a1 e2 c#3 e2 a2 e2 g2 c#3]
  [d2 a2 f3 a2 d3@4] [bb1 f2 d3 f2 bb2@4] [d2 a2 f3 a2 d3@4] ~>\`).velocity("[.75 .5 .6 .5 .65 .5 .6 .45]").clip(1.3).gain(1.05).late(.004)
stack(tune, left).s("piano").bank("studio").room(.35).roomsize(4)     // the tune sings, the hand below it murmurs`,
  },
];

export const STYLE_IDS = STRUDEL_STYLES.map((s) => s.id) as [string, ...string[]];
