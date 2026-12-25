/**
 * @file Asks another process what a pattern plays. The server itself never runs one: the process does
 * (strudel-validate-host.ts starts and ends it), and in there the pattern runs in QuickJS
 * (src/sealed/seal.ts). It is started when it is first needed and kept, so only the first answer of
 * a server's life waits for Strudel to be loaded.
 */
export type {
  StrudelValidation,
  StrudelValidationError,
  ValidateOptions,
} from "../shared/strudel-validation-types.js";

import type { StrudelValidation, ValidateOptions } from "../shared/strudel-validation-types.js";

/**
 * Evaluate `code` out of process and report what it does.
 *
 * Never throws, never blocks the event loop, and always answers within roughly
 * `timeoutMs`: a broken, hostile or non-terminating pattern is a result, not an
 * exception.
 *
 * The host is loaded when it is first asked, so that importing this file costs nothing.
 */
export async function validateStrudelCode(
  code: string,
  options: ValidateOptions = {},
): Promise<StrudelValidation> {
  const { validateStrudelIsolated } = await import("./strudel-validate-host.js");
  return validateStrudelIsolated(code, options);
}

/**
 * Kill the warm validation child, if one is running.
 *
 * The host also registers a `process.on("exit")` hook, so this is only needed
 * where a process wants to stop the child without exiting (tests, a server
 * shutting a transport down).
 */
export async function shutdownStrudelValidation(): Promise<void> {
  const { shutdownStrudelValidator } = await import("./strudel-validate-host.js");
  shutdownStrudelValidator();
}
