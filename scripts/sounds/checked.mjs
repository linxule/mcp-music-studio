/** Which files of the shelf were decoded and found well by check.py: one sum over the sums of all of them. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const sumOf = (folder, files) => `${sha256(files.toSorted().map((file) => `${sha256(readFileSync(join(folder, file)))}  ${file}\n`).join(""))}  ${files.length} files\n`;
export const checked = () => readFileSync(new URL("../../worker/static-sounds.checked", import.meta.url), "utf8");
