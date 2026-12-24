/**
 * @file The front page's pieces: the sentence someone would type, set to the beginning of the
 * music that answers it, and that music. scripts/build-home.ts draws the lines and works out
 * the notes when the site is built, so the page itself carries no notation engine.
 */
/** [voice, program, pitch, at, hold, release, gain, fades]: a Sound of src/score/sounds.ts, packed for the page. */
export type PackedSound = [number, number, number, number, number, number, number, number];

export interface PieceSource {
  /** The beginning of its first voice, to be drawn with what one would ask for sung under it. */
  line: { bars: string; words: string };
  /** GM program per voice, in order; 128 is the drum kit. */
  programs: number[];
  abc: string;
}
/** A piece as scripts/build-home.ts leaves it for the page. */
export interface Built {
  title: string;
  ask: string;
  seconds: number;
  beat: number;
  sounds: PackedSound[];
  /** Its line, drawn for a wide page and for a phone, and when each note of it is played: [id, from, to]. */
  drawn: { wide: string[]; narrow: string[] };
  heads: [id: number, from: number, to: number][];
  /** Its own player. */
  href: string;
}

const evening = `X:1
T:Evening
M:3/4
L:1/8
Q:1/4=66
%%staves [1 2 3 4]
K:D
V:1
"^legato"!p!!<(!F2 A2 d2|c4!<)! !mp!A2|!>(!B2 G2 E2|F4!>)! !p!z2|!<(!F2 A2 e2|f4!<)! !mf!d2|!>(!g2 f2 e2|d4!>)! !p!A2|
!<(!B2 d2 g2|f4!<)! !f!a2|!>(!g2 e2 c2|d4!>)! !p!B2|!>(!A2 F2 E2|D6-|!>)!D6|!pp!D6|]
V:2
"^legato"!p!D4 F2|E4 E2|D4 C2|D4 z2|D4 E2|F4 F2|B4 A2|F4 F2|
G4 B2|A4 d2|B4 G2|F4 G2|F2 D2 C2|A,6-|A,6|!pp!A,6|]
V:3 clef=alto
"^legato"!p!A,4 A,2|A,4 C2|B,4 A,2|A,4 z2|A,4 C2|D4 A,2|D4 G2|A,4 D2|
D4 D2|D4 F2|E4 E2|B,4 D2|A,4 G,2|F,6-|F,6|!pp!F,6|]
V:4 clef=bass
"^legato"!p!D,6|A,,4 A,,2|G,,4 A,,2|D,4 z2|D,4 C,2|B,,4 D,2|G,,4 A,,2|D,4 D,2|
G,,4 G,2|D,4 D,2|E,4 A,,2|B,,4 G,,2|A,,4 A,,2|D,6-|D,6|!pp!D,6|]
`;

const waltz = `X:1
T:Paper Boats
M:3/4
L:1/8
Q:1/4=138
%%staves [1 {2 3}]
K:G
V:1
!mf!B2 d2 g2|f4 d2|e2 c2 A2|d4 B2|A2 B2 c2|B4 G2|A2 F2 D2|G6|
B2 d2 g2|a4 f2|g2 e2 c2|B4 d2|c2 B2 A2|B2 G2 E2|A2 D2 F2|G6|]
V:2
!mp!z2 [B,DG]2 [B,DG]2|z2 [CDF]2 [CDF]2|z2 [CEA]2 [CEA]2|z2 [B,DG]2 [B,DG]2|z2 [CDF]2 [CDF]2|z2 [B,DG]2 [B,DG]2|z2 [CDF]2 [CDF]2|z2 [B,DG]2 [B,DG]2|
z2 [B,DG]2 [B,DG]2|z2 [A,DF]2 [A,DF]2|z2 [CEG]2 [CEG]2|z2 [B,DG]2 [B,DG]2|z2 [CEA]2 [CEA]2|z2 [B,EG]2 [B,EG]2|z2 [CDF]2 [CDF]2|[B,DG]6|]
V:3 clef=bass
!mf!G,,4 z2|D,4 z2|A,,4 z2|G,,4 z2|D,4 z2|G,,4 z2|D,,4 z2|G,,4 z2|
G,,4 z2|D,4 z2|C,4 z2|G,,4 z2|A,,4 z2|E,,4 z2|D,,4 z2|G,,6|]
`;

