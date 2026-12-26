// Projects canonical Zod v4 studio schemas to static JSON Schema (draft-2020-12)
// at build time so neither widget bundles Zod at runtime.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { playSheetInputSchema } from "../src/mcp/play-sheet-schema.ts";
import { MAX_SOURCE_CHARS } from "../src/shared/input-bounds.ts";
import { playLiveInputSchema } from "../src/shared/play-live-schema.ts";
import { STUDIO_SWAP_DEFAULT_QUANTIZE } from "../src/studio-types.ts";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

// --- Internal studio session validators ---

const studioScoreArgs = playSheetInputSchema.strict();

const studioScoreSettings = z.object({
  soundFont: z.enum(["default", "musyngkite", "dry"]).optional(),
  room: z.boolean().optional(),
  instrumentOverride: z.boolean().optional(),
  warp: z.number().min(1).max(1000).optional(),
  loop: z.boolean().optional(),
  instruments: z.record(z.string(), z.string()).optional(),
}).strict();

const studioLiveArgs = playLiveInputSchema.omit({ autoplay: true }).strict();

const studioLiveSettings = z.object({}).strict();

const passage = z.object({
  instanceId: z.string().min(1),
  mode: z.enum(["live", "score"]),
  revision: z.number().int().nonnegative(),
  from: z.number().int().nonnegative(),
  to: z.number().int().nonnegative(),
  text: z.string().max(MAX_SOURCE_CHARS),
}).strict();

const reviewResponse = z.object({
  instanceId: z.string().min(1),
  requestId: z.string().min(1),
  passage,
  explanation: z.string().min(1).max(6000),
}).strict();

const studioCommand = z.object({
  action: z.enum([
    "get", "set", "swap", "play", "stop", "undo",
    "review-start", "review-stage", "review-clear", "review-apply",
  ]),
  instanceId: z.string().min(1).optional(),
  mode: z.enum(["live", "score"]).optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
  args: z.record(z.string(), z.unknown()).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
  replace: z.boolean().optional(),
  quantize: z.number().int().min(0).max(32).optional(),
  requestId: z.string().min(1).optional(),
  question: z.string().max(6000).optional(),
  passage: passage.optional(),
  explanation: z.string().min(1).max(6000).optional(),
  replacement: z.string().max(MAX_SOURCE_CHARS).optional(),
}).strict();

// --- Widget app tool inputSchemas (all 9 tools across live and score modes) ---

const identity = {
  instanceId: z.string().min(1).describe("The instanceId returned by this widget's get-studio-state."),
  mode: z.enum(["live", "score"]).optional(),
};
const revision = z.number().int().nonnegative().describe("The revision returned by the most recent get-studio-state.");
const replace = z.boolean().optional().describe(
  "Replace all source arguments, clearing omitted metadata. Provided score settings replace completely: omitted fields reset to soundFont=default, room=true, instrumentOverride=false, warp=100, loop=false. Omitted settings are always retained. Default false retains omitted metadata and merges provided settings.",
);

const getStudioState = z.object({ ...identity, instanceId: identity.instanceId.optional() }).strict();

const setPattern = studioLiveArgs
  .extend({ ...identity, expectedRevision: revision, settings: studioLiveSettings.optional(), replace })
  .strict();

const swapPattern = z.object({
  ...identity,
  expectedRevision: revision,
  code: studioLiveArgs.shape.code,
  quantize: z.number().int().min(0).max(32).optional()
    .describe(`Cycles per phrase to land on (0–32, default ${STUDIO_SWAP_DEFAULT_QUANTIZE}). Use the phrase length of the music.`),
}).strict();

const setScore = studioScoreArgs
  .extend({ ...identity, expectedRevision: revision, settings: studioScoreSettings.optional(), replace })
  .strict();

const playCurrentMusic = z.object({ ...identity, expectedRevision: revision }).strict();

const stopMusic = z.object(identity).strict();

const undoStudioEdit = z.object({ ...identity, expectedRevision: revision }).strict();

const explainSelection = reviewResponse;

const suggestEdit = reviewResponse.extend({ replacement: z.string().max(MAX_SOURCE_CHARS) }).strict();

export const STUDIO_ZOD_SCHEMAS = {
  studioScoreArgs,
  studioScoreSettings,
  studioLiveArgs,
  studioLiveSettings,
  passage,
  reviewResponse,
  studioCommand,
  getStudioState,
  setPattern,
  swapPattern,
  setScore,
  playCurrentMusic,
  stopMusic,
  undoStudioEdit,
  explainSelection,
  suggestEdit,
};

export function projectStudioSchemas() {
  const projected = {};
  for (const [name, schema] of Object.entries(STUDIO_ZOD_SCHEMAS)) {
    projected[name] = schema["~standard"].jsonSchema.input({ target: "draft-2020-12" });
  }
  return projected;
}

export function renderStudioSchemasModule() {
  const projected = projectStudioSchemas();
  const lines = [
    "// Built by scripts/build-studio-schemas.mjs. Do not edit.",
    'import type { JsonSchema } from "../shared/json-schema-validate";',
    "",
  ];
  for (const [name, jsonSchema] of Object.entries(projected)) {
    lines.push(`export const ${name}Schema: JsonSchema = ${JSON.stringify(jsonSchema)};`);
  }
  lines.push("");
  return lines.join("\n");
}

export function buildStudioSchemas() {
  const target = at("src/generated/studio-tool-schemas.ts");
  const module = renderStudioSchemasModule();
  mkdirSync(dirname(target), { recursive: true });
  const changed = !existsSync(target) || readFileSync(target, "utf8") !== module;
  if (changed) writeFileSync(target, module);
  return { count: Object.keys(STUDIO_ZOD_SCHEMAS).length, bytes: module.length, changed };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { count, bytes, changed } = buildStudioSchemas();
  console.error(`[build-studio-schemas] ${count} schemas (${bytes} chars${changed ? ", updated" : ", unchanged"})`);
}
