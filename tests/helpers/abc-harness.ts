import fs from "node:fs";

export const readAbcFixture = (name: string): string => fs.readFileSync(new URL(`../fixtures/abc/${name}`, import.meta.url), "utf-8");
