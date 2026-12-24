// What the Stage shows, as data (src/stage/stage-model.ts) and the figures'
// note → part maps (src/stage/figures.ts): who plays, on which figure, what
// lights at a moment, where a finger goes.
import { describe, expect, it } from "vitest";
import {
  assignStops,
  bassGuitar,
  bassoon,
  bowed,
  clarinet,
  drumKit,
  flute,
  drumPiece,
  fluteKeys,
  FLUTE_FINGERING,
  grandPiano,
  guitar,
  harp,
  horn,
  keyRange,
  mallets,
  noteName,
  oboe,
  saxophone,
  standKeys,
  trombone,
  trumpet,
  tuba,
  whistle,
  type Figure,
} from "../src/stage/figures";
import { BASSOON, CLARINET, FLUTE, OBOES, SAXOPHONE, pitchForKey, fingeringFor, type FingeringChart } from "../src/stage/fingerings";
import { DRUMS } from "../src/sound/gm";
import {
  firstPrograms,
  partsOf,
  MIN_LIT_SECONDS,
  figureFor,
  momentAt,
  playersFrom,
  waiting,
} from "../src/stage/stage-model";
import { shortName } from "../src/stage/labels";
import { placesFor } from "../src/stage/ensemble";
import { arrange, type Wishes } from "../src/score/arrange";
import { readScore } from "../src/score/read";
import { soundsOf, type Sound } from "../src/score/sounds";
import { cross, decalCorners, scale, type Vec3 } from "../src/stage/solids";

const sound = (pitch: number, program: number, at = 0, hold = 1, voice = 0): Sound => ({ id: 1, voice, program, pitch, at, hold, release: 0.5, gain: 1, fades: 1 });

describe("who plays on which figure", () => {
  it("draws each GM family on its figure, and anything else on a keyboard", () => {
    expect(figureFor(0)).toBe("grand");
    expect(figureFor(4)).toBe("keys");
    expect(figureFor(12)).toBe("mallets");
    expect(figureFor(24)).toBe("guitar");
    expect(figureFor(27)).toBe("guitar");
    expect(figureFor(33)).toBe("ebass");
    expect(figureFor(32)).toBe("bowed"); // the acoustic bass is the upright
    expect(figureFor(40)).toBe("bowed");
    expect(figureFor(42)).toBe("bowed");
    expect(figureFor(48)).toBe("bowed");
    expect(figureFor(71)).toBe("clarinet");
    expect(figureFor(73)).toBe("flute");
    expect(figureFor(78)).toBe("whistle");
    expect([64, 65, 66, 67, 68, 69, 70, 46].map(figureFor)).toEqual(["sax", "sax", "sax", "sax", "oboe", "oboe", "bassoon", "harp"]);
    expect([56, 57, 58, 59, 60, 61].map(figureFor)).toEqual(["trumpet", "trombone", "tuba", "trumpet", "horn", "trumpet"]);
    expect(figureFor(DRUMS)).toBe("drums");
  });

  it("puts one word on a name tag", () => {
    expect(shortName("Acoustic Grand Piano")).toBe("Piano");
    expect(shortName("Electric Bass (finger)")).toBe("Bass");
    expect(shortName("Acoustic Guitar (nylon)")).toBe("Guitar");
    expect(shortName("String Ensemble")).toBe("Strings");
    expect(shortName("Choir Aahs")).toBe("Voices");
  });
});

