/** @file The lanes as the Stage's players: who stands there, and what each of them plays. */
import { DRUMS } from "../sound/gm";
import { instrumentOf } from "../stage/instruments";
import { inChords, type Player } from "../stage/stage-model";
import type { Note } from "../strudel/engine";
import { litAt, type Lane } from "./lanes";
import { instrumentNamed, seatOf } from "../strudel/instrument-names";
import { unsaid, wordFor } from "./words";

const PIZZICATO = 45;
/** With the finger: the bow is in the air meanwhile. */
const plucks = (note: Note, program: number) => program === PIZZICATO || Boolean(instrumentNamed(note.sound)?.plucked);

/** Who plays a note, or null for what nobody can be drawn with. */
function playedBy(lane: Lane, note: Note) {
  const { word, program, key } = wordFor(note.sound, note.pitch !== null);
  if (program === null) return null;
  const pitch = program === DRUMS ? key! : Math.round(note.pitch ?? unsaid(note.sound)), { kind, together } = instrumentOf({ program, low: pitch });
  // A grand and an electric piano are both a piano, and two that stand there.
  return { id: !together ? `${lane.id} ${program}` : program === DRUMS ? "drums" : `${word} ${kind}`, word, program, pitch };
}

/** What is struck in one place on the kit, by General MIDI's keys, and what Strudel's kits call it. */
const STRUCK: [keys: number[], name: string][] = [
  [[36, 35], "bd"], [[38, 40, 39, 37], "sd"], [[42, 44, 46], "hh"], [[41, 43], "lt"], [[45, 47], "mt"], [[48, 50], "ht"], [[49, 57, 55, 52], "cr"], [[51, 59, 53], "rd"],
];

/**
 * The same players from one page to the next, whether they play on it or rest. A keyboard's
 * lanes, and the drums', are one player's; two violins are two.
 */
export class Band {
  private readonly known = new Map<string, Omit<Player, "notes">>();
  private readonly voices = new Map<string, Note>();

  /** `cycle` is a cycle's length in seconds: the Stage counts in those. */
  players(lanes: readonly Lane[], cycle: number): Player[] {
    const notes = new Map<string, Player["notes"]>();
    let each = 0;
    for (const lane of lanes) {
      // Several may share a line: then its name is nobody's.
      const shared = new Set(lane.sounds.flatMap((n) => playedBy(lane, n)?.id ?? [])).size > 1;
      for (const n of lane.sounds) {
        const who = playedBy(lane, n);
        if (!who) continue;
        const { id, word, program, pitch } = who, [low, high] = program === DRUMS || !lane.range ? [pitch, pitch] : lane.range.map(Math.round) as [number, number];
        const p = this.known.get(id) ?? { id, program, label: lane.name, named: true, low, high, longest: 0, parts: [], seat: seatOf(n.sound, n.controls) };
        if (!p.parts.includes(lane.id)) p.parts.push(lane.id);
        if (shared || p.parts.length > 1) p.label = program === DRUMS ? "drums" : word;
        [p.low, p.high] = [Math.min(p.low, low), Math.max(p.high, high)];
        this.known.set(id, p);
        this.voices.set(`${id} ${program === DRUMS ? pitch : ""}`, n);
      }
      for (const n of lane.notes) {
        const who = n.gain > 0 || lane.silent ? playedBy(lane, n) : null;
        if (!who) continue;
        const p = this.known.get(who.id)!, note = { pitch: who.pitch, start: n.from * cycle, end: n.to * cycle, volume: lane.silent ? 0 : n.gain, loud: n.gain, fades: n.gain, id: each++, ...(plucks(n, who.program) && { plucked: true as const }) };
        p.longest = Math.max(p.longest, note.end - note.start);
        (notes.get(who.id) ?? notes.set(who.id, []).get(who.id)!).push(note);
      }
    }
    return [...this.known.values()].map((p) => {
      const page = (notes.get(p.id) ?? []).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
      const { met = [] } = p, pitches = new Set(met.map((n) => n.pitch));
      if (page.some((n) => !pitches.has(n.pitch)) || (inChords(page) && !inChords(met))) {
        // Behind all the others, wherever in the music it is: or notes of two pages would sound together.
        const later = met.reduce((end, n) => Math.max(end, n.end), 0) - (met.length ? page[0]!.start : 0);
        p.met = [...met, ...page.map((n) => ({ ...n, start: n.start + later, end: n.end + later }))];
      }
      return { ...p, notes: page };
    });
  }

  /**
   * A note of this player's, for whoever takes the instrument in hand: it should sound as it does in the piece. A drum
   * that the piece leaves out comes from the same kit, if there is such a sound (`has`).
   */
  voice(player: Pick<Player, "id" | "program">, pitch: number, has: (sound: string) => boolean = () => false): Note | undefined {
    if (player.program !== DRUMS) return this.voices.get(`${player.id} `);
    const played = (key: number) => this.voices.get(`${player.id} ${key}`), own = played(pitch);
    const [keys, name] = STRUCK.find(([keys]) => keys.includes(pitch)) ?? [[pitch], null];
    const near = own ?? keys.map(played).find(Boolean);
    if (near || !name) return near;
    const like = [...this.voices].find(([id]) => id.startsWith(`${player.id} `))?.[1];
    if (!like) return undefined;
    const { n: _, bank, ...rest } = like.controls, sound = typeof bank === "string" && bank ? `${bank}_${name}` : name;
    if (has(sound)) return { ...like, sound, variant: 0, controls: { ...rest, ...(sound !== name && { bank }), s: name } };
    return has(name) ? { ...like, sound: name, variant: 0, controls: { ...rest, s: name } } : undefined;
  }
}

/** Who sounds at a moment, in words, each once: also those the Stage has no figure for. */
export const heardAt = (lanes: readonly Lane[], cycle: number): string[] => [
  ...new Set(lanes.flatMap((lane) => (lane.silent ? [] : litAt(lane.notes, cycle).map((n) => wordFor(n.sound, n.pitch !== null).word)))),
];
