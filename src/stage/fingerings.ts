/**
 * @file Fingering charts for the keyed woodwinds the Stage draws — the Boehm
 * concert flute and the B♭ clarinet: which keys are closed or pressed for each
 * note. A learner may copy what the figure shows, so only verified entries are
 * here; a note with no entry shows no fingering (the mouthpiece still lights).
 *
 * Provenance (2026-10-19). Researched against three sources per instrument —
 * the Woodwind Fingering Guide's basic charts (wfg.woodwind.org, cl_bas_1/2,
 * fl_bas_1/2/3), Yamaha's fingering-chart PDFs (2021) and UNSW Music
 * Acoustics' per-note pages — keeping only fingerings at least two agree on.
 * Re-checked by hand against WFG's own text: flute C4–C6 and clarinet written
 * E3–C6, every row, including which hand's little finger plays each pinky key
 * (WFG writes a left-pinky key before the "|", a right-pinky key after it).
 * The flute's third octave (D6–C7) rests on the research pass alone; B♭6 and
 * B6 on two of the three sources.
 *
 * Judgement calls: B♭4/B♭5 use the one-and-one fingering (thumb B, L1, R1,
 * E♭), which WFG lists as basic beside the thumb-B♭ lever; for clarinet E3/B4
 * and F♯3/C♯5 the right pinky holds F/C while the left plays E or F♯
 * (Yamaha's primary; WFG lists it for "use in combination with F3 or C5").
 */
export interface FingeringChart {
  instrument: string;
  /** Semitones added to the SOUNDING pitch to get the WRITTEN pitch the chart is keyed by (flute 0, B♭ clarinet 2). */
  writtenOffset: number;
  /** Every key name the chart uses, mouthpiece end first. */
  keys: readonly string[];
  /** The main holes/plates, top to bottom: pressing one plays the note with it and every one above it closed. */
  sequence: readonly string[];
  /** Keys held down with most notes (the flute's E♭), allowed alongside a sequence fingering. */
  held: readonly string[];
  /** Written MIDI pitch → the keys closed or pressed ([] = nothing pressed, e.g. the clarinet's open G). */
  chart: Readonly<Record<number, readonly string[]>>;
}

/** Main fingers of both hands, from the top. */
const SIX = ["L1", "L2", "L3", "R1", "R2", "R3"];
/**
 * One note after another, a semitone apart from `from` on, each as a player writes it down: 1 2 3 are the main fingers
 * of the left hand and 4 5 6 those of the right (L1 … R3), T is the thumb that closes a hole, and every other word is a key.
 */
export function chartOf(instrument: string, writtenOffset: number, from: number, notes: readonly string[], held: readonly string[] = [], thumb?: string): FingeringChart {
  const chart = Object.fromEntries(notes.map((note, i) => [from + i, (note.match(/[1-6]|[LR]P_[A-Z]s?|[a-z]+\d|[A-Z][a-z]*/g) ?? []).map((key) => SIX[Number(key) - 1] ?? (key === "T" && thumb ? thumb : key))]));
  return { instrument, writtenOffset, sequence: thumb ? [thumb, ...SIX] : SIX, held, keys: [...new Set(Object.values(chart).flat())], chart };
}

/**
 * Boehm concert flute in C (GM program 73), C foot, closed G#. Range C4 (60) to C7 (96).
 *
 * Key names:
 * - thumbB: left-thumb B-natural lever (the "T" of most charts).
 * - L1, L2, L3: left index, middle, ring plates.
 * - Gs: left-pinky G# key.
 * - R1, R2, R3: right index, middle, ring plates.
 * - trill1: right-hand D trill key (between R1 and R2), used only for Bb6.
 * - trill2: right-hand D# trill key (between R2 and R3), used only for B6.
 * - Eb: right-pinky D#/Eb key. It is held down for most notes. It is UP for C4, C#4,
 *   D4, D5, Bb6, B6 and C7. With Eb pressed, the low-D fingering plays D#4.
 * - Cs, C: foot-joint C# and C rollers. Pressing C also closes the C# pad mechanically,
 *   but the player presses only the C roller.
 *
 * Bb4 and Bb5 use the "one-and-one" fingering (thumbB L1 R1 Eb). The thumb Bb
 * (Briccialdi) lever is a common alternate and is not used here; see SOURCES.md.
 */
