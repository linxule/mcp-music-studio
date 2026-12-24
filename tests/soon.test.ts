import { expect, it } from "vitest"; import { soon } from "./soon.js";
const busy = (ms: number) => { const end = performance.now() + ms; while (performance.now() < end); };
it("lets through what is quick, and hands on what it gives", () => expect(soon(100, () => 7)).toBe(7));
it("lets through what was disturbed once", () => { let n = 0; soon(50, () => { if (n++ === 0) busy(900); }); expect(n).toBe(2); });
it("stops what is slow every time", () => expect(() => soon(20, () => busy(900))).toThrow());
