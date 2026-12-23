// remember(), run through every short sequence of pieces played, swapped, cancelled and tapped. The model
// never changes a state in place, so "a cancelled piece leaves no trace" is true of it by construction;
// the store has to agree on every value, on what is evicted next, and on what is announced.
import { expect, it } from "vitest";
import { createRememberStore, MAX_REMEMBER_NAMES, type RememberHandle } from "../../src/shared/remember-store";
import { everySequence, LONG } from "./every";

/** One name a piece declares. A new `version` starts the value afresh, `set` writes it, a `merge` adds to it, once. */
interface Decl { name: string; version?: number; set?: number; merge?: string }
interface Piece { id: number; decls: Decl[]; writes: Record<string, number> }
interface Kept { name: string; v: number; version: number; merged: readonly string[] }
interface State { kept: readonly Kept[]; playing: readonly string[]; waiting: readonly Piece[]; live: Piece | null }

const steps: Array<{ do: "play" | "swap" | "install" | "cancel" | "fail" | "bar" | "tap" | "old tap"; decls?: Decl[]; newest?: true }> = [
  { do: "play", decls: [{ name: "grid" }] },
  { do: "play", decls: [{ name: "bass" }] },
  { do: "play", decls: [{ name: "grid", merge: "B" }] },
  { do: "swap", decls: [{ name: "grid", merge: "A" }] },
  { do: "swap", decls: [{ name: "bass" }] },
  { do: "swap", decls: [{ name: "grid", version: 2, merge: "B" }] },
  { do: "install", decls: [{ name: "grid", set: 7, merge: "A" }] },
  { do: "cancel", decls: [{ name: "bass" }, { name: "grid", version: 2, merge: "A" }] },
  { do: "fail", decls: [{ name: "grid", version: 2 }] },
  { do: "bar" },
  { do: "bar", newest: true },
  { do: "tap" },
  { do: "old tap" },
];
const merges: Record<string, (d: { v: number }) => void> = { A: (d) => void (d.v += 100), B: (d) => void (d.v += 1000) };
const added: Record<string, number> = { A: 100, B: 1000 };

const versionOf = (d: Decl) => d.version ?? 1;
const drop = (kept: readonly Kept[], name: string) => kept.filter((k) => k.name !== name);
const entryFor = (kept: readonly Kept[], d: Decl): Kept =>
  kept.find((k) => k.name === d.name && k.version === versionOf(d)) ?? { name: d.name, v: 0, version: versionOf(d), merged: [] };
/** Over the limit, the name changed longest ago goes, unless a piece that plays or waits uses it. */
const evict = (s: State): State => {
  const used = [...s.playing, ...s.waiting.flatMap((p) => p.decls.map((d) => d.name))];
  const victim = s.kept.length > MAX_REMEMBER_NAMES && s.kept.find((k) => !used.includes(k.name));
  return victim ? { ...s, kept: drop(s.kept, victim.name) } : s;
};

/** The piece's state takes effect: the value it finds, its own writes, then its merge if that never ran. */
function land(s: State, piece: Piece, said: string[]): State {
  let kept = s.kept;
  for (const d of piece.decls) {
    const was = entryFor(kept, d);
    const merge = d.merge && !was.merged.includes(d.merge) ? d.merge : null;
    if (merge) said.push(`ai ${d.name}`);
    const v = (piece.writes[d.name] ?? was.v) + (merge ? added[merge]! : 0);
    kept = [...drop(kept, d.name), { ...was, v, merged: merge ? [...was.merged, merge] : was.merged }];
  }
  return evict({ ...s, kept, playing: piece.decls.map((d) => d.name) });
}