const swing = (pair: string) => `(3:2:2${pair}`;
const ride = `g2 ${swing("[gD]2g")} g2 ${swing("[gD]2g")}|`;
const comp = (chord: string) => `z2 [${chord}]2 z2 [${chord}]2|`;
const blues = `X:1
T:Last Train
M:4/4
L:1/8
Q:1/4=132
%%percmap g ride-cymbal-1 x
%%percmap D closed-hi-hat x
%%staves [1 2 3 4]
K:F
V:1
!mf!z2 ${swing("c2A")} ${swing("c2_e")} f2|${swing("d2f")} d2 c2 B2|z2 ${swing("c2A")} ${swing("c2_e")} f2|_a2 f2 _e2 c2|
z2 ${swing("d2f")} ${swing("_a2f")} d2|${swing("f2d")} B2 z4|z2 ${swing("c2A")} ${swing("c2d")} c2|^F2 A2 c2 _e2|
d2 ${swing("B2G")} B2 d2|c2 ${swing("B2G")} E2 z2|F4 z2 ${swing("C2F")}|F4 z4|]
V:2
!mp!${["A,_EG", "_A,DG", "A,_EG", "A,_EG", "_A,DG", "_A,DG", "A,_EG", "^F,CE", "F,B,D", "E,B,D", "A,_EG"].map(comp).join("")}[A,_EG]4 z4|]
V:3 clef=bass
!f!F,,2 A,,2 C,2 _E,2|D,2 C,2 B,,2 F,,2|A,,2 C,2 D,2 C,2|F,2 _E,2 D,2 C,2|B,,2 D,2 F,2 D,2|B,,2 A,,2 _A,,2 F,,2|
A,,2 C,2 F,2 E,2|D,2 ^F,2 A,,2 C,2|G,,2 B,,2 D,2 F,2|E,2 D,2 C,2 B,,2|A,,2 F,,2 G,,2 ^G,,2|F,,4 z4|]
V:4 clef=perc
!mp!${ride.repeat(11)}[gD]4 z4|]
`;

const rain = `X:1
T:Small Rain
M:12/8
L:1/8
Q:3/8=76
%%staves [1 2 3]
K:Am
V:1
!mp!EAc eca EAc eca|DAd fdA DAd fdA|E^GB dBG E^GB dBG|EAc eca ecA E3|
FAc fcA FAc fcA|EGc ecG EGc ecG|DFB dBF E^GB dBG|EAc ecA A6|]
V:2
!mf!z6 e6|f4 e2 d6|z6 d4 c2|c6 z6|
c4 d2 f6|e4 d2 c6|B6 d4 B2|A12|]
V:3 clef=bass
!mp!A,,12|D,12|E,12|A,,12|F,,12|C,12|D,6 E,6|A,,12|]
`;

export const PIECES: PieceSource[] = [
  {
    line: { bars: "!p!F2 A2 d2|c4 A2|B2 G2 E2|F4 z2|F2 A2 e2|f4 d2|", words: "Some-thing slow for strings, the day is done." },
    programs: [40, 40, 41, 42], abc: evening,
  },
  {
    line: { bars: "!mf!B2 d2 g2|f4 d2|e2 c2 A2|d4 B2|A2 B2 c2|B4 G2|", words: "A light waltz for flute and pi-an-o, please." },
    programs: [73, 0, 0], abc: waltz,
  },
  {
    line: { bars: `!mf!z2 ${swing("c2A")} ${swing("c2_e")} f2|${swing("d2f")} d2 c2 B2|z2 ${swing("c2A")} ${swing("c2_e")} f2|`, words: "A blues with a walk-ing bass and slow drums." },
    programs: [71, 0, 32, 128], abc: blues,
  },
  {
    line: { bars: "!mp!EAc eca EAc eca|DAd fdA DAd fdA|", words: "Rain on a ma-rim-ba, and a cel-lo un-der-neath." },
    programs: [12, 73, 42], abc: rain,
  },
];
