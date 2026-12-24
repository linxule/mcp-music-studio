/**
 * @file The engine for a page that has it not inside: 2 MB that a chat would send again for every player.
 * It comes from our Worker, or, if that does not answer, from the npm package of this very version. Both are held to
 * the hash that the page was built with: the browser runs that file, or none.
 */
import { STRUDEL_FILE, STRUDEL_INTEGRITY } from "../generated/strudel-file.js";
import { VERSION } from "../version.js";
import type { Engine, EngineOptions } from "./engine.js";
import { HERE } from "./here.js";

type Create = (options: EngineOptions) => Promise<Engine>;

/** In one piece: a lab's Worker and the dev harness put their own address in its place. */
const OURS = "https://music-studio.linxule.com/engine/";
/** The Worker's own pages frame the player from the host they are on. */
const home = location.pathname.startsWith("/widget/") ? `${location.origin}/engine/` : OURS;
const SOURCES = [home + STRUDEL_FILE, `https://unpkg.com/mcp-music-studio@${VERSION}/dist/engine/${STRUDEL_FILE}`];
/** One that has not answered after this long gets company. It may still win. */
const COMPANY_MS = 5000, PATIENCE_MS = 60_000;

/** A saved page has it inside (src/shared/standalone.ts). */
const here = () => (globalThis as Record<symbol, unknown>)[HERE] as Create | undefined;

/** False when it could not be fetched, or is another than it should be. */
function fetched(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const script = Object.assign(document.createElement("script"), { src, integrity: STRUDEL_INTEGRITY, crossOrigin: "anonymous", async: true });
    const done = (ok: boolean) => () => (script.remove(), resolve(ok));
    script.addEventListener("load", done(true), { once: true });
    script.addEventListener("error", done(false), { once: true });
    document.head.append(script);
  });
}

function fromAnyone(): Promise<Create> {
  return new Promise((resolve, reject) => {
    let asked = 0, failed = 0;
    const next = () => {
      const src = SOURCES[asked++];
      if (src === undefined) return;
      const company = setTimeout(next, COMPANY_MS);
      void fetched(src).then((ok) => {
        clearTimeout(company);
        const create = here();
        if (ok && create) return resolve(create);
        if (++failed === SOURCES.length) reject(new Error(`Strudel could not be fetched, neither from ${SOURCES.map((source) => new URL(source, location.href).hostname).join(" nor from ")}`));
        else if (asked === failed) next();
      });
    };
    // A script that nobody answers for would hold back the page's own `load`, and with it a host that waits for that.
    if (document.readyState === "complete") next();
    else addEventListener("load", next, { once: true });
    setTimeout(() => reject(new Error("Strudel did not come within a minute")), PATIENCE_MS);
  });
}

let coming: Promise<Create> | null = null;
/** Once, whoever asks. After a failure the next to ask tries anew. */
export function strudel(): Promise<Create> {
  const inside = here();
  if (inside) return Promise.resolve(inside);
  return (coming ??= fromAnyone().catch((error: unknown) => {
    coming = null;
    throw error;
  }));
}

export const createEngine: Create = async (options) => (await strudel())(options);
/** Begins, so that it is on its way while the page still waits for its piece. Whoever needs it hears of a failure. */
export const prepare = (): void => void strudel().catch(() => {});
