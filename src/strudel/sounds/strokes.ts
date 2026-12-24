/**
 * @file What the single strokes of a kit are, `:0`, `:1` and so on, where their place in it does not say so: `hands_lt` is a
 * conga and no tom, `junk_cr:1` is breaking glass. What scripts/sounds/cut.py and machines.py made them of; the first word is the one to say.
 */
const TRASH = "trash can, trash, bin, garbage, metal", CONGA = "conga, hand drum, percussion", SHAKER = "egg shaker, shaker, percussion", JINGLE = "tambourine, jingle, percussion";

export const STROKES: Readonly<Record<string, readonly string[]>> = {
  boom_perc: ["claves, clave, wood, percussion", "low 808 conga, conga, percussion", "808 conga, conga, percussion", "high 808 conga, conga, percussion"],
  punch_perc: ["small tom, high tom, tom", "very small tom, high tom, tom"],
  tin_perc: ["claves, clave, wood, percussion", "low bongo, bongo, percussion", "high bongo, bongo, percussion", "short guiro, guiro, scrape, percussion", "guiro, scrape, percussion"],
  dust_perc: ["bongo, percussion", "guiro, scrape, percussion"],
  trio_sd: ["snare, snare drum", "rimshot, snare", "buzz roll, press roll, snare roll, roll, snare", "flam, snare"], trio_hh: ["closed hat, hat", "hi-hat with the foot, pedal hat, foot hat, hat", "loose hat, hat"], trio_oh: ["half open hat, open hat, hat", "open hat, hat"],
  trio_rd: ["ride", "ride bell, bell of a ride, ride", "flat ride, ride"], trio_cr: ["crash", "sizzle cymbal, crash"], trio_cp: ["stick shot, stick click"], trio_cb: ["rim of a tom, tom rim, wood"], trio_perc: ["stick shot, stick click", "cross stick on a tom, wood"],
  garage_sd: ["snare, snare drum", "rimshot, snare", "brush on a snare, brush, brushes, snare"], garage_hh: ["closed hat, hat", "hi-hat with the foot, pedal hat, foot hat, hat", "loose hat, hat"], garage_oh: ["half open hat, open hat, hat", "open hat, hat"],
  garage_rd: ["ride", "ride bell, bell of a ride, ride"], garage_cr: ["crash", "china cymbal, china, crash"],
  hands_bd: ["cajon, box drum, hand drum, percussion"], hands_sd: ["cajon slap, cajon, box drum, hand drum, percussion"], hands_rim: ["claves, clave, wood, percussion"], hands_cb: ["castanets, wood, percussion"],
  hands_hh: [SHAKER], hands_rd: [`slow ${SHAKER}`], hands_sh: ["maracas, maraca, shaker, percussion", "maracas, maraca, shaker, percussion"], hands_oh: [JINGLE], hands_cr: [JINGLE], hands_tb: [JINGLE],
  hands_lt: [`low conga, tumba, ${CONGA}`], hands_mt: [CONGA], hands_ht: [`high conga, quinto, ${CONGA}`],
  hands_perc: [...["darbuka, doum, dum", "sharp darbuka, darbuka, tak", "slapped darbuka, darbuka"].map((of) => `${of}, doumbek, hand drum, percussion`), "bongo, hand drum, percussion", "bongo, hand drum, percussion", `muted conga, ${CONGA}`],
  opera_bd: ["big Chinese gong, daluo, gong, metal", "big Chinese gong, daluo, gong, metal"], opera_hh: ["small Chinese gong, xiaoluo, gong, metal"], opera_perc: ["small Chinese gong, xiaoluo, gong, metal", "bangu, Chinese drum, drum"],
  opera_sd: ["bangu, Chinese drum, drum", "bangu, Chinese drum, drum"], opera_rim: ["bangu, Chinese drum, drum"], opera_cr: ["Chinese cymbals, naobo, metal", "Chinese cymbals, naobo, metal"], opera_oh: ["Chinese cymbals, naobo, metal"],
  junk_bd: ["dumpster, trash, bin, metal", "thump", "slammed door, door slam, door", "thump on a record, vinyl"], junk_sd: [`trash drum, ${TRASH}`, "slammed board, plank, board, wood", `ringing ${TRASH}`],
  junk_cp: ["wooden clap, wood", "slap"], junk_rim: ["tin can, can, tin, metal", "clonk, metal", "wooden box, box, wood"], junk_hh: ["key on metal, metal", "small metal hit, metal", "hairbrush on a mug, mug, cup"],
  junk_oh: ["short metal hit, metal", "frying pan, pan, metal"], junk_cr: ["banging on a grill, grill, metal", "breaking glass, broken glass, glass, smash, effect", "metal in a big room, metal"], junk_rd: ["rail, metal", "pots and pans, pan, pot, metal"],
  junk_cb: ["bang on tin, tin, metal", "barrel, oil drum, metal"], junk_lt: ["water bottle, bottle"], junk_mt: [TRASH], junk_ht: ["pipe, metal"], junk_sh: [SHAKER],
  junk_perc: ["wine bottle, bottle, glass", "plastic bottle, bottle, pop", "coke can, can, tin", "paper bag, paper", "asthma inhaler, inhaler, breath", "metal beam, beam, metal", "can full of dirt, can"],
  sun_cr: ["explosion, boom, effect", "long explosion, explosion, boom, effect"], sun_perc: ["zap, laser, effect", "falling low tone, sub drop, drop, effect", "whistler, falling whistle, effect"],
  tabla: ["na", "tin", "tun", "tuut", "tuh", "ge", "ke", "sliding ge"].map((stroke, i) => `tabla stroke "${stroke}", tabla, hand drum, Indian drum, drum, ${i < 5 ? "dayan" : "bayan"}, percussion`),
  mouth: [...Array<string>(4).fill("mouth pop, finger in a cheek, pop, mouth, beatbox"), "bubbling lips, lips, mouth, beatbox", "whistle, whistling, mouth"],
  workshop: ["wood planer, planer, machine, noise", "pendulum saw, saw, machine, noise", "circular saw, saw, machine, noise", "compressor, piston, engine, machine, noise"].map((of) => `${of}, workshop, factory`),
  frogs: ["frogs, chorus frogs, animal, night, nature", "toads, frogs, animal, night, nature"],
  solarwind: ["hum of the sun, hum", "dawn chorus of the sun, chorus", "lion roars of the sun, roar", "storm on the sun, storm"].map((of) => `${of}, solar wind, space, drone, noise`),
};
