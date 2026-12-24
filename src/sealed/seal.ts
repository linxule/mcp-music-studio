/**
 * @file A pattern is somebody's program, and Strudel can only be asked what it plays by running it.
 * Here it runs in QuickJS: a second JavaScript, made of WebAssembly, whose whole world is a piece of
 * memory. Strudel, the stage and our listener are loaded into it as one script; nothing of ours is
 * within reach from in there, because nothing is handed in but text and a clock, and nothing comes
 * out but text (crossing.ts makes data of it).
 *
 * How long: QuickJS asks after every ten thousand steps whether to go on, and the steps are the
 * clock. So a piece gets the same answer on a busy machine as on an idle one, and in Cloudflare's
 * network, where the time stands still while a program runs. Only a machine that takes more than
 * twice as long as an ordinary one goes by its own clock, and then nobody knows whose fault it is:
 * `Stopped` says which of the two ran out. How much: the memory cannot grow beyond
 * its size.
 *
 * There are two worlds in it. The pattern runs in one, with Strudel and the stage, and may change
 * there what it likes. Our listener stands in the other, with a language of its own (reads.ts), and
 * only that one writes what comes out. What it writes is what the pattern shows it.
 *
 * And nothing stays: once all is loaded, a picture is taken of the memory, and every pattern
 * begins with that picture.
 */
import { newQuickJSWASMModuleFromVariant, newVariant, type QuickJSContext, type QuickJSHandle, type QuickJSRuntime, type QuickJSSyncVariant } from "quickjs-emscripten-core";
import { BETWEEN } from "./between.js";
import { LONGEST, ranFrom, stretchFrom, Stopped, type Ask, type Asked, type Ran, type Stretch } from "./crossing.js";

const PAGE = 65_536;
/** All of it, with 11 MB for Strudel. The longest piece in our gallery takes 23. On the Worker, 128 are there for everything, and the picture takes 16. */
const MOST_PAGES = (40 << 20) / PAGE;
const FIRST_PAGES = (16 << 20) / PAGE;
/** Every piece in our guides fits into an eighth of it. With twice as much, the stack of the JavaScript around it ends first. */
const STACK = 256 << 10;
/** What an ordinary machine needs for ten thousand steps, in milliseconds. */
const STEPS_MS = 0.4;
/** How many times as long it may take here. */
const SLOWER = 2;
export { Stopped };

export interface Parts { wasm: WebAssembly.Module; script: string; variant: QuickJSSyncVariant }
type Call = "run" | "wake" | "settle" | "begin" | "answer" | "stretch";

export class Seal {
  private steps = 0;
  private most = 0;
  private began = 0;
  /** What it was given when it was last asked something, and the steps it had taken by then. */
  private given = 0;
  private before = 0;
  private stopped = false;
  /** It wanted more memory than there is. Whoever catches that and goes on is stopped at the next question. */
  private full = false;
  private broken = false;
  /** Of the code that is played. */
  private length = 0;

  private constructor(private readonly runtime: QuickJSRuntime, private readonly memory: WebAssembly.Memory, private readonly inside: Record<Call, { vm: QuickJSContext; call: QuickJSHandle }>) {}
  private picture!: Uint8Array;

