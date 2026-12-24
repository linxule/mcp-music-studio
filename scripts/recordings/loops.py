"""Where each held note goes round: looked for here, once and thoroughly, so that a page only has to fade.

A bowed or blown note was held for two to four seconds; a written one may last ten. Every beginning in the first
half of its steady part is tried with every end after it. Those where the two are most alike are joined as the
player joins them (src/sound/recorded.ts, goRound), played three times round, and the one is taken whose level
drops and jumps least.

Writes into src/sound/recordings.json, for each held note, instead of when it has gone: where the round begins, in
seconds, and as a fifth number how long it is, in samples at 44,100. No fifth number: too little of it is steady.
What matters is how far the two ends are apart, so it holds at any sample rate, and for a decoder that leaves the
MP3's first silence in.

Usage: uv run --with numpy --with scipy --with soundfile python3 -I scripts/recordings/loops.py [--check] [set ...]
  --check  changes nothing, and compares what is in the file with the recordings themselves
"""
import concurrent.futures as cf
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import fftconvolve

ROOT = Path(__file__).resolve().parents[2]
INDEX, FILES = ROOT / "src/sound/recordings.json", ROOT / "worker/static/recordings/1"
RATE = 44100
FADE = int(0.1 * RATE)
MOST = 10 ** (6 / 20)
WINDOW, HOP = int(0.04 * RATE), int(0.01 * RATE)
SHORTEST = 0.3
"""A round shorter than this is heard as one, however well it joins."""
ENOUGH = 1.5


def joined(x, start, length):
    """The round as the player makes it."""
    end = start + length
    y = x[start:end].copy()
    a, b = x[start - FADE:start], x[end - FADE:end]
    ea, eb = np.sum(a * a) + 1e-12, np.sum(b * b) + 1e-12
    lift = np.log(np.clip(np.sqrt(ea / eb), 1 / MOST, MOST))
    y *= np.exp(lift * np.arange(length) / length)
    b = y[-FADE:]
    alike = max(0.0, 2 * np.dot(a, b) / (ea + np.sum(b * b)))
    t = np.arange(FADE) / FADE
    y[-FADE:] = (b * (1 - t) + a * t) / np.sqrt((1 - t) ** 2 + t ** 2 + 2 * alike * t * (1 - t))
    return y, alike


def level(y):
    power = np.concatenate([[0], np.cumsum(y * y)])
    at = np.arange(0, len(y) - WINDOW, HOP)
    return 10 * np.log10((power[at + WINDOW] - power[at]) / WINDOW + 1e-12)


def moves(curve):
    """The deepest drop and the highest jump from the half second around it, in decibels."""
    half = 25
    wide = np.pad(curve, half, mode="edge")
    around = np.median(np.lib.stride_tricks.sliding_window_view(wide, 2 * half + 1), axis=1)
    off = curve - around
    return max(0.0, -off.min()), max(0.0, off.max())


def heard(x, start, length):
    """What going round adds to what the recording does by itself."""
    y, alike = joined(x, start, length)
    drop, jump = moves(level(np.tile(y, 3)))
    own_drop, own_jump = moves(level(x[start:start + length]))
    return drop, jump, max(0.0, drop - own_drop), max(0.0, jump - own_jump), alike


def search(x, speaks, until):
    first, last = int(speaks * RATE), min(int((until - 0.1) * RATE), len(x))
    span = last - first
    least = max(int(SHORTEST * RATE), min(int(ENOUGH * RATE), int(0.45 * span)))
    begins = np.arange(first + max(FADE, int(0.1 * span)), first + int(0.5 * span) + 1, int(0.02 * RATE))
    power = np.concatenate([[0], np.cumsum(x * x)])
    found = []
    for start in begins:
        if start + least >= last:
            break
        a = x[start - FADE:start]
        ends = np.arange(start + least, last)
        both = fftconvolve(x[start + least - FADE:last], a[::-1], mode="valid")[: len(ends)]
        ends = ends[: len(both)]
        energy = power[ends] - power[ends - FADE]
        ea = np.sum(a * a) + 1e-12
        like = both / np.sqrt(ea * (energy + 1e-12))
        worth = like - 0.02 * np.abs(10 * np.log10((energy + 1e-12) / ea)) - 0.1 * np.clip(1 - (ends - start) / (ENOUGH * RATE), 0, 1)
        for _ in range(3):
            i = int(np.argmax(worth))
            if not np.isfinite(worth[i]):
                break
            found.append((worth[i], int(start), int(ends[i] - start)))
            worth[max(0, i - RATE // 20): i + RATE // 20] = -np.inf
    if not found:
        return None
    best = None
    for _, start, length in sorted(found, reverse=True)[:40]:
        drop, jump, more_drop, more_jump, alike = heard(x, start, length)
        cost = drop + more_drop + 0.5 * (jump + more_jump) + 6 * (1 - alike) + 2 * max(0.0, 1 - length / (ENOUGH * RATE))
        if best is None or cost < best[0]:
            best = (cost, start, length)
    return best[1:]


def one(job):
    name, row, check = job
    x, rate = sf.read(FILES / f"{name}.mp3", dtype="float64")
    assert rate == RATE and x.ndim == 1, name
    if check:
        if len(row) < 5:
            return name, row, None
        start = round(row[2] * RATE)
        return name, row, heard(x, start, row[4])
    if len(row) == 5:
        raise SystemExit(f"{name} has its round already; the search starts from what index.mjs wrote")
    pitch, speaks, until, loud = row
    got = search(x, speaks, until)
    if not got:
        # Kept as it was: files.mjs still counts it among the files there are.
        return name, [pitch, speaks, until, loud], None
    start, length = got
    begin = round(start / RATE, 3)
    return name, [pitch, speaks, begin, loud, length], heard(x, round(begin * RATE), length)


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check = "--check" in sys.argv
    index = json.loads(INDEX.read_text())
    sets = index["sets"]
    held = [s for s in sets if s.split("-")[-2] in ("arco", "sus") and (not args or s in args)]
    jobs = [(f"{s}-{int(np.floor(row[0] + 0.5))}", row, check) for s in held for row in sets[s]]
    with cf.ProcessPoolExecutor(4) as pool:
        done = list(pool.map(one, jobs, chunksize=8))
    facts = np.array([f[:5] for _, _, f in done if f])
    for i, what in enumerate(("deepest drop", "highest jump", "drop more than its own", "jump more than its own")):
        print(f"{what:24} median {np.median(facts[:, i]):.1f}  a tenth over {np.percentile(facts[:, i], 90):.1f}  worst {facts[:, i].max():.1f} dB")
    print(f"{len(facts)} go round, {len(done) - len(facts)} do not; the shortest is {min(r[4] for _, r, f in done if f) / RATE:.2f} s")
    for name, row, f in sorted((d for d in done if d[2]), key=lambda d: -d[2][0])[:12]:
        print(f"  {name:28} drop {f[0]:.1f} (more {f[2]:.1f})  alike {f[4]:.2f}  {row[4] / RATE:.2f} s")
    if check:
        return
    rows = iter(done)
    for s in held:
        sets[s] = [next(rows)[1] for _ in sets[s]]
    lines = ",\n".join(f"    {json.dumps(name)}: {json.dumps(rows, separators=(',', ':'))}" for name, rows in sets.items())
    INDEX.write_text(f'{{\n  "programs": {json.dumps(index["programs"], separators=(",", ":"))},\n  "sets": {{\n{lines}\n  }}\n}}\n')


if __name__ == "__main__":
    main()
