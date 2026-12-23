/**
 * @file Saves a page to disk and opens it: the Node-only half of the browser render mode.
 *
 * Kept apart from the pages themselves (src/strudel-browser-fallback.ts,
 * src/shared/standalone.ts), which the Worker uses too and must stay free of Node.
 */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  generateStrudelPlayerHtml,
  type StrudelPlayerOptions,
} from "./strudel-browser-fallback.js";

function defaultOutputDir(): string {
  return path.join(os.homedir(), "Desktop", "mcp-music-studio");
}

/** Open the file in the platform's default browser (best effort, non-fatal). */
function launch(filepath: string): void {
  // Use execFile with an argv array so no shell parses the path.
  const openErr = (err: Error | null) => {
    if (err) console.error("Failed to open browser:", err.message);
  };
  if (process.platform === "darwin") execFile("open", [filepath], openErr);
  else if (process.platform === "win32")
    execFile("cmd", ["/c", "start", "", filepath], openErr);
  else execFile("xdg-open", [filepath], openErr);
}

async function writeAndOpen(
  html: string,
  stem: string,
  outputDir?: string,
): Promise<string> {
  const dir = outputDir ?? defaultOutputDir();
  await fs.mkdir(dir, { recursive: true });

  const filepath = path.join(dir, `${stem}-${randomUUID()}.html`);
  await fs.writeFile(filepath, html, "utf-8");
  launch(filepath);
  return filepath;
}

export async function openPageInBrowser(html: string, outputDir?: string): Promise<string> {
  return writeAndOpen(html, "player", outputDir);
}

export async function openStrudelInBrowser(
  options: StrudelPlayerOptions,
  outputDir?: string,
): Promise<string> {
  return writeAndOpen(generateStrudelPlayerHtml(options), "strudel", outputDir);
}