describe("the players of a piece", () => {
  /** Who is on the Stage for this tune: what it is called, what it plays, and what goes quiet when it is joined. */
  const band = (abc: string, wishes: Wishes = {}) => {
    const performance = arrange(readScore(`X:1\nM:4/4\nL:1/4\nK:C\n${abc}`), wishes);
    return playersFrom(soundsOf(performance), undefined, performance.voices);
  };
  const who = (abc: string, wishes?: Wishes) => band(abc, wishes).map((p) => `${p.label} (${p.figure}): ${p.parts.join(", ")}`);

  it("are one to a part, each with its range", () => {
    const players = playersFrom([sound(36, 128, 0, 0.1, 1), sound(74, 73, 0), sound(72, 73, 1)]);
    expect(players.map((p) => [p.id, p.label, p.figure, p.low, p.high])).toEqual([["voice 1", "Flute", "flute", 72, 74], ["voice 2", "Drums", "drums", 36, 36]]);
    expect(players[0]!.notes.map((n) => n.start)).toEqual([0, 1]);
  });

  it("are the four of a quartet, by the names on the page, from left to right", () => {
    const quartet = band('V:1 name="Vln I"\ne4|]\nV:2 name="Vln II"\nc4 & G4|]\nV:3 name="Vla"\nE4|]\nV:4 name="Cello"\nC,4|]\n');
    expect(quartet.map((p) => [p.label, p.parts])).toEqual([["Vln I", ["voice 1"]], ["Vln II", ["voice 2"]], ["Vla", ["voice 3"]], ["Cello", ["voice 4"]]]);
    // The home page has the sounds alone.
    expect(playersFrom([sound(76, 40), sound(72, 40, 0, 1, 1), sound(64, 41, 0, 1, 2), sound(48, 42, 0, 1, 3)]).map((p) => p.label)).toEqual(["Violin", "Violin", "Viola", "Cello"]);
    const { places } = placesFor(quartet, 2.5, () => []);
    expect(quartet.map((p, i) => ({ label: p.label, x: places[i]!.x })).sort((a, b) => a.x - b.x).map((p) => p.label)).toEqual(["Vln I", "Vln II", "Vla", "Cello"]);
  });

  it.each([
    ["named for its hands", '%%staves {R L}\nV:R name="Piano RH"\nc4|]\nV:L name="Piano LH"\nC,4|]\n', ["Piano (grand): voice R, voice L"]],
    ["only its hands named", 'V:1 name="Right hand"\nc4|]\nV:2 name="L.H."\nC,4|]\n', ["Acoustic Grand Piano (grand): voice 1, voice 2"]],
    ["named once, as a score is", 'V:1 name="Melody"\n%%MIDI program 73\nc4|]\nV:2 name="Piano"\ne4|]\nV:3\nC,4|]\n', ["Melody (flute): voice 1", "Piano (grand): voice 2, voice 3"]],
    ["without a name", "V:1\nc4|]\nV:2 clef=bass\nC,4|]\n", ["Acoustic Grand Piano (grand): voice 1, voice 2"]],
    ["with names that are only letters and numbers", "V:V1\nc4|]\nV:V2 clef=bass\nC,4|]\n", ["Acoustic Grand Piano (grand): voice V1, voice V2"]],
    ["called after their own ids", 'V:Melody name="Melody"\nc4|]\nV:Low name="Low"\nC,4|]\n', ["Melody (grand): voice Melody", "Low (grand): voice Low"]],
    ["two pianos", 'V:1 name="Piano I"\nc4|]\nV:2\nC,4|]\nV:3 name="Piano II"\ne4|]\nV:4\nE,4|]\n', ["Piano I (grand): voice 1, voice 2", "Piano II (grand): voice 3, voice 4"]],
    ["a singer and a piano, both on a piano", 'V:1 name="Voice"\nc4|]\nV:2 name="Piano"\ne4|]\nV:3\nC,4|]\n', ["Voice (grand): voice 1", "Piano (grand): voice 2, voice 3"]],
    ["hands that play different things", 'V:1 name="Keys RH"\n%%MIDI program 11\nc4|]\nV:2 name="Keys LH"\n%%MIDI program 0\nC,4|]\n', ["Keys RH (mallets): voice 1", "Keys LH (grand): voice 2"]],
    ["flutes have no left hand", "%%MIDI program 73\nV:1\nc4|]\nV:2\ne4|]\n", ["flute I (flute): voice 1", "flute II (flute): voice 2"]],
    ["in a brace, whatever they are called", '%%score 1 {2 3 4}\nV:1\nc4|]\nV:2 name="Treble"\ne4|]\nV:3 name="Bass"\nC,4|]\nV:4 name="Pedal"\nC,4|]\n', ["piano (grand): voice 1", "Acoustic Grand Piano (grand): voice 2, voice 3, voice 4"]],
    ["outside the only brace, whatever they look like", "%%score {1 2} 3 4\nV:1\nc4|]\nV:2\nC,4|]\nV:3\ne4|]\nV:4\nE,4|]\n", ["Acoustic Grand Piano (grand): voice 1, voice 2", "piano I (grand): voice 3", "piano II (grand): voice 4"]],
    ["in two braces", "%%staves {1 2} {3 4}\nV:1\nc4|]\nV:2\nC,4|]\nV:3\ne4|]\nV:4\nE,4|]\n", ["Acoustic Grand Piano (grand): voice 1, voice 2", "Acoustic Grand Piano (grand): voice 3, voice 4"]],
    ["violins in a brace, as scores have them", '%%score [{1 2} 3]\nV:1 name="Vln I"\ne4|]\nV:2 name="Vln II"\nc4|]\nV:3 name="Vla"\nE4|]\n', ["Vln I (bowed): voice 1", "Vln II (bowed): voice 2", "Vla (bowed): voice 3"]],
  ])("share a keyboard when they are its hands: %s", (_, abc, players) => expect(who(abc)).toEqual(players));

  it("have parts that are called what the page calls them, or else what they are", () => {
    const names = (abc: string, wishes: Wishes = {}) => {
      const performance = arrange(readScore(`X:1\nM:4/4\nL:1/4\nK:C\n${abc}`), wishes);
      return partsOf(performance.voices, firstPrograms(soundsOf(performance))).map((part) => part.name).join(", ");
    };
    expect(names("V:1\nc4|]\nV:2 clef=bass\nC,4|]\n")).toBe("r.h., l.h.");
    expect(names('V:1 name="Vln I"\nc4|]\nV:2\n%%MIDI program 42\nC,4|]\n')).toBe("Vln I, cello");
    expect(names('%%MIDI program 60\nV:1\n"C"c4|]\nV:2\nC,4|]\n', { style: "rock" })).toBe("horn I, horn II, bass, chords, drums");
    expect(names("%%staves {1 2} 3\nV:1\nc4|]\nV:2\nC,4|]\nV:3\ne4|]\n")).toBe("r.h., l.h., piano");
    expect(names("V:1\nc4|]\nV:2\nC,4|]\nV:3\ne4|]\n")).toBe("piano I, piano II, piano III");
  });

  it("have beside them whatever else they play, and pluck the violin they bow", () => {
    expect(who('V:1 name="Reed"\n%%MIDI program 73\nc4|[I:MIDI program 71]d4|]\nV:2 name="Vla"\n%%MIDI program 41\nE4|[I:MIDI program 45]F4|]\n'))
      .toEqual(["Reed (flute): voice 1", "Reed (Clarinet) (clarinet): voice 1", "Vla (bowed): voice 2"]);
    // A finger plucks whatever was bowed last, or, if it plucks first, what is bowed next.
    const plucked = band("V:1\n[I:MIDI program 45]c[I:MIDI program 40]d[I:MIDI program 45]e[I:MIDI program 41]F|[I:MIDI program 45]G4|]\n");
    expect(plucked.map((p) => [p.program, p.notes.map((n) => n.pitch), p.notes.map((n) => Boolean(n.plucked))])).toEqual([[40, [72, 74, 76], [true, false, true]], [41, [65, 67], [false, true]]]);
    expect(who("V:1\n[I:MIDI program 40]c[I:MIDI program 45]d[I:MIDI program 41]E[I:MIDI program 45]F|]\n")).toHaveLength(2);
  });

  it("are the tune's voices and its band, which is nobody's left hand", () => {
    const tune = '"C"c d e f|"G"g a b c\'|]\n';
    expect(who(`%%MIDI program 73\n${tune}`, { style: "bossa" })).toEqual(["Flute (flute): voice 1", "Acoustic Bass (bowed): bass", "Acoustic Guitar (Nylon) (guitar): chords", "Drums (drums): drums"]);
    expect(who(tune, { style: "jazz" }).slice(0, 3)).toEqual(["piano (grand): voice 1", "Acoustic Bass (bowed): bass", "chords (grand): chords"]);
    // Not even where it plays chords alone, next to a piano of that name.
    expect(who(`%%MIDI gchord c2c2\nV:1 name="chords"\n${tune}`)).toEqual(["chords (grand): voice 1", "Acoustic Grand Piano (grand): chords"]);
  });
});

