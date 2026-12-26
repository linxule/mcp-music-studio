import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { z } from "zod";
import { InMemoryTransport } from "@modelcontextprotocol/client";
import { App as UpstreamApp } from "@modelcontextprotocol/ext-apps";
import {
  AppBridge,
  PostMessageTransport as UpstreamPostMessageTransport,
} from "@modelcontextprotocol/ext-apps/app-bridge";
import {
  STUDIO_ZOD_SCHEMAS,
  projectStudioSchemas,
  renderStudioSchemasModule,
} from "../scripts/build-studio-schemas.mjs";
import * as generatedSchemas from "../src/generated/studio-tool-schemas";
import { createValidator, type JsonSchema } from "../src/shared/json-schema-validate";
import {
  App,
  LATEST_PROTOCOL_VERSION,
  PostMessageTransport,
  applyDocumentTheme,
  applyHostStyleVariables,
  getDocumentTheme,
  type McpUiHostContext,
} from "../src/shared/mcp-ui-app";
import { registerStudioAppTools } from "../src/studio-app-tools";
import { createStudioSession, type StudioMode } from "../src/studio-session";
import { studioSchemasFor } from "./helpers/studio-schemas";

const repoFile = (rel: string) => fileURLToPath(new URL(`../${rel}`, import.meta.url));

const cleanups: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()!();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function connectPair(opts: {
  appCaps?: ConstructorParameters<typeof App>[1];
  appOptions?: ConstructorParameters<typeof App>[2];
  hostCaps?: ConstructorParameters<typeof AppBridge>[2];
  hostContext?: NonNullable<ConstructorParameters<typeof AppBridge>[3]>["hostContext"];
  beforeConnect?: (app: App, bridge: AppBridge) => void;
} = {}) {
  const app = new App(
    { name: "Test View", version: "1.0.0" },
    opts.appCaps ?? { tools: { listChanged: true } },
    opts.appOptions ?? { autoResize: false },
  );
  const bridge = new AppBridge(
    null,
    { name: "Test Host", version: "2.0.0" },
    opts.hostCaps ?? {
      openLinks: {},
      downloadFile: {},
      logging: {},
      message: { text: {} },
      updateModelContext: { text: {} },
    },
    { hostContext: opts.hostContext ?? { theme: "light", locale: "en-US", displayMode: "inline" } },
  );
  opts.beforeConnect?.(app, bridge);
  const [hostTransport, appTransport] = InMemoryTransport.createLinkedPair();
  await bridge.connect(hostTransport);
  await app.connect(appTransport);
  cleanups.push(async () => {
    await app.close();
    await bridge.close();
  });
  return { app, bridge };
}

describe("build-time Zod -> JSON Schema projection & upstream ext-apps parity", () => {
  it("src/generated/studio-tool-schemas.ts is fresh and matches Zod v4 ~standard.jsonSchema draft-2020-12", () => {
    const onDisk = readFileSync(repoFile("src/generated/studio-tool-schemas.ts"), "utf8");
    expect(onDisk).toBe(renderStudioSchemasModule());

    const projected = projectStudioSchemas() as Record<string, JsonSchema>;
    const exportedMap = generatedSchemas as Record<string, JsonSchema>;
    for (const [name, zodSchema] of Object.entries(STUDIO_ZOD_SCHEMAS)) {
      const expected = zodSchema["~standard"].jsonSchema.input({ target: "draft-2020-12" });
      expect(projected[name]).toEqual(expected);
      expect(exportedMap[`${name}Schema`]).toEqual(expected);
    }
  });

  it.each(["live", "score"] as const)(
    "tools/list inputSchemas in %s mode are deep-equal to upstream @modelcontextprotocol/ext-apps + Zod v4",
    async (mode: StudioMode) => {
      const dummySession = createStudioSession(
        {
          read: () => ({ args: {}, playback: "stopped", status: "Ready", error: null }),
          apply: async () => {},
          play: async () => {},
          stop: () => {},
        },
        { mode, schemas: studioSchemasFor(mode) },
      );
      cleanups.push(() => dummySession.dispose());

      const ours = await connectPair({
        beforeConnect: (app) => registerStudioAppTools(app, dummySession),
      });
      const ourTools = (await ours.bridge.listTools({})).tools;

      // Wire real upstream ext-apps App with canonical Zod v4 schemas for the same mode.
      const upstreamApp = new UpstreamApp(
        { name: "Upstream View", version: "1.0.0" },
        { tools: { listChanged: true } },
        { autoResize: false, webMcpBridge: false },
      );
      const upstreamBridge = new AppBridge(null, { name: "Upstream Host", version: "2.0.0" }, {});
      const toolMap: Array<[string, keyof typeof STUDIO_ZOD_SCHEMAS]> = [
        ["get-studio-state", "getStudioState"],
        ...(mode === "live"
          ? ([["set-pattern", "setPattern"], ["swap-pattern", "swapPattern"]] as Array<[string, keyof typeof STUDIO_ZOD_SCHEMAS]>)
          : ([["set-score", "setScore"]] as Array<[string, keyof typeof STUDIO_ZOD_SCHEMAS]>)),
        ["play-current-music", "playCurrentMusic"],
        ["stop-music", "stopMusic"],
        ["undo-studio-edit", "undoStudioEdit"],
        ["explain-selection", "explainSelection"],
        ["suggest-edit", "suggestEdit"],
      ];
      for (const [toolName, schemaKey] of toolMap) {
        upstreamApp.registerTool(
          toolName,
          { description: toolName, inputSchema: STUDIO_ZOD_SCHEMAS[schemaKey] },
          async () => ({ content: [{ type: "text", text: "ok" }] }),
        );
      }
      const [uHostT, uAppT] = InMemoryTransport.createLinkedPair();
      await upstreamBridge.connect(uHostT);
      await upstreamApp.connect(uAppT);
      cleanups.push(async () => {
        await upstreamApp.close();
        await upstreamBridge.close();
      });

      const upstreamTools = (await upstreamBridge.listTools({})).tools;
      expect(ourTools.map((t) => t.name)).toEqual(upstreamTools.map((t) => t.name));

      const upstreamByName = new Map(upstreamTools.map((t) => [t.name, t]));
      for (const tool of ourTools) {
        const up = upstreamByName.get(tool.name)!;
        expect(tool.inputSchema, `${mode}:${tool.name}`).toEqual(up.inputSchema);
      }
    },
  );
});

