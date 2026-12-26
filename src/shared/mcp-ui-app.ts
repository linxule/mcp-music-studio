/**
 * @file Zero-dependency MCP Apps UI view client (`App`, `PostMessageTransport`,
 * and host theme/style helpers) implementing the MCP Apps JSON-RPC 2.0 protocol.
 *
 * Intentionally emits NO `console.debug` / `console.log` of JSON-RPC messages,
 * preserving memory-leak protection for large base64 audio/video exports.
 */

import { createValidator, type JsonSchema, type SchemaValidator } from "./json-schema-validate.js";

export const LATEST_PROTOCOL_VERSION = "2026-01-26";

export type McpUiTheme = "light" | "dark";
export type McpUiDisplayMode = "inline" | "fullscreen" | "pip";
export type McpUiStyles = Record<string, string | undefined>;

export interface McpUiHostCss {
  fonts?: string;
}

export interface McpUiHostStyles {
  variables?: McpUiStyles;
  css?: McpUiHostCss;
}

export type McpUiContainerDimensions =
  ({ height: number } | { maxHeight?: number | undefined }) &
  ({ width: number } | { maxWidth?: number | undefined });

export interface Implementation {
  name: string;
  version: string;
  title?: string;
  [key: string]: unknown;
}

export interface McpUiSupportedContentBlockModalities {
  text?: Record<string, unknown>;
  image?: Record<string, unknown>;
  audio?: Record<string, unknown>;
  resource?: Record<string, unknown>;
  resourceLink?: Record<string, unknown>;
  structuredContent?: Record<string, unknown>;
}

export interface McpUiHostCapabilities {
  experimental?: Record<string, object>;
  openLinks?: Record<string, unknown>;
  downloadFile?: Record<string, unknown>;
  serverTools?: { listChanged?: boolean };
  serverResources?: { listChanged?: boolean };
  logging?: Record<string, unknown>;
  sandbox?: { permissions?: Record<string, unknown>; csp?: Record<string, unknown> };
  updateModelContext?: McpUiSupportedContentBlockModalities;
  viewState?: { maxBytes: number; readOnly?: boolean };
  message?: McpUiSupportedContentBlockModalities;
  sampling?: { tools?: Record<string, unknown> };
}

export interface McpUiAppCapabilities {
  experimental?: Record<string, object>;
  tools?: { listChanged?: boolean };
  availableDisplayModes?: McpUiDisplayMode[];
}

export interface McpUiHostContext {
  [key: string]: unknown;
  toolInfo?: {
    id?: string | number;
    tool: {
      name: string;
      inputSchema: {
        type: "object";
        properties?: Record<string, Record<string, unknown>>;
        required?: string[];
        [key: string]: unknown;
      };
      description?: string;
      title?: string;
      [key: string]: unknown;
    };
  };
  theme?: McpUiTheme;
  styles?: McpUiHostStyles;
  displayMode?: McpUiDisplayMode;
  availableDisplayModes?: McpUiDisplayMode[];
  containerDimensions?: McpUiContainerDimensions;
  locale?: string;
  timeZone?: string;
  userAgent?: string;
  platform?: "web" | "desktop" | "mobile";
  deviceCapabilities?: { touch?: boolean; hover?: boolean };
  safeAreaInsets?: { top: number; right: number; bottom: number; left: number };
  viewState?: Record<string, unknown> | null;
}

export interface McpUiInitializeResult {
  protocolVersion: string;
  hostInfo: Implementation;
  hostCapabilities: McpUiHostCapabilities;
  hostContext: McpUiHostContext;
  [key: string]: unknown;
}

export interface McpUiOpenLinkResult {
  isError?: boolean;
  [key: string]: unknown;
}

export interface McpUiDownloadFileResult {
  isError?: boolean;
  [key: string]: unknown;
}

export interface McpUiMessageResult {
  isError?: boolean;
  [key: string]: unknown;
}

export interface McpUiRequestDisplayModeResult {
  mode: McpUiDisplayMode;
  [key: string]: unknown;
}

export interface TextContentBlock {
  type: "text";
  text: string;
  [key: string]: unknown;
}

