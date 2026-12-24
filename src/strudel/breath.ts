/** @file Long work beside music that plays: notes are handed over a tenth of a second ahead, so the page may never stand still for as long. */

const AT_ONCE_MS = 4;

/** To be awaited between any two steps: every few milliseconds it lets the page do what else it has to. */
export function breathing(): () => Promise<void> | void {
  let began = performance.now();
  return () => {
    if (performance.now() - began < AT_ONCE_MS) return;
    return new Promise<void>((done) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => { port1.close(); began = performance.now(); done(); };
      port2.postMessage(0);
    });
  };
}
