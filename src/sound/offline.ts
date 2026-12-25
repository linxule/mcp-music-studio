/** @file Rendering, with the notes handed over a few seconds at a time: a thousand that wait cost as much as a thousand that sound, and ten minutes would never be over. */

import { channelsOf, giveBack } from "./give-back.js";

const AT_ONCE_SECONDS = 2;

/** `give(until, at)` hands over what begins before `until`, at least two seconds ahead, and says whether there is more. */
export async function renderBit(context: OfflineAudioContext, give: (until: number, at: number) => Promise<boolean>): Promise<AudioBuffer> {
  // Firefox cannot stop on the way.
  const stops = typeof context.suspend === "function", more = await give(stops ? 2 * AT_ONCE_SECONDS : Infinity, 0);
  return new Promise((resolve, reject) => {
    const stopAt = (at: number) => {
      if (at >= context.length / context.sampleRate) return;
      void context.suspend(at).then(async () => {
        if (await give(at + 2 * AT_ONCE_SECONDS, at)) stopAt(at + AT_ONCE_SECONDS);
        await context.resume();
      }).catch(reject);
    };
    if (more) stopAt(AT_ONCE_SECONDS);
    context.startRendering().then(resolve, reject);
  });
}

/** So much of it, from its sample `first` on. What was rendered goes as it is copied. */
export function cutOut(rendered: AudioBuffer, first: number, length: number): AudioBuffer {
  const { numberOfChannels, sampleRate } = rendered, cut = new AudioBuffer({ numberOfChannels, sampleRate, length });
  channelsOf(rendered).forEach((channel, c) => {
    cut.copyToChannel(channel.subarray(first, first + length) as Float32Array<ArrayBuffer>, c);
    giveBack([channel]);
  });
  return cut;
}