export interface EmbeddedResourceBlock {
  type: "resource";
  resource: {
    uri: string;
    mimeType?: string;
    text?: string;
    blob?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface ResourceLinkBlock {
  type: "resource_link";
  uri: string;
  name: string;
  mimeType?: string;
  [key: string]: unknown;
}

export type ContentBlock =
  | TextContentBlock
  | EmbeddedResourceBlock
  | ResourceLinkBlock
  | { type: string; [key: string]: unknown };

export interface CallToolResult {
  content: ContentBlock[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  _meta?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
  [key: string]: unknown;
}

export interface ToolConfig {
  title?: string;
  description?: string;
  inputSchema?: JsonSchema;
  outputSchema?: JsonSchema;
  annotations?: ToolAnnotations;
  _meta?: Record<string, unknown>;
}

export interface ToolHandlerExtra {
  requestId: string | number;
  signal?: AbortSignal;
}

export interface RegisteredTool {
  enabled: boolean;
  enable(): void;
  disable(): void;
  update(patch: Partial<ToolConfig>): void;
  remove(): void;
}

export interface RequestOptions {
  timeout?: number;
  signal?: AbortSignal;
}

export interface AppOptions {
  autoResize?: boolean;
  webMcpBridge?: boolean;
  strict?: boolean;
  allowUnsafeEval?: boolean;
}

export interface Transport {
  start(): Promise<void>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  send(message: any): Promise<void>;
  close(): Promise<void>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onmessage?: (message: any) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;
}

export interface AppEventMap {
  toolinput: { arguments?: Record<string, unknown> };
  toolinputpartial: { arguments?: Record<string, unknown> };
  toolresult: CallToolResult;
  toolcancelled: { reason?: string };
  hostcontextchanged: McpUiHostContext;
}

export type AppEventName = keyof AppEventMap;

interface PostMessageTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

interface PendingRequest {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
  cleanupAbort?: () => void;
}

interface InternalTool {
  title?: string;
  description?: string;
  inputSchema?: JsonSchema;
  outputSchema?: JsonSchema;
  inputValidator?: SchemaValidator<Record<string, unknown>>;
  outputValidator?: SchemaValidator<Record<string, unknown>>;
  hasInputSchema: boolean;
  annotations?: ToolAnnotations;
  _meta?: Record<string, unknown>;
  enabled: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  handler: (...args: any[]) => CallToolResult | Promise<CallToolResult>;
  handle: RegisteredTool;
}

interface EventSlot<T> {
  onHandler?: (params: T) => void;
  listeners: Array<(params: T) => void>;
}

const DEFAULT_TIMEOUT_MS = 60_000;
const ERR_METHOD_NOT_FOUND = -32601;
const ERR_INVALID_PARAMS = -32602;
const ERR_INTERNAL = -32603;

const DISPLAY_MODES = new Set<string>(["inline", "fullscreen", "pip"]);
const PLATFORMS = new Set<string>(["web", "desktop", "mobile"]);

function rpcError(code: number, message: string): Error & { code: number } {
  return Object.assign(new Error(message), { code });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function validateHostContext(value: unknown): string | null {
  if (!isPlainObject(value)) return "hostContext must be an object";
  if (value.theme !== undefined && value.theme !== "light" && value.theme !== "dark") {
    return "hostContext.theme must be 'light' or 'dark'";
  }
  if (value.displayMode !== undefined && (typeof value.displayMode !== "string" || !DISPLAY_MODES.has(value.displayMode))) {
    return "hostContext.displayMode must be a valid display mode";
  }
  if (value.availableDisplayModes !== undefined) {
    if (!Array.isArray(value.availableDisplayModes) || !value.availableDisplayModes.every((m) => typeof m === "string" && DISPLAY_MODES.has(m))) {
      return "hostContext.availableDisplayModes must be an array of display modes";
    }
  }
  if (value.styles !== undefined) {
    if (!isPlainObject(value.styles)) return "hostContext.styles must be an object";
    if (value.styles.variables !== undefined && !isPlainObject(value.styles.variables)) {
      return "hostContext.styles.variables must be an object";
    }
    if (value.styles.css !== undefined) {
      if (!isPlainObject(value.styles.css)) return "hostContext.styles.css must be an object";
      if (value.styles.css.fonts !== undefined && typeof value.styles.css.fonts !== "string") {
        return "hostContext.styles.css.fonts must be a string";
      }
    }
  }
  if (value.containerDimensions !== undefined) {
    if (!isPlainObject(value.containerDimensions)) return "hostContext.containerDimensions must be an object";
    for (const k of ["width", "height", "maxWidth", "maxHeight"] as const) {
      const n = value.containerDimensions[k];
      if (n !== undefined && (typeof n !== "number" || !Number.isFinite(n))) {
        return `hostContext.containerDimensions.${k} must be a finite number`;
      }
    }
  }
  for (const k of ["locale", "timeZone", "userAgent"] as const) {
    if (value[k] !== undefined && typeof value[k] !== "string") {
      return `hostContext.${k} must be a string`;
    }
  }
  if (value.platform !== undefined && (typeof value.platform !== "string" || !PLATFORMS.has(value.platform))) {
    return "hostContext.platform must be 'web', 'desktop', or 'mobile'";
  }
  if (value.deviceCapabilities !== undefined) {
    if (!isPlainObject(value.deviceCapabilities)) return "hostContext.deviceCapabilities must be an object";
    for (const k of ["touch", "hover"] as const) {
      if (value.deviceCapabilities[k] !== undefined && typeof value.deviceCapabilities[k] !== "boolean") {
        return `hostContext.deviceCapabilities.${k} must be a boolean`;
      }
    }
  }
  if (value.safeAreaInsets !== undefined) {
    if (!isPlainObject(value.safeAreaInsets)) return "hostContext.safeAreaInsets must be an object";
    for (const k of ["top", "right", "bottom", "left"] as const) {
      const n = value.safeAreaInsets[k];
      if (typeof n !== "number" || !Number.isFinite(n)) {
        return `hostContext.safeAreaInsets.${k} must be a finite number`;
      }
    }
  }
  if (value.toolInfo !== undefined) {
    if (!isPlainObject(value.toolInfo)) return "hostContext.toolInfo must be an object";
    if (value.toolInfo.id !== undefined && typeof value.toolInfo.id !== "string" && typeof value.toolInfo.id !== "number") {
      return "hostContext.toolInfo.id must be a string or number";
    }
    if (!isPlainObject(value.toolInfo.tool) || typeof value.toolInfo.tool.name !== "string" || !isPlainObject(value.toolInfo.tool.inputSchema)) {
      return "hostContext.toolInfo.tool must be a valid tool descriptor";
    }
  }
  if (value.viewState !== undefined && value.viewState !== null && !isPlainObject(value.viewState)) {
    return "hostContext.viewState must be an object or null";
  }
  return null;
}

function validateInitializeResult(result: unknown): string | null {
  if (!isPlainObject(result)) return "Server sent invalid initialize result";
  if (typeof result.protocolVersion !== "string" || result.protocolVersion.length === 0) {
    return "Initialize result missing protocolVersion";
  }
  if (!isPlainObject(result.hostInfo) || typeof result.hostInfo.name !== "string" || typeof result.hostInfo.version !== "string") {
    return "Initialize result missing valid hostInfo";
  }
  if (!isPlainObject(result.hostCapabilities)) {
    return "Initialize result missing hostCapabilities";
  }
  if (result.hostContext === undefined) {
    return "Initialize result missing hostContext";
  }
  const ctxErr = validateHostContext(result.hostContext);
  return ctxErr ? `Initialize result has invalid ${ctxErr}` : null;
}

function validateToolResultNotification(params: Record<string, unknown>): string | null {
  if (params.content !== undefined) {
    if (!Array.isArray(params.content) || !params.content.every((block) => isPlainObject(block) && typeof block.type === "string")) {
      return "tool-result content must be an array of content blocks";
    }
  }
  if (params.isError !== undefined && typeof params.isError !== "boolean") {
    return "tool-result isError must be a boolean";
  }
  if (params.structuredContent !== undefined && !isPlainObject(params.structuredContent)) {
    return "tool-result structuredContent must be an object";
  }
  if (params._meta !== undefined && !isPlainObject(params._meta)) {
    return "tool-result _meta must be an object";
  }
  return null;
}

function isValidJsonRpcMessage(data: unknown): boolean {
  if (typeof data !== "object" || data === null) return false;
  const msg = data as Record<string, unknown>;
  if (msg.jsonrpc !== "2.0") return false;
  const hasId = "id" in msg && msg.id !== undefined;
  const validId = typeof msg.id === "string" || typeof msg.id === "number";
  if (typeof msg.method === "string") {
    return !hasId || validId;
  }
  if ("result" in msg) {
    return validId && typeof msg.result === "object" && msg.result !== null;
  }
  if ("error" in msg && typeof msg.error === "object" && msg.error !== null) {
    const err = msg.error as Record<string, unknown>;
    return (!hasId || validId) && typeof err.code === "number" && typeof err.message === "string";
  }
  return false;
}

/** Read current document theme ("light" or "dark"). */
export function getDocumentTheme(): McpUiTheme {
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "dark" || attr === "light") return attr;
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

/** Apply host theme to `document.documentElement`. */
export function applyDocumentTheme(theme: McpUiTheme): void {
  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  root.style.colorScheme = theme;
}

/** Apply host CSS custom properties to an element (default `document.documentElement`). */
export function applyHostStyleVariables(
  styles: McpUiStyles,
  root: HTMLElement = document.documentElement,
): void {
  for (const [key, value] of Object.entries(styles)) {
    if (value !== undefined) root.style.setProperty(key, value);
  }
}

/** Inject host font CSS once into `<head>`. */
export function applyHostFonts(fontCss: string): void {
  if (document.getElementById("__mcp-host-fonts")) return;
  const style = document.createElement("style");
  style.id = "__mcp-host-fonts";
  style.textContent = fontCss;
  document.head.appendChild(style);
}

/** JSON-RPC 2.0 `window.postMessage` transport for iframe <-> host communication. */
export class PostMessageTransport implements Transport {
  private readonly eventTarget: PostMessageTarget;
  private readonly eventSource?: MessageEventSource | null;
  private readonly messageListener: (event: MessageEvent) => void;
  private started = false;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onmessage?: (message: any) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;
  sessionId?: string;
  setProtocolVersion?: (version: string) => void;

  constructor(
    eventTarget: PostMessageTarget = window.parent,
    eventSource?: MessageEventSource | null,
  ) {
    this.eventTarget = eventTarget;
    this.eventSource = eventSource;
    this.messageListener = (event: MessageEvent) => {
      if (this.eventSource && event.source !== this.eventSource) return;
      const data = event.data as Record<string, unknown> | null | undefined;
      if (isValidJsonRpcMessage(data)) {
        this.onmessage?.(data);
      } else if (data && typeof data === "object" && data.jsonrpc === "2.0") {
        this.onerror?.(new Error("Invalid JSON-RPC message received"));
      }
    };
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    window.addEventListener("message", this.messageListener);
  }

  async send(message: unknown): Promise<void> {
    this.eventTarget.postMessage(message, "*");
  }

  async close(): Promise<void> {
    if (this.started) {
      this.started = false;
      window.removeEventListener("message", this.messageListener);
    }
    this.onclose?.();
  }
}

/** MCP Apps UI view client speaking JSON-RPC 2.0 over a `Transport`. */
export class App {
  private readonly _appInfo: Implementation;
  private _appCapabilities: McpUiAppCapabilities;
  readonly options: AppOptions;

  private _transport: Transport | undefined;
  private _hostCapabilities: McpUiHostCapabilities | undefined;
  private _hostInfo: Implementation | undefined;
  private _hostContext: McpUiHostContext | undefined;
  private _initialized = false;
  private _nextId = 0;
  private readonly _pending = new Map<number, PendingRequest>();
  private readonly _inFlightRequests = new Map<string | number, AbortController>();
  private readonly _registeredTools = new Map<string, InternalTool>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly _events = new Map<AppEventName, EventSlot<any>>();
  private _cleanupResize: (() => void) | undefined;

  onteardown?: (params: Record<string, unknown>) => Record<string, unknown> | Promise<Record<string, unknown>>;
  onerror?: (error: Error) => void;

  constructor(
    appInfo: Implementation,
    capabilities: McpUiAppCapabilities = {},
    options: AppOptions = { autoResize: true },
  ) {
    this._appInfo = appInfo;
    this._appCapabilities = {
      ...capabilities,
      ...(capabilities.tools ? { tools: { ...capabilities.tools } } : {}),
    };
    this.options = options;
  }

  private _slot<K extends AppEventName>(event: K): EventSlot<AppEventMap[K]> {
    let slot = this._events.get(event) as EventSlot<AppEventMap[K]> | undefined;
    if (!slot) {
      slot = { listeners: [] };
      this._events.set(event, slot);
    }
    return slot;
  }

  private _dispatch<K extends AppEventName>(event: K, params: AppEventMap[K]): void {
    const slot = this._events.get(event) as EventSlot<AppEventMap[K]> | undefined;
    if (!slot) return;
    slot.onHandler?.(params);
    for (const listener of [...slot.listeners]) listener(params);
  }

  addEventListener<K extends AppEventName>(event: K, listener: (params: AppEventMap[K]) => void): void {
    this._slot(event).listeners.push(listener);
  }

  removeEventListener<K extends AppEventName>(event: K, listener: (params: AppEventMap[K]) => void): void {
    const slot = this._events.get(event);
    if (!slot) return;
    const idx = slot.listeners.indexOf(listener);
    if (idx !== -1) slot.listeners.splice(idx, 1);
  }

  get ontoolinput(): ((params: AppEventMap["toolinput"]) => void) | undefined {
    return this._events.get("toolinput")?.onHandler;
  }
  set ontoolinput(handler: ((params: AppEventMap["toolinput"]) => void) | undefined) {
    this._slot("toolinput").onHandler = handler;
  }

  get ontoolinputpartial(): ((params: AppEventMap["toolinputpartial"]) => void) | undefined {
    return this._events.get("toolinputpartial")?.onHandler;
  }
  set ontoolinputpartial(handler: ((params: AppEventMap["toolinputpartial"]) => void) | undefined) {
    this._slot("toolinputpartial").onHandler = handler;
  }

  get ontoolresult(): ((params: AppEventMap["toolresult"]) => void) | undefined {
    return this._events.get("toolresult")?.onHandler;
  }
  set ontoolresult(handler: ((params: AppEventMap["toolresult"]) => void) | undefined) {
    this._slot("toolresult").onHandler = handler;
  }

  get ontoolcancelled(): ((params: AppEventMap["toolcancelled"]) => void) | undefined {
    return this._events.get("toolcancelled")?.onHandler;
  }
  set ontoolcancelled(handler: ((params: AppEventMap["toolcancelled"]) => void) | undefined) {
    this._slot("toolcancelled").onHandler = handler;
  }

  get onhostcontextchanged(): ((params: AppEventMap["hostcontextchanged"]) => void) | undefined {
    return this._events.get("hostcontextchanged")?.onHandler;
  }
  set onhostcontextchanged(handler: ((params: AppEventMap["hostcontextchanged"]) => void) | undefined) {
    this._slot("hostcontextchanged").onHandler = handler;
  }

  getHostCapabilities(): McpUiHostCapabilities | undefined {
    return this._hostCapabilities;
  }

  getHostVersion(): Implementation | undefined {
    return this._hostInfo;
  }

  getHostContext(): McpUiHostContext | undefined {
    return this._hostContext;
  }

  registerTool(
    name: string,
    config: ToolConfig,
    handler: (args: Record<string, unknown>, extra: ToolHandlerExtra) => CallToolResult | Promise<CallToolResult>,
  ): RegisteredTool {
    if (this._registeredTools.has(name)) {
      throw new Error(`Tool ${name} is already registered`);
    }
    const notifyListChanged = () => {
      if (this._initialized && this._appCapabilities.tools?.listChanged) {
        void this.sendToolListChanged().catch(() => {});
      }
    };
    const record: InternalTool = {
      title: config.title,
      description: config.description,
      inputSchema: config.inputSchema,
      outputSchema: config.outputSchema,
      inputValidator: config.inputSchema ? createValidator<Record<string, unknown>>(config.inputSchema) : undefined,
      outputValidator: config.outputSchema ? createValidator<Record<string, unknown>>(config.outputSchema) : undefined,
      hasInputSchema: config.inputSchema !== undefined,
      annotations: config.annotations,
      _meta: config._meta,
      enabled: true,
      handler,
      handle: {
        get enabled() {
          return record.enabled;
        },
        set enabled(value: boolean) {
          record.enabled = value;
        },
        enable() {
          record.enabled = true;
          notifyListChanged();
        },
        disable() {
          record.enabled = false;
          notifyListChanged();
        },
        update(patch: Partial<ToolConfig>) {
          if ("title" in patch) record.title = patch.title;
          if ("description" in patch) record.description = patch.description;
          if ("inputSchema" in patch) {
            record.inputSchema = patch.inputSchema;
            record.hasInputSchema = patch.inputSchema !== undefined;
            record.inputValidator = patch.inputSchema
              ? createValidator<Record<string, unknown>>(patch.inputSchema)
              : undefined;
          }
          if ("outputSchema" in patch) {
            record.outputSchema = patch.outputSchema;
            record.outputValidator = patch.outputSchema
              ? createValidator<Record<string, unknown>>(patch.outputSchema)
              : undefined;
          }
          if ("annotations" in patch) record.annotations = patch.annotations;
          if ("_meta" in patch) record._meta = patch._meta;
          notifyListChanged();
        },
        remove: () => {
          if (this._registeredTools.get(name) !== record) return;
          this._registeredTools.delete(name);
          notifyListChanged();
        },
      },
    };
    this._registeredTools.set(name, record);
    if (!this._appCapabilities.tools && !this._transport) {
      this._appCapabilities = { ...this._appCapabilities, tools: { listChanged: true } };
    }
    notifyListChanged();
    return record.handle;
  }

  private _rejectAllPending(reason: Error): void {
    for (const [id, pending] of this._pending) {
      this._pending.delete(id);
      if (pending.timer !== undefined) clearTimeout(pending.timer);
      pending.cleanupAbort?.();
      pending.reject(reason);
    }
    for (const [id, controller] of this._inFlightRequests) {
      this._inFlightRequests.delete(id);
      controller.abort(reason);
    }
  }

  private _emitCancelled(requestId: number, reason: string): void {
    if (!this._transport) return;
    void this._notification("notifications/cancelled", { requestId, reason }).catch(() => {});
  }

  private _request(method: string, params?: Record<string, unknown>, options?: RequestOptions): Promise<unknown> {
    const transport = this._transport;
    if (!transport) return Promise.reject(new Error("Not connected"));
    const signal = options?.signal;
    if (signal?.aborted) {
      return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error("Request aborted"));
    }

    const id = ++this._nextId;
    return new Promise<unknown>((resolve, reject) => {
      const entry: PendingRequest = { resolve, reject };
      const cleanup = () => {
        this._pending.delete(id);
        if (entry.timer !== undefined) clearTimeout(entry.timer);
        entry.cleanupAbort?.();
      };

      const timeoutMs = options?.timeout ?? DEFAULT_TIMEOUT_MS;
      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          cleanup();
          const err = new Error(`Request timed out: ${method}`);
          this._emitCancelled(id, err.message);
          reject(err);
        }, timeoutMs);
      }

      if (signal) {
        const onAbort = () => {
          cleanup();
          const err = signal.reason instanceof Error ? signal.reason : new Error("Request aborted");
          this._emitCancelled(id, err.message);
          reject(err);
        };
        signal.addEventListener("abort", onAbort, { once: true });
        entry.cleanupAbort = () => signal.removeEventListener("abort", onAbort);
      }

      this._pending.set(id, entry);
      const payload = params === undefined
        ? { jsonrpc: "2.0" as const, id, method }
        : { jsonrpc: "2.0" as const, id, method, params };
      Promise.resolve(transport.send(payload)).catch((err) => {
        if (!this._pending.has(id)) return;
        cleanup();
        reject(err instanceof Error ? err : new Error(String(err)));
      });
    });
  }

