/** @file What a tool was given and has no place for. Dropped in silence, a tempo under another name plays at the wrong one. */
import type { CallToolResult } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { quoted } from "./theirs.js";

/** What a model calls something that has another name here. The two play tools differ in the tempo. */
const MEANT: Record<string, string> = { bpm: "tempo", tempo: "bpm", instruments: "instrument" };

/** What `schema` has a place for, and a line about the rest. `instead`: where else a thing belongs. */
export function sorted<S extends z.ZodObject>(schema: S, given: Record<string, unknown>, instead: Record<string, string> = {}): { known: z.infer<S>; left: string | null } {
  const has = (name: string) => Object.hasOwn(schema.shape, name), strays = Object.keys(given).filter((name) => !has(name)).slice(0, 4);
  const says = strays.map((name) => {
    const meant = Object.hasOwn(MEANT, name) ? MEANT[name]! : "", hint = Object.hasOwn(instead, name) ? instead[name]! : has(meant) ? `here it is ${meant}` : "";
    return `${quoted(name, 40)}${hint && ` (${hint})`}`;
  });
  return {
    known: Object.fromEntries(Object.entries(given).filter(([name]) => has(name))) as z.infer<S>,
    left: says.length ? `Left out, because this tool has no such argument: ${says.join(", ")}.` : null,
  };
}

export const withLine = (result: CallToolResult, line: string | null): CallToolResult => (line ? { ...result, content: [...result.content, { type: "text", text: line }] } : result);

/** A tool that says what it has left out. Its schema has to be registered `.loose()`, or nobody hears of it. */
export const answering = <S extends z.ZodObject>(schema: S, handler: (args: z.infer<S>) => Promise<CallToolResult>, instead?: Record<string, string>) => async (given: Record<string, unknown>): Promise<CallToolResult> => {
  const { known, left } = sorted(schema, given, instead);
  return withLine(await handler(known), left);
};
