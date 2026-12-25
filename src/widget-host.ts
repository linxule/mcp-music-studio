/**
 * @file Shared MCP-App widget host/bridge plumbing for Music Studio widgets.
 *
 * Keeps host theme/style syncing, file export dispatch, chat message sending,
 * model-context updates, audio-session hints, preference persistence, and
 * async button guards in one place without pulling in server/guide/transpiler
 * dependencies.
 */
import {
  type App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";

export type WidgetDisplayMode = "inline" | "fullscreen" | "pip";

/** Hint to the OS (iOS/WebKit) that this widget produces audio playback. */
export function enablePlaybackAudioSession(): void {
  if ("audioSession" in navigator) {
    (navigator as { audioSession?: { type: string } }).audioSession!.type = "playback";
  }
}

/** Apply host theme and CSS variable tokens from a host context update. */
export function applyHostThemeAndVars(ctx: McpUiHostContext): void {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

/** Format an unknown thrown value into a concise error string. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export interface WidgetResourceExport {
  uri: string;
  mimeType: string;
  blob?: string;
  text?: string;
}

/** Dispatch a `ui/download-file` resource export (`blob` base64 or `text`). A host says so when it does not take it. */
export async function downloadWidgetResource(
  app: App,
  { uri, mimeType, blob, text }: WidgetResourceExport,
): Promise<void> {
  const answer = await app.downloadFile({
    contents: [
      {
        type: "resource",
        resource:
          blob !== undefined ? { uri, mimeType, blob } : { uri, mimeType, text: text ?? "" },
      },
    ],
  });
  if (answer?.isError) throw new Error("cancelled, or refused by the app");
}

/** Send a user text message back to the host chat via `ui/message`. */
export async function sendWidgetMessage(app: App, text: string): Promise<void> {
  await app.sendMessage({
    role: "user",
    content: [{ type: "text", text }],
  });
}

export interface ModelContextSender {
  send(text: string): void;
  schedule(text: string, delayMs?: number): void;
  cancel(): void;
}

/**
 * Best-effort, coalesced `app.updateModelContext(...)` sender.
 * Rapid `schedule()` calls collapse to the latest text after `delayMs`.
 */
export function createModelContextSender(
  getApp: () => App | null,
  isSupported: () => boolean,
  defaultDelayMs = 250,
): ModelContextSender {
  let timer: ReturnType<typeof setTimeout> | null = null;

  function cancel(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function send(text: string): void {
    cancel();
    const app = getApp();
    if (!app || !isSupported()) return;
    void app
      .updateModelContext({ content: [{ type: "text", text }] })
      .catch(() => {
        /* context updates are best-effort */
      });
  }

  function schedule(text: string, delayMs = defaultDelayMs): void {
    cancel();
    if (!isSupported()) return;
    timer = setTimeout(() => {
      timer = null;
      send(text);
    }, delayMs);
  }

  return { send, schedule, cancel };
}

/**
 * Run a button's action, one at a time, and optionally swap its label for as
 * long as it takes.
 */
export async function runBusyButton(
  button: HTMLButtonElement,
  busyLabel: string | null,
  action: () => Promise<void>,
  onError?: (err: unknown) => void,
): Promise<void> {
  const idleLabel = button.textContent;
  await whileBusy(button, async () => {
    if (busyLabel !== null) button.textContent = busyLabel;
    try {
      await action();
    } catch (err) {
      onError?.(err);
    } finally {
      if (busyLabel !== null) button.textContent = idleLabel;
    }
  });
}

/** Another press waits for the end of this one. The button is not disabled for that: whoever is on it with the keyboard would lose their place. */
export async function whileBusy(button: HTMLButtonElement, action: () => Promise<void>): Promise<void> {
  if (button.getAttribute("aria-busy") === "true") return;
  button.setAttribute("aria-busy", "true");
  button.setAttribute("aria-disabled", "true");
  try {
    await action();
  } finally {
    button.removeAttribute("aria-busy");
    button.removeAttribute("aria-disabled");
  }
}

/** Read a boolean preference from localStorage, returning `fallback` if unavailable. */
export function readBoolPref(
  key: string,
  fallback: boolean,
  onValue = "on",
  offValue = "off",
): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === onValue) return true;
    if (raw === offValue) return false;
    return fallback;
  } catch {
    return fallback;
  }
}

/** Persist a boolean preference to localStorage (best-effort). */
export function writeBoolPref(
  key: string,
  value: boolean,
  onValue = "on",
  offValue = "off",
): void {
  try {
    localStorage.setItem(key, value ? onValue : offValue);
  } catch {
    /* preference just isn't remembered */
  }
}

/** Create an HTML element with optional attributes, text, and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: {
    className?: string;
    id?: string;
    text?: string;
    title?: string;
    attrs?: Record<string, string | boolean>;
  } = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.id) node.id = props.id;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.title !== undefined) node.title = props.title;
  if (props.attrs) {
    for (const [k, v] of Object.entries(props.attrs)) {
      if (v === false) continue;
      node.setAttribute(k, v === true ? "" : v);
    }
  }
  if (children.length > 0) node.append(...children);
  return node;
}
