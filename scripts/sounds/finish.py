"""What is done to every sound of the shelf before it goes there: it begins at once, ends in silence, and is as
loud as others of its kind.

How loud is taken from the kit that a pattern plays when it names no other (uzu-drumkit): its makers balanced it by
ear, and a beat keeps its balance when it changes to a kit of ours. Measured as the player plays it, at a gain of 1.
"""
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

from measure import db, loudness, power, read

RATE = 48000
#        the first of each in that kit, in decibels of the loudest fifth of a second; sp, perc and misc are ours
LOUD = dict(bd=-9.2, sd=-9.0, cp=-10, rim=-16.9, hh=-24.2, oh=-16.3, cr=-17, rd=-21.5, lt=-11.2, mt=-9.5, ht=-8.3, cb=-17.8, sh=-26.5, tb=-22.5, sp=-19, perc=-13, misc=-16)
PEAK = 0.88                                                                    # -1 dB, and a little for what MP3 adds


def trimmed(x, before=0.0005):
    """From where it begins, 50 dB under its loudest, to where it is 60 dB under."""
    env = power(x, 0.002)
    top = env.max()
    first = max(0, int(np.flatnonzero(env > top * 1e-5)[0]) - int(before * RATE))
    slow = power(x, 0.01)
    last = min(len(x), int(np.flatnonzero(slow > slow.max() * 1e-6)[-1]) + int(0.01 * RATE))
    x = x[first:last].copy()
    fade = min(len(x) // 4, int(0.005 * RATE))
    if fade:
        x[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 2
    return x


def highest(x):
    """At each sample how high the wave goes there, also between it and the next: that is what a loudspeaker makes of it."""
    fine = np.abs(resample_poly(x, 4, 1, axis=0)).max(axis=1)
    return np.maximum(np.abs(x).max(axis=1), fine[: 4 * len(x)].reshape(len(x), 4).max(axis=1))


def limited(x, gain):
    """Louder by so much. What would go over the top is held down where it would, a millisecond ahead."""
    y = x * gain
    over = np.maximum(1, highest(y) / PEAK)
    if over.max() <= 1:
        return y
    n = int(0.001 * RATE)
    held = np.array([over[max(0, i - n):i + n + 1].max() for i in range(len(over))]) if len(over) < 4 * RATE else over
    smooth = np.convolve(np.pad(held, n, mode="edge"), np.hanning(2 * n + 1) / np.hanning(2 * n + 1).sum(), "valid")[: len(y)]
    return np.clip(y / np.maximum(smooth, 1)[:, None], -PEAK, PEAK)


def finished(x, loud):
    """Trimmed and as loud as asked. Returns also what is missing to that, if its peaks do not let it."""
    x = trimmed(x if x.ndim == 2 else x[:, None])
    y = x
    for _ in range(10):
        y = limited(y, 10 ** ((loud - loudness(y)) / 20)) if abs(loud - loudness(y)) > 0.05 else y
    y = limited(y, 1)                                                          # one that was as loud as asked from the start has not been through it
    return y, loud - loudness(y)


def write(path, x):
    """Without loss, and small: a drum in MP3 begins before it begins."""
    path.parent.mkdir(parents=True, exist_ok=True)
    noise = np.random.default_rng(1).triangular(-1, 0, 1, x.shape) / 32768     # so that a tail fades into nothing and not into steps
    y = np.round((x + noise * (np.abs(x) > 0)) * 32767).clip(-32768, 32767).astype(np.int16)
    if y.shape[1] == 2 and (y[:, 0] == y[:, 1]).all():
        y = y[:, :1]
    sf.write(path, y, RATE, format="FLAC", subtype="PCM_16", compression_level=1.0)
    return path.stat().st_size


__all__ = ["RATE", "LOUD", "PEAK", "highest", "finished", "write", "read", "db"]
