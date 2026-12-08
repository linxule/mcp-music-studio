import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

interface TheoremResult {
  id: string;
  suite: string;
  name: string;
  logic: string;
  preconditionSat: boolean;
  negatedSafetyUnsat: boolean;
  durationMs: number;
  details: string;
  status: "PROVED" | "FAILED";
}

interface WitnessResult {
  id: string;
  suite: string;
  name: string;
  logic: string;
  sat: boolean;
  durationMs: number;
  model: Record<string, unknown>;
  status: "WITNESSED" | "FAILED";
}

interface ProveReport {
  theorems: TheoremResult[];
  witnesses: WitnessResult[];
  allProved: boolean;
  totalDurationMs: number;
}

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function hasUvInPath(): boolean {
  const probe = spawnSync("uv", ["--version"], { encoding: "utf8" });
  return !(probe.error && (probe.error as NodeJS.ErrnoException).code === "ENOENT");
}

const uvAvailable = hasUvInPath();
const proveRequired = process.env.PROVE_REQUIRED === "1";
const skipZ3 = process.env.SKIP_Z3_PROVE === "1" || (!uvAvailable && !proveRequired);

describe("formal SMT invariants (Z3 via uv)", () => {
  it.skipIf(skipZ3)(
    "proves all formal invariants non-vacuously and synthesizes pre-fix witnesses",
    () => {
      if (proveRequired && !uvAvailable) {
        throw new Error("PROVE_REQUIRED=1 is set, but uv is not installed in PATH");
      }
      const res = spawnSync(
        "uv",
        ["run", "--with", "z3-solver==5.5.0", "python3", "scripts/prove-invariants.py", "--json"],
        { cwd: repoRoot, encoding: "utf8", timeout: 60_000 },
      );

      if (res.error) throw res.error;
      expect(res.status, `prove-invariants.py stderr:\n${res.stderr}`).toBe(0);

      const report = JSON.parse(res.stdout) as ProveReport;
      expect(report.allProved).toBe(true);
      expect(report.theorems.length).toBeGreaterThanOrEqual(12);
      expect(report.witnesses.length).toBeGreaterThanOrEqual(1);

      for (const theorem of report.theorems) {
        expect(theorem.preconditionSat, `${theorem.id} preconditionSat`).toBe(true);
        expect(theorem.negatedSafetyUnsat, `${theorem.id} negatedSafetyUnsat`).toBe(true);
        expect(theorem.status, `${theorem.id} status`).toBe("PROVED");
      }

      for (const witness of report.witnesses) {
        expect(witness.sat, `${witness.id} sat`).toBe(true);
        expect(witness.status, `${witness.id} status`).toBe("WITNESSED");
      }

      const suites = new Set(report.theorems.map((t) => t.suite));
      expect(suites).toEqual(
        new Set([
          "VoiceBudget",
          "IsoBehind",
          "Splice",
          "RememberStore",
          "RecordingExport",
          "ShareBounds",
        ]),
      );
    },
    60_000,
  );
});
