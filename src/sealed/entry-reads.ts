/** @file The world beside it, from where the pattern is looked at: text in, text out. */
import "./world-reads.js";
import { intact } from "./intact.js";
import { reads } from "./reads.js";
import type { Ways } from "./runs.js";

/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
(globalThis as any).sealed = {
  /** `it`: what the other world has laid out, before any pattern was there. */
  look({ looks, held, ask, was, missed, language }: Ways & { missed(): string | null; language: object[] }) {
    let changed: () => string | null = () => null;
    const { begin, answer, stretch } = reads({ looks: { ...looks }, held, ask, was }, () => changed(), missed);
    return {
      /** Strudel is all there, and has put its own names among those of the language. From here on nothing in it may change. */
      settle(): void { changed = intact([...Array(language.length).keys()].map((i) => language[i]!)); },
      begin: (asked: string): void => begin(JSON.parse(asked)), answer, stretch: (ask: string): string => stretch(JSON.parse(ask)),
    };
  },
};
