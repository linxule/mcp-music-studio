/**
 * @file Stage figures: the shanai (shehnai), the shawm of North India, in D as it is played in concerts.
 *
 * Measured on the maker's photograph of a Paloma whose body is 15 inches (38 cm) long (india-instruments.com): seven holes in a
 * row from 9 cm on, 3.5 apart; the body 1.6 cm thick at the top, 3.2 at the bell; the bell 6.4 long, 7.5 wide. With the reed on
 * its wound staple 51 cm, as their encyclopedia has it; museums' are 48 (Horniman, Grinnell) and 51 (Edinburgh). Its holes and its
 * reed are a little larger than they are.
 *
 * That six closed holes are Sa, here D4, is the maker's word; that it goes on from there almost as on a flute, a player's; half
 * holes for what is between, Swarganga's. No printed chart was found. Not settled: how far down the seventh goes, which depends
 * on the wax in holes that are left open below it (here a whole tone), and which hand is above: either is. What is beyond C4 to
 * C♯6 goes to the nearest octave.
 */
import type { FingeringChart } from "../fingerings";
import { atTheLips } from "../hold";
import type { Instrument } from "../instruments";
import { across, fold, rev, ring3d, type Figure } from "./common";
import { Bench, Tube, plus } from "./keywork";

/** What is closed for each semitone from C4 on, h: only half. From D5 on the same, blown harder. */
const NOTES = "1234567,1234567h,123456,123456h,12345,12345h,1234,123,123h,12,12h,1,1h,".split(",");
const CHART: FingeringChart = {
  instrument: "shanai", writtenOffset: 0, keys: [], sequence: [..."1234567"], held: [],
  chart: Object.fromEntries([...NOTES, ...NOTES.slice(2)].map((note, i) => [60 + i, note.match(/\dh?/g) ?? []])),
};

function shanai(): Figure {
  const bench = new Bench(), put = bench.put.bind(bench), body = new Tube(0, 0, 44.4, -90, 0.8, [[38, 0, 1.6]]), staple = new Tube(0, 0, 44.3, 90, 0.45, [[0.5, 0, 0.42]]);
  put("maple", body.wall());
  for (const s of [0, 38, 39.5]) put("silver", body.wall(s, s + (s ? 0.8 : 1.6), s ? 0.1 : 0.15));
  // The bell, from its throat out over the rim and up again.
  put("silver", rev("z", [0, 0], [[0.9, 4.4], [1.6, 2], [2.4, 0.9], [3.6, 0], [3.75, 0], [3.7, 0.25], [2.6, 0.9], [1.9, 2], [1.4, 3.8], [1.3, 6.4]], 6, [4, 5]));
  put("hollow", [{ n: [0, 0, -1], pts: body.ring(0, 0.7).map(([x, y]) => [x, y, 1.9]) }]);
  put("silver", staple.wall());
  bench.reed(staple, 4.4, 1.9, 1);
  for (let i = 1; i < 8; i++) {
    const s = 5.55 + 3.5 * i, n = body.out(0, s), round = ring3d(body.spot(0, s, 0.05), ...across(n), 0.5, 20);
    for (const [key, pts] of [[`${i}`, round.slice(0, 11)], [`${i}h`, round.slice(10).concat([round[0]!])]] as const) put("hollow", [{ n, pts }], { key, cls: "hole" });
  }
  const { c, t } = staple.at(0.5), figure = bench.figure("shanai", CHART, plus(c, t, 5.8));
  // Whoever closes a hole closes both halves of it, and presses one.
  return { ...figure, pitchOf: (key) => figure.pitchOf(key.replace("h", "")), light: (pitches) => figure.light(pitches.map((p) => fold(p, 60, 85))).flatMap((key) => (/^\d$/.test(key) ? [key, `${key}h`] : key)) };
}

/** Down and ahead, at 45 degrees (Grinnell College, on how it is held). */
export const shanais: Instrument = { kind: "shanai", programs: { 111: [62, 74] }, build: shanai, hold: atTheLips([0, 1, 1], [0, -1, 1], [-0.3, 1, -0.4]) };
