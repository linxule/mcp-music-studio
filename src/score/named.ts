/**
 * @file The instrument a voice is called after. `V:1 name="Vln I"` is a violin, and
 * whoever wrote it did not mean a piano.
 *
 * Only names that mean one instrument are here. "Bass" may be a singer, and "Piano" is
 * what plays when nobody says anything.
 */
const NAMES: readonly (readonly [program: number, names: string])[] = [
  [6, "harpsichord|cembalo|clavecin"], [8, "celesta|celeste"], [9, "glockenspiel|glock"], [11, "vibraphone|vibes"], [12, "marimba"], [13, "xylophone"],
  [14, "tubular bells|chimes"], [19, "organ|church organ|pipe organ"], [21, "accordion"], [22, "harmonica"],
  [24, "guitar|classical guitar|nylon guitar|gtr"], [25, "steel guitar|acoustic guitar"], [26, "jazz guitar"], [27, "electric guitar"],
  [32, "upright bass|acoustic bass"], [33, "bass guitar|electric bass"],
  [40, "violin|violins|violino|violini|violine|violinen|violon|violons|geige|geigen|vln|vlns|vn|vns|vl"], [41, "viola|violas|viole|vla|vlas|va|bratsche|bratschen|alto viola"],
  [42, "cello|cellos|celli|violoncello|violoncelle|violoncelles|violoncelli|violoncellos|vc|vcl|vlc"], [43, "double bass|double basses|contrabass|contrabasses|contrabasso|contrabbasso|contrabbassi|contrebasse|contrebasses|string bass|kontrabass|db|cb|d b|c b"],
  [46, "harp|harpe|harfe|arpa"], [47, "timpani|timp|kettledrums|pauken|timbales"], [48, "strings|string section"],
  [56, "trumpet|trumpets|tpt|trp|tromba|trombe|trompete|trompeten|trompette|trompettes"], [57, "trombone|trombones|tbn|trb|posaune|posaunen|tromboni|bass trombone"], [58, "tuba|tubas|tuben"],
  [60, "horn|horns|horner|french horn|french horns|hn|hrn|cor|cors|corno|corni"],
  [64, "soprano sax|soprano saxophone"], [65, "sax|saxophone|alto sax|alto saxophone"], [66, "tenor sax|tenor saxophone"], [67, "baritone sax|baritone saxophone|bari sax"],
  [68, "oboe|oboes|oboi|oboen|ob|hautbois"], [69, "english horn|cor anglais"], [70, "bassoon|bassoons|bsn|fagott|fagotte|fagotto|fagotti|fg|basson|bassons"], [71, "clarinet|clarinets|clarinetto|clarinetti|klarinetten|clarinettes|cl|clar|klarinette|clarinette|bass clarinet"],
  [72, "piccolo|picc"], [73, "flute|flutes|flauti|floten|fl|flute alto|alto flute|flote|flauto"], [74, "recorder|blockflote"], [75, "pan flute"],
  [104, "sitar"], [105, "banjo"], [107, "koto"], [109, "bagpipe|bagpipes"], [110, "fiddle"], [114, "steel drums|steel pan"],
];
const BY_NAME = new Map(NAMES.flatMap(([program, names]) => names.split("|").map((name) => [name, program] as const)));

/** A key as part of a name: "in B♭", "en Fa", "B flat", "Es". */
const KEY = "(?:[a-h](?:[b#♭♯]|es|is|s|[ -]?flat|[ -]?sharp)?|do|re|mi|fa|sol|la|si)";
const AFTER = new RegExp(`\\s+(?:in|en)\\s+${KEY}(?![a-z]).*$`);
const BEFORE = new RegExp(`^${KEY}[\\s-]+(?=[a-z]{2})`);

/** "Vln. II", "2nd Violin", "Bb Clarinet", "Horn in F 1/2": the number and the key do not matter. */
export function programNamed(name: string): number | null {
  const plain = name.split("\n")[0]!.normalize("NFD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/\d+(st|nd|rd|th)?/g, " ").trim();
  const find = (text: string) =>
    BY_NAME.get(text.split(/[^a-z]+/).filter((word) => word && !/^(i{1,3}|iv|v|solo|first|second|third|fourth)$/.test(word)).join(" ")) ?? null;
  return find(plain) ?? find(plain.replace(AFTER, "").replace(BEFORE, ""));
}
