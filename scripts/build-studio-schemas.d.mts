import type { z } from "zod";
import type { JsonSchema } from "../src/shared/json-schema-validate";

export type StudioSchemaName =
  | "studioScoreArgs"
  | "studioScoreSettings"
  | "studioLiveArgs"
  | "studioLiveSettings"
  | "passage"
  | "reviewResponse"
  | "studioCommand"
  | "getStudioState"
  | "setPattern"
  | "swapPattern"
  | "setScore"
  | "playCurrentMusic"
  | "stopMusic"
  | "undoStudioEdit"
  | "explainSelection"
  | "suggestEdit";

export declare const STUDIO_ZOD_SCHEMAS: Record<StudioSchemaName, z.ZodType>;
export declare function projectStudioSchemas(): Record<StudioSchemaName, JsonSchema>;
export declare function renderStudioSchemasModule(): string;
export declare function buildStudioSchemas(): { count: number; bytes: number; changed: boolean };
