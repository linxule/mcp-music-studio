/** @file `/film` and `/film/zh`: the film, to be seen where one is and not downloaded first. */
import filmHtml from "../../dist/film.html";

const REPO = "https://github.com/linxule/mcp-music-studio", RELEASES = `${REPO}/releases/download`;

/** What differs from one language to the other. The title is what the film itself says at its loudest. */
const PAGES: Record<string, Record<string, string>> = {
  "/film": {
    LANG: "en", TITLE: "Everybody. Loud.", NAME: "Music Studio: Everybody. Loud.",
    LINE: "Ask for music in a chat, and a band comes to play it.",
    STARTS: "Put it in your chat", START: "/#connect",
    FILM: "/films/1/music-studio.mp4", POSTER: "/films/1/music-studio.jpg", SHAPE: "wide", WIDE: "1920", HIGH: "1080",
    WHOLE: `${RELEASES}/v0.16.0/music-studio-0.16.mp4`, WHOLE_NAME: "the film in full size, 72 MB",
    TROUBLE: "The film did not come. GitHub has it too:",
    OTHER: "/film/zh", OTHER_LANG: "zh-Hans", OTHER_NAME: "简体中文",
  },
  "/film/zh": {
    LANG: "zh-Hans", TITLE: "全员上，来个响的。", NAME: "Music Studio：全员上，来个响的。",
    LINE: "在聊天里点一段音乐，就来一支乐队为你演奏。",
    STARTS: "快速开始", START: `${REPO}/blob/main/README.zh-CN.md#快速开始`,
    FILM: "/films/1/music-studio-zh.mp4", POSTER: "/films/1/music-studio-zh.jpg", SHAPE: "tall", WIDE: "1080", HIGH: "1440",
    WHOLE: `${RELEASES}/v0.16.0/music-studio-0.16-zh.mp4`, WHOLE_NAME: "原片下载，55 MB",
    TROUBLE: "短片没有加载出来。GitHub 上也有：",
    OTHER: "/film", OTHER_LANG: "en", OTHER_NAME: "English",
  },
};

export function filmPage(path: string): string | undefined {
  const words = PAGES[path];
  return words && filmHtml.replace(/__([A-Z_]+?)__/g, (_, name: string) => (name === "PATH" ? path : words[name]!));
}

/** The two films are files of a GitHub release of their own, and nothing else is fetched from here. */
const FILES: Record<string, string> = {
  "/films/1/music-studio.mp4": `${RELEASES}/films-1/music-studio.mp4`,
  "/films/1/music-studio-zh.mp4": `${RELEASES}/films-1/music-studio-zh.mp4`,
};

/**
 * Passes a film on from GitHub, which sends it as a file to download, from an address that is good for half an hour.
 * A static file of ours would come whole each time (200, never 206), and nobody could go to a place in it.
 */
export async function filmFile(request: Request, path: string): Promise<Response | undefined> {
  const file = FILES[path];
  if (!file) return undefined;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  // GitHub answers 501 to every other kind of range ("the last 500", two at once, backwards). Whoever asks for one gets the whole film, as the standard has it for a range one does not know.
  const [range, from, to] = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "") ?? [];
  const wanted = range && (!to || Number(to) >= Number(from)) ? { range } : undefined;
  const stop = new AbortController(), late = setTimeout(() => stop.abort(), 10_000);
  // Past Cloudflare's cache, which would take the range away and could keep GitHub's redirect for longer than its address works.
  const answer = await fetch(file, { method: request.method, headers: wanted, redirect: "follow", cache: "no-store", signal: stop.signal }).catch(() => undefined);
  clearTimeout(late);
  // It is kept for a year. So a page about some trouble must not pass for the film, nor another part for the one that was asked for.
  const comes = /octet-stream|^video\//.test(answer?.headers.get("content-type") ?? ""), part = wanted && answer?.headers.get("content-range")?.startsWith(`bytes ${Number(from)}-`);
  if (!answer || !(answer.status === 416 || (comes && (answer.status === 200 || (answer.status === 206 && part))))) {
    await answer?.body?.cancel();
    return new Response("The film did not come", { status: 502, headers: { "cache-control": "no-store" } });
  }
  const headers = new Headers({ "content-type": "video/mp4", "x-content-type-options": "nosniff", "accept-ranges": "bytes" }), beyond = answer.status === 416;
  headers.set("cache-control", beyond ? "no-store" : "public, max-age=31536000, immutable");
  for (const name of beyond ? ["content-range"] : ["content-range", "content-length", "etag"]) if (answer.headers.has(name)) headers.set(name, answer.headers.get(name)!);
  if (beyond) await answer.body?.cancel();
  return new Response(beyond ? null : answer.body, { status: answer.status, headers });
}