describe("a moment", () => {
  const player = playersFrom([sound(60, 0, 0, 1), sound(64, 0, 0.5, 0.05), sound(67, 0, 1, 1, 1), sound(72, 0, 1.6, 0.4)], (voice) => voice === 1)[0]!;

  it("lights what sounds, keeps a staccato note lit long enough to see", () => {
    expect(momentAt(player, 0.2).on).toEqual([60]);
    expect(momentAt(player, 0.5 + MIN_LIT_SECONDS - 0.01).on.sort()).toEqual([60, 64]);
  });

  it("shows a muted voice's notes as yours, and what starts within the lookahead as next", () => {
    const m = momentAt(player, 1.2, 0.5);
    expect(m.on).toEqual([]);
    expect(m.yours).toEqual([67]);
    expect(m.next).toEqual([72]);
    expect(momentAt(player, 1.2).next).toEqual([]);
  });

  it("counts notes started, so a bow can turn round on each", () => {
    expect(momentAt(player, 0.2).started).toBe(1);
    expect(momentAt(player, 1.7).started).toBe(4);
  });
});

describe("before anything has sounded", () => {
  it.each([
    ["it is loaded", { t: 0, running: false, begun: false }, true],
    ["somebody looks further on without playing", { t: 12, running: false, begun: false }, true],
    ["bars are counted in", { t: -2, running: true, begun: true }, false],
    ["it plays", { t: 0, running: true, begun: true }, false],
    ["it is paused, so that the fingers can be seen", { t: 12, running: false, begun: true }, false],
    ["it has gone back to the beginning", { t: 0, running: false, begun: true }, true],
    ["a pattern is paused, whose code and lanes are dark then", { t: 12, running: false, begun: true, dark: true }, true],
    ["a pattern plays", { t: 12, running: true, begun: true, dark: true }, false],
  ])("the Stage is dark, and only then: %s", (_, position, dark) => expect(waiting(position)).toBe(dark));
});

