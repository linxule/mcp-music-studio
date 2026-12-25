// Ambient declarations for test-only imports: raw Worker assets, Cloudflare
// bindings (structural, avoiding DOM lib collisions), and .mjs script helpers.
// Also mapped via libReplacement for @typescript/lib-es2017/sharedmemory so
// Node/Vitest/workerd Response & Blob constructors accept Uint8Array values
// without editing worker/src/*.ts, while keeping SharedArrayBuffer & Atomics.

interface SharedArrayBuffer {
  readonly byteLength: number;
  slice(begin?: number, end?: number): SharedArrayBuffer;
  readonly [Symbol.toStringTag]: "SharedArrayBuffer";
}

interface SharedArrayBufferConstructor {
  readonly prototype: SharedArrayBuffer;
  new (byteLength?: number): SharedArrayBuffer;
  readonly [Symbol.species]: SharedArrayBufferConstructor;
}
declare var SharedArrayBuffer: SharedArrayBufferConstructor;

interface Atomics {
  readonly [Symbol.toStringTag]: "Atomics";
}
declare var Atomics: Atomics;

declare module "*.html" {
  const content: string;
  export default content;
}

declare module "*.txt" {
  const text: string;
  export default text;
}

declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}

// Minimal Cloudflare Worker binding interfaces used by worker/src/* when
// imported under DOM + ESNext libs in Node/Vitest tests.
interface AnalyticsEngineDataset {
  writeDataPoint(event?: {
    blobs?: string[];
    doubles?: number[];
    indexes?: string[];
  }): void;
}

interface KVNamespace {
  get(key: string, type?: "text"): Promise<string | null>;
  get(key: string, type: "arrayBuffer"): Promise<ArrayBuffer | null>;
  get<ExpectedValue = unknown>(key: string, type: "json"): Promise<ExpectedValue | null>;
  get(key: string, type: "stream"): Promise<ReadableStream | null>;
  put(
    key: string,
    value: string | ArrayBuffer | ArrayBufferView | ReadableStream,
    options?: { expiration?: number; expirationTtl?: number; metadata?: unknown },
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

interface DurableObjectId {
  toString(): string;
  equals(other: DurableObjectId): boolean;
  readonly name?: string;
}

interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface DurableObjectStub extends Fetcher {
  readonly id: DurableObjectId;
  readonly name?: string;
}

interface DurableObjectNamespace {
  newUniqueId(options?: { jurisdiction?: string }): DurableObjectId;
  idFromName(name: string): DurableObjectId;
  idFromString(id: string): DurableObjectId;
  get(id: DurableObjectId, options?: { locationHint?: string }): DurableObjectStub;
}

interface DurableObjectStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  get<T = unknown>(keys: string[]): Promise<Map<string, T>>;
  put<T>(key: string, value: T): Promise<void>;
  put<T>(entries: Record<string, T>): Promise<void>;
  delete(key: string): Promise<boolean>;
  delete(keys: string[]): Promise<number>;
  deleteAll(): Promise<void>;
  getAlarm(): Promise<number | null>;
  setAlarm(scheduledTime: number | Date): Promise<void>;
  deleteAlarm(): Promise<void>;
}

interface DurableObjectState {
  readonly id: DurableObjectId;
  readonly storage: DurableObjectStorage;
  waitUntil(promise: Promise<unknown>): void;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

interface DurableObject {
  fetch?(request: Request): Response | Promise<Response>;
  alarm?(): void | Promise<void>;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

interface ExportedHandler<Env = unknown> {
  fetch?(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response>;
}

interface Ai {
  run(
    model: string,
    inputs: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<unknown>;
}

// Script .mjs modules imported directly by unit tests.
declare module "*/scripts/lib/glsl.mjs" {
  export function squeezed(text: string): string;
  export function squeezeAll(code: string): string;
  export function shaders(): import("vite").Plugin;
}

declare module "*/scripts/lib/strudel.mjs" {
  export function strudel(root: string): {
    name: string;
    enforce: "pre";
    api: { inside: Set<string> };
    resolveId(source: string): string | null;
    load(id: string): Promise<string | null>;
  };
}

declare module "*/scripts/lib/strudel-says.mjs" {
  export function strudelSays(root: string): Promise<{
    sounds: string[];
    scales: string[];
  }>;
  export function strudelLists(root: string): Promise<{
    sounds: string;
    scales: string;
  }>;
}

declare module "*/scripts/lib/sealed-limits.mjs" {
  export const ENDLESS: Record<string, string>;
  export const TOO_MUCH: Record<string, string>;
  export const SHORT: Record<string, string>;
  export const LOUD: Record<string, string>;
  export const SPOILING: Record<string, string>;
  export interface SealedAnswer {
    ok: boolean;
    error?: unknown;
    reading?: string;
  }
  export type SealedRunner = (
    kind: string,
    name: string,
    code: string,
    holds?: (said: SealedAnswer, words: string) => void,
  ) => Promise<void>;
  export type SealedChecker = (truth: unknown, says: string) => void;
  export function limits(
    validate: (code: string) => Promise<SealedAnswer> | SealedAnswer,
    check: SealedChecker,
    cost?: (label: string, ms: number, said: SealedAnswer) => void,
    more?: ((run: SealedRunner, check: SealedChecker) => Promise<void> | void) | null,
  ): Promise<void>;
}

declare module "*/scripts/sounds/checked.mjs" {
  export function sumOf(folder: string, files: string[]): string;
  export function checked(): string;
}

declare module "*/scripts/lib/usage-format.mjs" {
  export const VOICE_MODEL: string;
  export const SCRIPT_NAME: string;
  export const VOICE_USD_PER_CHAR: number;
  export const FREE_NEURONS_PER_DAY: number;
  export const MAX_DAYS: number;
  export const USAGE_HELP: string;

