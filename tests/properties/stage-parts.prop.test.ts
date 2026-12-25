/**
 * What a player sees lit is what sounds, whoever has been muted, joined or edited, in
 * whatever order. What is written is known here from the text itself: a sound carries the
 * place of its note in the ABC, and so the staff it stands on. The audio side is only told
 * which voices to mute, as src/sound/player.ts is.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arrange, type Wishes } from "../../src/score/arrange.js";
import { STYLES, type StyleName } from "../../src/score/band.js";
import type { Performance } from "../../src/score/perform.js";
import { readScore } from "../../src/score/read.js";
import { soundsOf, type Sound } from "../../src/score/sounds.js";
import { seats } from "../../src/sound/seats.js";
import { Parts } from "../../src/stage/parts.js";
import { placesFor, type Slice } from "../../src/stage/ensemble.js";
import { instrumentOf } from "../../src/stage/instruments.js";
import { momentAt } from "../../src/stage/stage-model.js";

const [PIANO, VIBRAPHONE, VIOLIN, VIOLA, CELLO, PIZZICATO, FLUTE, CLARINET] = [0, 11, 40, 41, 42, 45, 73, 71];
const chosen = <T,>(xs: readonly T[], i: number) => xs[i % xs.length]!;

/** Parts somebody could write; the last changes most as it is arranged. A part on two staves is one player while both are on one keyboard. */
const WRITTEN: { name: string; staves: string[][] }[] = [
  { name: "Vln I", staves: [["e2 g2|", "a4|"]] },
  { name: "Vln II", staves: [["c2 e2|", "f2 d2|"]] },
  { name: "Vla", staves: [["E4|", "[I:MIDI program 45]F2 A2|"]] },
  { name: "Cello", staves: [["C,2 G,2 & E,4|", "D,4 & z2 A,2|"]] },
  { name: "Fl.", staves: [["g2 e2|", "[I:MIDI program 71]d4|"]] },
  { name: "Melody", staves: [["G2 c2 & E4|", "z4|"]] },
  { name: "Low", staves: [["z4|", "D,2 F,2|"]] },
  { name: "Piano", staves: [["c2 e2 & G4|", "d4|"], ["C,4|", "D,2 F,2|"]] },
  { name: "Keys", staves: [["B2 g2|", "z2 a2|"], ["G,4|", "D,4|"]] },
];
const PROGRAMS: Record<string, number> = { Vla: VIOLA, Piano: PIANO };

interface Tune { abc: string; staffAt(id: number): string }
/** Two hands are told by a brace, whatever they are called, or in a tune without one by their names. */
function tuneOf(parts: number[], braces: boolean): Tune {
  const staffOf = (p: number, hand: number) => `${WRITTEN[p]!.name.replace(/\W/g, "")}${"RL"[hand]}`;
  const system = parts.map((p) => (WRITTEN[p]!.staves.length > 1 ? `{${staffOf(p, 0)} ${staffOf(p, 1)}}` : staffOf(p, 0))).join(" ");
  let abc = `X:1\nM:4/4\nL:1/4\nQ:1/4=120\n${braces ? `%%score ${system}\n` : ""}K:C\n`;
  const starts: { staff: string; at: number }[] = [];
  parts.forEach((p, row) => {
    const { name, staves } = WRITTEN[p]!;
    staves.forEach((bars, hand) => {
      const staff = staffOf(p, hand);
      starts.push({ staff, at: abc.length });
      const page = staves.length > 1 ? braces ? `${name}, ${["treble", "bass"][hand]}` : `${name} ${["RH", "LH"][hand]}` : name;
      abc += `V:${staff} name="${page}"\n${name in PROGRAMS ? `%%MIDI program ${PROGRAMS[name]}\n` : ""}${row === 0 && hand === 0 ? '"C"' : ""}${bars.join("")}\n`;
    });
  });
  return { abc, staffAt: (id) => starts.findLast((s) => s.at <= id)!.staff };
}
const once = <T,>(make: (abc: string, wishes: Wishes) => T) => {
  const made = new Map<string, T>();
  return (abc: string, wishes: Wishes) => {
    const key = JSON.stringify([abc, wishes]);
    if (!made.has(key)) made.set(key, make(abc, wishes));
    return made.get(key)!;
  };
};
const scoreOf = once((abc) => readScore(abc));
const played = once((abc, wishes) => { const { voices } = arrange(scoreOf(abc, {}), wishes); return { voices, sounds: soundsOf({ voices } as Performance) }; });

