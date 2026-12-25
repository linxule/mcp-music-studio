/** An audio clock that moves when told to, and remembers what was asked of it. */
export class FakeAudio extends EventTarget {
  currentTime = 0;
  /** Of the clock. */
  state = "running";
  is(state: "running" | "suspended"): void { this.state = state; this.dispatchEvent(new Event("statechange")); }
  sampleRate = 44100;
  destination = this.node();
  started: { pitch: number; when: number; offset: number; stopped: number; cut: boolean; out: any }[] = [];

  private param(value = 0) {
    const p = { value, setValueAtTime: (v: number) => { p.value = v; }, linearRampToValueAtTime: (v: number) => { p.value = v; }, exponentialRampToValueAtTime: () => {}, setTargetAtTime: (v: number) => { p.value = v; }, cancelScheduledValues: () => {} };
    return p;
  }
  private node(extra: object = {}): any {
    const node: any = { connect: (to: unknown) => (node.to = to), disconnect: () => { node.to = undefined; }, ...extra };
    return node;
  }
  createGain() { return this.node({ gain: this.param(1) }); }
  createStereoPanner() { return this.node({ pan: this.param() }); }
  createDynamicsCompressor() { return this.node({ threshold: this.param(), knee: this.param(), ratio: this.param(), attack: this.param(), release: this.param() }); }
  createBufferSource(): any {
    let record: FakeAudio["started"][number] | undefined;
    const node = this.node({
      buffer: null as unknown, playbackRate: this.param(1), addEventListener: () => {},
      start: (when: number, offset: number) => {
        record = { pitch: (node.buffer as { pitch: number }).pitch, when, offset, stopped: Infinity, cut: false, out: node.to };
        this.started.push(record);
      },
      stop: (when = 0) => {
        record!.stopped = Math.min(record!.stopped, when);
        if (when === 0 && record!.when > this.currentTime) record!.cut = true;
      },
    });
    return node;
  }
  /** Whether a sound's way out is open: every gain after its own envelope is up. */
  open(sound: { out: any }) {
    for (let n = sound.out.to; n; n = n.to) if (n.gain?.value === 0) return false;
    return true;
  }
  /** What reached the listener: everything started and not taken back before its time. */
  get heard() { return this.started.filter((s) => !s.cut); }
}
