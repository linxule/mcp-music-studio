// Strudel ships no types. What we use of it is `any` here, and typed where we hand it on (engine.ts).
declare module "@strudel/core";
declare module "@strudel/mini";
declare module "@strudel/tonal";
declare module "@strudel/tonal/ireal.mjs";
declare module "@strudel/transpiler";
declare module "@strudel/draw";
declare module "@strudel/edo";
declare module "@strudel/hydra";
declare module "@strudel/webaudio/scope.mjs";
declare module "@strudel/webaudio/spectrum.mjs";
declare module "@strudel/codemirror/*";
declare module "@strudel/midi";
declare module "@strudel/soundfonts/*";
declare module "superdough";
declare module "virtual:superdough" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Superdough = Record<string, any>;
  export function createSuperdough(loaders: import("./loaders").Loaders): Superdough;
}
