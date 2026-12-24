/** @file Who made the sounds, inside the sound file: what a licence asks for goes where the music goes, also when the file is passed on. */

const ascii = (text: string) => new TextEncoder().encode(text);

/** One part of a RIFF file: its name, its length, what is in it, and an even number of bytes. */
function chunk(name: string, ...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const length = parts.reduce((n, part) => n + part.length, 0), out = new Uint8Array(8 + length + (length % 2));
  out.set(ascii(name));
  new DataView(out.buffer).setUint32(4, length, true);
  parts.reduce((at, part) => (out.set(part, at), at + part.length), 8);
  return out;
}

/** The same WAV with these lines as its comment, which players and editors show; as it is when there are none. */
export function signed(wav: Uint8Array, lines: readonly string[]): Uint8Array {
  if (!lines.length) return wav;
  // The zero at its end is a byte and no character: inside a page, a browser reads that character as another.
  const comment = chunk("LIST", ascii("INFO"), chunk("ICMT", ascii(lines.join("\n")), new Uint8Array(1))), at = wav.length + (wav.length % 2), out = new Uint8Array(at + comment.length);
  out.set(wav);
  out.set(comment, at);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}