  static async load({ wasm, script, variant }: Parts): Promise<Seal> {
    const memory = new WebAssembly.Memory({ initial: FIRST_PAGES, maximum: MOST_PAGES });
    const quick = await newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmModule: wasm, wasmMemory: memory }));
    const runtime = quick.newRuntime();
    runtime.setMaxStackSize(STACK);
    let seal: Seal | null = null;
    memory.grow = (pages) => {
      try { return WebAssembly.Memory.prototype.grow.call(memory, pages); } catch (error) {
        if (seal) seal.full = true;
        throw error;
      }
    };
    /** A world, and what its script has laid out. It is held from here on, whatever becomes of the names in there. */
    const world = (code: string) => {
      const vm = runtime.newContext(), run = (code: string) => vm.unwrapResult(vm.evalCode(code, "strudel.js"));
      vm.newFunction("work", () => vm.newNumber(seal?.spent() ?? 0)).consume((clock) => vm.setProp(vm.global, "work", clock));
      run(code).dispose();
      const laid = run("const it = sealed; delete globalThis.sealed; it");
      return { vm, laid, of: (name: Call) => ({ vm, call: vm.getProp(laid, name) }) };
    };
    const [runs, reads] = script.split(BETWEEN).map(world) as [ReturnType<typeof world>, ReturnType<typeof world>];
    const looks = reads.vm.unwrapResult(reads.vm.callMethod(reads.laid, "look", [runs.laid])), ours = (name: Call) => ({ vm: reads.vm, call: reads.vm.getProp(looks, name) });
    seal = new Seal(runtime, memory, { run: runs.of("run"), wake: runs.of("wake"), settle: ours("settle"), begin: ours("begin"), answer: ours("answer"), stretch: ours("stretch") });
    for (const handle of [runs.laid, reads.laid, looks]) handle.dispose();
    seal.began = Date.now();
    runtime.setInterruptHandler(() => seal!.over());
    // One pattern goes ahead, for what Strudel only makes when it is first asked.
    seal.start(20_000);
    seal.run({ code: 's("bd")', cycles: 1 });
    seal.call("settle");
    const whole = new Uint8Array(memory.buffer);
    let end = whole.length;
    while (end && !whole[end - 1]) end--;
    seal.picture = whole.slice(0, end);
    return seal;
  }

  /** No longer usable: something went wrong in QuickJS itself. Load another. */
  get lost(): boolean { return this.broken; }
  /** Work done for this pattern, in milliseconds of an ordinary machine. */
  spent(): number { return Math.max(this.steps * STEPS_MS, (Date.now() - this.began) / SLOWER); }

  private over(): boolean {
    this.steps++;
    return this.stopped || (this.stopped = this.full || this.spent() > this.most);
  }
  private start(ms: number): void { this.most = this.spent() + ms; this.given = ms; this.before = this.steps; this.stopped = false; }

  /** Runs what `call` does in there. Whatever goes wrong, nothing is asked of this pattern again. */
  private within<T>(call: () => T): T {
    try {
      return call();
    } catch (error) {
      if (error instanceof Stopped) throw error;
      // Not an error in there, but of the machine itself: its stack is left as it was.
      this.broken = true;
      throw new Stopped(error instanceof RangeError ? "deep" : "broken", String(error));
    }
  }
  private call(name: Call, text?: string): string | boolean {
    const { vm, call } = this.inside[name], args = text === undefined ? [] : [vm.newString(text)], result = vm.callFunction(call, vm.undefined, ...args);
    for (const arg of args) arg.dispose();
    if (result.error) throw this.failure(result.error);
    return result.value.consume((value) => {
      if (vm.typeof(value) !== "string") return vm.typeof(value) === "boolean" && vm.dump(value) === true;
      if (vm.getProp(value, "length").consume((length) => vm.getNumber(length)) > LONGEST) throw new Stopped("broken", "too long an answer");
      return vm.getString(value);
    });
  }
  /** What was thrown is not asked: whatever it says, somebody else may have written. */
  private failure(thrown?: QuickJSHandle): Stopped {
    thrown?.dispose();
    const worked = (this.steps - this.before) * STEPS_MS >= this.given;
    return new Stopped(this.full ? "memory" : !this.stopped ? "broken" : worked ? "work" : "time");
  }

  private run(asked: Asked): Ran {
    this.length = asked.code.length;
    this.call("begin", JSON.stringify(asked));
    this.call("run", asked.code);
    for (;;) {
      const jobs = this.runtime.executePendingJobs();
      if (jobs.error) throw this.failure(jobs.error);
      if (this.stopped || this.full) throw this.failure();
      const said = this.call("answer");
      if (this.full) throw this.failure();
      if (said) return ranFrom(said as string, this.length);
      if (!this.call("wake") && !this.runtime.hasPendingJob()) throw new Stopped("waits");
    }
  }

  /** Runs a pattern, in a world where none has run before, for so many milliseconds at most. */
  play(asked: Asked, ms: number): Ran {
    new Uint8Array(this.memory.buffer).set(this.picture);
    new Uint8Array(this.memory.buffer).fill(0, this.picture.length);
    this.steps = 0;
    this.full = false;
    this.began = Date.now();
    this.start(ms);
    return this.within(() => this.run(asked));
  }
  /** What the pattern that ran last plays from one bar to another. */
  stretch(ask: Ask, ms: number): Stretch {
    this.start(ms);
    return this.within(() => stretchFrom(this.call("stretch", JSON.stringify(ask)) as string, ask, this.length));
  }
}
