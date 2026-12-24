import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig(({ mode }) => {
  const lab = mode === "lab";
  const name = lab ? "mcp-music-studio-lab" : "mcp-music-studio";
  const limit = (namespace: string, count: number) =>
    bindings.rateLimit({ namespace, simple: { limit: count, period: 60 } });

  return {
    worker: {
      name,
      entrypoint: "src/entry.ts",
      compatibilityDate: "2025-04-01",
      compatibilityFlags: ["nodejs_compat"],
      workersDev: true,
      domains: lab ? [] : ["music-studio.linxule.com"],
      observability: { enabled: true },
      // A third of the usual. Everything here answers in a moment, and whatever does not keeps others waiting in the same process.
      limits: { cpuMs: 10_000 },
      env: {
        // Monthly ceiling on new voice synthesis; lab has its own budget object.
        VOICE_BUDGET_USD_PER_MONTH: bindings.text(lab ? "2" : "10"),
        ANALYTICS: bindings.analyticsEngineDataset({ name: lab ? "music_studio_usage_lab" : "music_studio_usage" }),
        DOCS_CACHE: bindings.kv({ id: "6de1f566d9b241eb9ccd1285e14b812c" }),
        JAM: bindings.durableObject({ worker: name, exportName: "JamSession" }),
        VOICE_BUDGET: bindings.durableObject({ worker: name, exportName: "VoiceBudget" }),
        AI: bindings.ai({ dev: { remote: true } }),
        TTS_IP_LIMITER: limit("7101", 12),
        TTS_GLOBAL_LIMITER: limit("7102", 240),
        TTS_PRERENDER_LIMITER: limit("7105", 60),
        SESSION_NEW_LIMITER: limit("7103", 60),
        SESSION_EVENTS_LIMITER: limit("7104", 240),
      },
      exports: {
        // The v2 migration retired this class; never resurrect its namespace.
        MusicStudioMCP: exports.durableObject({ state: "deleted" }),
        JamSession: exports.durableObject({ storage: "sqlite" }),
        VoiceBudget: exports.durableObject({ storage: "sqlite" }),
      },
    },
  };
});
