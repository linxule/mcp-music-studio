/**
 * @file Twelve short pieces, each about one corner of the shelf: how people meet it. The owner chose them by ear.
 * They stand in public, so every recording in them has a licence that was read at its source and lets it; who made
 * them, used.ts says from the notes. Each is written to be opened and changed.
 */

export interface Sketch {
  id: string;
  title: string;
  /** One line for somebody who has not heard it yet. */
  say: string;
  /** So many cycles until it begins again, and seconds in which the last of it dies away. */
  cycles: number;
  rings: number;
  code: string;
}

export const TWELVE: readonly Sketch[] = [
  {
    id: "boom", title: "Low end", say: "Our own 808, computed from its circuits: not one recording in it.", cycles: 4, rings: 3,
    code: `setcpm(140/4)

// the kick, in tune, cut off by the next one
bass: note("<[g1 ~ ~ g1] [~ ~ a#1 ~] [d#1 ~ ~ ~] [f1 ~ [f1 f2] g1]>").s("boom_bass:1").cut(1).gain(.48)
kick: s("bd:1 ~ ~ [~ bd:1] ~ ~ bd:1 ~").bank("boom").gain(.42)
snare: s("~ ~ ~ ~ sd ~ ~ ~").bank("boom").gain(.37)
clap: s("~ ~ ~ ~ cp ~ ~ ~").bank("boom").gain(.18)
hats: s("<hh*8 [hh*4 hh*8] hh*8 [hh*6 hh*12]>").bank("boom").gain("[.42 .26]*8").pan(sine.range(.35, .65))
open: s("~ ~ ~ ~ ~ ~ oh ~").bank("boom").gain(.32)
bell: s("<~ [~ cb ~ [cb cb]]>").bank("boom").gain(.14)`,
  },
  {
    id: "trio", title: "Last set", say: "A jazz trio in a club-sized room. Soft strokes are other recordings, not quieter ones.", cycles: 4, rings: 2,
    code: `setcpm(152/4)

ride: s("[rd ~ ~] [rd ~ rd] [rd ~ ~] [rd ~ rd]").bank("trio").velocity("[1 .85 .7]*4").gain(.63).pan(.62)
foot: s("~ hh:1 ~ hh:1").bank("trio").gain(.63).pan(.38)
stick: s("~ ~ ~ rim").bank("trio").gain(.29)
snare: s("<[~ ~ [~ ~ sd] ~] [~ [~ ~ sd] ~ [sd ~ sd]]>").bank("trio").velocity(.3).gain(.36)
kick: s("bd*4").bank("trio").velocity(.35).gain(.63)
bass: note("<[d2 f2 a2 g#2] [g2 b2 d3 c#3] [c2 e2 g2 b2] [a2 g2 e2 d#2]>").s("upright_bass").gain(.81)
keys: note("<[f3,a3,c4,e4] [f3,a3,b3,e4] [e3,g3,b3,d4] [g3,c#4,f4]>").struct("[x ~ ~] [~ ~ x] ~ ~")
  .s("rhodes").clip(1.4).velocity(.6).gain(1.08).room(.15)`,
  },
  {
    id: "junk", title: "Back yard", say: "A drum loop cut into sixteen and put together again, with trash cans.", cycles: 4, rings: 2,
    code: `setcpm(100/4)

// two bars by Eshan Khadaroo in sixteen pieces, played faster than he did: change the numbers
loop: s("drumloop").slice(16, "<[0 1 2 3 4 5 6 7] [8 9 10 11 12 13 14 15] [0 1 [2 2] 3 8 5 [6 7] 7] [8 [9 9 9] 10 3 12 13 [4 4] 15]>")
  .speed("<2.4!2 [2.4@2 4.8 2.4@3 4.8 2.4] [2.4 7.2 2.4@4 4.8 2.4]>").gain(1.03)
cans: s("<[~ sd:2 ~ [~ sd:2]] [~ sd:2 ~ [~ cr]] [~ perc:5 ~ [~ perc:5]] [~ perc:6 ~ [~ cr]]>").bank("junk").gain(.45).pan("<.3 .7>").room(.25)
rattle: s("~ ~ ~ [~ ~ perc:6 perc:6]").bank("junk").gain(.4)`,
  },
  {
    id: "parlour", title: "Player piano", say: "An old player piano, a little out of true.", cycles: 4, rings: 2,
    code: `setcpm(46)

left: note("<[c2 [e3,g3,c4] g1 [e3,g3,c4]] [c2 [e3,g3,c4] g1 [e3,g3,c4]] [d2 [f#3,a3,c4] a1 [f#3,a3,c4]] [g1 [f3,g3,b3] c2 [e3,g3,c4]]>")
  .s("parlour").clip(.8).gain(.55)
right: note("<[~ e5 g5 [e5,e6] ~ g5 [e5,e6] ~] [~ e5 g5 [c5,c6] ~ a5 [g5,g4] e5] [~ f#5 a5 [d5,d6] ~ c6 [a5,a4] f#5] [[g5,g4] f5 e5 d5 [c5,e5,c6] ~ ~ ~]>")
  .s("parlour").clip(1.1).gain(.64)`,
  },
  {
    id: "erhu", title: "Two strings", say: "An erhu over a Hungarian zither.", cycles: 3, rings: 4,
    code: `setcpm(13)

erhu: note("<[d4@3 f4 g4@2 [a4 g4] a4] [c5@2 a4 g4 f4@2 d4@2] [[f4 g4] a4@2 g4 f4 d4@3]>")
  .s("erhu").clip(1.06).attack(.03).release(.12).gain(1.07).room(.5).size(6)
zither: note("<[d4 a4 d5 f5 a5 f5 d5 a4] [c5 f5 a5 c6 a5 f5 c5 a4] [d4 a4 d5 e5 a5 d5 a4 d4]>")
  .s("zither").gain("[.62 .39 .49 .41]*2").pan(sine.range(.3, .7)).room(.3)`,
  },
  {
    id: "opera", title: "Curtain", say: "The percussion of the Beijing opera: the big gong falls in pitch, the small one rises.", cycles: 4, rings: 4,
    code: `setcpm(42)

s(\`<
  [sd sd sd*2 sd*4]
  [bd perc bd perc]
  [[bd perc]*4]
  [[[cr,bd] perc]*2 [[cr,bd] perc]*3 [[cr,bd] ~] [cr,bd]]
>\`).bank("opera").gain("<[.21 .25 .26 .28] .32 [.26 .28 .32 .35] .35>")`,
  },
  {
    id: "sun", title: "Solar wind", say: "Every sound in it is the solar wind, as spacecraft measured it.", cycles: 4, rings: 3,
    code: `setcpm(124/4)

kick: s("bd*4").bank("sun").gain(.42)
hats: s("[~ hh]*4, hh*16").bank("sun").gain("[.29 .11 .53 .18]*4")
snare: s("~ sd ~ sd").bank("sun").gain(.31).room(.25)
ticks: s("rim(5,16)").bank("sun").gain(.35).pan(rand)
hiss: s("sh*8").bank("sun").n(irand(5)).gain(.58)
roar: s("<solarwind:2 ~ ~ ~>").speed(2).gain(.16).pan(.3)
whistler: s("<~ ~ perc:2 ~>").bank("sun").gain(.3).pan(.7)
chorus: s("<solarwind:1 ~ ~ ~>").hpf(600).gain(.58)`,
  },
  {
    id: "chapel", title: "Vespers", say: "Six singers in a stone chapel that was never built.", cycles: 4, rings: 5,
    code: `setcpm(17)

low: note("<[d3,f3] [d3,g3] [c3,f3] [a2,c#4]>").s("aah").clip(.95).attack(.1).release(.4).gain(.39).pan(.4).ir("chapel").room(1.2)
middle: note("<[a3,d4] [a#3,d4] [a3,c4] [g3,e4]>").s("aah").clip(.95).attack(.1).release(.4).gain(.36).pan(.6).ir("chapel").room(1.2)
high: note("<a4 g4 [a4 c5] [a4@3 c#5]>").s("ooh").attack(.05).release(.4).gain(.32).ir("chapel").room(1.2)`,
  },
  {
    id: "hang", title: "Steel and water", say: "A hang, and glasses of water that sound as long as they like.", cycles: 4, rings: 3,
    code: `setcpm(24)

hang: note("<[d3 a3 [d4 f4] a3 c4 [a3 g4] f4 a3] [bb3 f4 [d4 a4] f4 c4 [f4 g4] d4 a3]>")
  .s("hang").gain("[1.51 .93 1.11 .85]*2").pan(sine.range(.4, .6))
glasses: note("<[a5,d5] [bb5,f5] [g5,c5] [a5,e5]>").s("glasses").clip(1).attack(.5).release(.8).gain(.71).room(.6).size(5)`,
  },
  {
    id: "mouth", title: "No instruments", say: "A jaw harp, a finger in a cheek, bubbling lips and a whistle.", cycles: 4, rings: 1,
    code: `setcpm(104/4)

harp: s("jawharp").n("<[0 1 3 ~ 5 6 [8 9] 4] [0 ~ 3 7 [10 11] 12 ~ 9]>").gain(.84)
kick: s("mouth ~ ~ mouth ~ [~ mouth] mouth ~").speed(.7).lpf(900).gain(.58)
pops: s("~ mouth:1 ~ [mouth:3 mouth:1]").speed(1.6).gain(.46).pan(.6)
lips: s("<mouth:4 ~ ~ ~>").gain(.2).pan(.3)
whistle: s("<~ ~ mouth:5 ~>").gain(.16).pan(.7).room(.4)`,
  },
  {
    id: "workshop", title: "Overtime", say: "Beat, bass line and melody out of a joinery: staple gun, planer, saws and a compressor.", cycles: 4, rings: 2,
    code: `setcpm(112/4)

snare: s("~ staplegun ~ staplegun:3").gain(.63)
ticks: s("[~ staplegun:1]*4").hpf(3000).clip(.25).gain(.4).pan(.7)
kick: s("[staplegun:2 ~ ~ staplegun:2] ~ [~ staplegun:2] ~").speed(.45).lpf(260).gain(1.17)
planer: s("<workshop!2 workshop:1!2>").struct("x [~ x] x x").begin("<0 .4 0 .4>").clip(.7).lpf(sine.range(700, 4000).slow(4)).gain(.5).pan(.35)
saw: s("<~ workshop:2 ~ workshop:2>").begin(.1).clip(1).hpf(800).gain(sine.range(.07, .32)).pan(.6)
air: s("<workshop:3 ~>").clip(2).gain(.59).pan(.45)`,
  },
  {
    id: "night", title: "Yellowstone, 3 a.m.", say: "Frogs, wolves and an elk in the national park, over a cloud by Switch Angel.", cycles: 1, rings: 4,
    code: `setcpm(5)

frogs: s("frogs").gain(.54)
wolves: s("~ wolves@5").gain(2.16)
elk: s("~@7 elk@5").gain(.77).room(.6).size(8).pan(.75)
cloud: s("angelpad:1").lpf(1800).attack(2).clip(1).release(2).gain(.85)`,
  },
];