function expected(s: State, step: (typeof steps)[number], piece: Piece, said: string[]): State {
  switch (step.do) {
    case "play":
      return land({ ...s, waiting: [], live: piece }, piece, said);
    case "install": {
      // Its state is there before it stands, and so is the tap; its merge is announced only once it does.
      const announced: string[] = [];
      const landed = land({ ...s, waiting: [], live: piece }, piece, announced);
      const tapped = expected(landed, { do: "tap" }, piece, said);
      said.push(...announced);
      return tapped;
    }
    case "swap":
      return { ...s, waiting: [...s.waiting, piece], live: piece };
    case "bar": {
      const i = step.newest ? s.waiting.length - 1 : 0;
      return s.waiting[i] ? land({ ...s, waiting: s.waiting.slice(i + 1) }, s.waiting[i]!, said) : s;
    }
    case "tap": {
      if (!s.live) return s;
      const d = s.live.decls[0]!;
      said.push(`listener ${d.name}`);
      const was = entryFor(s.kept, d);
      const fresh = !s.kept.some((k) => k.name === d.name && k.version === versionOf(d));
      if (fresh && s.waiting.includes(s.live)) {
        // The piece starts this name afresh at its bar, which has not come: the tap waits with it.
        s.live.writes[d.name] = (s.live.writes[d.name] ?? 0) + 1;
        return s;
      }
      return evict({ ...s, kept: [...drop(s.kept, d.name), { ...was, v: was.v + 1 }] });
    }
    default:
      return s; // cancelled, failed, or a tap from a piece that was replaced: no trace
  }
}

const starts: Array<{ name: string; kept: string[] }> = [
  { name: "nothing remembered", kept: [] },
  { name: "sixteen names kept, grid the oldest", kept: ["grid", ...Array.from({ length: MAX_REMEMBER_NAMES - 1 }, (_, i) => `k${i}`)] },
];

it.each(starts)("from $name: every sequence of up to 4", LONG, (start) => {
  for (const sequence of everySequence(steps, 4)) {
    const said: string[] = [];
    const told: string[] = [];
    let tapping = false;
    const store = createRememberStore({
      now: () => 0,
      cycle: () => 0,
      listenerWriting: () => tapping,
      observe: (c) => told.push(`${c.by} ${c.name}`),
      reportError: (_api, error) => { throw error; },
    });
    let token = 0;
    let state: State = { kept: [], playing: [], waiting: [], live: null };
    const handles: Array<{ piece: Piece; handle: RememberHandle }> = [];
    const declare = (decls: Decl[]): Piece => {
      const piece: Piece = { id: ++token, decls, writes: Object.fromEntries(decls.flatMap((d) => (d.set ? [[d.name, d.set]] : []))) };
      store.begin(token);
      const made = decls.map((d) => store.declare(d.name, { v: 0 }, { version: versionOf(d), ...(d.merge ? { merge: merges[d.merge] } : {}) }));
      decls.forEach((d, i) => d.set && made[i]!.set({ v: d.set }));
      if (made[0]) handles.push({ piece, handle: made[0] });
      return piece;
    };
    const tap = (handle: RememberHandle) => {
      tapping = true;
      handle.update((d) => void d.v++);
      tapping = false;
    };
    for (const name of start.kept) {
      const piece = declare([{ name }]);
      store.commit(token, false);
      state = expected(state, { do: "play" }, piece, said);
    }
    if (start.kept.length) {
      // A piece of its own, so none of the sixteen is in use.
      declare([]);
      store.commit(token, false);
      state = { ...state, playing: [], live: null };
    }
    for (const step of sequence) {
      const piece = step.decls ? declare(step.decls) : null;
      if (step.do === "play" || step.do === "swap") store.commit(token, step.do === "swap");
      else if (step.do === "install" || step.do === "cancel") {
        store.activateEarly(token);
        if (step.do === "cancel") store.rollback(token);
        else {
          tap(handles.at(-1)!.handle);
          store.commit(token, false);
        }
      } else if (step.do === "fail") store.rollback(token);
      else if (step.do === "bar") {
        const swap = step.newest ? state.waiting.at(-1) : state.waiting[0];
        if (swap) store.activate(swap.id);
      } else {
        const from = step.do === "tap" ? handles.find((h) => h.piece === state.live) : handles.findLast((h) => h.piece !== state.live);
        if (from) tap(from.handle);
      }
      state = expected(state, step, piece!, said);
    }
    const why = sequence.map((s) => [s.do, ...(s.decls ?? []).map((d) => `${d.name}${d.version ? " afresh" : ""}${d.merge ? ` + ${d.merge}` : ""}`), s.newest ? "(newest)" : ""].join(" ").trim()).join(", ");
    expect(store.entries().map((e) => [e.name, JSON.parse(e.json).v, e.declared]), why).toEqual(state.kept.map((k) => [k.name, k.v, state.playing.includes(k.name)]));
    expect(told, why).toEqual(said);
  }
});