/** Who should be there: by staff, what is heard from it, and both hands of a keyboard together. */
interface Figure { first: string; also: number | null; staves: string[]; program: number; sounds: Sound[] }
function figuresOf(sounds: Sound[], tune: Tune, bandOf: (voice: number) => string | undefined): Figure[] {
  const staves = new Map<string, Sound[]>();
  for (const s of sounds.toSorted((a, b) => a.id - b.id)) {
    const staff = s.id < 0 ? `the ${bandOf(s.voice)}` : tune.staffAt(s.id);
    staves.set(staff, [...(staves.get(staff) ?? []), s]);
  }
  // Written ones first, as they stand on the page.
  const order = [...staves].sort(([a, x], [b, y]) => Number(a.startsWith("the ")) - Number(b.startsWith("the ")) || x[0]!.voice - y[0]!.voice);
  const figures: Figure[] = [];
  for (const [staff, mine] of order) {
    const bowed = mine.find((s) => [VIOLIN, VIOLA, CELLO].includes(s.program))?.program;
    const on = (s: Sound) => (s.program === PIZZICATO ? bowed ?? s.program : s.program);
    [...new Set(mine.toSorted((a, b) => a.at - b.at).map(on))].forEach((program, i) => {
      const heard = mine.filter((s) => on(s) === program);
      const other = staff.endsWith("L") && figures.find((f) => f.first === `${staff.slice(0, -1)}R` && f.program === program && [PIANO, VIBRAPHONE].includes(program));
      if (other) { other.staves.push(staff); other.sounds.push(...heard); }
      else figures.push({ first: staff, also: i ? program : null, staves: [staff], program, sounds: heard });
    });
  }
  return figures;
}

type Step = { do: "join" | "leave" | "mute" | "instrument" | "style" | "add" | "remove"; i: number };
const step: fc.Arbitrary<Step> = fc.record({
  do: fc.constantFrom("join", "join", "join", "leave", "mute", "mute", "instrument", "instrument", "instrument", "style", "add", "remove"),
  i: fc.nat(20),
}) as fc.Arbitrary<Step>;

/** What somebody takes up who is 60 cm wide and looks the same from every side. */
const WIDE: Slice[] = [-24, 0, 24].map((x) => ({ x, y: 0, low: 80, high: 150 }));

