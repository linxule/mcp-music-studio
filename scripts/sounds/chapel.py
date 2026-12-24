"""A stone chapel that was never built: how a clap of the hands would sound in it, for `.ir('chapel')`.

Nothing in it was recorded. The first tenth of a second is worked out wall by wall: the room is a box, and each
echo comes as from a room behind the wall. After that there are too many to count, and it is noise that dies away
in each octave as fast as Eyring's formula says for such walls and such a volume of air.

Usage: uv run --with numpy --with scipy --with soundfile python3 -I scripts/sounds/chapel.py <folder>
"""
import json
import sys
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfiltfilt

sys.path.insert(0, str(Path(__file__).parent))
from finish import PEAK, RATE, write  # noqa: E402

SIZE = np.array([28.0, 12.0, 16.0])                                            # metres: long, wide, high
OCTAVES = np.array([125, 250, 500, 1000, 2000, 4000, 8000])
# Of each octave so much stays in the walls: limestone gone rough, glass, benches and a few people; and in every metre of air.
WALLS = np.array([0.065, 0.07, 0.08, 0.1, 0.14, 0.19, 0.25])
AIR = np.array([0.0001, 0.0003, 0.0006, 0.001, 0.0025, 0.0075, 0.026])
SINGER, EARS = np.array([4.0, 5.2, 1.6]), np.array([[15.0, 5.7, 1.6], [15.0, 6.3, 1.6]])
SOUND, MIXED, SECONDS = 343.0, 0.1, 6.5

rng = np.random.default_rng(1349)
volume, area = SIZE.prod(), 2 * (SIZE[0] * SIZE[1] + SIZE[0] * SIZE[2] + SIZE[1] * SIZE[2])
# Seconds until it is 60 dB down.
lasts = 0.161 * volume / (-area * np.log(1 - WALLS) + 4 * AIR * volume)


def octave(x, i):
    low, high = OCTAVES[i] / np.sqrt(2), min(OCTAVES[i] * np.sqrt(2), RATE * 0.49)
    if i == 0:
        return sosfiltfilt(butter(2, high, "lowpass", fs=RATE, output="sos"), x, axis=0)
    if i == len(OCTAVES) - 1:
        return sosfiltfilt(butter(2, low, "highpass", fs=RATE, output="sos"), x, axis=0)
    return sosfiltfilt(butter(2, [low, high], "bandpass", fs=RATE, output="sos"), x, axis=0)


def echoes(n):
    """For each octave and ear, the echoes of the first moments: from rooms behind the walls, behind those, and so on."""
    out = np.zeros((len(OCTAVES), n, 2))
    reach = np.ceil((MIXED * 1.5 * SOUND) / (2 * SIZE)).astype(int)
    for k in np.ndindex(*(2 * reach + 1)):
        for flip in np.ndindex(2, 2, 2):
            m = np.array(k) - reach
            at = 2 * m * SIZE + np.where(flip, -SINGER, SINGER)
            walls = np.abs(2 * m - np.array(flip)).sum()
            for ear in (0, 1):
                far = np.linalg.norm(at - EARS[ear])
                i = far / SOUND * RATE
                if i < n - 1:
                    strength = (1 - WALLS) ** (walls / 2) * np.exp(-AIR * far / 2) / far
                    # Stone is not a mirror: after some walls an echo is not one stroke but a few.
                    i += rng.normal(0, 0.4 * walls)
                    if 0 <= i < n - 1:
                        out[:, int(i), ear] += strength * (1 - i % 1)
                        out[:, int(i) + 1, ear] += strength * (i % 1)
    return out


def chapel():
    n = int(SECONDS * RATE)
    time = np.arange(n) / RATE
    early = echoes(int(MIXED * 1.4 * RATE))
    x = np.zeros((n, 2))
    for i in range(len(OCTAVES)):
        fall = np.exp(-6.91 * time / lasts[i])
        both, own = rng.normal(0, 1, (n, 1)), rng.normal(0, 1, (n, 2))
        near = 1 / (1 + (OCTAVES[i] / 300) ** 2)                               # two ears hear the same low notes, and not the same high ones
        late = octave(np.sqrt(near) * both + np.sqrt(1 - near) * own, i) * fall[:, None]
        first = octave(np.pad(early[i], ((0, n - len(early[i])), (0, 0))), i)
        a, b = int(MIXED * 0.7 * RATE), int(MIXED * 1.3 * RATE)
        late *= np.sqrt((first[a:b] ** 2).sum() / (late[a:b] ** 2).sum())
        over = np.clip((time - MIXED * 0.7) / (MIXED * 0.6), 0, 1)[:, None]
        x += first * np.sqrt(1 - over) + late * np.sqrt(over)
    x[-int(0.5 * RATE):] *= np.linspace(1, 0, int(0.5 * RATE))[:, None]
    begins = int(np.flatnonzero(np.abs(x).max(axis=1) > 0.05 * np.abs(x).max())[0])
    return x[max(0, begins - 24):]


if __name__ == "__main__":
    folder = Path(sys.argv[1]) / "shelf"
    x = chapel()
    size = write(folder / "chapel/0.flac", x * PEAK / np.abs(x).max())
    listed = folder / "files.json"
    rows = [row for row in json.loads(listed.read_text()) if row[0] != "chapel"]
    listed.write_text(json.dumps([*rows, ["chapel", 0, None, "chapel/0.flac"]]))
    print(f"chapel {len(x) / RATE:.1f} s, {size / 1e3:.0f} KB; seconds in each octave:", " ".join(f"{hz} {s:.1f}" for hz, s in zip(OCTAVES, lasts)))