describe("App <-> upstream AppBridge protocol conformance (InMemoryTransport)", () => {
  it("completes handshake, merges partial host-context-changed BEFORE firing handlers, and handles all 4 tool notifications + add/removeEventListener", async () => {
    const initialized = vi.fn();
    const hostContextSnapshots: Array<McpUiHostContext | undefined> = [];
    const listenerEvents: string[] = [];

    const { app, bridge } = await connectPair({
      hostContext: { theme: "light", locale: "en-US", displayMode: "inline" },
      beforeConnect: (a, b) => {
        b.oninitialized = initialized;
        a.onhostcontextchanged = (patch) => {
          hostContextSnapshots.push({ ...a.getHostContext() });
          listenerEvents.push(`onhostcontextchanged:${patch.displayMode ?? ""}`);
        };
      },
    });

    expect(LATEST_PROTOCOL_VERSION).toBe("2026-01-26");
    expect(initialized).toHaveBeenCalledOnce();
    expect(bridge.getAppVersion()).toEqual({ name: "Test View", version: "1.0.0" });
    expect(bridge.getAppCapabilities()).toEqual({ tools: { listChanged: true } });
    expect(app.getHostVersion()).toEqual({ name: "Test Host", version: "2.0.0" });
    expect(app.getHostCapabilities()).toMatchObject({ openLinks: {}, downloadFile: {}, logging: {} });
    expect(app.getHostContext()).toEqual({ theme: "light", locale: "en-US", displayMode: "inline" });

    // Partial host-context-changed MUST merge into _hostContext BEFORE handlers run.
    const extraCtxListener = vi.fn(() => {
      listenerEvents.push(`listener:${app.getHostContext()?.theme}:${app.getHostContext()?.displayMode}`);
    });
    app.addEventListener("hostcontextchanged", extraCtxListener);
    await bridge.sendHostContextChange({ displayMode: "fullscreen" });
    expect(hostContextSnapshots).toEqual([
      { theme: "light", locale: "en-US", displayMode: "fullscreen" },
    ]);
    expect(listenerEvents).toEqual([
      "onhostcontextchanged:fullscreen",
      "listener:light:fullscreen",
    ]);
    app.removeEventListener("hostcontextchanged", extraCtxListener);
    await bridge.sendHostContextChange({ theme: "dark" });
    expect(extraCtxListener).toHaveBeenCalledOnce();
    expect(app.getHostContext()).toEqual({ theme: "dark", locale: "en-US", displayMode: "fullscreen" });

    // All 4 tool notifications via both on* properties and addEventListener/removeEventListener.
    const seen: Array<[string, unknown]> = [];
    app.ontoolinput = (p) => seen.push(["toolinput", p]);
    app.ontoolinputpartial = (p) => seen.push(["toolinputpartial", p]);
    app.ontoolresult = (p) => seen.push(["toolresult", p]);
    app.ontoolcancelled = (p) => seen.push(["toolcancelled", p]);
    const extraInput = vi.fn();
    app.addEventListener("toolinput", extraInput);

    await bridge.sendToolInputPartial({ arguments: { code: 's("b' } });
    await bridge.sendToolInput({ arguments: { code: 's("bd")' } });
    await bridge.sendToolResult({ content: [{ type: "text", text: "done" }] });
    await bridge.sendToolCancelled({ reason: "user action" });

    expect(seen).toEqual([
      ["toolinputpartial", { arguments: { code: 's("b' } }],
      ["toolinput", { arguments: { code: 's("bd")' } }],
      ["toolresult", { content: [{ type: "text", text: "done" }] }],
      ["toolcancelled", { reason: "user action" }],
    ]);
    expect(extraInput).toHaveBeenCalledOnce();
    app.removeEventListener("toolinput", extraInput);
    await bridge.sendToolInput({ arguments: { code: 's("sd")' } });
    expect(extraInput).toHaveBeenCalledOnce();
  });

  it("handles ping, onteardown, all outgoing view->host methods, tool lifecycle, and never logs payloads to console", async () => {
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const openLinkHandler = vi.fn(async ({ url }: { url: string }) => ({ opened: url }));
    const downloadHandler = vi.fn(async () => ({}));
    const messageHandler = vi.fn(async () => ({}));
    const contextHandler = vi.fn(async () => ({}));
    const displayModeHandler = vi.fn(async ({ mode }: { mode: "inline" | "fullscreen" | "pip" }) => ({ mode }));
    const logHandler = vi.fn();
    const sizeHandler = vi.fn();
    const teardownReqHandler = vi.fn();
    const listChangedHandler = vi.fn();

    const { app, bridge } = await connectPair({
      beforeConnect: (a, b) => {
        b.onopenlink = openLinkHandler;
        b.ondownloadfile = downloadHandler;
        b.onmessage = messageHandler;
        b.onupdatemodelcontext = contextHandler;
        b.onrequestdisplaymode = displayModeHandler;
        b.onloggingmessage = logHandler;
        b.onsizechange = sizeHandler;
        b.onrequestteardown = teardownReqHandler;
        b.setNotificationHandler("notifications/tools/list_changed", listChangedHandler);
        a.onteardown = async () => ({ cleaned: true });
      },
    });

    // Ping (must not console.log!)
    expect(await bridge.request({ method: "ping" })).toEqual({});

    // Outgoing requests & notifications
    expect(await app.openLink({ url: "https://example.com/a" })).toEqual({ opened: "https://example.com/a" });
    expect(await app.sendOpenLink({ url: "https://example.com/b" })).toEqual({ opened: "https://example.com/b" });
    expect(openLinkHandler).toHaveBeenCalledTimes(2);

    const bigPayload = "A".repeat(4096);
    expect(
      await app.downloadFile(
        { contents: [{ type: "resource", resource: { uri: "file:///a.wav", mimeType: "audio/wav", blob: bigPayload } }] },
        { timeout: 600_000 },
      ),
    ).toEqual({});
    expect(downloadHandler).toHaveBeenCalledOnce();

    expect(await app.sendMessage({ role: "user", content: [{ type: "text", text: "hi" }] })).toEqual({});
    expect(messageHandler).toHaveBeenCalledOnce();

    expect(await app.updateModelContext({ content: [{ type: "text", text: "playing" }] })).toEqual({});
    expect(contextHandler).toHaveBeenCalledOnce();

    expect(await app.requestDisplayMode({ mode: "fullscreen" })).toEqual({ mode: "fullscreen" });
    expect(displayModeHandler).toHaveBeenCalledOnce();

    await app.sendLog({ level: "info", logger: "music-studio", data: { event: "play-pressed" } });
    await vi.waitFor(() =>
      expect(logHandler).toHaveBeenCalledWith({ level: "info", logger: "music-studio", data: { event: "play-pressed" } }),
    );

    await app.sendSizeChanged({ width: 640, height: 480 });
    await vi.waitFor(() => expect(sizeHandler).toHaveBeenCalledWith({ width: 640, height: 480 }));

    await app.requestTeardown({});
    await vi.waitFor(() => expect(teardownReqHandler).toHaveBeenCalledOnce());

    // Dynamic tool registration, disable/enable, update, remove, validation errors, unknown tool/method
    const handle = app.registerTool(
      "echo",
      {
        title: "Echo",
        description: "Echoes a string",
        inputSchema: {
          type: "object",
          properties: { text: { type: "string", minLength: 1 } },
          required: ["text"],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
        _meta: { origin: "test" },
      },
      async ({ text }) => ({ content: [{ type: "text", text: String(text) }] }),
    );
    await vi.waitFor(() => expect(listChangedHandler).toHaveBeenCalled());

    const listed = (await bridge.listTools({})).tools;
    expect(listed).toEqual([
      {
        name: "echo",
        title: "Echo",
        description: "Echoes a string",
        inputSchema: {
          type: "object",
          properties: { text: { type: "string", minLength: 1 } },
          required: ["text"],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
        _meta: { origin: "test" },
      },
    ]);

    expect(await bridge.callTool({ name: "echo", arguments: { text: "hello" } })).toEqual({
      content: [{ type: "text", text: "hello" }],
    });

    await expect(bridge.callTool({ name: "echo", arguments: { text: "" } })).rejects.toMatchObject({
      code: -32603,
      message: expect.stringContaining("Invalid input for tool echo:"),
    });
    await expect(bridge.callTool({ name: "missing-tool", arguments: {} })).rejects.toMatchObject({
      code: -32603,
      message: expect.stringContaining("Tool missing-tool not found"),
    });

    handle.disable();
    expect((await bridge.listTools({})).tools).toEqual([]);
    await expect(bridge.callTool({ name: "echo", arguments: { text: "hi" } })).rejects.toMatchObject({
      code: -32603,
      message: expect.stringContaining("Tool echo is disabled"),
    });

    handle.enable();
    expect((await bridge.listTools({})).tools).toHaveLength(1);
    handle.update({
      description: "Echoes a short string",
      inputSchema: {
        type: "object",
        properties: { text: { type: "string", minLength: 1, maxLength: 3 } },
        required: ["text"],
        additionalProperties: false,
      },
    });
    expect((await bridge.listTools({})).tools[0]!.description).toBe("Echoes a short string");
    await expect(bridge.callTool({ name: "echo", arguments: { text: "toolong" } })).rejects.toMatchObject({
      code: -32603,
      message: expect.stringContaining("Invalid input for tool echo:"),
    });
    handle.remove();
    expect((await bridge.listTools({})).tools).toEqual([]);

    // Unknown incoming JSON-RPC method -> -32601
    await expect(
      bridge.request({ method: "ui/does-not-exist" } as never, z.object({}) as never),
    ).rejects.toMatchObject({
      code: -32601,
    });

    // Teardown
    expect(await bridge.teardownResource({})).toEqual({ cleaned: true });

    // Prototype method invariant (required for alone.ts and studio-review-panel.ts wrapping)
    expect(typeof App.prototype.connect).toBe("function");
    expect(typeof App.prototype.downloadFile).toBe("function");
    expect(typeof App.prototype.openLink).toBe("function");
    expect(Object.prototype.hasOwnProperty.call(app, "connect")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(app, "downloadFile")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(app, "openLink")).toBe(false);

    // Zero console logging of JSON-RPC messages or base64 payloads!
    expect(debugSpy).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("rejects in-flight requests on close(), timeout, and AbortSignal, and disconnects ResizeObserver on close()", async () => {
    const disconnect = vi.fn();
    const observe = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = observe;
        disconnect = disconnect;
        unobserve() {}
      },
    );
    vi.stubGlobal("document", {
      documentElement: { style: { height: "" }, getBoundingClientRect: () => ({ height: 320 }) },
      body: {},
    });
    vi.stubGlobal("window", { innerWidth: 640 });
    vi.stubGlobal("requestAnimationFrame", () => 1);

    const { app, bridge } = await connectPair({
      appOptions: { autoResize: true },
      beforeConnect: (_a, b) => {
        b.onopenlink = () => new Promise(() => {}); // intentionally never resolves
      },
    });
    expect(observe).toHaveBeenCalledTimes(2);

    // AbortSignal cancellation
    const controller = new AbortController();
    const aborted = app.openLink({ url: "https://example.com/abort" }, { signal: controller.signal });
    controller.abort(new Error("cancelled by test"));
    await expect(aborted).rejects.toThrow("cancelled by test");

    // Request timeout
    await expect(app.openLink({ url: "https://example.com/timeout" }, { timeout: 15 })).rejects.toThrow(
      "Request timed out: ui/open-link",
    );

    // Close rejects pending request and disconnects ResizeObserver
    const inFlight = app.openLink({ url: "https://example.com/close" });
    await app.close();
    await expect(inFlight).rejects.toThrow("Connection closed");
    expect(disconnect).toHaveBeenCalledOnce();
    void bridge;
  });
});

describe("PostMessageTransport & style helpers", () => {
  it("filters by source, ignores non-JSON-RPC messages, flags invalid JSON-RPC 2.0, and handshakes with upstream AppBridge", async () => {
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const viewWindow = new EventTarget();
    const hostWindow = new EventTarget();
    const viewPeer = {
      postMessage: (data: unknown) => {
        hostWindow.dispatchEvent(Object.assign(new Event("message"), { data, source: viewPeer }));
      },
    };
    const hostPeer = {
      postMessage: (data: unknown) => {
        viewWindow.dispatchEvent(Object.assign(new Event("message"), { data, source: hostPeer }));
      },
    };

    // Stub window for view PostMessageTransport.
    vi.stubGlobal("window", viewWindow);
    const viewTransport = new PostMessageTransport(viewPeer, hostPeer as unknown as MessageEventSource);
    const errors: Error[] = [];
    const received: unknown[] = [];
    viewTransport.onerror = (e) => errors.push(e);
    viewTransport.onmessage = (m) => received.push(m);
    await viewTransport.start();

    // Wrong source is ignored silently.
    viewWindow.dispatchEvent(
      Object.assign(new Event("message"), {
        source: {},
        data: { jsonrpc: "2.0", method: "ping", id: 1 },
      }),
    );
    // Non-JSON-RPC postMessage (e.g. music-studio-local) is ignored without error.
    viewWindow.dispatchEvent(
      Object.assign(new Event("message"), {
        source: hostPeer,
        data: { channel: "music-studio-local", id: "1", command: { action: "get" } },
      }),
    );
    expect(received).toEqual([]);
    expect(errors).toEqual([]);

    // Malformed jsonrpc:"2.0" triggers onerror.
    viewWindow.dispatchEvent(
      Object.assign(new Event("message"), {
        source: hostPeer,
        data: { jsonrpc: "2.0", bogus: true },
      }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain("Invalid JSON-RPC");

    // Valid incoming and outgoing messages on our PostMessageTransport must produce zero console output.
    await viewTransport.send({ jsonrpc: "2.0", id: 9, method: "ui/download-file", params: { contents: [{ blob: "Z".repeat(2048) }] } });
    viewWindow.dispatchEvent(
      Object.assign(new Event("message"), {
        source: hostPeer,
        data: { jsonrpc: "2.0", id: 9, result: {} },
      }),
    );
    expect(received).toEqual([{ jsonrpc: "2.0", id: 9, result: {} }]);
    expect(debugSpy).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();

    // End-to-end handshake between our App + PostMessageTransport and upstream AppBridge + PostMessageTransport.
    await viewTransport.close();
    const tView = new PostMessageTransport(viewPeer, hostPeer as unknown as MessageEventSource);
    const app = new App({ name: "PM View", version: "1" }, { tools: { listChanged: true } }, { autoResize: false });
    app.registerTool(
      "ping-tool",
      {
        description: "Test tool over postMessage",
        inputSchema: { type: "object", properties: { n: { type: "integer" } }, required: ["n"], additionalProperties: false },
      },
      async ({ n }) => ({ content: [{ type: "text", text: `n=${n}` }] }),
    );

    const bridge = new AppBridge(null, { name: "PM Host", version: "1" }, {});
    // Temporarily point global window to hostWindow while upstream PostMessageTransport attaches its listener.
    vi.stubGlobal("window", hostWindow);
    const tHost = new UpstreamPostMessageTransport(
      hostPeer as unknown as Window,
      viewPeer as unknown as MessageEventSource,
    );
    await bridge.connect(tHost);

    // Point global window back to viewWindow while our PostMessageTransport attaches its listener.
    vi.stubGlobal("window", viewWindow);
    await app.connect(tView);
    cleanups.push(async () => {
      vi.stubGlobal("window", viewWindow);
      await app.close();
      vi.stubGlobal("window", hostWindow);
      await bridge.close();
    });

    expect(app.getHostVersion()).toEqual({ name: "PM Host", version: "1" });
    expect((await bridge.listTools({})).tools.map((t) => t.name)).toEqual(["ping-tool"]);
    expect(await bridge.callTool({ name: "ping-tool", arguments: { n: 42 } })).toEqual({
      content: [{ type: "text", text: "n=42" }],
    });
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("applyDocumentTheme, getDocumentTheme, and applyHostStyleVariables mirror ext-apps behavior", () => {
    const attrs = new Map<string, string>();
    const props = new Map<string, string>();
    const docEl = {
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      classList: { contains: () => false },
      style: {
        colorScheme: "",
        setProperty: (k: string, v: string) => props.set(k, v),
      },
    };
    vi.stubGlobal("document", { documentElement: docEl });

    applyDocumentTheme("dark");
    expect(attrs.get("data-theme")).toBe("dark");
    expect(docEl.style.colorScheme).toBe("dark");
    expect(getDocumentTheme()).toBe("dark");

    applyDocumentTheme("light");
    expect(getDocumentTheme()).toBe("light");

    applyHostStyleVariables({
      "--color-background-primary": "#111",
      "--color-text-primary": undefined,
      "--font-mono": "monospace",
    });
    expect([...props.entries()]).toEqual([
      ["--color-background-primary", "#111"],
      ["--font-mono", "monospace"],
    ]);
  });
});

describe("JSON Schema validator <-> Zod v4 differential parity oracle", () => {
  const schemaPairs = Object.entries(STUDIO_ZOD_SCHEMAS).map(([name, zodSchema]) => {
    const jsonSchema = (generatedSchemas as Record<string, JsonSchema>)[`${name}Schema`]!;
    return [name, zodSchema, createValidator(jsonSchema)] as const;
  });

  it("matches Zod v4 on targeted strict/undefined/number/string/record/nested edge cases across all 16 schemas", () => {
    const validPassage = { instanceId: "w1", mode: "live", revision: 0, from: 0, to: 4, text: "bd" };
    const nullProtoLive = Object.assign(Object.create(null), { code: 's("bd")' });
    const ownProtoKey = JSON.parse('{"code":"x","__proto__":{}}');
    const ownProtoInstruments = JSON.parse('{"instruments":{"__proto__":"Flute"}}');

    const edgeInputs: Record<string, unknown[]> = {
      studioLiveArgs: [
        { code: 's("bd")' },
        { code: "" },
        { code: "x".repeat(65536) },
        { code: "x".repeat(65537) },
        { code: "🎵".repeat(32768) }, // 32768 code points, 65536 UTF-16 code units
        { code: "🎵".repeat(32768) + "a" }, // 32769 code points, 65537 UTF-16 code units (valid in Zod v4.6.5 & draft-2020-12)
        { code: "🎵".repeat(65536) }, // 65536 code points (exact maxLength boundary)
        { code: "🎵".repeat(65537) }, // 65537 code points (over maxLength boundary)
        { code: "\uD83C".repeat(65536) }, // 65536 lone surrogates
        { code: "\uD83C".repeat(65537) }, // 65537 lone surrogates
        { code: 's("bd")', title: undefined, bpm: undefined, theme: undefined }, // optional known undefined
        { code: 's("bd")', unknownKey: undefined }, // unknown strict key set to undefined -> MUST FAIL
        { code: 's("bd")', autoplay: true },
        { code: undefined }, // required key set to undefined -> MUST FAIL
        { code: 's("bd")', toString: "bad" }, // prototype property name
        ownProtoKey,
        nullProtoLive,
        { code: 's("bd")', bpm: 39.99 },
        { code: 's("bd")', bpm: 40 },
        { code: 's("bd")', bpm: 300 },
        { code: 's("bd")', bpm: 300.01 },
        { code: 's("bd")', bpm: Number.NaN },
        { code: 's("bd")', bpm: Number.POSITIVE_INFINITY },
        { code: 's("bd")', bpm: Number.NEGATIVE_INFINITY },
        { code: 's("bd")', visuals: "pianoroll" },
        { code: 's("bd")', visuals: "not-a-visual" },
        { code: 's("bd")', theme: "nord" },
        { code: 's("bd")', theme: "not-a-theme" },
        null,
        undefined,
        [],
        "string",
        42,
      ],
      studioLiveSettings: [
        {},
        { extra: undefined },
        { warp: 100 },
        Object.create(null),
        null,
        [],
      ],
      studioScoreArgs: [
        { abcNotation: "X:1\nK:C\nC" },
        { abcNotation: "" },
        { abcNotation: "x".repeat(65536) },
        { abcNotation: "x".repeat(65537) },
        { abcNotation: "C", style: "jazz", tempo: 40, swing: 0, drumIntro: 0, transpose: -12 },
        { abcNotation: "C", style: "classical", tempo: 240, swing: 75, drumIntro: 8, transpose: 12 },
        { abcNotation: "C", tempo: 39.9 },
        { abcNotation: "C", tempo: 240.1 },
        { abcNotation: "C", swing: -0.1 },
        { abcNotation: "C", swing: 75.1 },
        { abcNotation: "C", drumIntro: 1.5 },
        { abcNotation: "C", drumIntro: 1.0 },
        { abcNotation: "C", drumIntro: -0 },
        { abcNotation: "C", drumIntro: -1 },
        { abcNotation: "C", drumIntro: 9 },
        { abcNotation: "C", transpose: 0.5 },
        { abcNotation: "C", transpose: -13 },
        { abcNotation: "C", transpose: 13 },
        { abcNotation: "C", style: "polka" },
        { abcNotation: "C", title: undefined, style: undefined },
        { abcNotation: "C", extra: undefined },
        { abcNotation: "C", autoplay: true },
        { abcNotation: "C", tempo: Number.NaN },
        { abcNotation: "C", tempo: Number.POSITIVE_INFINITY },
      ],
      studioScoreSettings: [
        {},
        { soundFont: "default", room: true, instrumentOverride: false, warp: 1, loop: false, instruments: { "1": "Flute" } },
        { warp: 1000, soundFont: "dry" },
        { warp: 0.99 },
        { warp: 1000.01 },
        { warp: Number.NaN },
        { soundFont: "invalid" },
        { instruments: {} },
        { instruments: { v1: "Piano", v2: "Cello" } },
        { instruments: { v1: 123 } },
        { instruments: { v1: undefined } },
        { instruments: { v1: null } },
        { instruments: [] },
        { instruments: new Date() },
        ownProtoInstruments,
        { room: undefined },
        { unknown: undefined },
      ],
      passage: [
        validPassage,
        { ...validPassage, revision: -0, from: 0, to: Number.MAX_SAFE_INTEGER },
        { ...validPassage, revision: Number.MAX_SAFE_INTEGER + 1 },
        { ...validPassage, revision: 0.5 },
        { ...validPassage, from: -1 },
        { ...validPassage, to: Number.NaN },
        { ...validPassage, instanceId: "" },
        { ...validPassage, mode: "other" },
        { ...validPassage, text: "a".repeat(65537) },
        { ...validPassage, extra: undefined },
      ],
      reviewResponse: [
        { instanceId: "w1", requestId: "r1", passage: validPassage, explanation: "x" },
        { instanceId: "w1", requestId: "r1", passage: validPassage, explanation: "" },
        { instanceId: "w1", requestId: "r1", passage: validPassage, explanation: "a".repeat(6000) },
        { instanceId: "w1", requestId: "r1", passage: validPassage, explanation: "a".repeat(6001) },
        { instanceId: "w1", requestId: "r1", passage: { ...validPassage, extra: 1 }, explanation: "ok" },
        { instanceId: "w1", requestId: "r1", passage: validPassage, explanation: "ok", extra: undefined },
      ],
      studioCommand: [
        { action: "get" },
        { action: "set", instanceId: "w1", expectedRevision: 0, args: { code: "x", extra: undefined }, settings: { k: undefined } },
        { action: "swap", instanceId: "w1", expectedRevision: 1, quantize: 0, args: { code: "x" } },
        { action: "swap", instanceId: "w1", expectedRevision: 1, quantize: 32, args: { code: "x" } },
        { action: "swap", instanceId: "w1", expectedRevision: 1, quantize: 33 },
        { action: "swap", instanceId: "w1", expectedRevision: 1, quantize: -1 },
        { action: "swap", instanceId: "w1", expectedRevision: 1, quantize: 1.5 },
        { action: "review-start", passage: validPassage, question: "" },
        { action: "review-start", passage: validPassage, question: "q".repeat(6001) },
        { action: "review-stage", passage: validPassage, explanation: "ok", replacement: "" },
        { action: "review-stage", passage: validPassage, explanation: "ok", replacement: "r".repeat(65537) },
        { action: "bogus" },
        { action: "get", args: new Date() },
        { action: "get", settings: [] },
        { action: "get", instanceId: undefined, extra: undefined },
        { action: "get", instanceId: undefined },
      ],
      getStudioState: [
        {},
        { instanceId: "w1", mode: "live" },
        { instanceId: "" },
        { instanceId: undefined },
        { unknown: undefined },
      ],
      setPattern: [
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")' },
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")', settings: {}, replace: true },
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")', settings: { warp: 100 } },
        { instanceId: "w1", expectedRevision: 0.5, code: 's("bd")' },
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")', autoplay: true },
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")', title: undefined },
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")', bogus: undefined },
      ],
      swapPattern: [
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")', quantize: 4 },
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")', quantize: 0 },
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")', quantize: 32 },
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")', quantize: 33 },
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")', quantize: 2.5 },
        { instanceId: "w1", expectedRevision: 0, code: "x".repeat(65537) },
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")', quantize: undefined },
        { instanceId: "w1", expectedRevision: 0, code: 's("bd")', extra: undefined },
      ],
      setScore: [
        { instanceId: "w1", expectedRevision: 0, abcNotation: "X:1\nK:C\nC" },
        { instanceId: "w1", expectedRevision: 0, abcNotation: "", settings: { warp: 120, instruments: { "1": "Flute" } }, replace: false },
        { instanceId: "w1", expectedRevision: 0, abcNotation: "C", settings: { warp: 0 } },
        { instanceId: "w1", expectedRevision: 0, abcNotation: "C", settings: { instruments: { "1": 42 } } },
        { instanceId: "w1", expectedRevision: 0, abcNotation: "C", autoplay: true },
      ],
      playCurrentMusic: [
        { instanceId: "w1", expectedRevision: 0 },
        { instanceId: "w1", expectedRevision: -1 },
        { instanceId: "w1", expectedRevision: 0, mode: "score" },
        { instanceId: "w1", expectedRevision: 0, extra: undefined },
      ],
      stopMusic: [
        { instanceId: "w1" },
        { instanceId: "" },
        { instanceId: "w1", mode: "live" },
        { instanceId: "w1", expectedRevision: 0 },
      ],
      undoStudioEdit: [
        { instanceId: "w1", expectedRevision: 2 },
        { instanceId: "w1", expectedRevision: 2.2 },
        { instanceId: "w1" },
      ],
      explainSelection: [
        { instanceId: "w1", requestId: "r1", passage: validPassage, explanation: "Clear." },
        { requestId: "r1", passage: validPassage, explanation: "Missing instanceId." },
        { instanceId: "w1", requestId: "r1", passage: validPassage, explanation: "" },
      ],
      suggestEdit: [
        { instanceId: "w1", requestId: "r1", passage: validPassage, explanation: "Clear.", replacement: "" },
        { instanceId: "w1", requestId: "r1", passage: validPassage, explanation: "Clear.", replacement: "r".repeat(65537) },
        { instanceId: "w1", requestId: "r1", passage: validPassage, explanation: "Clear." },
      ],
    };

    for (const [name, zodSchema, validator] of schemaPairs) {
      const cases = edgeInputs[name];
      expect(cases && cases.length > 0, `Missing targeted cases for ${name}`).toBe(true);
      for (const input of cases!) {
        const zRes = zodSchema.safeParse(input);
        const vRes = validator.safeParse(input);
        expect(vRes.success, `${name} mismatch on ${JSON.stringify(input)}`).toBe(zRes.success);
      }
    }
  });

  it("fast-check differential fuzzing proves validator.safeParse(x).success === zodSchema.safeParse(x).success across all 16 schemas", () => {
    const weirdNumber = fc.oneof(
      fc.integer({ min: -20, max: 1100 }),
      fc.double({ min: -20, max: 1100, noNaN: false, noDefaultInfinity: false }),
      fc.constantFrom(-0, 0, 1, 0.5, 1.0, 32, 33, 40, 75, 240, 300, 1000, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1),
    );
    const weirdString = fc.oneof(
      fc.constantFrom("", "a", "live", "score", "default", "musyngkite", "dry", "rock", "jazz", "nord", "pianoroll", "get", "set", "swap", "bogus"),
      fc.string({ maxLength: 20 }),
    );
    const weirdValue: fc.Arbitrary<unknown> = fc.oneof(
      fc.constant(undefined),
      fc.constant(null),
      fc.boolean(),
      weirdNumber,
      weirdString,
      fc.array(fc.oneof(fc.string({ maxLength: 6 }), fc.integer()), { maxLength: 3 }),
      fc.dictionary(fc.string({ maxLength: 8 }), fc.oneof(fc.string({ maxLength: 8 }), fc.integer(), fc.constant(undefined)), { maxKeys: 4 }),
    );

    const validPassageArb = fc.record({
      instanceId: fc.string({ minLength: 1, maxLength: 12 }),
      mode: fc.constantFrom("live", "score"),
      revision: fc.integer({ min: 0, max: 100 }),
      from: fc.integer({ min: 0, max: 100 }),
      to: fc.integer({ min: 0, max: 100 }),
      text: fc.string({ maxLength: 30 }),
    });

    const baseObjectArb = fc.oneof(
      fc.jsonValue(),
      fc.record(
        {
          action: weirdValue,
          instanceId: weirdValue,
          mode: weirdValue,
          expectedRevision: weirdValue,
          code: weirdValue,
          abcNotation: weirdValue,
          title: weirdValue,
          bpm: weirdValue,
          visuals: weirdValue,
          session: weirdValue,
          theme: weirdValue,
          instrument: weirdValue,
          style: weirdValue,
          tempo: weirdValue,
          swing: weirdValue,
          drumIntro: weirdValue,
          transpose: weirdValue,
          soundFont: weirdValue,
          room: weirdValue,
          instrumentOverride: weirdValue,
          warp: weirdValue,
          loop: weirdValue,
          instruments: weirdValue,
          args: weirdValue,
          settings: weirdValue,
          replace: weirdValue,
          quantize: weirdValue,
          requestId: weirdValue,
          question: weirdValue,
          passage: fc.oneof(validPassageArb, weirdValue),
          explanation: weirdValue,
          replacement: weirdValue,
          unknownExtra: weirdValue,
        },
        { requiredKeys: [] },
      ),
    );

    for (const [name, zodSchema, validator] of schemaPairs) {
      fc.assert(
        fc.property(baseObjectArb, (sample) => {
          const zRes = zodSchema.safeParse(sample);
          const vRes = validator.safeParse(sample);
          expect(vRes.success, `${name}: mismatch`).toBe(zRes.success);
        }),
        { numRuns: 120 },
      );
    }
  });

  it("supports $defs/$ref (with JSON Pointer escaping), anyOf, oneOf, const, exclusiveMinimum, exclusiveMaximum, and array items", () => {
    const schema: JsonSchema = {
      $defs: {
        "a/b~c": { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 10 },
      },
      type: "object",
      properties: {
        kind: { const: "demo" },
        score: { $ref: "#/$defs/a~1b~0c" },
        either: { anyOf: [{ type: "string" }, { type: "integer" }] },
        exact: { oneOf: [{ type: "number", minimum: 0 }, { type: "number", maximum: 5 }] },
        tags: { type: "array", items: { type: "string", minLength: 1 } },
      },
      required: ["kind", "score", "either", "exact"],
      additionalProperties: false,
    };
    const v = createValidator(schema);
    expect(v.safeParse({ kind: "demo", score: 5, either: "ok", exact: 10, tags: ["a"] }).success).toBe(true);
    expect(v.safeParse({ kind: "demo", score: 0, either: "ok", exact: 10 }).success).toBe(false); // exclusiveMinimum
    expect(v.safeParse({ kind: "demo", score: 10, either: "ok", exact: 10 }).success).toBe(false); // exclusiveMaximum
    expect(v.safeParse({ kind: "other", score: 5, either: "ok", exact: 10 }).success).toBe(false); // const
    expect(v.safeParse({ kind: "demo", score: 5, either: true, exact: 10 }).success).toBe(false); // anyOf
    expect(v.safeParse({ kind: "demo", score: 5, either: 2, exact: 3 }).success).toBe(false); // oneOf matched BOTH branches
    expect(v.safeParse({ kind: "demo", score: 5, either: 2, exact: -1 }).success).toBe(true); // oneOf matched only maximum<=5
    expect(v.safeParse({ kind: "demo", score: 5, either: 2, exact: 10, tags: [""] }).success).toBe(false); // items minLength
  });

  it("matches Zod v4 own __proto__ semantics on z.record (stripped) vs z.object().strict() (rejected)", () => {
    const scoreValidator = createValidator<Record<string, unknown>>(generatedSchemas.setScoreSchema);
    const scoreZod = STUDIO_ZOD_SCHEMAS.setScore;
    const base = { abcNotation: "X:1\nK:C\nC", instanceId: "i1", expectedRevision: 0 };

    for (const raw of [
      '{"__proto__":null}',
      '{"__proto__":"piano"}',
      '{"__proto__":"piano","v1":"cello"}',
    ]) {
      const sample = { ...base, settings: { instruments: JSON.parse(raw) } };
      const zRes = scoreZod.safeParse(sample);
      const vRes = scoreValidator.safeParse(sample);
      expect(vRes.success, `setScore record __proto__ mismatch for ${raw}`).toBe(zRes.success);
      expect(vRes.success).toBe(true);
      if (vRes.success && zRes.success) {
        const zInst = ((zRes.data as { settings?: { instruments?: Record<string, string> } }).settings)?.instruments ?? {};
        const vInst = (vRes.data.settings as { instruments?: Record<string, string> } | undefined)?.instruments ?? {};
        expect(Object.keys(vInst)).toEqual(Object.keys(zInst));
        expect(vInst).toEqual(zInst);
      }
    }

    // Strict objects still reject own "__proto__" keys just like Zod v4.
    const strictSample = Object.assign(JSON.parse('{"__proto__":null}'), base);
    expect(scoreValidator.safeParse(strictSample).success).toBe(scoreZod.safeParse(strictSample).success);
    expect(scoreValidator.safeParse(strictSample).success).toBe(false);
  });
});

describe("MCP Apps wire-contract parity: initialize, notifications, -32602 envelopes, and cancellation", () => {
  it("rejects invalid ui/initialize results without emitting ui/notifications/initialized (#1)", async () => {
    for (const badResult of [
      {},
      { protocolVersion: LATEST_PROTOCOL_VERSION },
      { protocolVersion: LATEST_PROTOCOL_VERSION, hostInfo: { name: "h" }, hostCapabilities: {}, hostContext: {} },
      { protocolVersion: LATEST_PROTOCOL_VERSION, hostInfo: { name: "h", version: "1" }, hostCapabilities: {}, hostContext: { availableDisplayModes: "bad" } },
    ]) {
      const [tHost, tApp] = InMemoryTransport.createLinkedPair();
      const sentByApp: Array<Record<string, unknown>> = [];
      tHost.onmessage = (msg) => {
        const rec = msg as Record<string, unknown>;
        sentByApp.push(rec);
        if (rec.method === "ui/initialize" && (typeof rec.id === "string" || typeof rec.id === "number")) {
          void tHost.send({ jsonrpc: "2.0", id: rec.id, result: badResult });
        }
      };
      await tHost.start();
      const app = new App({ name: "View", version: "1.0.0" }, {}, { autoResize: false });
      await expect(app.connect(tApp)).rejects.toThrow(/initialize|host/i);
      expect(sentByApp.some((m) => m.method === "ui/notifications/initialized")).toBe(false);
      await tHost.close();
    }
  });

  it("rejects malformed incoming UI notifications via onerror without invoking handlers or mutating hostContext (#2)", async () => {
    const { app } = await connectPair({
      hostContext: { theme: "light", availableDisplayModes: ["inline", "fullscreen"] },
    });
    const dispatched: string[] = [];
    const errors: string[] = [];
    app.onerror = (e) => errors.push(e.message);
    app.ontoolinput = () => dispatched.push("toolinput");
    app.ontoolinputpartial = () => dispatched.push("toolinputpartial");
    app.ontoolresult = () => dispatched.push("toolresult");
    app.ontoolcancelled = () => dispatched.push("toolcancelled");
    app.onhostcontextchanged = () => dispatched.push("hostcontextchanged");

    // Inject raw malformed notifications directly onto the connected transport.
    const transport = (app as unknown as { _transport: { onmessage?: (m: unknown) => void } })._transport;
    for (const bad of [
      { jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: [] } },
      { jsonrpc: "2.0", method: "ui/notifications/tool-input-partial", params: { arguments: null } },
      { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { content: "not-an-array" } },
      { jsonrpc: "2.0", method: "ui/notifications/tool-cancelled", params: { reason: 42 } },
      { jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: { availableDisplayModes: {} } },
      { jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: { theme: "neon" } },
    ]) {
      transport.onmessage?.(bad);
    }

    expect(dispatched).toEqual([]);
    expect(errors).toHaveLength(6);
    expect(app.getHostContext()).toEqual({ theme: "light", availableDisplayModes: ["inline", "fullscreen"] });

    // Valid edge cases: arbitrary structuredContent (null, array) on tool-result, and omitted params on host-context-changed.
    const toolResults: unknown[] = [];
    const contextUpdates: unknown[] = [];
    app.ontoolresult = (r) => toolResults.push(r);
    app.onhostcontextchanged = (c) => contextUpdates.push(c);
    transport.onmessage?.({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { content: [], structuredContent: null } });
    transport.onmessage?.({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { content: [], structuredContent: [1] } });
    transport.onmessage?.({ jsonrpc: "2.0", method: "ui/notifications/host-context-changed" });
    expect(toolResults).toHaveLength(2);
    expect(contextUpdates).toEqual([{}]);
    expect(errors).toHaveLength(6);
  });

  it("returns JSON-RPC -32602 for malformed tools/list and tools/call envelopes (#3)", async () => {
    const app = new App({ name: "View", version: "1.0.0" }, { tools: { listChanged: true } }, { autoResize: false });
    const handler = vi.fn(async () => ({ content: [{ type: "text", text: "ok" }] }));
    app.registerTool("demo", { inputSchema: { type: "object", properties: {} } }, handler);

    const [tHost, tApp] = InMemoryTransport.createLinkedPair();
    const replies: Array<{ id?: unknown; error?: { code: number; message: string }; result?: unknown }> = [];
    const origSend = tApp.send.bind(tApp);
    tApp.send = async (m) => {
      replies.push(m as { id?: unknown; error?: { code: number; message: string }; result?: unknown });
      return origSend(m);
    };

    const bridge = new AppBridge(null, { name: "Host", version: "1.0.0" }, {}, { hostContext: { theme: "light" } });
    await bridge.connect(tHost);
    await app.connect(tApp);
    cleanups.push(async () => {
      await app.close();
      await bridge.close();
    });
    replies.length = 0;

    for (const req of [
      { jsonrpc: "2.0" as const, id: 201, method: "tools/list", params: { cursor: 123 } },
      { jsonrpc: "2.0" as const, id: 202, method: "tools/call", params: {} },
      { jsonrpc: "2.0" as const, id: 203, method: "tools/call", params: { name: "" } },
      { jsonrpc: "2.0" as const, id: 204, method: "tools/call", params: { name: "demo", arguments: null } },
      { jsonrpc: "2.0" as const, id: 205, method: "tools/call", params: { name: "demo", arguments: [] } },
      { jsonrpc: "2.0" as const, id: 206, method: "tools/call", params: "not-an-object" },
    ]) {
      await tHost.send(req as unknown as Parameters<typeof tHost.send>[0]);
    }
    await vi.waitFor(() => expect(replies).toHaveLength(6));
    expect(replies.map((r) => [r.id, r.error?.code])).toEqual([
      [201, -32602],
      [202, -32602],
      [203, -32602],
      [204, -32602],
      [205, -32602],
      [206, -32602],
    ]);
    expect(handler).not.toHaveBeenCalled();
  });

  it("propagates bidirectional notifications/cancelled on outgoing timeout/abort and incoming tools/call cancel against real AppBridge (#4)", async () => {
    const app = new App({ name: "View", version: "1.0.0" }, { tools: { listChanged: true } }, { autoResize: false });
    let capturedSignal: AbortSignal | undefined;
    let releaseHandler!: () => void;
    app.registerTool("slow-tool", { inputSchema: { type: "object", properties: {} } }, async (_args, extra) => {
      capturedSignal = extra.signal;
      await new Promise<void>((resolve) => {
        releaseHandler = resolve;
      });
      return { content: [{ type: "text", text: "late" }] };
    });

    const [tHost, tApp] = InMemoryTransport.createLinkedPair();
    const sentByApp: Array<Record<string, unknown>> = [];
    const origAppSend = tApp.send.bind(tApp);
    tApp.send = async (m) => {
      sentByApp.push(m as Record<string, unknown>);
      return origAppSend(m);
    };

    const bridgeErrors: Error[] = [];
    const bridge = new AppBridge(
      null,
      { name: "Host", version: "1.0.0" },
      { openLinks: {} },
      { hostContext: { theme: "light" } },
    );
    bridge.onerror = (e) => bridgeErrors.push(e);
    bridge.onopenlink = async () => new Promise(() => {}); // intentionally hangs for timeout & abort tests

    await bridge.connect(tHost);
    await app.connect(tApp);
    cleanups.push(async () => {
      await app.close();
      await bridge.close();
    });
    sentByApp.length = 0;

    // (a) Outgoing timeout emits notifications/cancelled
    await expect(app.openLink({ url: "https://example.com" }, { timeout: 25 })).rejects.toThrow(/timed out/i);
    const timeoutCancel = sentByApp.find((m) => m.method === "notifications/cancelled");
    expect(timeoutCancel).toBeDefined();
    expect(typeof (timeoutCancel?.params as { requestId?: unknown })?.requestId).toBe("number");

    // (b) Outgoing AbortSignal emits notifications/cancelled
    sentByApp.length = 0;
    const ac = new AbortController();
    const abortPromise = app.openLink({ url: "https://example.com" }, { signal: ac.signal, timeout: 5000 });
    ac.abort(new Error("user cancelled"));
    await expect(abortPromise).rejects.toThrow(/user cancelled/);
    expect(sentByApp.some((m) => m.method === "notifications/cancelled")).toBe(true);

    // (c) Incoming tools/call cancelled by real AppBridge aborts extra.signal and suppresses late reply
    sentByApp.length = 0;
    const hostAc = new AbortController();
    const callPromise = bridge.callTool({ name: "slow-tool", arguments: {} }, { signal: hostAc.signal });
    await vi.waitFor(() => expect(capturedSignal).toBeDefined());
    expect(capturedSignal!.aborted).toBe(false);

    hostAc.abort(new Error("host cancelled"));
    await expect(callPromise).rejects.toThrow();
    await vi.waitFor(() => expect(capturedSignal!.aborted).toBe(true));

    // Resolve handler after cancellation: must NOT send a late JSON-RPC response that triggers AppBridge.onerror.
    releaseHandler();
    await new Promise((r) => setTimeout(r, 30));
    expect(sentByApp.filter((m) => "result" in m || "error" in m)).toEqual([]);
    expect(bridgeErrors).toEqual([]);
  });
});

const builtWidgetsExist =
  existsSync(repoFile("dist/mcp-app.html")) && existsSync(repoFile("dist/strudel-app.html"));

describe("zero external runtime dependencies in Layer 1 MCP UI modules", () => {
  it("src/shared/json-schema-validate.ts and src/shared/mcp-ui-app.ts import neither zod nor @modelcontextprotocol/*", () => {
    for (const rel of ["src/shared/json-schema-validate.ts", "src/shared/mcp-ui-app.ts"]) {
      const code = readFileSync(repoFile(rel), "utf8");
      expect(code, `${rel} must not import zod`).not.toMatch(/from\s+["']zod(?:\/[^"']*)?["']/);
      expect(code, `${rel} must not import @modelcontextprotocol/*`).not.toMatch(
        /from\s+["']@modelcontextprotocol\/[^"']+["']/,
      );
      expect(code, `${rel} must not call console.debug or console.log`).not.toMatch(
        /\bconsole\.(?:debug|log)\s*\(/,
      );
    }
  });
});

describe.skipIf(!builtWidgetsExist)("built widgets carry zero zod and zero @modelcontextprotocol/ext-apps", () => {
  it("neither widget HTML contains zod or ext-apps runtime markers", () => {
    const extAppsSrc = readFileSync(
      repoFile("node_modules/@modelcontextprotocol/ext-apps/dist/src/app.js"),
      "utf8",
    );
    const zodChecksSrc = readFileSync(repoFile("node_modules/zod/v4/core/checks.js"), "utf8");
    const zodErrorsSrc = readFileSync(repoFile("node_modules/zod/v4/core/errors.js"), "utf8");
    const extAppsMarker = "ui/notifications/sandbox-proxy-ready";
    const zodTooSmallMarker = "too_small";
    const zodInvalidTypeMarker = "invalid_type";
    expect(extAppsSrc).toContain(extAppsMarker);
    expect(zodChecksSrc).toContain(zodTooSmallMarker);
    expect(zodErrorsSrc).toContain(zodInvalidTypeMarker);

    for (const widget of ["dist/mcp-app.html", "dist/strudel-app.html"]) {
      const html = readFileSync(repoFile(widget), "utf8");
      expect(html.includes(extAppsMarker), `${widget} leaked @modelcontextprotocol/ext-apps`).toBe(false);
      expect(html.includes(zodTooSmallMarker), `${widget} leaked zod (too_small)`).toBe(false);
      expect(html.includes(zodInvalidTypeMarker), `${widget} leaked zod (invalid_type)`).toBe(false);
    }
  });
});