  export function parseUsageArgs(argv: string[]): {
    days: number;
    json: boolean;
    help: boolean;
  };

  export function reportWindow(
    days: number,
    now?: Date,
  ): {
    start: string;
    end: string;
    dates: string[];
  };

  export interface AiGroupRow {
    dimensions: {
      date: string;
      modelId?: string;
      costMetricName1?: string;
    };
    count?: number | string | null;
    sum?: {
      totalNeurons?: number | string | null;
      totalCostMetricValue1?: number | string | null;
    } | null;
  }

  export interface AiDaySummary {
    date: string;
    voiceRequests: number;
    voiceNeurons: number;
    voiceChars: number;
    allRequests: number;
    allNeurons: number;
    voiceListUsd: number;
    freeShare: number;
  }

  export interface AiModelSummary {
    model: string;
    requests: number;
    neurons: number;
  }

  export function shapeAi(
    dates: string[],
    groups: AiGroupRow[],
  ): {
    days: AiDaySummary[];
    models: AiModelSummary[];
  };

  export interface WorkerGroupRow {
    dimensions: { date: string };
    sum?: {
      requests?: number | string | null;
      errors?: number | string | null;
      duration?: number | string | null;
    } | null;
    quantiles?: {
      cpuTimeP50?: number | string | null;
      cpuTimeP99?: number | string | null;
    } | null;
  }

  export interface WorkerDaySummary {
    date: string;
    requests: number;
    errors: number;
    cpuP50Ms: number | null;
    cpuP99Ms: number | null;
    gbSeconds: number;
  }

  export function shapeWorker(
    dates: string[],
    groups: WorkerGroupRow[],
  ): WorkerDaySummary[];

  export interface DurableObjectGroupRow {
    dimensions: { date: string; namespaceId: string };
    sum?: {
      activeTime?: number | string | null;
      duration?: number | string | null;
    } | null;
  }

  export interface DurableObjectDaySummary {
    date: string;
    byClass: Record<string, { activeHours: number; gbSeconds: number }>;
  }

  export function shapeDurableObjects(
    dates: string[],
    groups: DurableObjectGroupRow[],
    classes: Record<string, string>,
  ): {
    classes: string[];
    days: DurableObjectDaySummary[];
  };

  export interface AnalyticsRow {
    day: string;
    blob1: string;
    blob2: string;
    n?: number | string | null;
    chars?: number | string | null;
  }

  export interface AnalyticsDaySummary {
    date: string;
    sessionsNew: number;
    sessionsLimited: number;
    ttsHit: number;
    ttsMiss: number;
    ttsMissChars: number;
    ttsPrerender: number;
    ttsPrerenderChars: number;
    ttsInflightTimeout: number;
    ttsWordsMiss: number;
    ttsRefused: number;
    toolCalls: number;
  }

  export function shapeAnalytics(
    dates: string[],
    rows: AnalyticsRow[],
  ): {
    days: AnalyticsDaySummary[];
    tools: Array<{ tool: string; calls: number }>;
  };

  export function isTokenShape(token: unknown): boolean;
  export function redact(message: unknown, token?: string | null): string;
  export function wranglerConfigCandidates(opts: {
    home: string;
    env?: Record<string, string | undefined>;
    platform: string;
  }): string[];

  export function fmtInt(n: number | null | undefined): string;
  export function fmtNum(n: number | null | undefined, digits?: number): string;
  export function fmtPct(share: number | null | undefined): string;
  export function fmtUsd(n: number | null | undefined): string;
  export function table(headers: string[], rows: Array<Array<string | number | null | undefined>>): string;

  export interface UsageReport {
    window: { start?: string; end?: string; dates: string[] };
    workersAi: { days: AiDaySummary[]; models: AiModelSummary[]; error?: never } | { error: string };
    worker: (WorkerDaySummary[] & { error?: never }) | { error: string };
    durableObjects:
      | { scope: string; classes: string[]; days: DurableObjectDaySummary[]; error?: never }
      | { error: string };
    voiceBudget:
      | {
          month: string;
          spentUsd: number;
          budgetUsd: number;
          today: string;
          spentTodayUsd: number;
          todayCapUsd: number;
          error?: never;
        }
      | { error: string };
    analyticsEngine:
      | {
          dataset: string;
          days: AnalyticsDaySummary[];
          tools: Array<{ tool: string; calls: number }>;
          error?: never;
        }
      | { error: string };
    notes?: string[];
  }

  export function renderUsage(report: UsageReport): string;
}