export const FLUTE = chartOf("flute", 0, 60, [
  // First octave
  "T123456C", // C4
  "T123456Cs", // C#4
  "T123456", // D4 (Eb key UP)
  "T123456Eb", // D#4/Eb4
  "T12345Eb", // E4
  "T1234Eb", // F4
  "T1236Eb", // F#4 (ring finger)
  "T123Eb", // G4
  "T123GsEb", // G#4
  "T12Eb", // A4
  "T14Eb", // A#4/Bb4 (one-and-one)
  "T1Eb", // B4
  "1Eb", // C5
  "Eb", // C#5
  // Second octave
  "T23456", // D5 (L1 up, Eb UP)
  "T23456Eb", // D#5/Eb5
  "T12345Eb", // E5
  "T1234Eb", // F5
  "T1236Eb", // F#5
  "T123Eb", // G5
  "T123GsEb", // G#5
  "T12Eb", // A5
  "T14Eb", // A#5/Bb5 (one-and-one)
  "T1Eb", // B5
  "1Eb", // C6
  "Eb", // C#6
  // Third octave
  "T23Eb", // D6
  "T123Gs456Eb", // D#6/Eb6
  "T1245Eb", // E6
  "T134Eb", // F6
  "T136Eb", // F#6
  "123Eb", // G6 (no thumb)
  "23GsEb", // G#6 (no thumb)
  "T24Eb", // A6
  "T4trill1", // A#6/Bb6 (2 of 3 sources; see SOURCES.md)
  "T13trill2", // B6 (2 of 3 sources; see SOURCES.md)
  "123Gs4", // C7 (C foot, no gizmo)
], ["Eb"], "thumbB");
/** A piccolo is fingered as a flute is and sounds an octave higher. It has no foot: no C and no C♯. */
export const PICCOLO: FingeringChart = {
  ...FLUTE, instrument: "piccolo", writtenOffset: -12, keys: FLUTE.keys.filter((key) => key !== "C" && key !== "Cs"),
  chart: Object.fromEntries(Object.entries(FLUTE.chart).filter(([written]) => Number(written) > 61)),
};

/** The clarinet's chalumeau, from E3 to F4. */
const LOW = [
  "T123456LP_ERP_F", // E3
  "T123456RP_F", // F3
  "T123456LP_FsRP_F", // F#3
  "T123456", // G3 (no pinky keys)
  "T123456RP_Gs", // G#3
  "T12345", // A3
  "T1234", // A#3/Bb3
  "T1235", // B3 (fork: R2 only)
  "T123", // C4
  "T123LP_Cs", // C#4
  "T12", // D4
  "T12side4", // D#4/Eb4
  "T1", // E4
  "T", // F4
];
/**
 * B-flat soprano clarinet (GM program 71), Boehm 17-key/6-ring system.
 * Keyed by WRITTEN pitch, E3 (52) to C6 (84). It sounds a major second lower, so
 * written = sounding + 2.
 *
 * Key names:
 * - Reg: register (speaker) key, left thumb. T: left thumb hole.
 * - A, Gs: throat A key and throat G# key (left index finger).
 * - L1, L2, L3 / R1, R2, R3: left- and right-hand ring/hole fingers.
 * - side4: lowest right-hand side key (the Eb/Bb side key). Used for D#4 and Bb5 only.
 *   side1-3 and the left-hand Eb_Bb sliver key are not used by any first-choice fingering.
 * - Pinky keys are named by their chalumeau (low-register) note:
 *     LP_E  = left E/B key      LP_Fs = left F#/C# key
 *     LP_Cs = left C#/G# key (ADDED NAME: needed for C#4 and G#5. No vocabulary name fits:
 *             under the low-register-note rule, LP_Gs would mean a left G#/D# key.)
 *     RP_F  = right F/C key     RP_Gs = right G#/D# (Ab/Eb) key
 *   LP_F, RP_E and RP_Fs are acoustically identical alternates and are not used here.
 * - Where the left or right pinky is a free choice (E3/B4, F3/C5, F#3/C#5), this chart
 *   follows Yamaha's marked primary fingering, which the other two sources also list:
 *   E3/B4 = LP_E + RP_F, F3/C5 = RP_F, F#3/C#5 = LP_Fs + RP_F. See SOURCES.md.
 * - Clarion notes B4 to C6 are the chalumeau fingering a twelfth lower plus Reg.
 */
