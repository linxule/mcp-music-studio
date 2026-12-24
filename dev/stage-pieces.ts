/** Pieces to look at the Stage with. "Evening" and "Room for You" are the film's (scripts/showcase). */
import type { Wishes } from "../src/score/arrange";

export const PIECES: Record<string, { abc: string; wishes: Wishes }> = {
  evening: { wishes: {}, abc: `X:1
T:Evening
C:Claude
M:3/4
L:1/8
Q:1/4=66
%%staves [1 2 3 4]
K:D
V:1 clef=treble nm="Vln I"
!p!!<(!F2 A2 d2|c4!<)! !mp!A2|!>(!B2 G2 E2|F4!>)! !p!z2|
!<(!F2 A2 e2|f4!<)! !mf!d2|!>(!g2 f2 e2|d4!>)! !p!A2|
!<(!B2 d2 g2|f4!<)! !f!a2|!>(!g2 e2 c2|d4!>)! !p!B2|
!>(!A2 F2 E2|D6-|!>)!D6|!pp!!fermata!D6|]
V:2 clef=treble nm="Vln II"
!p!D4 F2|E4 E2|D4 C2|D4 z2|
D4 E2|F4 F2|B4 A2|F4 F2|
G4 B2|A4 d2|B4 G2|F4 G2|
F2 D2 C2|A,6-|A,6|!pp!!fermata!A,6|]
V:3 clef=alto nm="Vla"
!p!A,4 A,2|A,4 C2|B,4 A,2|A,4 z2|
A,4 C2|D4 A,2|D4 G2|A,4 D2|
D4 D2|D4 F2|E4 E2|B,4 D2|
A,4 G,2|F,6-|F,6|!pp!!fermata!F,6|]
V:4 clef=bass nm="Cello"
!p!D,6|A,,4 A,,2|G,,4 A,,2|D,4 z2|
D,4 C,2|B,,4 D,2|G,,4 A,,2|D,4 D,2|
G,,4 G,2|D,4 D,2|E,4 A,,2|B,,4 G,,2|
A,,4 A,,2|D,6-|D,6|!pp!!fermata!D,6|]
` },
  room: { wishes: { style: "jazz", swing: 60 } as Wishes, abc: `X:1
T:Room for You
C:Claude
M:4/4
L:1/8
Q:1/4=126
%%score 1 2
K:F
V:1 clef=treble nm="Clarinet"
%%MIDI program 71
%%MIDI chordprog 26
"F7"!mf!z2 c2 _ef-f2|"Bb7"_ec-c4 z2|"F7"z8|z8|"Bb7"z2 d2 f_a-a2|fd-d4 z2|"F7"z8|"C7"z8|"F6"!fermata!F8|]
V:2 clef=treble nm="You"
%%MIDI program 0
z8|z8|z8|z8|z8|z8|z8|z8|!fermata![CFAd]8|]
` },
  trio: { wishes: { style: "jazz", swing: 60 } as Wishes, abc: `X:1
T:Three
M:4/4
L:1/8
Q:1/4=132
K:F
V:1 nm="Piano"
%%MIDI program 0
"F7"[EAc]2 z c2 _e z2|"Bb7"[D_Ad]3 f2 d c2|"F7"[EAc]2 z [FAc] z4|"C7"G2 _B2 d2 e2|"F6"[FAcd]8|]
` },
  // Somebody begins alone for sixteen seconds: the camera goes up to them, and is back when the others come in.
  solo: { wishes: {}, abc: `X:1
T:One, then three
M:3/4
L:1/8
Q:1/4=66
%%score (1) (2) {3}
K:D
V:1 nm="Violin"
%%MIDI program 40
z6|z6|z6|z6|z6|z6|F4 A2|d6|c4 A2|B6|
V:2 clef=bass nm="Cello"
%%MIDI program 42
D,6|F,4 A,2|D4 C2|B,6|A,4 F,2|E,6|D,6|B,,6|A,,6|G,,6|
V:3 nm="Piano"
%%MIDI program 0
z6|z6|z6|z6|z6|z6|[DFA]6|[B,DF]6|[A,CE]6|[G,B,D]6|]
` },
  band: { wishes: {}, abc: `X:1
T:Five
M:4/4
L:1/8
Q:1/4=104
%%score (1) (2) (3) (4) (5)
K:C
V:1 nm="Flute"
%%MIDI program 73
c2e2 g3e|d2f2 a4|g2e2 c2d2|c8|]
V:2 nm="Vibes"
%%MIDI program 11
[CEG]4 z2 [CEG]2|[DFA]4 z2 [DFA]2|[CEG]2 z2 [B,DG]4|[CEG]8|]
V:3 nm="Guitar"
%%MIDI program 24
C,E,G,C EGEC|D,F,A,D FAFD|C,E,G,C G,B,DG|C,8|]
V:4 clef=bass nm="Bass"
%%MIDI program 33
C,,4 G,,4|D,,4 A,,4|C,,4 G,,4|C,,8|]
V:5 nm="Clarinet"
%%MIDI program 71
z8|A3f e4|e2c2 G2F2|E8|]
` },
  ...Object.fromEntries(([["flute", 73, "c2e2 g3e|d2f2 a4|"], ["whistle", 78, "d2f2 a3f|g2e2 d4|"], ["clarinet", 71, "C2E2 G3E|D2F2 A4|"], ["soprano", 64, "C2E2 G3E|D2F2 A4|"], ["sax", 65, "C2E2 G3E|D2F2 A4|"], ["tenor", 66, "C,2E,2 G,3E,|D,2F,2 A,4|"], ["oboe", 68, "C2E2 G3E|D2F2 A4|"], ["english", 69, "G,2C2 E3C|D2F2 E4|"], ["bassoon", 70, "C,2G,2 C3G,|F,,2C,2 A,4|"], ["harp", 46, "C,,G,,C,E, G,CEG|[CEGc]8|"], ["guitar", 24, "C,E,G,C EGEC|[C,E,G,CE]8|"], ["electric", 27, "C,E,G,C EGEC|[C,E,G,CE]8|"], ["ebass", 33, "C,,2G,,2 C,2G,,2|A,,,8|"], ["marimba", 12, "CEGc ecGE|[CEGc]8|"], ["vibes", 11, "CEGc ecGE|[CEGc]8|"], ["violin", 40, "d2f2 a3f|g2e2 d4|"], ["contrabass", 43, "C,,4 G,,4|D,,8|"], ["synth", 81, "CEGc ecGE|[CEGc]8|"], ["grand", 0, "CEGc ecGE|[C,CEGc]8|"]] as const).map(([name, program, notes]) => [name, { wishes: {}, abc: `X:1\nT:${name}\nM:4/4\nL:1/8\nQ:1/4=100\nK:C\nV:1 nm="${name}"\n%%MIDI program ${program}\n${notes}\n` }])),
  drums: { wishes: {}, abc: `X:1
T:Drums
M:4/4
L:1/8
Q:1/4=110
K:C perc
%%MIDI channel 10
[C,^F,]^F,[D,^F,]^F, [C,^F,]C,[D,^F,]^F,|[C,^C]^D[D,^D]^D DC=B,G,|]
` },
};
