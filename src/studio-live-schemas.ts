// The live (Strudel) widget's studio schemas, injected into createStudioSession.
import {
  setPatternSchema,
  studioLiveArgsSchema as studioLiveArgsJsonSchema,
  studioLiveSettingsSchema as studioLiveSettingsJsonSchema,
  swapPatternSchema,
} from "./generated/studio-tool-schemas";
import { createValidator } from "./shared/json-schema-validate";
import type { StudioSchemas } from "./studio-session";

export const studioLiveSettingsSchema = createValidator<Record<string, unknown>>(studioLiveSettingsJsonSchema);
export const studioPatternArgsSchema = createValidator<Record<string, unknown>>(studioLiveArgsJsonSchema);
const studioPatternCodeSchema = createValidator<string>(studioLiveArgsJsonSchema.properties!.code!);
export const liveStudioSchemas: StudioSchemas = {
  args: studioPatternArgsSchema,
  settings: studioLiveSettingsSchema,
  code: studioPatternCodeSchema,
  setToolSchema: setPatternSchema,
  swapToolSchema: swapPatternSchema,
};
