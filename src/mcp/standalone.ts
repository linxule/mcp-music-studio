/** @file A player as a page of its own, for clients that cannot show it in the conversation. The player's side is src/alone.ts. */
import { VERSION } from "../version.js";
import { safeJsonForScript } from "../shared/safe-json.js";

/** The widget looks for this when it starts; with it, there is no host to wait for. */
export const PIECE_ID = "piece";
/** The built players, by what they play. */
export const PLAYERS = { score: "mcp-app.html", pattern: "strudel-app.html" } as const;

const piece = (args: object) => `<script id="${PIECE_ID}" type="application/json">${safeJsonForScript(args)}</script>`;

const inlineScript = (script: string) =>
  script ? `<script>${script.replace(/<\/(?=script)/gi, "<\\/")}</script>` : "";

/** The whole player with the piece in it, and any preloaded engine/figure packs: one file, which needs the network only for its sounds. */
export const wholePage = (
  widget: string,
  args: object,
  scripts: string | readonly string[] = "",
): string => {
  const list = typeof scripts === "string" ? [scripts] : scripts;
  const tags = list.map(inlineScript).join("");
  return widget.replace("</head>", () => `${tags}${piece(args)}</head>`);
};

/** A small page that fetches the player of this release. For HTML that travels in a tool result, where every byte is read by a model. */
export const smallPage = (kind: keyof typeof PLAYERS, args: object): string => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Music Studio</title>${piece(args)}</head>
<body><p>Loading the player…</p>
<script>
const piece = document.getElementById("${PIECE_ID}").outerHTML;
fetch("https://cdn.jsdelivr.net/npm/mcp-music-studio@${VERSION}/dist/${PLAYERS[kind]}").then((r) => { if (!r.ok) throw r.status; return r.text(); }).then((page) => {
  document.open(); document.write(page.replace("</head>", () => piece + "</head>")); document.close();
}).catch(() => { document.querySelector("p").textContent = "The player could not be loaded. Check the connection and reload."; });
</script></body>
</html>
`;
