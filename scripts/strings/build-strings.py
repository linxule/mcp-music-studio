"""Cut the University of Iowa string recordings into single notes and measure each one.

Each source file is a chromatic run of separate notes, and its name gives the range. Neither
the name nor the header is taken on trust: every note is placed by its measured pitch, and
the sample rate is the one that puts the run where the name says it is. (The viola files say
44.1 kHz and were recorded at 96 kHz: played as labelled, C4 sounds a ninth too low.)

Source: https://theremin.music.uiowa.edu/MIS.html ("may be downloaded and used for any
projects, without restrictions").

Usage: uv run --with numpy --with soundfile --with scipy python3 scripts/strings/build-strings.py <aif dir> <out dir>
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfiltfilt

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
NOTE = {"C": 0, "Db": 1, "D": 2, "Eb": 3, "E": 4, "F": 5, "Gb": 6, "G": 7, "Ab": 8, "A": 9, "Bb": 10, "B": 11}
KEEP_SECONDS = 4.0


def midi(name):
    m = re.fullmatch(r"([A-G]b?)(\d)", name)
    return NOTE[m[1]] + 12 * (int(m[2]) + 1)


def level(x, sr, win=0.01):
    n = max(1, int(win * sr))
    pad = np.pad(x ** 2, (n // 2, n - n // 2))
    c = np.cumsum(pad)
    return np.sqrt(np.maximum((c[n:] - c[:-n])[: len(x)] / n, 1e-16))


def segments(x, sr):
    """Stretches louder than the room, at least 0.15 s long, joined across short dips."""
    env = level(x, sr, 0.03)
    floor, top = np.percentile(env, 10), np.percentile(env, 95)
    loud = env > max(floor * 4, top * 0.03)
    edges = np.flatnonzero(np.diff(np.concatenate([[0], loud.view(np.int8), [0]])))
    out = []
    for a, b in edges.reshape(-1, 2):
        if out and a - out[-1][1] < 0.12 * sr:
            out[-1][1] = b
        else:
            out.append([a, b])
    return [(a, b) for a, b in out if b - a > 0.15 * sr]


def pitch(x, sr, lo, hi):
    """Median YIN pitch over the steady middle, as a fractional MIDI number."""
    fmin, fmax = 440 * 2 ** ((lo - 71) / 12), 440 * 2 ** ((hi - 67) / 12)
    n = int(max(3 * sr / fmin, 2048))
    found = []
    for start in np.linspace(0.15, 0.6, 9) * len(x):
        w = x[int(start): int(start) + 2 * n]
        if len(w) < 2 * n:
            continue
        lags = int(sr / fmin) + 2
        spec = np.fft.rfft(w, 4 * n)
        head = np.fft.rfft(w[:n], 4 * n)
        cross = np.fft.irfft(spec * np.conj(head))[:lags]
        power = np.cumsum(np.concatenate([[0], w ** 2]))
        d = power[n] + (power[n: n + lags] - power[:lags]) - 2 * cross
        cmnd = d * np.arange(lags) / np.maximum(np.cumsum(d), 1e-12)
        a = max(2, int(sr / fmax))
        window = cmnd[a:lags - 1]
        dips = np.flatnonzero(window < max(0.12, window.min() * 1.4))
        if not len(dips):
            continue
        i = dips[0] + a
        while i + 1 < lags - 1 and cmnd[i + 1] < cmnd[i]:
            i += 1
        if i + 1 >= lags or cmnd[i] > cmnd[i - 1]:
            continue                                      # an edge, not a dip
        l, c, r = cmnd[i - 1], cmnd[i], cmnd[i + 1]
        lag = i + (0.5 * (l - r) / (l - 2 * c + r) if l - 2 * c + r > 0 else 0)
        found.append(69 + 12 * np.log2(sr / lag / 440))
    return float(np.median(found)) if found else None


def true_rate(x, labelled, lo, hi):
    """The rate at which the most notes land in the named range, in tune."""
    def fit(rate):
        found = [pitch(x[a:b], rate, lo, hi) for a, b in played(x, rate, hi - lo + 1)]
        inside = [q for q in found if q is not None and lo - 0.6 <= q <= hi + 0.6]
        return len({round(q) for q in inside}), -float(np.mean([abs(q - round(q)) for q in inside] or [1]))
    return max(dict.fromkeys([labelled, 44100, 48000, 96000]), key=fit)


def played(x, sr, expected):
    """The segments that are notes: as loud as the run's others, not chair and page noise."""
    parts = segments(x, sr)
    loud = {part: float(np.percentile(level(x[part[0]:part[1]], sr, 0.03), 80)) for part in map(tuple, parts)}
    typical = np.median(sorted(loud.values(), reverse=True)[:expected]) if loud else 0
    return [part for part, value in loud.items() if value > 0.15 * typical]


