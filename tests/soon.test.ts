import { afterEach, expect, it, vi } from "vitest";
import { slower, soon } from "./soon.js";

afterEach(() => vi.restoreAllMocks());

function withStall() {
  let offset = 0;
  const realNow = performance.now.bind(performance);
  vi.spyOn(performance, "now").mockImplementation(() => realNow() + offset);
  return (ms: number) => {
    offset += ms;
  };
}

it("measures how much slower this machine is, never below 1", () => {
  const factor = slower();
  expect(Number.isFinite(factor)).toBe(true);
  expect(factor).toBeGreaterThanOrEqual(1);
});

it("lets through what is quick, and hands on what it gives", () => {
  expect(soon(100, () => 7)).toBe(7);
});

it("lets through what was disturbed once", () => {
  const stall = withStall();
  let n = 0;
  const out = soon(200, () => {
    if (n++ === 0) stall(60_000);
    return "ok";
  });
  expect(out).toBe("ok");
  expect(n).toBe(2);
});

it("stops what is slow every time", () => {
  const stall = withStall();
  let tries = 0;
  expect(() =>
    soon(20, () => {
      tries++;
      stall(60_000);
    }),
  ).toThrow();
  expect(tries).toBe(3);
});
