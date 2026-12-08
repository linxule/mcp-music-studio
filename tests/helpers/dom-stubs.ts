import { vi } from "vitest";

export class FakeDomElement extends EventTarget {
  id = "";
  className = "";
  hidden = false;
  textContent = "";
  innerHTML = "";
  type = "";
  title = "";
  value = "";
  open = false;
  disabled = false;
  removed = false;
  width = 0;
  height = 0;
  within: string | null = null;
  attrs = new Map<string, string>();
  listeners = new Map<string, Array<(ev: any) => unknown>>();
  placedAfter: FakeDomElement | null = null;
  appendedTo: FakeDomElement | null = null;
  private parts = new Map<string, FakeDomElement>();
  private classes = new Set<string>();

  classList = {
    add: (name: string) => void this.classes.add(name),
    remove: (name: string) => void this.classes.delete(name),
    contains: (name: string) => this.classes.has(name),
    toggle: (name: string, on?: boolean) => {
      const want = on ?? !this.classes.has(name);
      if (want) this.classes.add(name);
      else this.classes.delete(name);
      return want;
    },
  };

  constructor(public tagName: string, within: string | null = null) {
    super();
    this.within = within;
  }

  override addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
    if (typeof listener === "function") {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener as (ev: any) => unknown]);
    }
    super.addEventListener(type, listener, options);
  }
  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) {
    if (typeof listener === "function") {
      this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== listener));
    }
    super.removeEventListener(type, listener, options);
  }
  closest(sel: string): FakeDomElement | null {
    return sel === this.within ? this : null;
  }

  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  after(...els: FakeDomElement[]) {
    for (const el of els) el.placedAfter = this;
  }
  append(...els: FakeDomElement[]) {
    for (const el of els) el.appendedTo = this;
  }
  insertBefore(el: FakeDomElement) {
    el.appendedTo = this;
  }
  remove() {
    this.removed = true;
  }
  focus() {
    const g = globalThis as { document?: { activeElement?: unknown } };
    if (g.document) g.document.activeElement = this;
  }
  select() {}
  contains() {
    return false;
  }
  querySelector(sel: string) {
    if (!this.parts.has(sel)) this.parts.set(sel, new FakeDomElement(sel));
    return this.parts.get(sel)!;
  }
  click() {
    if (!this.disabled) this.dispatchEvent(new Event("click"));
  }
}

export function fakeDocument(ids: string[]) {
  const byId = new Map(
    ids.map((id) => {
      const el = new FakeDomElement("button");
      el.id = id;
      return [id, el] as const;
    }),
  );
  const created: FakeDomElement[] = [];
  const main = new FakeDomElement("main");
  const doc = Object.assign(new EventTarget(), {
    activeElement: null as FakeDomElement | null,
    documentElement: { dataset: {} as Record<string, string> },
    body: new FakeDomElement("body"),
    getElementById: (id: string) => byId.get(id) ?? null,
    createElement: (tag: string) => {
      const el = new FakeDomElement(tag);
      created.push(el);
      return el;
    },
    querySelector: (sel: string) => (sel === "main" ? main : null),
  });
  return {
    doc,
    byId,
    created,
    main,
    el: (id: string) => byId.get(id)!,
  };
}

export function fakeRoomAudioContext(sampleRate = 8000) {
  const connections: [string, unknown][] = [];
  const node = (name: string) => ({
    name,
    gain: { value: 1, setTargetAtTime: vi.fn() },
    delayTime: { value: 0 },
    frequency: { value: 0 },
    type: "",
    buffer: null as unknown,
    connect(target: unknown) {
      connections.push([name, target]);
    },
    start: vi.fn(),
  });
  const destination = { name: "destination" };
  const ctx = {
    sampleRate,
    currentTime: 0,
    destination,
    createGain: () => node("gain"),
    createDelay: () => node("delay"),
    createConvolver: () => node("convolver"),
    createBiquadFilter: () => node("lowpass"),
    createBuffer: (_channels: number, length: number) => {
      const data = [new Float32Array(length), new Float32Array(length)];
      return { length, getChannelData: (c: number) => data[c] };
    },
    createBufferSource: () => node("source"),
  };
  return { ctx, destination, connections };
}

export function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function fakeMediaRecorder(supportedMimes: string[] = ["video/webm;codecs=vp9,opus"]) {
  const supported = new Set(supportedMimes);
  const recorders: Array<{
    stream: unknown;
    options: Record<string, unknown>;
    state: string;
    mimeType: string;
    timeslice?: number;
    ondataavailable: (event: { data: Blob }) => void;
    onstop: () => void;
    start(timeslice: number): void;
    stop(): void;
  }> = [];
  class FakeRecorder {
    static isTypeSupported = (m: string) => supported.has(m);
    state = "inactive";
    mimeType: string;
    timeslice?: number;
    ondataavailable!: (event: { data: Blob }) => void;
    onstop!: () => void;
    constructor(public stream: unknown, public options: Record<string, unknown>) {
      this.mimeType = String(options.mimeType ?? "");
      recorders.push(this);
    }
    start(timeslice: number) {
      this.state = "recording";
      this.timeslice = timeslice;
    }
    stop() {
      this.state = "inactive";
    }
  }
  return { FakeRecorder, recorders };
}
