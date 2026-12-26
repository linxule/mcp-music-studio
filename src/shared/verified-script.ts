/**
 * @file Fetches a content-addressed, SRI-verified script pack on demand.
 * Racing our hosted Worker against the npm package of this exact version,
 * holding both to the sha384 digest baked in at build time: the browser
 * executes that exact file, or none.
 */

export interface VerifiedScriptSpec {
  readonly file: string;
  readonly integrity: string;
  readonly version: string;
  readonly symbol: symbol;
  readonly label: string;
}

export interface VerifiedScriptLoader<T> {
  load(): Promise<T>;
  prepare(): void;
  peek(): T | undefined;
}

/** In one piece: a lab's Worker and the dev harness put their own address in its place. */
const OURS = "https://music-studio.linxule.com/engine/";
/** One that has not answered after this long gets company. It may still win. */
const COMPANY_MS = 5000;
const PATIENCE_MS = 60_000;

/** False when it could not be fetched, or does not match its sha384 digest. */
function fetched(
  src: string,
  integrity: string,
  activeScripts: Set<HTMLScriptElement>,
): Promise<boolean> {
  return new Promise((resolve) => {
    const script = Object.assign(document.createElement("script"), {
      src,
      integrity,
      crossOrigin: "anonymous",
      async: true,
    });
    activeScripts.add(script);
    const done = (ok: boolean) => () => {
      activeScripts.delete(script);
      script.remove();
      resolve(ok);
    };
    script.addEventListener("load", done(true), { once: true });
    script.addEventListener("error", done(false), { once: true });
    document.head.append(script);
  });
}

export function createVerifiedScriptLoader<T>(spec: VerifiedScriptSpec): VerifiedScriptLoader<T> {
  const peek = (): T | undefined => (globalThis as Record<symbol, unknown>)[spec.symbol] as T | undefined;

  function fromAnyone(): Promise<T> {
    const home = location.pathname.startsWith("/widget/") ? `${location.origin}/engine/` : OURS;
    const sources = [
      home + spec.file,
      `https://unpkg.com/mcp-music-studio@${spec.version}/dist/engine/${spec.file}`,
    ];
    return new Promise((resolve, reject) => {
      let asked = 0;
      let failed = 0;
      let settled = false;
      const activeScripts = new Set<HTMLScriptElement>();
      const timers = new Set<ReturnType<typeof setTimeout>>();
      let loadListener: (() => void) | null = null;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(patience);
        for (const t of timers) clearTimeout(t);
        timers.clear();
        if (loadListener && typeof removeEventListener === "function") {
          removeEventListener("load", loadListener);
        }
        loadListener = null;
        for (const script of activeScripts) script.remove();
        activeScripts.clear();
        fn();
      };
      const next = () => {
        if (settled) return;
        const src = sources[asked++];
        if (src === undefined) return;
        const company = setTimeout(() => {
          timers.delete(company);
          next();
        }, COMPANY_MS);
        timers.add(company);
        void fetched(src, spec.integrity, activeScripts).then((ok) => {
          clearTimeout(company);
          timers.delete(company);
          const value = peek();
          if (ok && value !== undefined) return finish(() => resolve(value));
          if (++failed === sources.length) {
            finish(() =>
              reject(
                new Error(
                  `${spec.label} could not be fetched, neither from ${sources.map((source) => new URL(source, location.href).hostname).join(" nor from ")}`,
                ),
              ),
            );
          } else if (asked === failed) {
            next();
          }
        });
      };
      // A script that nobody answers for would hold back the page's own `load`, and with it a host that waits for that.
      if (document.readyState === "complete") next();
      else {
        loadListener = next;
        addEventListener("load", next, { once: true });
      }
      const patience = setTimeout(
        () => finish(() => reject(new Error(`${spec.label} did not come within a minute`))),
        PATIENCE_MS,
      );
    });
  }

  let coming: Promise<T> | null = null;
  /** Once, whoever asks. After a failure the next to ask tries anew. */
  function load(): Promise<T> {
    const inside = peek();
    if (inside !== undefined) return Promise.resolve(inside);
    return (coming ??= fromAnyone().catch((error: unknown) => {
      coming = null;
      throw error;
    }));
  }

  /** Begins, so that it is on its way while the page still waits for its piece. Whoever needs it hears of a failure. */
  const prepare = (): void => {
    void load().catch(() => {});
  };

  return { load, prepare, peek };
}
