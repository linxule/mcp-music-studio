// What the Stage shows, as data (src/stage/stage-model.ts) and the figures'
// note → part maps (src/stage/figures.ts): who plays, on which figure, what
// lights at a moment, where a finger goes.
import { describe, expect, it } from "vitest";
import {
  agogo,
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
  jazzGuitar,
  keyRange,
  mallets,
  noteName,
  oboe,
  piccolo,
  recorder,
  recorderFor,
  saxophone,
  standKeys,
  toms,
  steelGuitar,
  trombone,
  trumpet,
  tuba,
  whistle,
  woodblocks,
  type Figure,
} from "../src/stage/figures";
import { BASSOON, CLARINET, FLUTE, OBOES, PICCOLO, RECORDERS, SAXOPHONE, pitchForKey, fingeringFor, type FingeringChart } from "../src/stage/fingerings";
import { DRUMS } from "../src/sound/gm";
import { inWords,
  firstPrograms,
  partsOf,
  MIN_LIT_SECONDS,
  momentAt,
  playersFrom,
  waiting,
} from "../src/stage/stage-model";
import { INSTRUMENTS, figureOf, instrumentOf } from "../src/stage/instruments";
import { labelOf, shortName } from "../src/stage/labels";
import { placesFor } from "../src/stage/ensemble";
import { wordsOf, write } from "../src/stage/words";
import { arrange, type Wishes } from "../src/score/arrange";
import { readScore } from "../src/score/read";
import { soundsOf, type Sound } from "../src/score/sounds";
import { cross, decalCorners, dot, scale, type Vec3 } from "../src/stage/solids";

const sound = (pitch: number, program: number, at = 0, hold = 1, voice = 0): Sound => ({ id: 1, voice, program, pitch, at, hold, release: 0.5, gain: 1, fades: 1 });

describe("who plays on which figure", () => {
  const kindOf = (program: number, low = 60) => instrumentOf({ program, low }).kind;
  it("draws each GM family on its figure, and anything else on a keyboard", () => {
    expect([0, 4, 12, 24, 27, 33, 71, 73, 72, 74, 78, 46].map((p) => kindOf(p))).toEqual(["grand", "epiano", "mallets", "guitar", "electric", "ebass", "clarinet", "flute", "flute", "recorder", "whistle", "harp"]);
    expect([64, 65, 66, 67, 68, 69, 70].map((p) => kindOf(p))).toEqual(["soprano sax", "sax", "sax", "sax", "oboe", "oboe", "bassoon"]);
    expect([56, 57, 58, 59, 60, 61].map((p) => kindOf(p))).toEqual(["trumpet", "trombone", "tuba", "trumpet", "horn", "trumpet"]);
    expect([DRUMS, 80].map((p) => kindOf(p))).toEqual(["drums", "keys"]);
    expect([113, 115, 117, 118, 119].map((p) => kindOf(p))).toEqual(["agogo", "woodblocks", "toms", "toms", "cymbal"]);
  });

  it("says of nothing twice what it is, neither of a program nor of a kind", () => {
    for (const all of [INSTRUMENTS.map((i) => i.kind), INSTRUMENTS.flatMap((i) => Object.keys(i.programs))]) expect(all).toEqual([...new Set(all)]);
  });

  it("takes for a section of strings the smallest that has its lowest note and its highest", () => {
    for (const section of [44, 45, 48, 49, 50, 51]) expect([88, 55, 54, 48, 47, 28].map((low) => kindOf(section, low)), `${section}`).toEqual(["violin", "violin", "viola", "viola", "cello", "bass"]);
    // And up to its highest, if one of them has both; a cello has no F6, and nobody has all from C2 to there.
    const both = ([low, high]: readonly number[]) => instrumentOf({ program: 45, low: low!, high: high! }).kind;
    expect([[55, 88], [48, 88], [36, 60], [36, 84], [31, 45], [28, 60], [36, 101], [31, 90]].map(both)).toEqual(["violin", "viola", "cello", "cello", "bass", "bass", "cello", "bass"]);
    // Whoever says which it is stays that, however high or low it plays.
    for (const [program, kind] of [[40, "violin"], [41, "viola"], [42, "cello"], [43, "bass"], [32, "bass"], [110, "violin"]] as const) expect([28, 48, 55, 88].map((low) => kindOf(program, low))).toEqual([kind, kind, kind, kind]);
    // The whole part counts, and not its first note.
    expect([[60, 47], [60, 48], [60, 55]].map((pitches) => instrumentOf(playersFrom(pitches.map((pitch, at) => sound(pitch, 48, at)))[0]!).kind)).toEqual(["cello", "viola", "violin"]);
  });

  it("calls each of the 128 what one would call it", () => {
    const tags = Array.from({ length: 128 }, (_, p) => shortName(labelOf(p)));
    expect([4, 5, 10, 14, 23, 31, 55, 61, 69, 75, 76, 112, 114, 116].map((p) => tags[p])).toEqual(["Electric Piano", "Electric Piano", "Music Box", "Tubular Bells", "Bandoneon", "Guitar", "Orchestra Hit", "Brass", "English Horn", "Pan Flute", "Bottles", "Bells", "Steel Drums", "Taiko"]);
    // Never what says only how it is played, or how many there are.
    for (const tag of tags) expect(tag).not.toMatch(/^(section|harmonics|hit|box|\d*)$/i);
    // The page writes them small, and asks in small letters too.
    for (let p = 0; p < 128; p++) expect(inWords(shortName(inWords(labelOf(p)))), labelOf(p)).toBe(inWords(tags[p]!));
  });

  it("puts one word on a name tag, and two on a music box", () => {
    expect(shortName("Acoustic Grand Piano")).toBe("Piano");
    expect(shortName("Electric Bass (finger)")).toBe("Bass");
    expect(shortName("Acoustic Guitar (nylon)")).toBe("Guitar");
    expect(shortName("String Ensemble")).toBe("Strings");
    expect(shortName("Choir Aahs")).toBe("Voices");
    expect(shortName("Music Box")).toBe("Music Box");
  });
});

