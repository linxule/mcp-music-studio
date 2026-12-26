/** @file Sync Stage instrument metadata (no figure geometry). */
import { programNamed } from "../score/named";

export interface RosterEntry { readonly kind: string; readonly programs: readonly number[]; readonly together?: true; readonly under?: true }

const S = "accordion:21+t|bagpipe:109|bandoneon:23+t|banjo:105|mallets:9,11,12,13+t|bassoon:70|chimes:14+t|bells:112+t|bottles:76|trumpet:56,59,61|trombone:57|tuba:58|horn:60|clarinet:71|harpsichord:6+t|celesta:8+t|upright:3+t|drums:128+tu|cymbal:119+tu|toms:117,118+t|woodblocks:115+t|agogo:113+t|dulcimer:15+t|flute:72,73|guitar:24,25,26|electric:27,28,29,30,31|ebass:33,34,35,36,37,38,39+u|harmonica:22|harp:46|kalimba:108+t|koto:107|musicbox:10+t|oboe:68,69|ocarina:79|organ:16,17,18+t|pipe organ:19+t|reed organ:20+t|panflute:75|grand:0,1,2+t|epiano:4+t|clavinet:7+t|keys:5+t|recorder:74|sax:65,66,67|soprano sax:64|shakuhachi:77|shamisen:106|shanai:111|sitar:104|steelpan:114+t|violin:40,110|viola:41|cello:42|bass:32,43+u|vocoder:54+t|taiko:116+tu|timpani:47+tu|voice:53|choir:52|whistle:78";

export const STAGE_ROSTER: readonly RosterEntry[] = /* @__PURE__ */ S.split("|").map((r) => {
  const [kind, x] = r.split(":") as [string, string], [p, f = ""] = x.split("+") as [string, string?];
  return { kind, programs: p.split(",").map(Number), ...(f.includes("t") && { together: true as const }), ...(f.includes("u") && { under: true as const }) };
});
const BY_K = /* @__PURE__ */ new Map(STAGE_ROSTER.map((e) => [e.kind, e]));
const BY_P = /* @__PURE__ */ new Map(STAGE_ROSTER.flatMap((e) => e.programs.map((p) => [p, e] as const)));
export const SECTIONS: readonly number[] = [44, 45, 48, 49, 50, 51];
const BOWED = [["violin", 55, 105], ["viola", 48, 96], ["cello", 36, 88], ["bass", 28, 72]] as const;
export const sectionOf = (lo: number, hi: number, called: number | null = null) => {
  const f = BOWED.filter(([, a]) => lo >= a);
  return (f.find(([k]) => BOWED.findIndex(([n]) => n === k) + 40 === called) ?? f.find(([, , b]) => hi <= b) ?? f[0])?.[0] ?? "bass";
};
export const brassOf = (lo: number, hi: number): "trumpet" | "trombone" => (lo < 52 && hi <= 77 ? "trombone" : "trumpet");
export const rosterOf = ({ program: p, low, high = low, label = "" }: { program: number; low: number; high?: number; label?: string }): RosterEntry =>
  SECTIONS.includes(p) ? BY_K.get(sectionOf(low, high, programNamed(label)))! : p === 61 ? BY_K.get(brassOf(low, high))! : BY_P.get(p) ?? BY_K.get("keys")!;
