/** @file The sheet player as a page of its own, for clients that cannot show it in the conversation. */
import { VERSION } from "../version.js";
import { safeJsonForScript } from "./safe-json.js";

/** The widget looks for this when it starts; with it, there is no host to wait for. */
export const PIECE_ID = "piece";
const PLAYER = `https://cdn.jsdelivr.net/npm/mcp-music-studio@${VERSION}/dist/mcp-app.html`;

const piece = (args: object) => `<script id="${PIECE_ID}" type="application/json">${safeJsonForScript(args)}</script>`;

/** The whole player with the piece in it: one file, which needs the network only for its recorded sounds. */
export const wholePage = (widget: string, args: object): string => widget.replace("</head>", () => `${piece(args)}</head>`);

/** A small page that fetches the player of this release. For HTML that travels in a tool result, where every byte is read by a model. */
export const smallPage = (args: object): string => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Music Studio</title>${piece(args)}</head>
<body><p>Loading the player…</p>
<script>
const piece = document.getElementById("${PIECE_ID}").outerHTML;
fetch("${PLAYER}").then((r) => { if (!r.ok) throw r.status; return r.text(); }).then((page) => {
  document.open(); document.write(page.replace("</head>", () => piece + "</head>")); document.close();
}).catch(() => { document.querySelector("p").textContent = "The player could not be loaded. Check the connection and reload."; });
</script></body>
</html>
`;