describe("the players of a piece", () => {
  /** Who is on the Stage for this tune: what it is called, what it plays, and what goes quiet when it is joined. */
  const band = (abc: string, wishes: Wishes = {}) => {
    const performance = arrange(readScore(`X:1\nM:4/4\nL:1/4\nK:C\n${abc}`), wishes);
    return playersFrom(soundsOf(performance), undefined, performance.voices);
  };
  const who = (abc: string, wishes?: Wishes) => band(abc, wishes).map((p) => `${p.label} (${instrumentOf(p).kind}): ${p.parts.join(", ")}`);

  it("are one to a part, each with its range", () => {
    const players = playersFrom([sound(36, 128, 0, 0.1, 1), sound(74, 73, 0), sound(72, 73, 1)]);
    expect(players.map((p) => [p.id, p.label, instrumentOf(p).kind, p.low, p.high])).toEqual([["voice 1", "Flute", "flute", 72, 74], ["voice 2", "Drums", "drums", 36, 36]]);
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
    ["violins in a brace, as scores have them", '%%score [{1 2} 3]\nV:1 name="Vln I"\ne4|]\nV:2 name="Vln II"\nc4|]\nV:3 name="Vla"\nE4|]\n', ["Vln I (violin): voice 1", "Vln II (violin): voice 2", "Vla (viola): voice 3"]],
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
      .toEqual(["Reed (flute): voice 1", "Reed (Clarinet) (clarinet): voice 1", "Vla (viola): voice 2"]);
    // A finger plucks whatever was bowed last, or, if it plucks first, what is bowed next.
    const plucked = band("V:1\n[I:MIDI program 45]c[I:MIDI program 40]d[I:MIDI program 45]e[I:MIDI program 41]F|[I:MIDI program 45]G4|]\n");
    expect(plucked.map((p) => [p.program, p.notes.map((n) => n.pitch), p.notes.map((n) => Boolean(n.plucked))])).toEqual([[40, [72, 74, 76], [true, false, true]], [41, [65, 67], [false, true]]]);
    expect(who("V:1\n[I:MIDI program 40]c[I:MIDI program 45]d[I:MIDI program 41]E[I:MIDI program 45]F|]\n")).toHaveLength(2);
  });

  it("are the tune's voices and its band, which is nobody's left hand", () => {
    const tune = '"C"c d e f|"G"g a b c\'|]\n';
    expect(who(`%%MIDI program 73\n${tune}`, { style: "bossa" })).toEqual(["Flute (flute): voice 1", "Acoustic Bass (bass): bass", "Acoustic Guitar (Nylon) (guitar): chords", "Drums (drums): drums"]);
    expect(who(tune, { style: "jazz" }).slice(0, 3)).toEqual(["piano (grand): voice 1", "Acoustic Bass (bass): bass", "chords (grand): chords"]);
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
    expect(piano.parts.filter((p) => /^k/.test(p.key ?? "")).length).toBe(88);
    expect(piano.light([10])).toEqual(["k22", "w22"]);
    expect(piano.pitchOf("k61")).toBe(61);
  });

  it("maps GM drum notes to pieces and back", () => {
    expect(drumPiece(36)).toBe("kick");
    expect(drumPiece(42)).toBe("hat");
    expect(drumPiece(49)).toBe("crash");
    const kit = drumKit();
    expect(kit.light([36, 38, 42, 42])).toEqual(["d:kick", "beater", "d:snare", "d:hat"]);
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
      const tapes = fig.parts.flatMap((p) => p.strokes).filter((s) => s.cls === "tape").map((s) => semitones(fig, s.pts[0]![2]));
      expect(tapes.length).toBeGreaterThan(2);
      for (const at of tapes) expect(at, `${kind} tape`).toBeCloseTo(Math.round(at), 1);
    }
    for (const [k, at] of stops(guitar(false))) { expect(at).toBeLessThan(k); expect(at).toBeGreaterThan(k - 1); }
  });

  it("prints nothing on the inside of a surface", () => {
    const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const unit = (a: Vec3): Vec3 => scale(a, 1 / Math.hypot(...a));
    const figures = INSTRUMENTS.flatMap((i) => Object.entries(i.programs).map(([program, [low, high]]) => figureOf(playersFrom([low, high].map((pitch, at) => sound(pitch, Number(program), at)))[0]!).figure));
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
    // High D with the first finger off, also when a D above the whistle is brought down to it; high C natural with the right hand on.
    for (const p of [74, 86]) expect(fluteKeys(p)).toEqual(["blow", "h1", "h2", "h3", "h4", "h5", "oct"]);
    expect(fluteKeys(84)).toEqual(["blow", "h1", "h3", "h4", "h5", "oct"]);
    const w = whistle();
    for (const half of ["", "h"]) expect([0, 1, 2, 3, 4, 5].map((i) => w.pitchOf(`h${i}${half}`))).toEqual([71, 69, 67, 66, 64, 62]);
    expect(w.pitchOf("blow")).toBe(73);
  });

  it("draws on a whistle whatever a note lights, and a half hole as a half", () => {
    const w = whistle(), holes = [0, 1, 2, 3, 4, 5], drawn = (key: string) => w.parts.filter((p) => p.key === key && (p.faces.length || p.decals.some((d) => d.svg)));
    const middle = (key: string) => { const { min, max } = drawn(key)[0]!.box; return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2] as const; };
    for (let p = 62; p <= 85; p++) {
      const lit = w.light([p]);
      for (const key of lit) expect(drawn(key), `${p} ${key}`).not.toHaveLength(0);
      // How much of each hole is closed: half of one is a semitone below the note that has it open.
      const closed = holes.map((i) => lit.filter((k) => k.startsWith(`h${i}`)).length / 2), first = closed.findIndex((c) => c < 1), open = [73, 71, 69, 67, 66, 64, 62][first < 0 ? 6 : first]!;
      if (![72, 74, 84].includes(p)) expect(open - (closed[first] ? 1 : 0), `${p}`).toBe(p < 74 ? p : p - 12);
    }
    expect(holes.filter((i) => w.light([62]).includes(`h${i}`) && w.light([62]).includes(`h${i}h`))).toEqual(holes);
    // A finger that is drawn back leaves the side of its own hand closed: +y is the player's right.
    for (const i of holes) expect(Math.sign(middle(`h${i}h`)[1] - middle(`h${i}`)[1]), `h${i}`).toBe(i < 3 ? -1 : 1);
    // What a press is measured by, picture.ts, is the first part of that name: close by on a phone a centimetre is under seven pixels, and a finger needs nine.
    for (const key of ["blow", ...holes.flatMap((i) => [`h${i}`, `h${i}h`])]) { const [x0, y0, x1, y1] = w.parts.find((p) => p.key === key)!.decals[0]!.rect!; expect(Math.min(x1 - x0, y1 - y0), key).toBeGreaterThan(1.4); }
    // As they are on a tin whistle, and not on a flute: the fourth and the fifth are closest, the sixth stands apart; the fifth is the largest, the first the smallest.
    const steps = holes.slice(1).map((i) => middle(`h${i}`)[0] - middle(`h${i - 1}`)[0]), sizes = holes.map((i) => { const { min, max } = drawn(`h${i}`)[0]!.box; return max[0] - min[0]; });
    expect(steps.indexOf(Math.min(...steps))).toBe(3);
    expect(steps.indexOf(Math.max(...steps))).toBe(4);
    expect(sizes.indexOf(Math.max(...sizes))).toBe(4);
    expect(sizes.indexOf(Math.min(...sizes))).toBe(0);
  });

  it("writes the mark of the second octave so that it can be read on paper", () => {
    const said: string[][] = [], ctx = { canvas: { width: 800, height: 600 }, save() {}, restore() {}, fillText(text: string) { said.push([text, this.fillStyle]); }, fillStyle: "" };
    const marks = wordsOf(whistle()).filter((word) => word.kind === "mark"), [x, y, z] = marks[0]!.at, colours = { ink: "ink", quiet: "quiet", paper: "paper", sound: "sound", hand: "hand", font: "serif" };
    for (const [sounds, hand] of [[1, 0], [0, 1]]) write(ctx as unknown as CanvasRenderingContext2D, marks, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], { eye: [x, y - 60, z + 1], at: [x, y, z], lens: 0.3 }, 1, colours, { struck: new Map([["oct", { sounds: sounds!, hand: hand!, down: 0, swings: 0 }]]), next: new Set(), letters: new Map(), close: true });
    expect(said).toEqual([["8va", "sound"], ["8va", "hand"]]);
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
    for (const [chart, fig] of [[FLUTE, flute()], [PICCOLO, piccolo()], [RECORDERS(0), recorder(60)], [CLARINET, clarinet()], [SAXOPHONE(9), saxophone(65)], [SAXOPHONE(2), saxophone(64)], [OBOES(0), oboe(68)], [OBOES(7), oboe(69)], [BASSOON, bassoon()]] as const) {
      const drawn = new Set(fig.parts.map((p) => p.key));
      for (const k of chart.keys) expect(drawn.has(k), `${chart.instrument}: ${k}`).toBe(true);
    }
  });

  /** A quarter of the wave of a note, in centimetres; and how high the hole is that a key opens or closes: its cup comes after what the finger is on, and the arm of that. */
  const quarter = (pitch: number) => 34_500 / 4 / (440 * 2 ** ((pitch - 69) / 12)), holeOf = (f: Figure, key: string) => { const own = f.parts.filter((p) => p.key === key), { min, max } = own[own.length > 4 ? 2 : 0]!.box; return (min[2] + max[2]) / 2; };
  it.each([["flute", flute(), 60, 0], ["piccolo", piccolo(), 62, 12]] as const)("closes the holes of a %s so that each note comes out of its own: the first one from the top that is open", (name, f, lowest, up) => {
    // From the top: what covers each hole, whether it stands open, and what sounds when nothing above it is open (UNSW Music Acoustics).
    const holes = [["trill2", false, 75], ["trill1", false, 74], ["Vt", true, 73], ["thumbB", true, 72], ["As", true, 71], ["L2", true, 70], ["L3", true, 69], ["G2", true, 68], ["Gs", false, 68], ["Fs", true, 67], ["R1", true, 66], ["R2", true, 65], ["R3", true, 64], ["Eb", false, 63], ["Cc", true, 62], ["C", true, 61]].map(([key, ...rest]) => [name === "piccolo" && key === "Vt" ? "L1" : key, ...rest] as [string, boolean, number]).filter(([key]) => name === "flute" || !/^C/.test(key));
    for (const [key] of holes) expect(f.parts.some((p) => p.key === key && p.limb === key), key).toBe(true);
    for (let p = lowest; p <= 73; p++) {
      const lit = new Set(f.light([p + up])), first = holes.find(([key, open]) => open !== lit.has(key));
      expect(first?.[2] ?? lowest, `${p}: ${[...lit].join(" ")}`).toBe(p);
    }
    // Each hole is nearer to the mouth than the length of its note, half a wave here, by as much as its neighbours; the small ones by a little more.
    const mouth = holeOf(f, "blow"), nearer = holes.map(([key, , w]) => 2 * quarter(w + up) - (mouth - (key === "thumbB" && name === "flute" ? holeOf(f, "Bt") : holeOf(f, key))));
    expect(Math.max(...nearer) - Math.min(...nearer), nearer.map((n) => n.toFixed(1)).join(" ")).toBeLessThan(name === "flute" ? 2.6 : 1.5);
    // The index finger lies on the second plate of a flute, and the small cup above goes down with it; a piccolo has one plate for both. The thumb is behind.
    const place = (key: string, i: number) => { const { min, max } = f.parts.find((p) => p.key === key)!.box; return (min[i]! + max[i]!) / 2; };
    const front = [...new Set(f.parts.flatMap((p) => p.key ?? []))].filter((key) => /^(Vt|As|L\d|G2|Fs|R\d)$/.test(key)).sort((a, b) => place(b, 2) - place(a, 2));
    expect(front.slice(0, 3)).toEqual(name === "flute" ? ["Vt", "L1", "As"] : ["L1", "As", "L2"]);
    expect(place("thumbB", 1)).toBeLessThan(place("L1", 1) - 0.5);
    // Whatever one can press sounds.
    for (const key of new Set(f.parts.flatMap((p) => p.key ?? []))) expect(f.pitchOf(key), key).not.toBeNull();
  });

  it("closes the holes of a clarinet so that each note comes out of its own, from the low E to the throat's A", () => {
    const f = clarinet(), holes = [["A", false, 69], ["Gs", false, 68], ["Gv", true, 67], ["T", true, 66], ["L1", true, 65], ["Ev", true, 64], ["L2", true, 63], ["side4", false, 63], ["Eb_Bb", false, 63], ["L3", true, 62], ["LP_Cs", false, 61], ["Cv", true, 60], ["R1", true, 59], ["R2", true, 58], ["R3", true, 57], ["RP_Gs", false, 56], ["Fv", true, 55], ["Fk", false, 54], ["Eg", true, 53]] as const;
    for (let w = 52; w <= 69; w++) {
      const lit = new Set(f.light([w - 2])), first = holes.find(([key, open]) => open !== lit.has(key));
      expect(first?.[2] ?? 52, `${w}: ${[...lit].join(" ")}`).toBe(w);
    }
    // That says in which order they come, and not which is whose. A hole is always nearer than the length of its note, a quarter of its wave here, by about as much as its neighbours are.
    const reed0 = Math.max(...f.parts.filter((p) => p.key === "blow").map((p) => p.box.max[2]));
    for (const [key, , w] of holes) { const nearer = quarter(w - 2) - (reed0 - holeOf(f, key)); expect(nearer > 1 && nearer < 4.2, `${key}: ${nearer}`).toBe(true); }
    // The reed lies behind, where the lower lip is, and the register key and the thumb's hole too.
    const middle = (key: string) => { const { min, max } = f.parts.find((p) => p.key === key)!.box; return (min[1] + max[1]) / 2; }, [reed, thumb, finger] = [middle("blow"), middle("T"), middle("L1")];
    expect([reed < f.held![1] + 0.5, thumb < finger - 2]).toEqual([true, true]);
  });

  it.each([["clarinet", 6, clarinet()], ["oboe", 1, oboe(68)], ["English horn", 1, oboe(69)], ["bassoon", 2, bassoon()]] as const)("%s: a ring round a finger's hole has its top outside", (_, count, f) => {
    // The hole is made first, then its chimney, then the ring.
    const rings = f.parts.flatMap((p, i) => { const ring = f.parts[i + 2]; return p.mat === "hollow" && p.key && ring?.mat === "silver" && ring.key === p.key ? [[p.faces[0]!.n, ring] as const] : []; });
    for (const [out, ring] of rings) {
      const high = (v: Vec3) => dot(v, out), all = ring.faces.flatMap((q) => q.pts.map(high)), [low, top] = [Math.min(...all), Math.max(...all)], at = (z: number) => ring.faces.filter((q) => q.pts.every((v) => Math.abs(high(v) - z) < 0.02));
      expect(at(top).length, ring.key).toBeGreaterThan(5); expect(at(low).length, ring.key).toBeGreaterThan(5);
      for (const q of at(top)) expect(high(q.n), ring.key).toBeGreaterThan(0.9);
      for (const q of at(low)) expect(high(q.n), ring.key).toBeLessThan(-0.9);
    }
    expect(rings.length).toBe(count);
  });

  it("closes the holes of a bassoon so that each note comes out of its own, and has them in the order in which the air passes: down to the foot of the boot and up to the bell", () => {
    const f = bassoon(), cup = (i: number) => f.parts[i]!.mat === "maple" && !f.parts[i]!.key;
    const down = [["L1", true, 53], ["L2", true, 52], ["L3", true, 50], ["Dv", true, 50], ["Cs", false, 49], ["R1", true, 48], ["R2", true, 47], ["Bt", false, 46], ["Gc", true, 45]] as const;
    const up = [["Gs", false, 44], ["F", true, 43], ["Ft", false, 42], ["P", true, 41], ["D", true, 40], ["Ec", false, 39], ["C", true, 38], ["Ct", false, 37], ["B", true, 36], ["Bb", true, 35]] as const, holes = [...down, ...up];
    // E♭3 is a fork: two holes are closed below the open one, which gives E.
    for (let p = 34; p <= 53; p++) if (p !== 51) {
      const lit = new Set(f.light([p])), first = holes.find(([key, open]) => open !== lit.has(key));
      expect(first?.[2] ?? 34, `${p}: ${[...lit].join(" ")}`).toBe(p);
    }
    const high = (key: string) => { const { min, max } = f.parts.find((p, i) => p.key === key && (p.mat === "hollow" || (i > 0 && cup(i - 1))))!.box; return min[2] + max[2]; };
    expect(down.map(([key]) => key)).toEqual(down.map(([key]) => key).sort((a, b) => high(b) - high(a)));
    expect(up.map(([key]) => key)).toEqual(up.map(([key]) => key).sort((a, b) => high(a) - high(b)));
    // Six cups on the long joint and the bell, seven on the wing, ten on the boot, and two rings; and one that stands beside the crook.
    expect(f.parts.filter((p, i) => cup(i) && f.parts[i + 1]?.mat === "silver" && p.box.max[2] - p.box.min[2] < 4)).toHaveLength(25);
    // The thumb closes the crook's little hole up to G♯3, or low E does it by itself.
    for (let p = 34; p <= 74; p++) expect(f.light([p]).includes("Wp"), `${p}`).toBe(p <= 56 || p === 67);
    for (const key of new Set(f.parts.flatMap((p) => p.key ?? []))) expect(f.pitchOf(key), key).not.toBeNull();
    expect(["Fd", "Fb", "Fa", "Cs", "Ec", "Ct", "Bt", "Ft", "Gs"].map(f.pitchOf)).toEqual([73, 71, 69, 49, 39, 37, 46, 42, 44]);
  });

  it("takes the recorder that the music needs, and fingers all of them alike", () => {
    expect([90, 72, 71, 65, 64, 60, 59, 40].map(recorderFor)).toEqual([72, 72, 65, 65, 60, 60, 53, 53]);
    const said = (lowest: number, i: number) => recorder(lowest).light([lowest + i]).filter((k) => k !== "blow").sort().join(" ");
    // All closed, five fingers, three, the thumb and one, one alone, and the first that overblows, with a gap under the thumb.
    for (const lowest of [72, 65, 60, 53]) {
      expect([0, 1, 4, 7, 11, 14, 16].map((i) => said(lowest, i))).toEqual(["L1 L2 L3 P Ph R1 R2 R3 Rh T Tp", "L1 L2 L3 Ph R1 R2 R3 Rh T Tp", "L1 L2 L3 R1 R2 T Tp", "L1 L2 L3 T Tp", "L1 T Tp", "L2", "L1 L2 L3 R1 R2 Tp"]);
      const fig = recorder(lowest);
      for (let i = 0; i <= 26; i++) expect(fig.light([lowest + i]).length, `${lowest} + ${i}`).toBeGreaterThan(1);
      for (const key of new Set(fig.parts.flatMap((p) => p.key ?? []))) expect(fig.pitchOf(key), key).not.toBeNull();
      expect(["L1", "L2", "L3", "R1", "R2", "R3", "Rh", "P", "Ph"].map((key) => fig.pitchOf(key)! - lowest)).toEqual([11, 9, 7, 5, 4, 2, 2, 0, 0]);
      // Half closed, it is the large one of the two that stays closed, the one at the player's right (Yamaha's chart).
      const { box: large } = fig.parts.find((p) => p.key === "Rh")!, { box: small } = fig.parts.find((p) => p.key === "R3")!, tall = ({ min, max }: typeof large) => max[2] - min[2];
      expect([tall(large) > tall(small) * 1.3, large.max[0] < small.min[0]]).toEqual([true, true]);
    }
  });

  it("fingers saxophones, oboes and the bassoon as their players do", () => {
    const [sax, ob, bn] = [SAXOPHONE(9), OBOES(0), BASSOON], down = (chart: FingeringChart, written: number) => [...chart.chart[written]!].sort().join(" ");
    expect([sax, ob, bn].map((c) => { const notes = Object.keys(c.chart).map(Number); return [notes[0], notes.at(-1), notes.length]; })).toEqual([[58, 90, 33], [58, 92, 35], [34, 74, 41]]);
    // An alto sounds a major sixth lower than it is written, and its octave key makes the same fingers speak an octave higher.
    expect(fingeringFor(sax, 58)).toEqual(["L1", "L2", "L3"]);
    for (let w = 74; w <= 85; w++) expect(down(sax, w)).toBe([...sax.chart[w - 12]!, "Oct"].sort().join(" "));
    // A baritone has one more below: the thumb's key, with all that a low C needs.
    expect([Object.keys(SAXOPHONE(21).chart).length, down(SAXOPHONE(21), 57)]).toEqual([34, "A C L1 L2 L3 R1 R2 R3"]);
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

  /** Every cup over a hole: what it is called, how far down it is, and how far it stands off when nobody touches it. A hole's chimney is made right before its cup. */
  const cupsOf = (f: Figure) => f.parts.flatMap((cup, i) => {
    const wall = f.parts[i - 1];
    if (cup.mat !== "silver" || !wall || wall.key || wall.mat !== "ebony" || wall.box.max[0] - wall.box.min[0] > 2) return [];
    const middle = (p: typeof cup) => { const all = p.faces.flatMap((q) => q.pts); return [0, 1, 2].map((k) => all.reduce((sum, v) => sum + v[k]!, 0) / all.length); }, [a, b] = [middle(wall), middle(cup)], out = [b[0]! - a[0]!, b[1]! - a[1]!, 0], far = Math.hypot(...out);
    const along = (p: typeof cup) => p.faces.flatMap((q) => q.pts).map((v) => (v[0] * out[0]! + v[1] * out[1]!) / far);
    return [{ key: cup.key, down: f.size[2] - (cup.box.min[2] + cup.box.max[2]) / 2, off: Math.min(...along(cup)) - Math.max(...along(wall)) }];
  });

  // Which are closed when nobody touches them: Seaton's Oboe Adjustment Guide. How many there are: Greenwald's figures 1 to 4. An English horn's first finger has two plates, and its C comes out under the lower one.
  it.each([["an oboe", 68, 0, 10, 13, 72], ["an English horn", 69, 7, 10, 12, 71]] as const)("closes the cups of %s so that each note comes out of its own, and those that its springs close lie on their holes", (_, program, by, open, closed, high) => {
    const f = oboe(program), cups = cupsOf(f), stands = (off: number) => off > 0.05;
    expect([cups.filter((c) => stands(c.off)).length, cups.filter((c) => !stands(c.off)).length]).toEqual([open, closed]);
    // From the top, and what sounds when it is the first that is open.
    const holes = ([[by ? "H" : "L1", 73], [by ? "L1" : "Cv", 72], ["L2", 71], ["Bv", 70], ["L3", 69], ["Gv", 68], ["R1", 67], ["Fv", 66], ["R2", 66], ["F", 65], ["R3", 64], ["Eb", 63], ["Ck", 62], ["Cs", 61], ["Bk", 60], ...(by ? [] : [["Bl", 59]])] as [string, number][]).map(([key, note]) => ({ note, ...cups.find((c) => c.key === key)! }));
    for (const [i, { down }] of holes.entries()) if (i) expect(down, holes[i]!.key).toBeGreaterThan(holes[i - 1]!.down);
    // That says in which order they come, and not whether each is in its place: a hole is nearer to the crown than half a wave of its note, by about as much as its neighbour is.
    const nearer = holes.filter(({ key }) => key !== "R2").map(({ note, down }) => 34_500 / 2 / (440 * 2 ** ((note - by - 69) / 12)) - down);
    for (const [i, n] of nearer.entries()) if (i) expect(Math.abs(n - nearer[i - 1]!), `${holes[i]!.key}: ${nearer.map((v) => v.toFixed(1)).join(" ")}`).toBeLessThan(1.7);
    for (let w = by ? 59 : 58; w <= high; w++) {
      const lit = new Set(f.light([w - by])), first = holes.find((h) => stands(h.off) !== lit.has(h.key!));
      expect(first?.note ?? (by ? 59 : 58), `${w}: ${[...lit].join(" ")}`).toBe(w);
    }
    // Whatever one can press sounds, and what is lit can be pressed.
    const keys = new Set(f.parts.flatMap((p) => p.key ?? []));
    for (const key of keys) expect(f.pitchOf(key), key).not.toBeNull();
    for (let w = 59; w <= 92; w++) for (const key of f.light([w - by])) expect(keys.has(key), `${w}: ${key}`).toBe(true);
  });

  it("gives an oboe all its keys, and an English horn those that it has", () => {
    const [ob, eh] = [oboe(68), oboe(69)], has = (f: Figure, key: string) => f.parts.some((p) => p.key === key);
    for (const key of "L1 L2 L3 R1 R2 R3 H Sp Oa Ob Oc Gs B El Fl Gr F Cl C Cs Eb".split(" ")) expect([has(ob, key), has(eh, key)], key).toEqual([true, true]);
    // It ends at B: what is lower has no fingering.
    expect([has(ob, "Gt"), has(eh, "Gt")]).toEqual([true, false]);
    expect([has(ob, "Bb"), has(eh, "Bb"), eh.light([51]), eh.light([52]).length > 9]).toEqual([true, false, ["blow"], true]);
    // The first finger rolls down, and its plate stays shut; an English horn's lower plate opens.
    expect([ob, eh].map((f, i) => ["H", "L1"].map((key) => f.light([73 - 7 * i]).includes(key)))).toEqual([[true, true], [true, false]]);
    // The little fingers' keys fan out from the tube, as far on both: the left hand's low ones to 3.5 cm and more from its middle, the right hand's to 3.
    for (const f of [ob, eh]) {
      const { min, max } = f.parts[0]!.box, middle = (min[0] + max[0]) / 2, box = (key: string) => f.parts.find((p) => p.key === key)!.box;
      expect(box("B").max[0] - middle).toBeCloseTo(3.6, 0);
      expect(middle - box("Eb").min[0]).toBeCloseTo(3.3, 0);
    }
  });

  it.each([["an oboe's half hole", 68, "H", "L1", 0.62], ["an oboe's right hand", 68, "R1", "R1", 0.66], ["an English horn's right hand", 69, "R1", "R1", 0.64]] as const)("%s: the small second plate is of one piece with the finger's plate", (_, program, small, big, r) => {
    // By how wide they are: both lie on the front line.
    const plate = (key: string, wide: number) => oboe(program).parts.find((p) => p.key === key && Math.abs(p.box.max[0] - p.box.min[0] - 2 * wide) < 0.05)!.box, [a, b] = [plate(small, 0.36), plate(big, r)];
    const shared = (k: number) => Math.min(a.max[k]!, b.max[k]!) - Math.max(a.min[k]!, b.min[k]!);
    expect(shared(2)).toBeGreaterThan(0.06);
    expect(shared(1)).toBeGreaterThan(0.08);
    // The finger's plate lies above it, and it goes on below.
    expect(a.max[1]).toBeLessThan(b.max[1]);
    expect(b.min[2] - a.min[2]).toBeGreaterThan(0.3);
  });

  it("makes an oboe's body of short pieces, so that it stays there from close by without a graphics chip", () => {
    for (const program of [68, 69]) for (const face of oboe(program).parts[0]!.faces) { const zs = face.pts.map((p) => p[2]); expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(10.1); }
  });

  it("turns the tube of a baritone over above the first fingers, and that of a tenor not", () => {
    // Above the neck's lower end there is more than the neck: it comes down beside the body before it goes to the lips.
    const above = (program: number) => { const fig = saxophone(program), first = Math.max(...fig.parts.filter((p) => p.key === "Cv").map((p) => p.box.max[2])); return fig.parts.filter((p) => p.mat === "brass" && p.box.max[2] > first + 4 && p.box.max[2] - p.box.min[2] > 5 && p.box.max[2] - p.box.min[2] < fig.size[2] / 3).length; };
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
    for (const key of SAXOPHONE(9).keys) expect(fig.hinges!.has(key), key).toBe(true);
  });

  it.each([["soprano", saxophone(64), 0.3], ["alto", saxophone(65), 0.3], ["tenor", saxophone(66), 0.4], ["baritone", saxophone(67), 0.5], ["oboe", oboe(68), 0.2], ["English horn", oboe(69), 0.2], ["bassoon", bassoon(), 0.3]] as const)("%s: no cup goes through the wall when its key is pressed, however far from the rod it is", (_, fig, least) => {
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
      const h = harp(46, fifths), [s, stop] = h.light([p]), name = noteName(p, fifths);
      expect(`${string(s!)}${["♭", "", "♯"][Number(stop!.at(-1))]}`, `${name} in ${fifths}`).toBe(name.replace(/\d+$/, ""));
      expect(h.pitchOf(stop!), `${name} in ${fifths}`).toBe(p);
    }
    // Two that would need one string take the one beside; what is out of reach is folded.
    const both = h.light([60, 61]);
    expect(both.filter((k) => k.includes("f")).map(h.pitchOf)).toEqual([60, 61]);
    expect(new Set(both.filter((k) => !k.includes("f"))).size).toBe(2);
    expect(h.light([12]).map(h.pitchOf)).toEqual([24, 24]);
    for (const [i, places] of [[0, 1], [1, 1], [2, 3], [45, 3], [46, 1]]) expect(new Set(h.parts.flatMap((p) => p.key?.match(`^s${i}f.`)?.[0] ?? [])), `string ${i}`).toHaveProperty("size", places);
    // Each has one dot: on the string for the stop that its pedal has set, and else on the disc.
    for (const fifths of [-7, -3, 0, 2, 7]) {
      const dots = new Map<string, number>();
      for (const p of harp(46, fifths).parts) if (/^s\d+f/.test(p.key ?? "")) dots.set(p.key!, (dots.get(p.key!) ?? 0) + p.decals.filter((d) => /class="dot/.test(d.svg)).length);
      expect([dots.size, ...new Set(dots.values())], `${fifths}`).toEqual([44 * 3 + 3, 1]);
    }
    // The nut, the natural disc and the sharp one are a semitone apart; a sharp has turned both, and lights both.
    const pts = h.parts.find((p) => p.key === "s14")!.strokes[0]!.pts, [low, nut] = [pts[1]![2], pts[2]![2]], drawn = (key: string) => h.parts.filter((p) => p.key === key).flatMap((p) => p.decals).filter((d) => d.svg.includes("g-screw") || d.o[2] > nut * 0.9).map((d) => 12 * Math.log2((nut - low) / (d.o[2] - low)));
    [["s14f0", 0], ["s14f1", 1], ["s14f2", 2, 1]].forEach(([key, ...semitones]) => { const at = drawn(key as string); expect(at, `${key}`).toHaveLength(semitones.length); at.forEach((v, k) => expect(v).toBeCloseTo(semitones[k] as number, 6)); });
  });

  it("has a harp's pedals set for the key: its strings in a row are the scale, and one plucks them where they are long", () => {
    // Above C1, how far each string is, as a harpist sets the pedals before the first note.
    const MAJOR = [0, 2, 4, 5, 7, 9, 11];
    for (let fifths = -7; fifths <= 7; fifths++) {
      const h = harp(46, fifths), tonic = (((fifths * 7) % 12) + 12) % 12, scale = new Set(MAJOR.map((k) => (tonic + k) % 12));
      for (let i = 2; i < 46; i++) {
        const pitch = h.pitchOf(`s${i}`)!, [string, stop] = h.light([pitch]);
        expect(scale.has(pitch % 12), `string ${i} in ${fifths}`).toBe(true);
        // The hint for it lies on the string itself, and what one presses there is that note.
        expect([string, h.pitchOf(stop!)]).toEqual([`s${i}`, pitch]);
        const { min, max } = h.parts.find((p) => p.key === stop)!.box, all = h.parts.find((p) => p.key === `s${i}`)!.box;
        expect((max[2] - min[2]) / (all.max[2] - all.min[2]), stop).toBeGreaterThan(0.5);
      }
    }
    // Their shoes, from the player's left to the right: D C B, E F G A. Up is flat, down is sharp.
    const feet = (fifths: number) => harp(46, fifths).parts.filter((p) => p.mat === "ebony").sort((a, b) => b.box.min[0] + b.box.max[0] - a.box.min[0] - a.box.max[0]).map((p) => p.box.max[2]), even = feet(0);
    const set = (fifths: number) => feet(fifths).map((z, k) => { const by = z - even[k]!; return Math.abs(by) < 0.01 ? "♮" : by > 3 ? "♭" : by < -3 ? "♯" : "?"; }).join("");
    expect([set(0), set(-3), set(2), set(-7), set(7)]).toEqual(["♮♮♮♮♮♮♮", "♮♮♭♭♮♮♭", "♮♯♮♮♯♮♮", "♭♭♭♭♭♭♭", "♯♯♯♯♯♯♯"]);
  });

  it("gives a harp a pin for each string, five holes in its back to put them in, and the size of a concert harp", () => {
    const h = harp(), all = h.parts.filter((p) => p.mat !== "cell").map((p) => p.box), [wide, deep, high] = [0, 1, 2].map((k) => Math.max(...all.map((b) => b.max[k]!)) - Math.min(...all.map((b) => b.min[k]!)));
    // Through the neck from the side of the strings to that of the tuning key.
    expect(h.parts.filter((p) => p.mat === "silver" && p.box.min[0] < -6 && p.box.max[0] > 0 && p.box.max[2] > 130)).toHaveLength(47);
    expect(h.parts.filter((p) => p.mat === "hollow" && p.box.min[2] > 20)).toHaveLength(5);
    expect([deep! > 93, deep! < 103, high! > 186, high! < 191, wide! > 54]).toEqual([true, true, true, true, true]);
    // An octave in the middle is 10 cm across.
    const y = (key: string) => h.parts.find((p) => p.key === key)!.strokes[0]!.pts[1]![1];
    expect(y("s21") - y("s28")).toBeCloseTo(10, 0);
  });
});