  private _notification(method: string, params?: Record<string, unknown>): Promise<void> {
    const transport = this._transport;
    if (!transport) return Promise.reject(new Error("Not connected"));
    const payload = params === undefined
      ? { jsonrpc: "2.0" as const, method }
      : { jsonrpc: "2.0" as const, method, params };
    return Promise.resolve(transport.send(payload));
  }

  private _onMessage(raw: unknown): void {
    if (typeof raw !== "object" || raw === null) return;
    const msg = raw as Record<string, unknown>;
    if (msg.jsonrpc !== "2.0") return;

    if (typeof msg.method === "string") {
      if ("id" in msg && msg.id !== undefined && (typeof msg.id === "string" || typeof msg.id === "number")) {
        void this._handleRequest(msg.id, msg.method, msg.params);
      } else {
        this._handleNotification(msg.method, msg.params);
      }
      return;
    }

    if (typeof msg.id === "number") {
      const pending = this._pending.get(msg.id);
      if (!pending) return;
      this._pending.delete(msg.id);
      if (pending.timer !== undefined) clearTimeout(pending.timer);
      pending.cleanupAbort?.();
      if ("error" in msg && typeof msg.error === "object" && msg.error !== null) {
        const errObj = msg.error as { code?: number; message?: string; data?: unknown };
        const err = Object.assign(
          new Error(errObj.message ?? `JSON-RPC error ${errObj.code ?? ERR_INTERNAL}`),
          { code: errObj.code ?? ERR_INTERNAL, ...(errObj.data !== undefined ? { data: errObj.data } : {}) },
        );
        pending.reject(err);
      } else {
        pending.resolve(msg.result);
      }
    }
  }

