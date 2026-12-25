/** @file Memory that goes when it is no longer needed, and not when the browser thinks of it: that can be a gigabyte later. */

export const channelsOf = (buffer: AudioBuffer): Float32Array[] => Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));

/** Whatever plays them plays on, for a source keeps what it was given. (Safari gives back what was never played, and the rest when it clears up.) */
export function giveBack(channels: readonly Float32Array[]): void {
  for (const { buffer } of channels) if (buffer.byteLength) (buffer as ArrayBuffer).transfer?.(0);
}
