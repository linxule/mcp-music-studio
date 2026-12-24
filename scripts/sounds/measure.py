"""How loud a recording is and how high, for those who cut and level it. What it is like otherwise says src/hearing/, by way of hear.mjs."""
import numpy as np
import soundfile as sf
from scipy.signal import lfilter, resample_poly

RATE = 48000
SILENT = 1e-7


def db(x):
    return 10 * np.log10(np.maximum(x, SILENT ** 2))


def resampled(x, sr):
    g = np.gcd(int(sr), RATE)
    return x if sr == RATE else resample_poly(x, RATE // g, sr // g, axis=0)


def read(path):
    x, sr = sf.read(path, dtype="float32", always_2d=True)
    return resampled(np.nan_to_num(x).astype(np.float64), sr), sr


def k_weighted(x):
    """As loudness meters hear (ITU-R BS.1770): the lows count for less, the presence for more."""
    f0, gain, q = 1681.974450955533, 3.999843853973347, 0.7071752369554196
    k, vh = np.tan(np.pi * f0 / RATE), 10 ** (gain / 20)
    vb = vh ** 0.4996667741545416
    a0 = 1 + k / q + k * k
    x = lfilter([(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0], [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0], x, axis=0)
    f0, q = 38.13547087602444, 0.5003270373238773
    k = np.tan(np.pi * f0 / RATE)
    a0 = 1 + k / q + k * k
    return lfilter([1, -2, 1], [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0], x, axis=0)


def power(x, seconds):
    """Mean square over a sliding window, all channels together."""
    n = max(1, int(seconds * RATE))
    c = np.cumsum(np.concatenate([[0], (x ** 2).sum(axis=1)]))
    if len(c) <= n:
        return np.array([c[-1] / n])
    return (c[n:] - c[:-n]) / n


def loudness(x):
    """Decibels of the loudest fifth of a second: about as long as the ear adds up. A sound in mono comes out of both speakers."""
    return float(-0.691 + db((3 - x.shape[1]) * power(k_weighted(x), 0.2).max()))


def pitch_of(x):
    """A pitch in MIDI numbers and how surely it is one, 0 to 1: the period the waveform repeats itself with."""
    best = []
    size = 4096
    for at in range(0, max(1, min(len(x), RATE) - size), size // 2):
        w = x[at:at + size]
        if len(w) < size or (w ** 2).mean() < 1e-9:
            continue
        w = w - w.mean()
        f = np.fft.rfft(w, 2 * size)
        r = np.fft.irfft(np.abs(f) ** 2)[: size // 2 + 1]
        e = np.cumsum(np.concatenate([[0], w ** 2]))
        n = np.arange(len(r))
        norm = np.sqrt(np.maximum(e[size - n] * (e[-1] - e[n]), 1e-12))
        r = r / norm
        lo, hi = int(RATE / 4500), min(len(r) - 2, int(RATE / 28))
        below = np.flatnonzero(r[: hi] < 0.3 * max(0, r[lo:hi].max()))         # past the peak at nothing
        start = max(lo, below[0]) if len(below) else lo
        if start >= hi:
            continue
        seg = r[start:hi]
        top = seg.max()
        peaks = np.flatnonzero((seg[1:-1] >= seg[:-2]) & (seg[1:-1] > seg[2:]) & (seg[1:-1] > 0.92 * top)) + 1
        k = start + (peaks[0] if len(peaks) else int(seg.argmax()))
        a, b, c = r[k - 1], r[k], r[k + 1]
        lag = k + float(np.clip(0.5 * (a - c) / min(a - 2 * b + c, -1e-9), -0.5, 0.5))
        best.append((float(b), 69 + 12 * np.log2(RATE / lag / 440), float((w ** 2).mean())))
    if not best:
        return None, 0.0
    sure = np.array([b[0] for b in best])
    midi = np.array([b[1] for b in best])
    weight = np.array([b[2] for b in best]) * np.maximum(sure, 0) ** 4
    order = np.argsort(midi)
    middle = float(midi[order][np.searchsorted(np.cumsum(weight[order]), weight.sum() / 2)]) if weight.sum() > 0 else float(np.median(midi))
    near = weight[np.abs(midi - middle) < 0.5].sum() / max(weight.sum(), 1e-20)
    clear = float((sure * weight).sum() / max(weight.sum(), 1e-20))
    return middle, clear * near
