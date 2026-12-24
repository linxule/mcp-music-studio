/**
 * @file A player on a page of its own (src/shared/standalone.ts), with no host around it:
 * a file on somebody's disk. What a host does for a player is done here, by the browser.
 */
import type { App } from "@modelcontextprotocol/ext-apps";
import { base64ToBytes } from "./bytes-to-base64.js";
import { PIECE_ID } from "./shared/standalone.js";

const written = document.getElementById(PIECE_ID);
/** The piece the page was made for, as a tool call's arguments; null inside a host. */
export const alone: Record<string, unknown> | null = written && JSON.parse(written.textContent!);

/** Save a file the way a browser saves anything. */
export function saveFile({ uri = "", mimeType = "application/octet-stream", blob, text = "" }: { uri?: string; mimeType?: string; blob?: string; text?: string }): void {
  const bytes = blob === undefined ? text : base64ToBytes(blob);
  const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = decodeURIComponent(uri.split("/").pop() || "recording");
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** The app then saves files and opens links itself, and is never connected. */
export function beItsOwnHost(app: App): void {
  document.documentElement.dataset.paper = ""; // there is no conversation to be printed on
  app.downloadFile = async ({ contents }) => {
    for (const item of contents) if (item.type === "resource") saveFile(item.resource);
    return {};
  };
  app.openLink = async ({ url }) => {
    window.open(url, "_blank", "noopener");
    return {};
  };
}
