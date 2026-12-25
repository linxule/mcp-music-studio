/**
 * @file A process whose only work is to say what patterns play. The pattern runs in QuickJS in here
 * (src/sealed/seal.ts), which is the first wall; this process is the second. It has no environment,
 * and whoever started it (strudel-validate-host.ts) ends it when it does not answer in time.
 *
 * One request at a time, and all of it JSON:
 *
 *   child → host   { type: "ready" }                     once, when everything is loaded
 *   host  → child  { id, code, options }
 *   child → host   { id, result: StrudelValidation }
 */
import variant from "@jitl/quickjs-wasmfile-release-sync";
import { readFileSync } from "node:fs";
import { sealedReader } from "./reader.js";
import type { StrudelValidation, ValidateRequest } from "../shared/strudel-validation-types.js";
import { quoted } from "../shared/theirs.js";

const isRequest = (message: unknown): message is ValidateRequest =>
  typeof (message as ValidateRequest | undefined)?.id === "number" && typeof (message as ValidateRequest).code === "string";
const send = (message: { type: "ready" } | { id: number; result: StrudelValidation }): void => {
  // Without somebody to tell there is nothing to do here.
  if (!process.send) process.exit(2);
  process.send(message);
};

// Both lie beside this file in dist/ (scripts/build-sealed.mjs).
const beside = (name: string) => readFileSync(new URL(name, import.meta.url));
const reader = sealedReader({ variant, wasm: new WebAssembly.Module(beside("./quickjs.wasm")), script: beside("./sealed.txt").toString("utf8") });

process.on("message", (message: unknown) => {
  if (!isRequest(message)) return;
  const { id, code, options } = message;
  void reader.validate(code, options ?? {}).then(
    (result) => send({ id, result }),
    (error: unknown) => send({ id, result: { ok: true, unread: `the reader failed: ${quoted(String(error))}` } }),
  );
});
// Whoever started this has gone.
process.on("disconnect", () => process.exit(0));

await reader.ready();
send({ type: "ready" });
