/** @file The spectrum of two channels at once: one is given as the real part and one as the imaginary. */

/** A Fourier transform in place, for lengths that are a power of two. */
export function fourier(size: number): (re: Float64Array, im: Float64Array) => void {
  const bits = Math.log2(size);
  if (!Number.isInteger(bits)) throw new Error(`${size} is not a power of two`);
  const [cos, sin] = [new Float64Array(size / 2), new Float64Array(size / 2)];
  for (let i = 0; i < size / 2; i++) [cos[i], sin[i]] = [Math.cos((2 * Math.PI * i) / size), -Math.sin((2 * Math.PI * i) / size)];
  const swap = new Uint32Array(size);
  for (let i = 0; i < size; i++) swap[i] = (swap[i >> 1]! >> 1) | (i & 1 ? size >> 1 : 0);

  return (re, im) => {
    for (let i = 0; i < size; i++) {
      const j = swap[i]!;
      if (j <= i) continue;
      const [r, m] = [re[i]!, im[i]!];
      re[i] = re[j]!; im[i] = im[j]!;
      re[j] = r; im[j] = m;
    }
    for (let half = 1, step = size >> 1; half < size; half <<= 1, step >>= 1) {
      for (let k = 0; k < half; k++) {
        const c = cos[k * step]!, s = sin[k * step]!;
        for (let a = k; a < size; a += half << 1) {
          const b = a + half;
          const r = re[b]! * c - im[b]! * s, m = re[b]! * s + im[b]! * c;
          re[b] = re[a]! - r; im[b] = im[a]! - m;
          re[a] = re[a]! + r; im[a] = im[a]! + m;
        }
      }
    }
  };
}