def ascending(notes):
    """The longest run that climbs, as a chromatic recording must. What is left out was misheard or repeated."""
    best = []
    for i, (_, _, p) in enumerate(notes):
        before = max((best[j] for j in range(i) if notes[j][2] < p - 0.4), key=len, default=[])
        best.append(before + [i])
    keep = set(max(best, key=len, default=[]))
    return [n for i, n in enumerate(notes) if i in keep], [n for i, n in enumerate(notes) if i not in keep]


def main():
    (OUT / "notes").mkdir(parents=True, exist_ok=True)
    index, dropped, relabelled = [], [], []
    for path in sorted(SRC.glob("*.aif")):
        parts = path.name.split(".")
        inst, how = parts[0].lower(), parts[1]
        dyn = next(p for p in parts if p in ("pp", "mf", "ff"))
        string = next(p for p in parts if p.startswith("sul"))[3:]
        names = re.findall(r"[A-G]b?\d", next(p for p in parts[2:] if re.match(r"[A-G]b?\d", p)))
        lo, hi = midi(names[0]), midi(names[-1])
        x, sr = sf.read(path)
        x = x if x.ndim == 1 else x.mean(axis=1)
        labelled, sr = sr, true_rate(x, sr, lo, hi)
        if sr != labelled:
            relabelled.append(path.name)
        x = sosfiltfilt(butter(2, 45, "hp", fs=sr, output="sos"), x)
        heard = [(a, b, pitch(x[a:b], sr, lo, hi)) for a, b in played(x, sr, hi - lo + 1)]
        inside = [n for n in heard if n[2] is not None and lo - 1.5 <= n[2] <= hi + 1.5]
        run, stray = ascending(inside)
        dropped += [(path.name, round(a / sr, 2), None if p is None else round(p, 2)) for a, b, p in
                    [n for n in heard if n not in inside] + stray]
        for a, b, p in run:
            body = x[a:b]
            env = level(body, sr)
            sustain = float(np.percentile(env[: int(1.5 * sr)], 80))
            t70 = float(np.argmax(env > 0.7 * sustain) / sr)
            above = np.flatnonzero(env > 0.35 * sustain)
            keep = body[: int(KEEP_SECONDS * sr)].copy()
            fade = min(len(keep), int(0.05 * sr))
            keep[-fade:] *= np.linspace(1, 0, fade)
            name = f"{inst}-{how}-{dyn}-{string}-{round(p)}"
            twin = next((n for n in index if n["file"] == name), None)      # some source files overlap in range
            if twin and abs(twin["midi"] - round(p)) <= abs(p - round(p)):
                continue
            if twin:
                index.remove(twin)
            index.append(dict(
                file=name, inst=inst, how=how, dyn=dyn, string=string, midi=round(p, 3),
                speaks=round(t70, 4), until=round(min(float(above[-1] / sr), KEEP_SECONDS - 0.05), 3),
                rms=round(sustain, 6), seconds=round(len(keep) / sr, 3)))
            wav = OUT / "notes" / f"{name}.wav"
            # One gain for every file, so recorded loudness survives into the index as written.
            sf.write(wav, np.clip(keep / max(np.abs(keep).max(), 1e-9) * 0.9, -1, 1), sr, subtype="PCM_16")
            index[-1]["scale"] = round(float(np.abs(keep).max() / 0.9), 6)
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-ac", "1", "-c:a", "aac", "-b:a", "80k",
                            str(wav.with_suffix(".m4a"))], check=True)
            wav.unlink()
    (OUT / "index.json").write_text(json.dumps(index))
    assert len({n["file"] for n in index}) == len(index), "two notes share a file name"
    print(len(index), "notes kept,", len(dropped), "dropped;", len(relabelled), "files with a wrong sample rate in the header:",
          ", ".join(sorted({f.split(".")[0] for f in relabelled})) or "none")
    for d in dropped[:12]:
        print("  dropped", *d)
    groups = {}
    for n in index:
        groups.setdefault((n["inst"], n["how"], n["dyn"]), []).append(n)
    for key, notes in sorted(groups.items()):
        pitches = sorted({round(n["midi"]) for n in notes})
        gaps = [q for q in range(pitches[0], pitches[-1]) if q not in pitches]
        off = [abs(n["midi"] - round(n["midi"])) * 100 for n in notes]
        print(*key, f"{len(notes)} notes, {pitches[0]}-{pitches[-1]}, missing {gaps or 'none'},",
              f"tuning off by median {np.median(off):.0f} max {max(off):.0f} cents, speaks in median {np.median([n['speaks'] for n in notes]) * 1000:.0f} ms")


main()