  private async _handleRequest(id: string | number, method: string, rawParams: unknown): Promise<void> {
    const transport = this._transport;
    if (!transport) return;
    const abortController = new AbortController();
    this._inFlightRequests.set(id, abortController);
    try {
      const result = await this._dispatchRequest(id, method, rawParams, abortController.signal);
      if (abortController.signal.aborted || this._transport !== transport) return;
      await transport.send({ jsonrpc: "2.0", id, result });
    } catch (error) {
      if (abortController.signal.aborted || this._transport !== transport) return;
      const err = error as { code?: unknown; message?: unknown };
      const code = typeof err?.code === "number" ? err.code : ERR_INTERNAL;
      const message = error instanceof Error ? error.message : String(error);
      await transport.send({ jsonrpc: "2.0", id, error: { code, message } }).catch(() => {});
    } finally {
      if (this._inFlightRequests.get(id) === abortController) {
        this._inFlightRequests.delete(id);
      }
    }
  }

  private async _dispatchRequest(
    id: string | number,
    method: string,
    rawParams: unknown,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (rawParams !== undefined && !isPlainObject(rawParams)) {
      throw rpcError(ERR_INVALID_PARAMS, `Invalid params for ${method}: expected object`);
    }
    const params = (rawParams ?? {}) as Record<string, unknown>;
    switch (method) {
      case "ping":
        return {};
      case "ui/resource-teardown": {
        if (!this.onteardown) return {};
        return (await this.onteardown(params)) ?? {};
      }
      case "tools/list": {
        if (params.cursor !== undefined && typeof params.cursor !== "string") {
          throw rpcError(ERR_INVALID_PARAMS, "Invalid params for tools/list: cursor must be a string");
        }
        const tools: Array<Record<string, unknown>> = [];
        for (const [name, tool] of this._registeredTools) {
          if (!tool.enabled) continue;
          const entry: Record<string, unknown> = {
            name,
            inputSchema: tool.inputSchema ?? { type: "object", properties: {} },
          };
          if (tool.title !== undefined) entry.title = tool.title;
          if (tool.description !== undefined) entry.description = tool.description;
          if (tool.outputSchema !== undefined) entry.outputSchema = tool.outputSchema;
          if (tool.annotations !== undefined) entry.annotations = tool.annotations;
          if (tool._meta !== undefined) entry._meta = tool._meta;
          tools.push(entry);
        }
        return { tools };
      }
      case "tools/call": {
        const name = params.name;
        if (typeof name !== "string" || name.length === 0) {
          throw rpcError(ERR_INVALID_PARAMS, "Invalid params for tools/call: name must be a non-empty string");
        }
        if (params.arguments !== undefined && !isPlainObject(params.arguments)) {
          throw rpcError(ERR_INVALID_PARAMS, "Invalid params for tools/call: arguments must be an object");
        }
        const tool = this._registeredTools.get(name);
        if (!tool) throw rpcError(ERR_INTERNAL, `Tool ${name} not found`);
        if (!tool.enabled) throw rpcError(ERR_INTERNAL, `Tool ${name} is disabled`);
        const extra: ToolHandlerExtra = { requestId: id, signal };
        let result: CallToolResult;
        if (tool.hasInputSchema) {
          const rawArgs = params.arguments ?? {};
          const parsed = tool.inputValidator!.safeParse(rawArgs);
          if (!parsed.success) {
            throw rpcError(ERR_INTERNAL, `Invalid input for tool ${name}: ${parsed.error.message}`);
          }
          result = await tool.handler(parsed.data, extra);
        } else {
          result = await tool.handler(extra);
        }
        if (tool.outputValidator && !result.isError) {
          const out = tool.outputValidator.safeParse(result.structuredContent);
          if (!out.success) {
            throw rpcError(ERR_INTERNAL, `Invalid output for tool ${name}: ${out.error.message}`);
          }
          result = { ...result, structuredContent: out.data };
        }
        return result as Record<string, unknown>;
      }
      default:
        throw rpcError(ERR_METHOD_NOT_FOUND, `Method not found: ${method}`);
    }
  }