describe("figures map notes to parts", () => {
  it("keeps keyboards to whole octaves, two at least", () => {
    expect(keyRange(60, 64)).toEqual([48, 72]);
    expect(keyRange(40, 90, 4)[1] - keyRange(40, 90, 4)[0]).toBe(48);
  });

  it("gives a grand all 88 keys and folds out-of-range notes onto them", () => {
    const piano = grandPiano(48, 84);
    expect(piano.parts.filter((p) => p.key).length).toBe(88);
    expect(piano.light([10])).toEqual(["k22"]);
    expect(piano.pitchOf("k61")).toBe(61);
  });

  it("maps GM drum notes to pieces and back", () => {
    expect(drumPiece(36)).toBe("kick");
    expect(drumPiece(42)).toBe("hat");
    expect(drumPiece(49)).toBe("crash");
    const kit = drumKit();
    expect(kit.light([36, 38, 42, 42])).toEqual(["d:kick", "d:snare", "d:hat"]);
    expect(kit.pitchOf("d:snare")).toBe(38);
  });

  it("stops a guitar chord the way a teacher would show it first", () => {
    // C major in first position: C on the A string 3rd fret, E open, G open.
    const stops = assignStops([48, 52, 55], [40, 45, 50, 55, 59, 64], 12);
    expect(stops).toContainEqual({ string: 1, fret: 3 });
    expect(stops).toContainEqual({ string: 2, fret: 2 });
    expect(stops).toContainEqual({ string: 3, fret: 0 });
    const g = guitar(false);
    expect(g.light([52])).toEqual(["s2", "s2f2"]);
    expect(g.pitchOf("s0f5")).toBe(45);
  });

  it("places what it can of a chord that needs one string twice (reviewer: G7 on a cello went dark)", () => {
    // abcjs voices G7 at G3 B3 D4 F4; on a cello (C G D A) F4 and D4 both want the A string.
    const g7 = assignStops([55, 59, 62, 65], [36, 43, 50, 57], 14);
    expect(g7).toHaveLength(3);
    expect(new Set(g7.map((s) => s.string)).size).toBe(3);
    // E2 and F2 both live only on a guitar's low E string: one of them shows.
    expect(assignStops([40, 41], [40, 45, 50, 55, 59, 64], 12)).toHaveLength(1);
    expect(bowed("cello").light([55, 59, 62, 65]).length).toBeGreaterThan(0);
  });

  it("puts a stop where the string sounds its pitch, a finger behind a fret, and the tapes under the fingers", () => {
    const string = (fig: Figure) => fig.parts.find((p) => p.key === "s0")!.strokes[0]!.pts as Vec3[]; // tail, bridge, nut, …
    const semitones = (fig: Figure, z: number) => { const [, bridge, nut] = string(fig); return 12 * Math.log2((nut![2] - bridge![2]) / (z - bridge![2])); };
    const stops = (fig: Figure) => fig.parts.flatMap((p) => { const k = Number(/^s0f(\d+)$/.exec(p.key ?? "")?.[1]); return k > 0 ? [[k, semitones(fig, p.decals[0]!.o[2])] as const] : []; });
    for (const kind of ["violin", "viola", "cello", "bass"] as const) {
      const fig = bowed(kind);
      expect(stops(fig).length).toBeGreaterThan(6);
      for (const [k, at] of stops(fig)) expect(at, `${kind} ${k}`).toBeCloseTo(k, 6);
      const tapes = [...fig.parts.flatMap((p) => p.decals).find((d) => d.svg.includes('"tape"'))!.svg.matchAll(/class="tape"[^>]*y1="([-\d.]+)"/g)].map((m) => semitones(fig, -Number(m[1])));
      expect(tapes.length).toBeGreaterThan(2);
      for (const at of tapes) expect(at, `${kind} tape`).toBeCloseTo(Math.round(at), 1);
    }
    for (const [k, at] of stops(guitar(false))) { expect(at).toBeLessThan(k); expect(at).toBeGreaterThan(k - 1); }
  });

  it("prints nothing on the inside of a surface", () => {
    const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const unit = (a: Vec3): Vec3 => scale(a, 1 / Math.hypot(...a));
    const figures = [grandPiano(48, 84), standKeys(55, 79), mallets(60, 84), drumKit(), guitar(false), guitar(true), bassGuitar(), bowed("violin"), bowed("cello"), flute(), whistle(), clarinet(), trumpet(), trombone(), tuba(), horn(), saxophone(65), oboe(68), bassoon(), harp()];
    let printed = 0;
    for (const { kind, parts } of figures) for (const p of parts) for (const d of p.decals) {
      const n = unit(cross(d.u, d.v)), corners = decalCorners(d);
      const at = scale(corners.reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]] as Vec3), 1 / corners.length);
      const under = p.faces.filter((f) => {
        const from = f.pts[0]!, m = unit(f.n);
        return Math.abs(dot(m, n)) > 0.95 && Math.abs(dot(m, [at[0] - from[0], at[1] - from[1], at[2] - from[2]])) < 0.3 &&
          [0, 1, 2].every((i) => at[i]! > Math.min(...f.pts.map((q) => q[i]!)) - 0.3 && at[i]! < Math.max(...f.pts.map((q) => q[i]!)) + 0.3);
      });
      if (!under.length) continue;
      printed++;
      expect(under.some((f) => dot(unit(f.n), n) > 0), `${kind} ${p.key ?? p.mat}: ${d.svg.slice(0, 60)}`).toBe(true);
    }
    expect(printed).toBeGreaterThan(200);
  });

  it("fingers a whistle in D: all holes for D, cross-fingered C, half-holed F", () => {
    expect(FLUTE_FINGERING[0]).toBe("xxxxxx");
    expect(fluteKeys(62)).toEqual(["blow", "h0", "h1", "h2", "h3", "h4", "h5"]);
    expect(fluteKeys(72)).toEqual(["blow", "h1", "h2"]);
    expect(fluteKeys(65)).toEqual(["blow", "h0", "h1", "h2", "h3", "h4h"]);
    expect(fluteKeys(74)).toContain("oct");
    const w = whistle();
    expect(w.pitchOf("h2")).toBe(67); // three holes down: G
    expect(w.pitchOf("blow")).toBe(73);
  });

  it("reads a keyed woodwind's chart: unverified notes show no fingering", () => {
    const chart: FingeringChart = { instrument: "t", writtenOffset: 2, keys: ["T", "L1"], sequence: ["T", "L1"], held: [], chart: { 67: [], 60: ["T", "L1"], 62: ["T"] } };
    expect(fingeringFor(chart, 65)).toEqual([]); // written 67: open G, no keys
    expect(fingeringFor(chart, 61)).toBeNull();
  });

  it("plays what a learner expects when one key is pressed", () => {
    // Clarinet: a main hole closes itself and every hole above it.
    expect(pitchForKey(CLARINET, "T")).toBe(63); // written F4 → sounding E♭4
    expect(pitchForKey(CLARINET, "L3")).toBe(58); // T123: written C4
    expect(pitchForKey(CLARINET, "R3")).toBe(53); // all six: written G3
    expect(pitchForKey(CLARINET, "Reg")).toBe(68); // register key: written B♭4
    expect(pitchForKey(CLARINET, "RP_F")).toBe(51); // right pinky F/C: written F3, not the E3 that also uses it
    expect(pitchForKey(CLARINET, "")).toBe(65); // nothing pressed: open G
    // Flute: the same, with the right pinky's E♭ held as usual.
    expect(pitchForKey(FLUTE, "L3")).toBe(67); // G4, not the third-octave D6 that also uses L3
    expect(pitchForKey(FLUTE, "R3")).toBe(62); // all six down: D4 (E♭ up)
    expect(pitchForKey(FLUTE, "Gs")).toBe(68);
    expect(pitchForKey(FLUTE, "")).toBe(73); // E♭ alone: C♯5
  });

  it("holds the verified charts to their basic shapes", () => {
    expect(Object.keys(FLUTE.chart)).toHaveLength(37);
    expect(Object.keys(CLARINET.chart)).toHaveLength(33);
    expect(FLUTE.chart[62]).not.toContain("Eb"); // low D: E♭ key up (D♯ with it)
    expect(CLARINET.chart[55]).toEqual(["T", "L1", "L2", "L3", "R1", "R2", "R3"]); // G3: no pinkies
    // The clarinet overblows a twelfth: clarion = chalumeau + register key.
    for (let w = 71; w <= 84; w++) expect([...CLARINET.chart[w]].sort()).toEqual([...CLARINET.chart[w - 19], "Reg"].sort());
    // Every key a chart uses is drawn on its figure.
    for (const [chart, fig] of [[FLUTE, flute()], [CLARINET, clarinet()], [SAXOPHONE(9), saxophone(65)], [SAXOPHONE(2), saxophone(64)], [OBOES(0), oboe(68)], [OBOES(7), oboe(69)], [BASSOON, bassoon()]] as const) {
      const drawn = new Set(fig.parts.map((p) => p.key));
      for (const k of chart.keys) expect(drawn.has(k), `${chart.instrument}: ${k}`).toBe(true);
    }
  });

  it("fingers saxophones, oboes and the bassoon as their players do", () => {
    const [sax, ob, bn] = [SAXOPHONE(9), OBOES(0), BASSOON], down = (chart: FingeringChart, written: number) => [...chart.chart[written]!].sort().join(" ");
    expect([sax, ob, bn].map((c) => { const notes = Object.keys(c.chart).map(Number); return [notes[0], notes.at(-1), notes.length]; })).toEqual([[58, 89, 32], [58, 89, 32], [34, 72, 39]]);
    // An alto sounds a major sixth lower than it is written, and its octave key makes the same fingers speak an octave higher.
    expect(fingeringFor(sax, 58)).toEqual(["L1", "L2", "L3"]);
    for (let w = 74; w <= 85; w++) expect(down(sax, w)).toBe([...sax.chart[w - 12]!, "Oct"].sort().join(" "));
    // A baritone has one more below: the thumb's key, with all that a low C needs.
    expect([Object.keys(SAXOPHONE(21).chart).length, down(SAXOPHONE(21), 57)]).toEqual([33, "A C L1 L2 L3 R1 R2 R3"]);
    expect([saxophone(67).pitchOf("A"), saxophone(66).light([57 - 14])]).toEqual([36, ["blow"]]);
    // An oboe does so with one octave key from E, and with another from A.
    for (let w = 76; w <= 84; w++) expect(down(ob, w)).toBe([...ob.chart[w - 12]!, w < 81 ? "Oa" : "Ob"].sort().join(" "));
    // Each of a bassoon's lowest notes is the next one with a key less, or another.
    expect(down(bn, 34)).toBe("B Bb C D F L1 L2 L3 P R1 R2 R3");
    expect(down(bn, 41)).toBe("F L1 L2 L3 R1 R2 R3 W");
    const said = (chart: FingeringChart, keys: string) => keys.split(" ").map((key) => pitchForKey(chart, key)! + chart.writtenOffset);
    expect(said(sax, "L1 L2 L3 R1 R2 R3 C B Bb Cs Eb Gs Sb")).toEqual([71, 69, 67, 65, 64, 62, 60, 59, 58, 61, 63, 68, 70]);
    expect(said(ob, "L1 L2 L3 R1 R2 R3 C B Bb Cs Eb Gs F")).toEqual([71, 69, 67, 66, 64, 62, 60, 59, 58, 61, 63, 68, 65]);
    const alone = bassoon().pitchOf;
    expect(["L1", "L2", "L3", "R1", "R2", "R3", "F", "P", "D", "C", "B", "Bb", "W"].map(alone)).toEqual([52, 50, 48, 47, 45, 43, 41, 40, 38, 36, 35, 34, 53]);
  });

  it("opens the vent on a saxophone's neck when the left ring finger is up, and on a soprano, which has none, never", () => {
    for (const [program, by] of [[64, 2], [65, 9], [66, 14], [67, 21]] as const) {
      const fig = saxophone(program), opens = (w: number) => fig.light([w - by]).includes("Neck");
      for (let w = 58; w <= 89; w++) expect(opens(w), `${program}, ${w}`).toBe(program !== 64 && w >= 81);
      expect(fig.parts.some((p) => p.key === "Neck")).toBe(program !== 64);
      if (program !== 64) expect(fig.light([fig.pitchOf("Neck")!])).toContain("Neck");
    }
  });

  it("turns the tube of a baritone over above its keys, and that of a tenor not", () => {
    // Above the neck's lower end there is more than the neck: it comes down beside the body before it goes to the lips.
    const above = (program: number) => { const fig = saxophone(program), keys = Math.max(...fig.parts.filter((p) => p.limb).map((p) => p.box.max[2])); return fig.parts.filter((p) => p.mat === "brass" && p.box.max[2] > keys + 4 && p.box.max[2] - p.box.min[2] > 5 && p.box.min[2] > keys - 6).length; };
    expect([66, 67].map(above)).toEqual([1, 2]);
  });

  it("lets a key down where the finger is, and what lies beyond its rod comes up", () => {
    const fig = saxophone(65), limbs = (key: string) => fig.parts.filter((p) => p.key === key && p.limb === key);
    for (const [key, { 0: at, 1: deg }] of fig.hinges!) {
      expect(limbs(key).length, key).toBeGreaterThan(1);
      expect(Math.abs(deg), key).toBeGreaterThan(1);
      expect(Math.abs(deg), key).toBeLessThanOrEqual(12);
      expect(at.every(Number.isFinite)).toBe(true);
    }
    expect([...fig.hinges!.keys()].sort()).toEqual(SAXOPHONE(9).keys.filter((k) => k).sort());
  });

  it.each([["soprano", saxophone(64), 0.3], ["alto", saxophone(65), 0.3], ["tenor", saxophone(66), 0.4], ["baritone", saxophone(67), 0.5], ["oboe", oboe(68), 0.2], ["bassoon", bassoon(), 0.3]] as const)("%s: no cup goes through the wall when its key is pressed, however far from the rod it is", (_, fig, least) => {
    const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], points = (p: Figure["parts"][number]) => p.faces.flatMap((f) => f.pts);
    const middle = (p: Vec3[]) => [0, 1, 2].map((k) => p.reduce((sum, v) => sum + v[k]!, 0) / p.length) as unknown as Vec3;
    let cups = 0;
    fig.parts.forEach((cup, i) => {
      // The chimney of a hole is made right before the cup that lies on it, of what the tube is of.
      const wall = fig.parts[i - 1];
      if (!cup.limb || !wall || wall.key || !["brass", "ebony", "maple"].includes(wall.mat)) return;
      const [at, deg] = fig.hinges!.get(cup.limb)!, w = (-deg * Math.PI) / 180, [from, to] = [middle(points(wall)), middle(points(cup))], way = [0, 1, 2].map((k) => to[k]! - from[k]!) as unknown as Vec3, out = scale(way, 1 / Math.hypot(...way));
      const down = points(cup).map(([x, y, z]): Vec3 => [at[0] + (x - at[0]) * Math.cos(w) - (y - at[1]) * Math.sin(w), at[1] + (x - at[0]) * Math.sin(w) + (y - at[1]) * Math.cos(w), z]);
      cups++;
      expect(Math.min(...down.map((v) => dot(v, out))) - Math.max(...points(wall).map((v) => dot(v, out))), cup.key).toBeGreaterThan(-least);
    });
    expect(cups).toBeGreaterThan(14);
  });

  it("plucks a harp on the string that has the note's name, and lets its discs make it flat or sharp", () => {
    const h = harp(), names = "C D E F G A B".split(" "), string = (key: string) => names[Number(/^s(\d+)/.exec(key)![1]) % 7];
    expect(h.parts.filter((p) => /^s\d+$/.test(p.key ?? ""))).toHaveLength(47);
    // C1, the lowest, and G7.
    expect([h.pitchOf("s0"), h.pitchOf("s46")]).toEqual([24, 103]);
    for (let p = 24; p <= 103; p++) {
      const [s, stop] = h.light([p]);
      // No harp has a C♯1: its two lowest strings and the highest have no discs. It is shown where others are that it has not.
      if (p === 25) { expect(h.pitchOf(stop!)).toBe(37); continue; }
      expect(h.pitchOf(stop!), `${p}`).toBe(p);
      expect(string(s!)).toBe("C C D E E F F G G A B B".split(" ")[p % 12]);
    }
    // In every key it is the string of the note's name, as the Stage writes it, and flat or sharp as that says.
    for (let fifths = -7; fifths <= 7; fifths++) for (let p = 36; p <= 95; p++) {
      const [s, stop] = harp(46, fifths).light([p]), name = noteName(p, fifths);
      expect(`${string(s!)}${["♭", "", "♯"][Number(stop!.at(-1))]}`, `${name} in ${fifths}`).toBe(name.replace(/\d+$/, ""));
    }
    // Two that would need one string take the one beside; what is out of reach is folded.
    const both = h.light([60, 61]);
    expect(both.filter((k) => k.includes("f")).map(h.pitchOf)).toEqual([60, 61]);
    expect(new Set(both.filter((k) => !k.includes("f"))).size).toBe(2);
    expect(h.light([12]).map(h.pitchOf)).toEqual([24, 24]);
    for (const [i, places] of [[0, 1], [1, 1], [2, 3], [45, 3], [46, 1]]) expect(h.parts.filter((p) => p.key?.startsWith(`s${i}f`)), `string ${i}`).toHaveLength(places!);
    // A disc stops it where a semitone is.
    const pts = h.parts.find((p) => p.key === "s14")!.strokes[0]!.pts, [low, nut] = [pts[1]![2], pts[2]![2]], disc = h.parts.find((p) => p.key === "s14f2")!.decals[0]!.o[2];
    expect(12 * Math.log2((nut - low) / (disc - low))).toBeCloseTo(2, 6);
  });
});
