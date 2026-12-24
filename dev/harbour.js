// Harbour, early. For flute, violin, viola, cello, bass, harp and a drum far off.
setcps(76/60/4)

const harp = note(`<
  [d3 a3 d4 e4 f4 a4 e4 d4] [bb2 f3 a3 d4 f4 a4 d4 a3]
  [f3 c4 e4 g4 a4 c5 g4 e4] [c3 g3 d4 e4 g4 d5 g4 e4]
>`).s("harp").bank("studio").velocity("[.9 .55 .65 .5]*2").release(1.6).gain(.7).room(.35)

const bass = note("<[d2@3 a2] [bb1@3 f2] [f1@3 c2] [c2@3 g2]>")
  .s("contrabass_pizz").gain(1.1).room(.2)

const cello = note("<[a3@3 g3] [f3@2 d3@2] [e3@3 f3] [g3@2 e3 c3]>")
  .s("cello").velocity("<.7 .6 .75 .65>").gain(.55).room(.35)

const viola = note("<[f4@4] [d4@2 f4@2] [c4@3 e4] [d4@2 e4@2]>")
  .s("viola").gain(.38).attack(.25).release(.4).room(.4)

const tune = note(`<
  [a4@3 d5] [d5@2 c5 a4] [g4@3 a4] [e4@4]
  [f4@2 a4 d5] [f5@3 e5] [e5@2 [d5 c5] g4] [d5@4]
>`)

const flute = tune.s("flute").velocity("<.7 .75 .65 .55 .8 1 .85 .6>").room(.4)

// The violin takes the tune over, louder and an octave up at its height, and the flute answers.
const violin = tune.add(note("<0 0 0 0 0 12 12 0>")).s("violin")
  .velocity("<.8 .85 .8 .7 .95 1.1 1 .75>").room(.4)
const answer = note(`<
  ~ [~ ~ f5 [e5 d5]] ~ [~ g5 [e5 d5] [c5 a4]]
  ~ [~@3 [a5 g5]] [c5@2 ~@2] [a4 [d5 e5] a5@2]
>`).s("flute").gain(.6).room(.45)

const heart = note("<d3 bb2 f2 c3>").struct("x ~ ~ x ~ ~ x ~").s("timpani").bank("studio").velocity("[.3 .16 .22]").gain(.7).room(.35)

arrange(
  [4, stack(harp, bass)],
  [8, stack(harp, bass, cello, flute)],
  [8, stack(harp, bass, cello, viola, violin, answer, heart)],
  [1, stack(note("[d2,d3,a3]").s("strings").release(2), note("[d5,f5]").s("violin").velocity(.5).release(2), note("d3 a3 d4 a4").s("harp").bank("studio").release(3).gain(.6)).room(.5)],
)