  private _reportNotificationError(method: string, detail: string): void {
    this.onerror?.(new Error(`Invalid ${method} notification: ${detail}`));
  }

  private _handleNotification(method: string, rawParams: unknown): void {
    if (method === "notifications/cancelled") {
      if (!isPlainObject(rawParams)) return;
      const reqId = rawParams.requestId;
      if (typeof reqId !== "string" && typeof reqId !== "number") return;
      const controller = this._inFlightRequests.get(reqId);
      if (controller) {
        this._inFlightRequests.delete(reqId);
        const reason = typeof rawParams.reason === "string" ? rawParams.reason : "Request cancelled";
        controller.abort(new Error(reason));
      }
      return;
    }

    switch (method) {
      case "ui/notifications/tool-input":
      case "ui/notifications/tool-input-partial": {
        if (rawParams !== undefined && !isPlainObject(rawParams)) {
          this._reportNotificationError(method, "params must be an object");
          return;
        }
        const params = (rawParams ?? {}) as Record<string, unknown>;
        if (params.arguments !== undefined && !isPlainObject(params.arguments)) {
          this._reportNotificationError(method, "arguments must be an object");
          return;
        }
        const eventName = method === "ui/notifications/tool-input" ? "toolinput" : "toolinputpartial";
        this._dispatch(eventName, params as AppEventMap[typeof eventName]);
        break;
      }
      case "ui/notifications/tool-result": {
        if (rawParams !== undefined && !isPlainObject(rawParams)) {
          this._reportNotificationError(method, "params must be an object");
          return;
        }
        const params = (rawParams ?? {}) as Record<string, unknown>;
        const err = validateToolResultNotification(params);
        if (err) {
          this._reportNotificationError(method, err);
          return;
        }
        const normalized = params.content === undefined ? { ...params, content: [] } : params;
        this._dispatch("toolresult", normalized as unknown as CallToolResult);
        break;
      }
      case "ui/notifications/tool-cancelled": {
        if (rawParams !== undefined && !isPlainObject(rawParams)) {
          this._reportNotificationError(method, "params must be an object");
          return;
        }
        const params = (rawParams ?? {}) as Record<string, unknown>;
        if (params.reason !== undefined && typeof params.reason !== "string") {
          this._reportNotificationError(method, "reason must be a string");
          return;
        }
        this._dispatch("toolcancelled", params as AppEventMap["toolcancelled"]);
        break;
      }
      case "ui/notifications/host-context-changed": {
        if (!isPlainObject(rawParams)) {
          this._reportNotificationError(method, "params must be an object");
          return;
        }
        const err = validateHostContext(rawParams);
        if (err) {
          this._reportNotificationError(method, err);
          return;
        }
        const update = rawParams as McpUiHostContext;
        this._hostContext = { ...this._hostContext, ...update };
        this._dispatch("hostcontextchanged", update);
        break;
      }
      default:
        break;
    }
  }

