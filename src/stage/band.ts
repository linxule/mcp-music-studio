/** @file Which figure draws a player. */
import { bassGuitar, bassoon, bowed, clarinet, drumKit, flute, grandPiano, guitar, harp, horn, keyRange, mallets, oboe, saxophone, standKeys, trombone, trumpet, tuba, whistle, type Figure } from "./figures";
import { bowedKind, isElectric, type Player } from "./stage-model";

const REEDS: Record<"sax" | "oboe" | "bassoon" | "harp", (program: number, fifths?: number) => Figure> = { sax: saxophone, oboe, bassoon, harp };
const figureCache = new Map<string, Figure>();

/** The figure a player plays on, and what it is remembered by. `made`: how finely. */
export function figureOf(player: Player, made = ""): { figure: Figure; key: string } {
  let key: string;
  let build: () => Figure;
  switch (player.figure) {
    case "grand": {
      const [lo, hi] = keyRange(player.low, player.high, 4);
      key = `grand:${lo}:${hi}`;
      build = () => grandPiano(lo, hi);
      break;
    }
    case "mallets": {
      const [lo, hi] = keyRange(player.low, player.high, 3);
      key = `mallets:${lo}:${hi}`;
      build = () => mallets(lo, hi);
      break;
    }
    case "drums":
      key = "drums";
      build = () => drumKit();
      break;
    case "guitar": {
      const el = isElectric(player.program);
      key = `guitar:${el ? "electric" : "acoustic"}`;
      build = () => guitar(el);
      break;
    }
    case "ebass":
      key = "ebass";
      build = () => bassGuitar();
      break;
    case "bowed": {
      const kind = bowedKind(player.program);
      key = `bowed:${kind}`;
      build = () => bowed(kind);
      break;
    }
    case "flute":
      key = "flute";
      build = () => flute();
      break;
    case "whistle":
      key = "whistle";
      build = () => whistle();
      break;
    case "clarinet":
      key = "clarinet";
      build = () => clarinet();
      break;
    case "sax":
    case "oboe":
    case "bassoon":
    case "harp": {
      const make = REEDS[player.figure];
      key = `${player.figure}:${player.program}:${player.fifths ?? 0}`;
      build = () => make(player.program, player.fifths);
      break;
    }
    case "trumpet":
      key = player.program === 59 ? "trumpet:muted" : "trumpet";
      build = () => trumpet(player.program === 59);
      break;
    case "trombone":
      key = "trombone";
      build = () => trombone();
      break;
    case "tuba":
      key = "tuba";
      build = () => tuba();
      break;
    case "horn":
      key = "horn";
      build = () => horn();
      break;
    default: {
      const [lo, hi] = keyRange(player.low, player.high, 4);
      key = `keys:${lo}:${hi}`;
      build = () => standKeys(lo, hi);
      break;
    }
  }
  key += ` ${made}`;
  let figure = figureCache.get(key);
  if (!figure) figureCache.set(key, (figure = build()));
  return { figure, key };
}

