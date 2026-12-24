import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import worker, { createMusicServer } from "../../worker/src/index";
import { JamSession, type SessionStorage } from "../../worker/src/session-do";
import { VoiceBudget } from "../../worker/src/voice-budget-do";

export const WORKER_ORIGIN = "https://music-studio.linxule.com";

export function createWaitCtx() {
  const waits: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => void waits.push(p),
    passThroughOnException: () => {},
  } as never;
  return {
    ctx,
    waits,
    flush: () => Promise.all(waits.splice(0)),
  };
}

export const NOOP_CTX = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as never;

export function callWorker(
  path: string,
  init?: RequestInit,
  env: unknown = {},
  ctx: ExecutionContext = NOOP_CTX,
) {
  return worker.fetch(new Request(`${WORKER_ORIGIN}${path}`, init), env as never, ctx);
}

export function fakeKv(seed: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>(Object.entries(seed));
  const puts: { key: string; value: unknown; options?: { expirationTtl?: number } }[] = [];
  const binding = {
    get: async (key: string, type?: string) => {
      const v = store.get(key);
      if (v === undefined) return null;
      return type === "arrayBuffer" && v instanceof Uint8Array ? v.slice().buffer : v;
    },
    put: async (
      key: string,
      value: unknown,
      options?: { expirationTtl?: number },
    ) => {
      store.set(key, value);
      puts.push({ key, value, options });
    },
  };
  return { store, puts, binding, get: binding.get, put: binding.put };
}

export function fakeDoStorage(): SessionStorage & {
  store: Map<string, unknown>;
  alarm: number | null;
} {
  const store = new Map<string, unknown>();
  let alarm: number | null = null;
  return {
    store,
    get alarm() {
      return alarm;
    },
    get: async <T>(k: string) => structuredClone(store.get(k)) as T | undefined,
    put: async (k: string, v: unknown) => void store.set(k, structuredClone(v)),
    deleteAll: async () => void store.clear(),
    setAlarm: async (t: number) => void (alarm = t),
    getAlarm: async () => alarm,
  };
}

export function fakeDoState() {
  const storage = fakeDoStorage();
  return {
    store: storage.store,
    storage,
    get alarm() {
      return storage.alarm;
    },
  };
}

export function fakeAi(bytes = new Uint8Array([0xff, 0xfb, 0x90, 0x44])) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  return {
    calls,
    run: async (model: string, input: Record<string, unknown>) => {
      calls.push([model, input]);
      return new ReadableStream({
        start(c) {
          c.enqueue(bytes);
          c.close();
        },
      });
    },
  };
}

export function fakeLimiter(budget: number) {
  const used = new Map<string, number>();
  return {
    used,
    limit: async ({ key }: { key: string }) => {
      const n = (used.get(key) ?? 0) + 1;
      used.set(key, n);
      return { success: n <= budget };
    },
  };
}

export function fakeBudgetNs(
  now = () => new Date("2026-10-04T12:00:00Z"),
  waitMs?: number,
) {
  // An object for each name, as there are: the month's is "global".
  const objects = new Map<string, { state: ReturnType<typeof fakeDoState>; instance: VoiceBudget }>();
  const made = (state = fakeDoState()) => ({ state, instance: new VoiceBudget(state, undefined, now, waitMs) });
  const at = (name: string) => objects.get(name) ?? objects.set(name, made()).get(name)!;
  const calls: string[] = [];
  return {
    calls,
    ...at("global"),
    at,
    /** What was only in their memory is gone, as after a while without a call. */
    forget: () => objects.forEach(({ state }, name) => objects.set(name, made(state))),
    ns: {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        fetch: (input: string, init?: RequestInit) => {
          calls.push(new URL(input).pathname);
          return at(name).instance.fetch(new Request(input, init));
        },
      }),
    },
  };
}

export function fakeJamNs() {
  const objects = new Map<string, JamSession>();
  const obj = (id: string) => {
    if (!objects.has(id)) objects.set(id, new JamSession({ storage: fakeDoStorage() }));
    return objects.get(id)!;
  };
  return {
    obj,
    binding: {
      idFromName: (name: string) => name,
      get: (id: string) => ({
        fetch: (input: string, init?: RequestInit) => obj(id).fetch(new Request(input, init)),
      }),
    },
  };
}

export function strudelInit<T = { code: string; autoplay?: boolean; [k: string]: unknown }>(
  html: string,
): T {
  const match = html.match(
    /<script type="application\/json" id="init-data">([\s\S]*?)<\/script>/,
  );
  if (!match) throw new Error("no init-data script block in the page");
  return JSON.parse(match[1]!);
}

export async function connectWorkerMcp(env: Record<string, unknown> = {}) {
  const server = createMusicServer(env as never);
  const client = new Client({ name: "test", version: "1.0.0" });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(c), server.connect(s)]);
  return {
    client,
    server,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}