describe("the Stage, whatever is pressed and in whatever order", () => {
  it("lights what sounds, on the player who plays it", { timeout: 60_000 }, () => {
    const seen: Record<string, number> = {};
    const saw = (what: string, when = true) => { if (when) seen[what] = (seen[what] ?? 0) + 1; };

    const some = fc.uniqueArray(fc.nat(WRITTEN.length + 8).map((n) => Math.min(n, WRITTEN.length - 1)), { minLength: 1, maxLength: 4 });
    fc.assert(fc.property(some, fc.boolean(), fc.array(step, { minLength: 1, maxLength: 12 }), (start, braces, steps) => {
      let written = [...start];
      let wishes: Wishes = { instrument: PIANO };
      const muted = new Set<number>(); // the player's own list: it is by voice, and outlives a piece
      const parts = new Parts((voice, off) => void (off ? muted.add(voice) : muted.delete(voice)));
      /** What the listener wants quiet, and whose place somebody has: which staves, and which of them were taken and turned on again. */
      const unwanted = new Set<string>();
      let place: { first: string; also: number | null; staves: Map<string, "taken" | "taken, and on" | "quiet before"> } | null = null;
      let tune!: Tune, sounds!: Sound[], figures!: Figure[];

      const settle = () => {
        if (!place) return;
        const now = figures.find((f) => f.first === place!.first && f.also === place!.also);
        saw("the player whose place is taken goes", !now);
        if (!now) return void (place = null);
        for (const staff of [...place.staves.keys()]) if (!now.staves.includes(staff)) { place.staves.delete(staff); saw("a hand leaves the place that is taken"); }
        for (const staff of now.staves) if (!place.staves.has(staff)) {
          saw("a hand comes to the place that is taken", place.staves.size > 0);
          place.staves.set(staff, unwanted.has(staff) ? "quiet before" : "taken");
        }
      };
      const whoIsWho = () => parts.players().map((p) => [p.id, p.program, p.seat, p.low, p.high]);
      let band: ReturnType<typeof whoIsWho>;
      const load = () => {
        tune = tuneOf(written, braces);
        const { voices } = played(tune.abc, wishes);
        ({ sounds } = played(tune.abc, wishes));
        figures = figuresOf(sounds, tune, (v) => voices[v]!.band);
        parts.follow(voices, sounds);
        settle();
        const { places } = placesFor(parts.players(), 2.5, () => WIDE);
        band = whoIsWho();
        const pan = seats(sounds);
        const placeOf = (figure: Figure) => {
          const places = new Set(figure.sounds.map((s) => pan.get(s.voice) ?? 0));
          expect(places.size).toBe(1);
          return [...places][0]!;
        };
        // Whoever has a chair of their own sits where they are heard; a piano, a bass and drums are heard in the middle and have their own places.
        const row = places.map((p, i) => ({ x: p.x, pan: placeOf(figures[i]!), kind: instrumentOf(parts.players()[i]!).kind, y: p.y })).filter((p) => !["grand", "keys", "mallets", "drums"].includes(p.kind) && p.pan !== 0).sort((a, b) => a.x - b.x);
        row.forEach((p, i) => expect(p.pan).toBeGreaterThanOrEqual(row[i - 1]?.pan ?? -1));
        saw("four or more in a row, spread out", new Set(row.map((p) => p.pan)).size > 3);
        saw("only a brace says whose hands they are", braces && figures.some((f) => f.staves.length > 1));
        saw("only names say whose hands they are", !braces && figures.some((f) => f.staves.length > 1));
        saw("a plucked viola is one viola", figures.some((f) => f.program === VIOLA && f.sounds.some((s) => s.program === PIZZICATO)));
        saw("a flute puts a clarinet beside it", figures.some((f) => f.also === CLARINET));
      };
      const check = () => {
        const players = parts.players();
        expect(players.map((p) => p.program)).toEqual(figures.map((f) => f.program));
        // Whoever joins, leaves or rests: it is the same band, and nobody gets another seat for it.
        expect(whoIsWho()).toEqual(band);
        const quiet = (staff: string) => { const mine = place?.staves.get(staff); return mine ? (mine === "quiet before" ? unwanted.has(staff) : mine === "taken") : unwanted.has(staff); };
        figures.forEach((figure, i) => {
          const player = players[i]!;
          for (const { at, hold } of figure.sounds) {
            const t = at + hold / 2;
            const going = figure.sounds.filter((s) => s.at <= t && t < s.at + s.hold);
            const heard = going.filter((s) => !muted.has(s.voice)).map((s) => s.pitch);
            const { on, yours } = momentAt(player, t);
            expect(new Set(on)).toEqual(new Set(heard));
            expect(new Set(yours)).toEqual(new Set(going.filter((s) => muted.has(s.voice)).map((s) => s.pitch)));
            expect(heard.length > 0).toBe(figure.staves.some((staff) => !quiet(staff) && going.some((s) => (s.id < 0 ? staff.startsWith("the ") : tune.staffAt(s.id) === staff))));
            saw("one hand is heard and the other is not", heard.length > 0 && yours.length > 0 && figure.staves.length > 1);
            saw("a line under & is quiet with its voice", !heard.length && new Set(going.map((s) => s.voice)).size > 1 && figure.staves.length === 1);
            const twins = figures.filter((f) => f !== figure && f.program === figure.program && f.first !== figure.first);
            saw("one of two on the same instrument is heard, and the other is not", !heard.length && twins.some((f) => f.sounds.some((s) => s.at <= t && t < s.at + s.hold && !muted.has(s.voice))));
          }
        });
      };

      load();
      check();
      for (const { do: what, i } of steps) {
        if (what === "join") {
          const at = i % figures.length;
          const { first, also } = figures[at]!;
          saw("from one place straight to another", place !== null && place.first !== first);
          parts.join(parts.players()[at]!);
          place = { first, also, staves: new Map() };
          settle();
          saw("a place is taken that was partly quiet", [...place!.staves.values()].includes("quiet before"));
        } else if (what === "leave") {
          saw("somebody leaves a place", place !== null);
          parts.join(null);
          place = null;
        } else if (what === "mute") {
          const list = parts.list();
          const { key } = chosen(list, i);
          const staff = key.startsWith("voice ") ? key.slice(6) : `the ${key}`;
          parts.toggle(key);
          const mine = place?.staves.get(staff);
          if (place && (mine === "taken" || mine === "taken, and on")) {
            saw("a part that was taken is turned on again", mine === "taken");
            place.staves.set(staff, mine === "taken" ? "taken, and on" : "taken");
          } else if (!unwanted.delete(staff)) unwanted.add(staff);
        } else if (what === "instrument") {
          wishes = { ...wishes, instrument: chosen([PIANO, VIOLIN, FLUTE, VIBRAPHONE], i), override: i % 2 === 0 };
          saw("the instrument changes under somebody who has joined", place !== null);
          load();
        } else if (what === "style") {
          const names = [undefined, ...Object.keys(STYLES)] as (StyleName | undefined)[];
          const { style: _, ...rest } = wishes;
          const style = chosen(names, i);
          wishes = { ...rest, ...(style ? { style } : {}) };
          load();
          saw("somebody plays with a band", place !== null && style !== undefined);
        } else if (what === "add") {
          const more = WRITTEN.map((_, k) => k).filter((k) => !written.includes(k));
          if (!more.length) continue;
          written = written.toSpliced(i % (written.length + 1), 0, chosen(more, i));
          saw("a part is written in while somebody plays", place !== null);
          load();
        } else {
          if (written.length < 2) continue;
          written = written.toSpliced(i % written.length, 1);
          load();
        }
        check();
      }
    }), { numRuns: 1000, examples: [
      // Ten in two rows, and the cellos have to sit: a violin was further to the right than a flute that is heard there.
      [[2, 1, 8, 0], false, [{ do: "style", i: 17 }, { do: "add", i: 0 }, { do: "instrument", i: 1 }, { do: "add", i: 4 }]],
    ] });

    // Each of these has to have come up, or the test has looked at nothing.
    const expected = [
      "the player whose place is taken goes", "a hand leaves the place that is taken", "a hand comes to the place that is taken",
      "only a brace says whose hands they are", "only names say whose hands they are", "four or more in a row, spread out", "one hand is heard and the other is not", "a line under & is quiet with its voice",
      "one of two on the same instrument is heard, and the other is not", "a plucked viola is one viola", "a flute puts a clarinet beside it",
      "from one place straight to another", "a place is taken that was partly quiet", "somebody leaves a place", "a part that was taken is turned on again",
      "the instrument changes under somebody who has joined", "somebody plays with a band", "a part is written in while somebody plays",
    ];
    for (const what of expected) expect(seen[what] ?? 0, what).toBeGreaterThan(9);
  });
});
