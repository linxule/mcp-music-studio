/**
 * @file A player that nobody sees or hears is only its page: its notes, the last picture, and its place in the music.
 * A chat can have thirty of them, and each stays for as long as the chat is open. So whoever draws asks here whether
 * anybody looks, whoever plays hands over notes only while the clock of the sound goes, and when it has been silent for
 * a while that clock is stopped. What can be had again then goes, if nobody looks either.
 */

export interface Sight {
  /** Its tab is behind another, or its frame is out of the window. A browser may wake it no more than once a second then. */
  readonly away: boolean;
  /** Told at once when that changes. Gives back how to end it. */
  onTurn(tell: () => void): () => void;
}

export function watchSight(): Sight {
  const told = new Set<() => void>();
  let inside = true, away = document.hidden;
  const look = () => {
    if (away === (document.hidden || !inside)) return;
    away = !away;
    for (const tell of told) tell();
  };
  document.addEventListener("visibilitychange", look);
  new IntersectionObserver((seen) => { inside = seen.at(-1)!.isIntersecting; look(); }).observe(document.documentElement);
  return { get away() { return away; }, onTurn: (tell) => (told.add(tell), () => told.delete(tell)) };
}

/**
 * Every `ms`, and at once when somebody goes, for after that it may be a second until the next time. But only while the clock
 * of the sound goes: whoever begins a note on one that stands may set it going, and nobody has pressed Play. Gives back how to end it.
 */
export function everyWhile(context: BaseAudioContext, tick: () => void, ms: number, sight?: Sight): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const runs = () => context.state === "running", look = () => {
    clearInterval(timer);
    timer = runs() ? setInterval(tick, ms) : undefined;
  };
  const gone = sight?.onTurn(() => { if (runs()) tick(); });
  context.addEventListener("statechange", look);
  look();
  return () => { clearInterval(timer); gone?.(); context.removeEventListener("statechange", look); };
}

/** Settles when the clock of the sound goes. Until then nobody hears anything. */
export const goes = (context: BaseAudioContext): Promise<void> => new Promise((done) => {
  const look = () => {
    if (context.state !== "running") return;
    context.removeEventListener("statechange", look);
    done();
  };
  context.addEventListener("statechange", look);
  look();
});

export interface Holder {
  sight: Sight;
  /** The clock of the sound, as soon as there is one. */
  context(): AudioContext | null;
  /** Where all that one hears comes out. Asked only while that clock goes. */
  out(): AudioNode;
  /** It plays, though there may be a rest in the music. */
  plays(): boolean;
  /** Nobody hears or sees it: what can be had again goes. */
  leave(): void;
  /** Somebody looks at it, for the first time or again, and may press Play. */
  back(): void;
}

/** It is silent when it was so that many times in a row, each time for the last two thirds of a second: between two echoes it may be so once. */
const LISTENS_MS = 600, HEARS = 32_768, TIMES = 5, SILENCE = 1e-4;
/** Whoever reads a little further may come back, and whoever only scrolls past presses nothing. */
const LEAVES_MS = 10_000, PAST_MS = 200;

/** Gives back what to call when something is going to sound, or has ended: the clock of the sound goes for as long as somebody looks, or there is anything to hear. */
export function atRest({ sight, context, out, plays, leave, back }: Holder): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined, coming: typeof timer, ear: AnalyserNode | null = null, silent = 0, asleep: AudioContext | null = null;
  const sounds = (node = out()): boolean => {
    if (ear?.context !== node.context) node.connect((ear = new AnalyserNode(node.context, { fftSize: HEARS })));
    const heard = new Float32Array(HEARS);
    ear.getFloatTimeDomainData(heard);
    return heard.some((x) => Math.abs(x) > SILENCE);
  };
  const listen = () => {
    const clock = context(), runs = clock?.state === "running";
    // Whoever ends that says so.
    if (runs && plays()) return;
    silent = runs && sounds() ? 0 : silent + 1;
    if (silent < TIMES) return void (timer = setTimeout(listen, LISTENS_MS));
    // While somebody looks it goes on: WebKit takes a second to set going one that has stood for half a minute.
    if (!sight.away) return;
    // The system has stopped it in the middle of the music, for a telephone call. It goes on where it was.
    if (plays() && clock?.currentTime) return;
    if (runs) void (asleep = clock).suspend();
    timer = setTimeout(leave, LEAVES_MS);
  };
  const again = () => {
    clearTimeout(timer);
    silent = 0;
    listen();
  };
  const wake = () => { void asleep?.resume(); asleep = null; };
  sight.onTurn(() => {
    clearTimeout(coming);
    if (!sight.away) wake(), coming = setTimeout(back, PAST_MS);
    again();
  });
  return () => {
    wake();
    again();
  };
}