  setupSizeChangedNotifications(): () => void {
    if (typeof ResizeObserver === "undefined" || typeof document === "undefined" || typeof requestAnimationFrame === "undefined") {
      return () => {};
    }
    let disposed = false;
    let rafId: number | null = null;
    let lastWidth = 0;
    let lastHeight = 0;
    const measure = () => {
      if (disposed || rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (disposed) return;
        const root = document.documentElement;
        const prev = root.style.height;
        root.style.height = "max-content";
        const height = Math.ceil(root.getBoundingClientRect().height);
        root.style.height = prev;
        const width = Math.ceil(window.innerWidth);
        if (width !== lastWidth || height !== lastHeight) {
          lastWidth = width;
          lastHeight = height;
          void this.sendSizeChanged({ width, height }).catch(() => {});
        }
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.documentElement);
    if (document.body) observer.observe(document.body);
    return () => {
      disposed = true;
      if (rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      observer.disconnect();
    };
  }

  async connect(transport?: Transport, options?: RequestOptions): Promise<void> {
    if (this._transport) {
      throw new Error("App is already connected. Call close() before connecting again.");
    }
    const active = transport ?? new PostMessageTransport(window.parent, window.parent);
    this._initialized = false;
    this._transport = active;
    active.onmessage = (message: unknown) => this._onMessage(message);
    active.onerror = (error: Error) => this.onerror?.(error);
    active.onclose = () => {
      if (this._transport !== active) return;
      this._cleanupResize?.();
      this._cleanupResize = undefined;
      this._transport = undefined;
      this._initialized = false;
      this._rejectAllPending(new Error("Connection closed"));
    };

    try {
      await active.start();
      const rawResult = await this._request(
        "ui/initialize",
        {
          appCapabilities: this._appCapabilities,
          appInfo: this._appInfo,
          protocolVersion: LATEST_PROTOCOL_VERSION,
        },
        options,
      );
      const initErr = validateInitializeResult(rawResult);
      if (initErr) {
        throw new Error(initErr);
      }
      const result = rawResult as McpUiInitializeResult;
      this._hostCapabilities = result.hostCapabilities;
      this._hostInfo = result.hostInfo;
      this._hostContext = result.hostContext;
      await this._notification("ui/notifications/initialized");
      this._initialized = true;
      if (this.options.autoResize !== false) {
        this._cleanupResize = this.setupSizeChangedNotifications();
      }
    } catch (error) {
      await this.close().catch(() => {});
      throw error;
    }
  }

  async close(): Promise<void> {
    this._cleanupResize?.();
    this._cleanupResize = undefined;
    const active = this._transport;
    this._transport = undefined;
    this._initialized = false;
    this._rejectAllPending(new Error("Connection closed"));
    if (active) {
      active.onmessage = undefined;
      active.onerror = undefined;
      active.onclose = undefined;
      await active.close();
    }
  }

  openLink(params: { url: string }, options?: RequestOptions): Promise<McpUiOpenLinkResult> {
    return this._request("ui/open-link", params, options) as Promise<McpUiOpenLinkResult>;
  }

  sendOpenLink(params: { url: string }, options?: RequestOptions): Promise<McpUiOpenLinkResult> {
    return this.openLink(params, options);
  }

  downloadFile(
    params: { contents: Array<EmbeddedResourceBlock | ResourceLinkBlock> },
    options?: RequestOptions,
  ): Promise<McpUiDownloadFileResult> {
    return this._request("ui/download-file", params, options) as Promise<McpUiDownloadFileResult>;
  }

  sendMessage(
    params: { role: "user"; content: ContentBlock[] },
    options?: RequestOptions,
  ): Promise<McpUiMessageResult> {
    return this._request("ui/message", params, options) as Promise<McpUiMessageResult>;
  }

  sendLog(params: { level: string; logger?: string; data: unknown }): Promise<void> {
    return this._notification("notifications/message", params);
  }

  updateModelContext(
    params: { content?: ContentBlock[]; structuredContent?: Record<string, unknown> },
    options?: RequestOptions,
  ): Promise<Record<string, unknown>> {
    return this._request("ui/update-model-context", params, options) as Promise<Record<string, unknown>>;
  }

  requestDisplayMode(
    params: { mode: McpUiDisplayMode },
    options?: RequestOptions,
  ): Promise<McpUiRequestDisplayModeResult> {
    return this._request("ui/request-display-mode", params, options) as Promise<McpUiRequestDisplayModeResult>;
  }

  sendSizeChanged(params: { width?: number; height?: number }): Promise<void> {
    return this._notification("ui/notifications/size-changed", params);
  }

  requestTeardown(params: Record<string, unknown> = {}): Promise<void> {
    return this._notification("ui/notifications/request-teardown", params);
  }

  sendToolListChanged(params: Record<string, unknown> = {}): Promise<void> {
    return this._notification("notifications/tools/list_changed", params);
  }
}
