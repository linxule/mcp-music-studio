// The sheet (ABC) widget's studio schemas, injected into createStudioSession.
import {
  setScoreSchema,
  studioScoreArgsSchema as studioScoreArgsJsonSchema,
  studioScoreSettingsSchema as studioScoreSettingsJsonSchema,
} from "./generated/studio-tool-schemas";
import { createValidator } from "./shared/json-schema-validate";
import type { StudioSchemas } from "./studio-session";

export const studioScoreSettingsSchema = createValidator<Record<string, unknown>>(studioScoreSettingsJsonSchema);
export const studioScoreArgsSchema = createValidator<Record<string, unknown>>(studioScoreArgsJsonSchema);
export const scoreStudioSchemas: StudioSchemas = {
  args: studioScoreArgsSchema,
  settings: studioScoreSettingsSchema,
  setToolSchema: setScoreSchema,
};