export const CLARINET = chartOf("clarinet", 2, 52, [
  // Chalumeau
  ...LOW,
  "1", // F#4 (thumb off)
  // Throat
  "", // G4 (open G: nothing pressed)
  "Gs", // G#4
  "A", // A4
  "RegA", // A#4/Bb4 (thumb on register key, thumb hole open)
  // Clarion, B4 to C6 = chalumeau + Reg (a twelfth higher)
  ...LOW.map((note) => "Reg" + note),
], [], "T");

/** The keys for a sounding pitch (possibly none: open G), or null when the chart has no verified fingering for it. */
export function fingeringFor(chart: FingeringChart, sounding: number): readonly string[] | null {
  return chart.chart[sounding + chart.writtenOffset] ?? null;
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((k) => b.includes(k));

/**
 * What pressing one key plays (a sounding pitch), the way a learner thinks of it:
 * a main hole closes itself and every one above it ("three fingers down: G");
 * any other key plays the lowest charted note that uses it (the flute's G♯ key →
 * G♯4, not the G♯6 that needs fewer fingers; the clarinet's register key → B♭4).
 * The mouthpiece (`""`) plays the note with the fewest keys pressed.
 */
export function pitchForKey(chart: FingeringChart, key: string): number | null {
  const entries = Object.entries(chart.chart)
    .map(([w, keys]) => ({ pitch: Number(w) - chart.writtenOffset, keys }))
    .sort((a, b) => a.pitch - b.pitch);
  if (!key) return entries.reduce<(typeof entries)[number] | null>((best, e) => (!best || e.keys.length < best.keys.length ? e : best), null)?.pitch ?? null;
  const i = chart.sequence.indexOf(key);
  if (i >= 0) {
    const closed = chart.sequence.slice(0, i + 1);
    const match = entries.find((e) => sameSet(e.keys, closed) || sameSet(e.keys.filter((k) => !chart.held.includes(k)), closed));
    if (match) return match.pitch;
  }
  // Off the main sequence: the lowest fingering that uses the key, with any OTHER extra
  // key let go — what this key alone adds. The clarinet's right-pinky F/C key first
  // appears in E3 (with the left-pinky E key); alone it gives F3.
  const lowest = entries.find((e) => e.keys.includes(key));
  if (!lowest) return null;
  const own = lowest.keys.filter((k) => k === key || chart.sequence.includes(k));
  const alone = entries.find((e) => e.keys.includes(key) && sameSet(e.keys.filter((k) => !chart.held.includes(k)), own.filter((k) => !chart.held.includes(k))));
  return (alone ?? lowest).pitch;
}

// -----------------------------------------------------------------------------
// Saxophones, oboes, bassoon (2026-12-24)
// -----------------------------------------------------------------------------

const SAX = "123Bb456C,123B456C,123456C,123Cs456C,123456,123456Eb,12345,1234,1235,123,123Gs,12,12Sb,1,2,".split(",");
/**
 * Every saxophone, by written pitch from low B♭ (58) to F♯6 (90). The Woodwind Fingering Guide's basic chart (sax_bas_1,
 * sax_bas_2) and UNSW Music Acoustics' page for each note (soprano) agree on every one but B♭5, for which UNSW marks the
 * upper side key: here it is B♭4 with the octave key, as the first has it. F♯6 is with the key for it (the Guide's sax_alt_4).
 * A baritone goes down to A (57), with a key for the left thumb (the first of the two charts; the other is for a soprano).
 *
 * Oct: left thumb. Gs Cs B Bb: left little finger. Pd Pe Pf: left palm. C Eb: right little finger. Se Sb Hf: side of the right hand.
 */
export const SAXOPHONE = (writtenOffset: number) =>
  chartOf("saxophone", writtenOffset, writtenOffset === 21 ? 57 : 58, [...(writtenOffset === 21 ? ["A123456C"] : []), ...SAX, ...SAX.slice(4).map((note) => "Oct" + note), "OctPd", "OctPdPe", "OctPdPeSe", "OctPdPePfSe", "OctPdPePfSeHf"]);

const OBOE = "123Bb456C,123B456C,123456C,123456Cs,123456,123456Eb,12345,12345F,1234,123,123Gs,12,124,1,14".split(",");
/**
 * Oboe and English horn, full conservatoire system, by written pitch from low B♭ (58, which an English horn has not) to G♯6 (92).
 * The Woodwind Fingering Guide's basic chart (ob_bas_1, 2, 3) and Yamaha's (oboe owner's manual, semi-automatic keys) agree on every
 * one up to F6, but that at C♯6 only the second leaves the first finger on its plate; its hole is open in both. From E6 up there is the
 * third octave key, as in the second, which has the first one only for an oboe without it; from F♯6 up the notes are the second's alone.
 *
 * H: the plate under the first finger, on which it rolls to leave half of the hole open. Oa, Oc: thumb, Ob: side of the first finger (octaves).
 * Gs B Bb: left little finger. C Cs Eb: right little finger. F: right ring finger.
 */
export const OBOES = (writtenOffset: number) =>
  chartOf("oboe", writtenOffset, writtenOffset ? 59 : 58, [...OBOE.slice(writtenOffset ? 1 : 0), "H23456Cs", "H23456", "H23456Eb", ...OBOE.slice(6, 11).map((note) => "Oa" + note), ...OBOE.slice(11).map((note) => "Ob" + note), "H234C", "H23C", "H23B56", "OcH23Gs56Eb", "OcH2Gs56Eb", "Oc124C", "Oc134", "Oc13B56C"]);

/**
 * The Heckel bassoon, from B♭1 (34) to D5 (74). The Woodwind Fingering Guide (basn_bas_1, 2, 3; basn_alt_2, 3) and Yamaha's chart
 * (musical instrument guide) agree on every one, but for the whisper key at E2 and G♯4, which one of them has: it is left out there.
 * C♯5 is the double reed society's standard, which Yamaha has without the E♭ key; D5 is Yamaha's.
 *
 * Left thumb: W whisper, Cs, D C B Bb the low ones, Fa Fb Fd the three for high notes. Left little finger: Ec (E♭), Ct (C♯).
 * Right thumb: P (E), Bt (B♭), Ft (F♯). Right little finger: F, Gs. H: half of the first hole.
 */
export const BASSOON = chartOf("bassoon", 0, 34, (
  "BbBCD123P456F,BCD123P456F,CD123P456F,CD123CtP456F,D123P456F,D123EcP456F,123P456F,W123456F,W123Ft456F,W123456,W123456Gs,W12345,W123Bt45,W1234,W123," +
  "W123DCs,W12,W13Bt5,W1,W,WH23Ft456F,WH23Ec456,WH23456Gs,12345,123Bt45,1234,123,DCs123,12,1256,13Ec456,13Ec45,23Ec45F,WH23Ec4F,H23Ec6,FaCs123Ec6,FaCs123Ec45F,Fb12EcBt45F,Fb1EcBt45F,FdFb13Ec46,Fd3EcBt6Gs"
).split(","), ["W"]);

/**
 * The recorder with baroque (English) fingering, as a soprano writes it: from C4 (60) to D6 (86), two octaves and a tone; one in F reads
 * the same fingers a fourth higher. Yamaha's chart (soprano, musical instrument guide), the American Recorder Society's (alto) and the
 * Woodwind Fingering Guide (rec_bas_1, 2, 3): on each note at least two of them agree, but for the high C♯, where all three differ;
 * it is Yamaha's here, for which nobody has to close the bell with a knee.
 *
 * T: the thumb, Tp: it leaves a gap at the top. P: the right little finger. Of a double hole Rh and Ph are the small half alone.
 */
export const RECORDERS = (writtenOffset: number) =>
  chartOf("recorder", writtenOffset, 60, (
    "T123456P,T123456Ph,T123456,T12345Rh,T12345,T12346P,T12356,T123,T1245Rh,T12,T134,T1," +
    "T2,12,2,23456,Tp12345,Tp12346,Tp1235,Tp123,Tp124,Tp12,Tp12456,Tp1245,Tp145,Tp1345P,Tp1346"
  ).split(","), [], "T");
