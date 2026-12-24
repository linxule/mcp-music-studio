/** The engine with the sounds of one's own, for scripts/verify-sounds.mjs. */
import { getADSRValues, getParamADSR, getPitchEnvelope } from "superdough";
import { audioOf, toneOf } from "../src/hearing/index";
import { loadEngine } from "../src/strudel/engine";
import { carried } from "../src/strudel/sounds/carry";
import { browserKeep, listen, OwnSounds } from "../src/strudel/sounds/mine";
import { recording } from "../src/strudel/sounds/recording";

const heard: string[] = [];
const engine = await loadEngine({ onMissing: (sound) => heard.push(`missing ${sound}`), onProblem: (message) => heard.push(message) });
const shaping = { getADSRValues, getParamADSR, getPitchEnvelope } as ConstructorParameters<typeof OwnSounds>[0]["shaping"];
const decoder = new OfflineAudioContext(2, 1, 48_000);
const own = new OwnSounds({ register: engine.sounds.register, shaping, context: () => decoder, keep: browserKeep() });
Object.assign(window, { engine, own, heard, carried, listen, recording, shaping, decoder, audioOf, toneOf });
