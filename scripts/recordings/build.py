"""Build the bank of recorded notes: fetch the sources, find every note, measure it, write bank/.

Nothing a file says about itself is taken on trust: not its name, its sample rate or its
tuning. Every note is placed by its measured pitch. (The viola files say 44.1 kHz and were
recorded at 96: played as labelled, C4 sounds a ninth too low. Violin.arco.ff.sulE.C6B6 has
D7 and Eb7 where D6 and Eb6 should be. Piano.mf.G7 and all above it are a key lower than named.)

Sources: University of Iowa Musical Instrument Samples, https://theremin.music.uiowa.edu/MIS.html
("may be downloaded and used for any projects, without restrictions"), and VSCO 2 Community
Edition, https://github.com/sgossner/VSCO-2-CE (CC0).

Usage:
  P="uv run --with numpy --with soundfile --with scipy --with truststore python3 -I scripts/recordings/build.py"
  $P fetch <downloads> [instrument ...]
  $P build <downloads> <bank> [instrument ...]     needs `lame`
  $P check <bank>
"""
import concurrent.futures as cf
import html
import json
import re
import struct
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, resample_poly, sosfiltfilt

IOWA = "https://theremin.music.uiowa.edu/"
VSCO = "https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/"
VSCO_LIST = "https://api.github.com/repos/sgossner/VSCO-2-CE/git/trees/master?recursive=1"
RATE = 44100
NOTE = {"C": 0, "Db": 1, "D": 2, "Eb": 3, "E": 4, "F": 5, "Gb": 6, "G": 7, "Ab": 8, "A": 9, "Bb": 10, "B": 11}
DYNAMICS = ("pp", "mf", "ff")

# page, links: what to fetch from Iowa. files: what to fetch from VSCO 2. first: only so many seconds of each.
# leave: files not to use. how: the way it is played, unless the file's name says. compass: the pitches it
# can play. open: its open strings. layers: how loud VSCO's v1, v2 ... are. low: how many octaves too low its
# names are. channel: the microphone to use, where the louder of two is not it. stiff: strings whose partials
# run sharp. bar, drum: partials that are not multiples of anything. quality: for lame, instead of the usual:
# a section's thicker sound would come out twice the size.
# without: notes that two people's measurements put at different pitches, or with a click in what is heard of them.
# every: a pitch in so many, to bend each about a semitone at most, and the same ones at each loudness.
# Not here, because the General MIDI bank does as well or better: Iowa's vibraphone (damped after 2.6 s), VSCO's
# piccolo (five notes) and organ (one registration, with more wind in it).
RECIPES = {
    "violin": dict(source="iowa", page="MISviolin2012.html", compass=(55, 103), open=dict(G=55, D=62, A=69, E=76), links=(
        r"Violin\.arco\.\w\w\.sul(G\.(G3B3|C4B4|C4B5)|D\.D4B4|A\.(A4B4|A4B5|C5B5)|E\..*)\.mono\.aif",
        r"Violin\.arco\.(mf|ff)\.sulA\.C6\w+\.mono\.aif", r"Violin\.pizz\.mono\.1644\.1\.zip")),
    "viola": dict(source="iowa", page="MISviola2012.html", compass=(48, 96), open=dict(C=48, G=55, D=62, A=69), links=(
        r"Viola\.arco\.sul(C\.\w\w\.C3B3|G\.\w\w\.(G3B3|C4B4)|D\.\w\w\.D4B4|A\..*)\.mono\.aif", r"Viola\.pizz\.mono\.1644\.1\.zip"), without=("arco-pp-79",)),
    "cello": dict(source="iowa", page="MIScello2012.html", compass=(36, 84), open=dict(C=36, G=43, D=50, A=57), links=(
        r"Cello\.arco\.\w\w\.sul(C\.C2B2|G\.G2Gb3|D\.D3Db4|A\..*)\.mono\.aif", r"Cello\.pizz\.mono\.1644\.1\.zip"), without=("arco-pp-36",)),
    "contrabass": dict(source="iowa", page="MISdoublebass2012.html", compass=(24, 70), open=dict(C=24, E=28, A=33, D=38, G=43),
                       links=(r"Bass\.(arco|pizz)\.mono\.1644\.1\.zip",), without=("pizz-pp-43",)),
    "flute": dict(source="iowa", page="MISflute.html", how="sus", compass=(59, 98), links=(r"flute\.vib\.zip",)),
    "oboe": dict(source="iowa", page="MISoboe.html", how="sus", compass=(58, 94), links=(r"oboe\.zip",)),
    "clarinet": dict(source="iowa", page="MISBbclarinet.html", how="sus", compass=(50, 96), links=(r"BbClar\.zip",)),
    "bassoon": dict(source="iowa", page="MISbassoon.html", how="sus", compass=(34, 76), links=(r"Bassoon\.zip",), without=("sus-mf-47", "sus-pp-34", "sus-mf-43",)),
    "soprano-sax": dict(source="iowa", page="MISsopranosaxophone.html", how="sus", compass=(56, 90), links=(r"SopSax\.Vib\.zip",)),
    "alto-sax": dict(source="iowa", page="MISaltosaxophone.html", how="sus", compass=(49, 82), links=(r"AltoSax\.Vib\.zip",)),
    "horn": dict(source="iowa", page="MISFrenchhorn.html", how="sus", compass=(34, 79), links=(r"Horn\.zip",), without=("sus-mf-38",)),
    "trumpet": dict(source="iowa", page="MISBbtrumpet.html", how="sus", compass=(52, 88), links=(r"Trumpet\.novib\.zip",)),
    "trombone": dict(source="iowa", page="MIStenortrombone.html", how="sus", compass=(40, 76), links=(r"TenorTrombone\.zip",)),
    "tuba": dict(source="iowa", page="MIStuba.html", how="sus", compass=(24, 62), links=(r"tuba\.zip",),
                 without=("sus-ff-33", "sus-ff-35"), leave=r"\.pp\."),                                             # as much hiss as tuba: 12 to 18 dB above the room
    "guitar": dict(source="iowa", page="MISguitar.html", how="hit", compass=(40, 84), open=dict(E=40, A=45, D=50, G=55, B=59, _E=64),
                   links=(r"Guitar\.mono\.1644\.1\.zip",)),
    "piano": dict(source="iowa", page="MISpiano.html", how="hit", compass=(21, 108), first=9.5, channel=1, stiff=True, every=3,
                  links=(r"Piano\.(pp|mf)\..*\.aiff",),                          # ff is no further from mf than one key from the next
                  leave=r"\.ff\.|\.pp\.([A-G]b?7|C8)"),                         # and the top octave at pp is mostly hiss
    "glockenspiel": dict(source="iowa", page="MIS-Pitches-2012/MISBells2012.html", how="hit", bar=True, compass=(72, 113), links=(r"bells\.plastic\..*\.aif",)),
    "marimba": dict(source="iowa", page="MIS-Pitches-2012/MISMarimba2012.html", how="hit", bar=True, compass=(36, 96), links=(r"Marimba\.yarn\..*\.aif",)),
    "xylophone": dict(source="iowa", page="MIS-Pitches-2012/MISxylophone2012.html", how="hit", bar=True, compass=(65, 108),
                      links=(r"[Xx]ylophone\.hardrubber\.ff\..*\.aif",)),
    "harp": dict(source="vsco2", how="hit", stiff=True, compass=(23, 103), files=r"Strings/Harp/.*\.wav", leave="_G1_"),      # G1: more room than string
    "timpani": dict(source="vsco2", how="hit", drum=True, compass=(36, 60), layers={"1": "pp", "3": "mf", "4": "ff"}, files=r"Percussion/Timpani/[^/]*\.wav",
                    leave=r"Timpani[15]_Hit_v1"),                            # taps: one is gone in 0.2 s, one sets the other drums off
    "strings-violins": dict(source="vsco2", low=1, how="arco", quality="-V5", compass=(55, 100), layers={"1": "pp", "2": "ff"}, files=r"Strings/Violin Section/susVib/.*\.wav"),
    "strings-violas": dict(source="vsco2", low=1, how="arco", quality="-V5", compass=(48, 91), layers={"1": "pp", "2": "ff"}, files=r"Strings/Viola Section/susvib/.*\.wav"),
    "strings-cellos": dict(source="vsco2", low=1, how="arco", quality="-V5", compass=(36, 81), layers={"1": "pp", "3": "ff"}, files=r"Strings/Cello Section/susvib/.*\.wav"),
}

# General MIDI program (from 0) -> who plays it, from low to high: the first entry whose last value
# is at or above the pitch, and the last entry takes the rest.
PROGRAMS = {
    0: [("piano", "hit")], 9: [("glockenspiel", "hit")], 12: [("marimba", "hit")], 13: [("xylophone", "hit")],
    24: [("guitar", "hit")], 32: [("contrabass", "pizz")],
    40: [("violin", "arco")], 41: [("viola", "arco")], 42: [("cello", "arco")], 43: [("contrabass", "arco")],
    45: [("contrabass", "pizz", 35), ("cello", "pizz", 59), ("violin", "pizz")],
    46: [("harp", "hit")], 47: [("timpani", "hit")],
    48: [("strings-cellos", "arco", 52), ("strings-violas", "arco", 59), ("strings-violins", "arco")],
    56: [("trumpet", "sus")], 57: [("trombone", "sus")], 58: [("tuba", "sus")], 60: [("horn", "sus")],
    64: [("soprano-sax", "sus")], 65: [("alto-sax", "sus")],
    68: [("oboe", "sus")], 70: [("bassoon", "sus")], 71: [("clarinet", "sus")], 73: [("flute", "sus")],
}

# How long a note is kept, in seconds, and lame's setting for it: together, about 25 KB a note.
# A held note is extended by the player, and a blown one is steadier than a bowed one; a struck
# one rings until it has faded by RING_DB. The limit cuts only low piano and harp notes and the bells: a
# piano note is by then 28 dB down in the middle of the keyboard and 18 in the bass (9.5 s would cost half as much again).
KEEP = {"arco": 4.0, "sus": 2.5, "pizz": 3.0, "hit": 5.0}
QUALITY = {"arco": "-V2", "sus": "-V4", "pizz": "-V2", "hit": "-V4"}
RING_DB = 45


def hz(m):
    return 440 * 2 ** ((np.asarray(m) - 69) / 12)


def mid(f):
    return 69 + 12 * np.log2(np.asarray(f) / 440)


def midi(name):
    m = re.fullmatch(r"([A-G]b?)(\d)", name)
    return NOTE[m[1]] + 12 * (int(m[2]) + 1)


def struck(how):
    return how in ("pizz", "hit")


def db(x):
    return 20 * np.log10(np.maximum(x, 1e-8))


def level(x, sr, win=0.01):
    """RMS over a sliding window, one value per sample."""
    n = max(1, int(win * sr))
    c = np.cumsum(np.concatenate([[0], np.pad(x.astype(np.float64) ** 2, (n // 2, n - n // 2))]))
    return np.sqrt(np.maximum((c[n:] - c[:-n])[: len(x)] / n, 1e-16))


# ---- fetching -------------------------------------------------------------------------------

def wanted(recipe):
    """Every file a recipe asks for: its address and its name."""
    if recipe["source"] == "vsco2":
        with urllib.request.urlopen(VSCO_LIST, timeout=60) as r:
            tree = json.load(r)["tree"]
        return [(VSCO + urllib.parse.quote(t["path"]), Path(t["path"]).name) for t in tree if t["type"] == "blob" and re.fullmatch(recipe["files"], t["path"])]
    page = IOWA + recipe["page"]
    with urllib.request.urlopen(page, timeout=60) as r:
        text = r.read().decode("utf8", "replace")
    links = [urllib.parse.unquote(urllib.parse.urljoin(page, html.unescape(h).strip())) for h in dict.fromkeys(re.findall(r'href="([^"]+)"', text))]
    named = [(urllib.parse.quote(u, safe=":/"), u.rsplit("/", 1)[-1].strip()) for u in links]
    return [(u, name) for u, name in named if any(re.fullmatch(p, name) for p in recipe["links"])]


def beginning(aiff):
    """A whole AIFF from the first bytes of a longer one: the header counts only what is here."""
    b = bytearray(aiff)
    common, sound = b.index(b"COMM"), b.index(b"SSND")
    channels, frames, bits = struct.unpack(">hIh", b[common + 8: common + 16])
    size = channels * bits // 8
    frames = min(frames, (len(b) - sound - 16) // size)
    b = b[: sound + 16 + frames * size]
    b[common + 10: common + 14] = struct.pack(">I", frames)
    b[sound + 4: sound + 8] = struct.pack(">I", 8 + frames * size)
    b[4:8] = struct.pack(">I", len(b) - 8)
    return bytes(b)


def fetch(downloads, names):
    import truststore                                                         # the system's certificates: uv's Python has none that vouch for Iowa
    truststore.inject_into_ssl()

    def one(job):
        url, to, first = job
        if not to.exists():                                                   # a file is only given its name once it is whole
            part = to.with_suffix(to.suffix + ".part")
            head = {"Range": f"bytes=0-{int(first * RATE * 4) + 999}"} if first else {}      # 16-bit stereo, and the header
            with urllib.request.urlopen(urllib.request.Request(url, headers=head), timeout=180) as r:
                got, length = r.read(), int(r.headers["Content-Length"])
            assert len(got) == length, f"{to.name}: {len(got)} of {length} bytes"
            part.write_bytes(beginning(got) if first else got)
            part.rename(to)
            print("  fetched", to.name, f"{length / 1e6:.1f} MB")
        if to.suffix == ".zip":
            with zipfile.ZipFile(to) as z:
                for m in z.infolist():
                    name = Path(m.filename.replace("\\", "/")).name          # never a path from the archive
                    if re.search(r"\.aiff?$", name) and "__MACOSX" not in m.filename and not (to.parent / name).exists():
                        (to.parent / name).write_bytes(z.read(m))

    jobs = []
    for name in names:
        folder = downloads / name
        folder.mkdir(parents=True, exist_ok=True)
        jobs += [(url, folder / file, RECIPES[name].get("first")) for url, file in wanted(RECIPES[name])]
    print(len(jobs), "files,", sum(not to.exists() for _, to, _ in jobs), "to fetch")
    with cf.ThreadPoolExecutor(4) as pool:                                   # four at a time: a university's server
        list(pool.map(one, jobs))


# ---- finding notes --------------------------------------------------------------------------

def held(x, sr, expected):
    """Stretches louder than the room, joined across short dips, that are as loud as the run's notes."""
    env = level(x, sr, 0.03)
    floor, top = np.percentile(env, 10), np.percentile(env, 95)

    def above(line, deepest):
        loud, out = env > line, []
        for a, b in np.flatnonzero(np.diff(np.concatenate([[0], loud.view(np.int8), [0]]))).reshape(-1, 2):
            if out and a - out[-1][1] < 0.12 * sr and env[out[-1][1]: a].min() > deepest:
                out[-1][1] = b
            else:
                out.append([a, b])
        parts = [(a, b, float(np.percentile(env[a:b], 80))) for a, b in out if b - a > 0.15 * sr]
        typical = np.median(sorted((p[2] for p in parts), reverse=True)[:expected]) if parts else 0
        return [(max(0, a - int(0.03 * sr)), b, a) for a, b, loudness in parts if loudness > 0.15 * typical]

    if expected == 1:                                                         # hardly any room to measure
        return above(top * 0.1, top * 0.05)
    found = above(max(floor * 4, top * 0.03), 0)
    if len(found) < expected:                                                 # some files have no room in them: note follows note
        higher = above(top * 0.1, top * 0.05)
        if len(found) < len(higher) <= expected:
            return higher
    return found


def plucked(x, sr, expected, lowest):
    """Attacks: the level jumps, to within 18 dB of the run's notes. Each lasts until the next."""
    hop = int(0.002 * sr)
    env = db(level(x, sr, max(0.004, 1 / hz(lowest)))[::hop])                # no shorter than a period, or a low string flickers
    room = np.median(env[env > -100])
    env = np.maximum(env, max(env.max() - 35, min(room + 8, env.max() - 15)))    # the room, and the gaps cut into it, are level ground
    low = np.array([env[max(0, i - 25): i + 1].min() for i in range(len(env))])
    attacks = []
    for i in np.flatnonzero(env - low > 9):
        if not attacks or i - attacks[-1] > 75:
            attacks.append(i)
    attacks = [(a, a + int(np.argmax(env[a: a + 60]))) for a in attacks]
    typical = np.median(sorted((env[k] for _, k in attacks), reverse=True)[:expected]) if attacks else 0
    attacks = [(a, k) for a, k in attacks if env[k] > typical - 18]
    ends = [a - 5 for a, _ in attacks[1:]] + [len(env)]
    return [(max(0, a - 3) * hop, end * hop, k * hop) for (a, k), end in zip(attacks, ends)]


# ---- pitch ----------------------------------------------------------------------------------

def peaks(w, sr, floor_hz, most=24, within=0.01):
    """The spectral peaks of a stretch, strongest first cut: frequencies and amplitudes."""
    size = 1 << int(np.ceil(np.log2(8 * len(w))))
    m, step = np.abs(np.fft.rfft(w * np.hanning(len(w)), size)), sr / size
    m[: int(floor_hz / step)] = 0
    m[int(12000 / step):] = 0
    half = max(2, int(1.5 * size / len(w)))
    i = np.flatnonzero((m[1:-1] >= m[:-2]) & (m[1:-1] > m[2:]) & (m[1:-1] > m.max() * within)) + 1
    i = np.array([k for k in i if m[k] >= m[max(0, k - half): k + half + 1].max()], int)
    if not len(i):
        return np.zeros(0), np.zeros(0)
    a, b, c = (np.log(np.maximum(m[i + d], 1e-12)) for d in (-1, 0, 1))
    f = (i + 0.5 * (a - c) / np.minimum(a - 2 * b + c, -1e-9)) * step
    keep = np.sort(np.argsort(-m[i])[:most])
    return f[keep], m[i][keep]


def repeats(w, sr, grid):
    """How well the waveform repeats itself after one period of each candidate pitch, 0 to 1."""
    lag = sr / hz(grid)
    size = 1 << int(np.ceil(np.log2(2 * len(w))))
    raw = np.fft.irfft(np.abs(np.fft.rfft(w, size)) ** 2)[: int(lag.max()) + 2]
    power = np.cumsum(np.concatenate([[0], w ** 2]))
    n = np.minimum(np.arange(len(raw)), len(w) - 1)
    r = raw / np.sqrt(np.maximum(power[len(w) - n] * (power[-1] - power[n]), 1e-12))
    return np.interp(lag, np.arange(len(r)), r)


def unexplained(f, a, grid, pluck):
    """For every candidate pitch, how much of the sound is not its partials, plus a fine if the
    partials it should have are missing: such a candidate is an octave or a twelfth too low.
    A pluck is part string, part knock on the body, and its fundamental must be strong; only below
    middle C, where a small body hardly sounds it, will the next two partials do instead."""
    if not len(f):
        return np.full(len(grid), 2.0)
    out = np.empty(len(grid))
    for g, f0 in enumerate(hz(grid)):
        k = np.maximum(1, np.round(f / f0))
        mine = (k <= (6 if pluck else 20)) & (np.abs(f - k * f0) < f0 * np.minimum(0.02 * k, 0.2))
        first, second, third = (db(a[mine & (k == n)].max(initial=0) / a.max()) for n in (1, 2, 3))
        fine = max(0, (-8 if pluck else -30) - first) / 12
        if f0 < 262 or not pluck:
            fine = min(fine, 0.1 + max(0, (-14 if pluck else -30) - min(second, third)) / 12)
        if not pluck and (np.diff(np.unique(k[mine & (a > 0.1 * a.max())])) == 1).any():
            fine = min(fine, 0.1)                                             # neighbouring partials: a low brass note may have nothing else
        out[g] = 1 - (a[mine] ** 2).sum() / (a ** 2).sum() + fine
    return np.minimum(out, 2.0) * 2


def refine(f, a, guess):
    """The pitch the partials agree on, near a guess: the median of partial / its number, by energy.
    The first six, unless there is next to nothing in them."""
    k = np.maximum(1, np.round(f / hz(guess)))
    ok = np.abs(mid(f / k) - guess) < 0.6
    if (a[ok & (k <= 6)] ** 2).sum() > 0.05 * (a[ok] ** 2).sum():
        ok &= k <= 6
    if not ok.any():
        return None
    r, w = (f / k)[ok], a[ok] ** 2
    o = np.argsort(r)
    return float(mid(r[o][np.searchsorted(np.cumsum(w[o]), w.sum() / 2)]))


def between(f, a, pitch):
    """The share of the sound that lies halfway between the partials: what a string an octave lower would add."""
    if not len(f):
        return 0.0
    k = np.maximum(1, np.round(f / hz(pitch)))
    half, own = (np.abs(f / ((k - at) * hz(pitch)) - 1) < near for at, near in ((0.5, 0.015), (0, 0.03)))
    return float((a[half & ~own] ** 2).sum() / (a ** 2).sum())


def windows(x, sr, a, b, k, how, lowest):
    """Where in a note to listen for its pitch: just after an attack, or across a held tone."""
    if struck(how):
        return [x[k + int(0.001 * sr): b][: int(max(0.03, 6 / hz(lowest)) * sr)]]
    span = int(min(0.25, 0.3 * (b - a) / sr) * sr)
    return [x[a + int(s * (b - a)):][:span] for s in (0.2, 0.35, 0.5, 0.65)]


def bar_pitch(x, sr, named):
    """A bar's or a bell's partials are not multiples of anything: the strongest one near where the file says."""
    f, a = peaks(x[int(0.02 * sr):][: int(0.4 * sr)], sr, hz(named - 1.5), 24, 0.05)
    near = np.abs(mid(np.maximum(f, 1)) - named) < 1.5
    return float(mid(f[near][np.argmax(a[near])])) if near.any() else None


def drum_pitch(x, sr, lowest, highest):
    """A kettledrum's principal note, which its next mode follows a fifth above. The strongest such pair:
    the other drums in the room ring along."""
    f, a = peaks(x[int(0.15 * sr):][: sr], sr, hz(lowest), 24, 0.01)
    pairs = [(a[i] * a[j], f[i]) for i in range(len(f)) for j in range(len(f)) if 1.44 < f[j] / f[i] < 1.56 and f[i] < hz(highest)]
    return float(mid(max(pairs)[1])) if pairs else None


def stretched(f, a, guess):
    """The pitch of a stiff string, whose nth partial is n * sqrt(1 + b n^2) times its fundamental."""
    f0, b = float(hz(guess)), 1e-4
    for _ in range(8):
        n = np.maximum(1, np.round(f / f0))
        n = np.maximum(1, np.round(f / (f0 * np.sqrt(1 + b * n ** 2))))
        ok = (np.abs(f / (n * f0 * np.sqrt(1 + b * n ** 2)) - 1) < 0.03 / np.sqrt(n)) & (n <= 16)
        if len(np.unique(n[ok])) < 3:
            return refine(f, a, guess)
        slope, start = np.polyfit(n[ok] ** 2, (f[ok] / n[ok]) ** 2, 1, w=a[ok] ** 0.5)
        f0, b = np.sqrt(max(start, 1)), min(max(slope / start, 0), 2e-3)
    return float(mid(f0 * np.sqrt(1 + b)))


def heard_as(w, sr, guess, within=5):
    """A third opinion: within a fourth of the guess, the pitch whose first six partials hold the most sound."""
    size = 1 << 18
    m, grid = np.abs(np.fft.rfft(w * np.hanning(len(w)), size)), np.arange(guess - within, guess + within, 0.02)
    bins = hz(grid) * size / sr
    return float(grid[np.argmax(sum(0.8 ** k * np.interp((k + 1) * bins, np.arange(len(m)), m, right=0) for k in range(6)))])


def ringing(x, sr, pitch):
    """A pluck once the knock has died away, for as long as the string rings; None if that is too short to read."""
    env = db(level(x, sr, 0.02))
    skip = int(0.04 * sr)
    gone = np.flatnonzero(env[skip:] < env.max() - 25)
    tail = x[skip:][: min(int(0.35 * sr), gone[0] if len(gone) else len(x))]
    return tail if len(tail) > max(0.06, 8 / hz(pitch)) * sr else None


def run_pitches(cost, grid, lo, hi):
    """Pitches for a run of notes, together: each file is a chromatic scale, so of the readings a
    note allows, the one a semitone above its neighbour's is likeliest. Any other step costs, and
    so does a reading far from the range the file is named for (names are out by up to a fourth)."""
    far = np.where((grid < lo - 5) | (grid > hi + 5), 1.0, 0.0)
    cost = np.asarray(cost) + far
    step = grid[None, :] - grid[:, None]                                     # from row to column
    move = np.full(step.shape, 2.0)
    move[np.abs(step - 1) < 0.65] = 0.0
    move[np.abs(step - 2) < 0.35] = 0.7
    move[np.abs(step) < 0.35] = 1.0
    best, back = cost[0], []
    for row in cost[1:]:
        total = best[:, None] + move
        back.append(total.argmin(0))
        best = total.min(0) + row
    path = [int(best.argmin())]
    for b in reversed(back):
        path.append(int(b[path[-1]]))
    return [float(grid[g]) for g in reversed(path)], [float(cost[i, g]) for i, g in enumerate(reversed(path))]


def yin(w, sr, lo, hi):
    """A second opinion on the pitch, from the waveform's period (de Cheveigne & Kawahara 2002)."""
    n, lags, first = len(w) // 2, int(sr / hz(lo)) + 2, max(2, int(sr / hz(hi)))
    if n < 64 or lags > n:
        return None
    cross = np.fft.irfft(np.fft.rfft(w, 4 * n) * np.conj(np.fft.rfft(w[:n], 4 * n)))[:lags]
    power = np.cumsum(np.concatenate([[0], w ** 2]))
    d = power[n] + (power[n: n + lags] - power[:lags]) - 2 * cross
    c = d * np.arange(lags) / np.maximum(np.cumsum(d), 1e-12)
    dips = np.flatnonzero(c[first:lags - 1] < max(0.03, c[first:lags - 1].min() * 1.6))
    if not len(dips):
        return None
    i = dips[0] + first
    while i + 2 < lags and c[i + 1] < c[i]:
        i += 1
    return float(mid(sr / i))


# ---- one source file ------------------------------------------------------------------------

def described(path, recipe):
    """What the file's name claims: how it is played, how loud, on which string, from where to where."""
    if recipe["source"] == "vsco2":                                           # one note a file
        layer, note = re.search(r"_v(\d)", path.stem), re.search(r"_([A-G])(#?)(\d)(_|$)", path.stem)
        lo, hi = recipe["compass"]
        if note:
            lo = hi = NOTE[note[1]] + len(note[2]) + 12 * (int(note[3]) + 1 + recipe.get("low", 0))
        return dict(dyn=recipe["layers"][layer[1]] if layer else "mf", string="", how=None, lo=lo, hi=hi, notes=1)
    parts = [p.strip() for p in path.stem.split(".")]
    span = next(p for p in parts[1:] if re.fullmatch(r"([A-G]b?\d){1,2}", p))
    names = re.findall(r"[A-G]b?\d", span)
    lo, hi = midi(names[0]), midi(names[-1])
    return dict(dyn=next(p for p in parts if p in DYNAMICS), string=next((p[3:] for p in parts if p.startswith("sul")), ""),
                how=next((p for p in parts if p in ("arco", "pizz")), None), lo=lo, hi=hi, notes=hi - lo + 1)


def load(path, recipe):
    """The sound as mono, and the sample rate the file claims. Of two microphones it takes one: they
    stood apart, so adding them would cancel some notes. A file that is a single note may start on
    its attack, and gets a moment of silence before it."""
    x, sr = sf.read(path)
    if x.ndim > 1:
        x = x[:, recipe.get("channel", int(np.argmax((x ** 2).sum(0))))]
    if described(path, recipe)["notes"] == 1:
        x = np.concatenate([np.zeros(sr // 10), x])
    return x, sr


def examine(job):
    """Every note in one file: where it is and what it measures. No sound is kept yet."""
    name, path, rate = job
    recipe, said = RECIPES[name], described(path, RECIPES[name])
    how = said["how"] or recipe["how"]
    raw, labelled = load(path, recipe)
    lowest, highest = recipe["compass"]
    named = said["lo"] if said["lo"] == said["hi"] else None
    grid = np.arange(lowest - 2, highest + 2, 0.1) if named is None else np.arange(named - 2.5, named + 2.5, 0.05)
    expected = said["notes"]

    def read(rate):
        x = sosfiltfilt(butter(2, min(45, 0.6 * hz(lowest)), "hp", fs=rate, output="sos"), raw)
        found = plucked(x, rate, expected, lowest) if struck(how) else held(x, rate, expected)
        found = [n for n in found if n[1] - n[2] > 0.05 * rate]
        if expected == 1:
            found = sorted(found, key=lambda n: -(x[n[2]:n[1]] ** 2).sum())[:1]
        if not found:
            return x, []
        if recipe.get("bar") or recipe.get("drum"):
            tuned = [(n, bar_pitch(x[n[2]:n[1]], rate, named) if named else drum_pitch(x[n[2]:n[1]], rate, lowest, highest)) for n in found]
            return x, [dict(a=a, b=b, k=k, midi=p, cost=0.0, yin=p, first=p, below=0.0) for (a, b, k), p in tuned if p]
        heard = [[w for w in windows(x, rate, *n, how, lowest) if len(w) > 256] for n in found]
        knock = struck(how) and not recipe.get("stiff")
        if recipe.get("stiff"):
            heard = [[x[k + int(0.05 * rate): b][: int(0.6 * rate)]] for a, b, k in found]
        views = [[peaks(w, rate, 0.9 * hz(lowest), *((10, 0.08) if knock else (24, 0.01))) for w in ws] for ws in heard]
        cost = [np.mean([unexplained(*v, grid, knock) + 2 * (1 - repeats(w, rate, grid)) for v, w in zip(vs, ws)], 0)
                for vs, ws in zip(views, heard)]
        guesses, costs = run_pitches(cost, grid, said["lo"], said["hi"])
        notes = []
        for (a, b, k), ws, guess, cost in zip(found, heard, guesses, costs):
            if knock:
                ws = [w for w in [ringing(x[k:b], rate, guess)] if w is not None] or ws
            other = [yin(w, rate, max(lowest - 3, guess - 14), highest + 3) for w in ws]
            other = float(np.median([o for o in other if o is not None])) if any(o is not None for o in other) else None
            if struck(how) and other and abs(guess - other - 12) < 0.7 and guess > said["hi"] + 0.5 and said["lo"] - 0.5 <= other <= said["hi"] + 0.5:
                guess -= 12                                                   # a low string whose fundamental hardly sounds
            near = stretched if recipe.get("stiff") else refine
            fine = [p for p in (near(*peaks(w, rate, 0.9 * hz(lowest)), guess) for w in ws) if p is not None]
            if fine:
                fine = float(np.median(fine))
                at = k if struck(how) else a + int(measure(x[a:b], rate, how)[1] * rate)
                first = [heard_as(x[at:b][: int(s * rate)], rate, fine, 2.5 if named else 5) for s in ((0.25, 0.5) if struck(how) else (0.25,))]
                early = max(first, key=lambda p: abs(p - fine))
                if struck(how) and abs(early - fine) > 0.25:                  # the knock pulls one partial or another: two of three
                    fine = float(np.median([fine, early, fine if other is None else other + 12 * round((fine - other) / 12)]))
                notes.append(dict(a=a, b=b, k=k, midi=fine, cost=cost, yin=other, first=max(first, key=lambda p: abs(p - fine)),
                                  below=max(between(*peaks(w, rate, 0.4 * hz(fine)), fine) for w in ws)))
        return x, notes

    def fit(notes):
        inside = [n["midi"] for n in notes if said["lo"] - 0.6 <= n["midi"] <= said["hi"] + 0.6]
        return len({round(p) for p in inside}) - 2 * float(np.mean([abs(p - round(p)) for p in inside] or [1]))

    if rate is None:                                                          # only asked: what would each rate make of this file?
        return {r: fit(read(r)[1]) / expected for r in dict.fromkeys((labelled, 44100, 48000, 96000))} if said["notes"] > 1 else {labelled: 1.0}
    x, notes = read(rate)
    env = level(x, rate, 0.03)
    heard = env[env > 1e-5]                                                   # skip the digital silence some files are padded with
    room = float(np.percentile(heard, 1 if named else 10))                    # one note may fill its file but for a moment
    if not struck(how) and room > 0.1 * np.percentile(heard, 95):                               # that is still inside the notes, where there is no room between them
        room = float(np.percentile(heard, 1))
    takes = []
    for n in notes:
        a, b, k = int(n["a"]), int(n["b"]), int(n["k"])
        rms, speaks, until = measure(x[a:b], rate, how)
        short = db(level(x[a:b], rate, 0.002))
        takes.append(dict(
            inst=name, how=how, dyn=said["dyn"], string=said["string"], path=str(path), rate=rate, start=a, stop=b, attack=k,
            named=named, midi=n["midi"], yin=n["yin"], first=n["first"], below=n["below"], cost=n["cost"], room=room, rms=rms, tone=until - speaks,
            clipped=int((np.abs(raw[a:b]) > 0.999).sum()), sound=raw[k: k + rate // 2].astype(np.float32),
            torn=bool(struck(how) and short[: int(0.002 * rate)].max() > short.max() - 15)))    # the file starts after the attack does
    return dict(path=path.name, takes=takes)


def survey(pool, downloads, name):
    """Every note of an instrument. One player, one session, one recorder: the files share a sample
    rate, and it is the one that puts the most of them, in tune, where their names say they are."""
    paths = sorted(p for p in (downloads / name).glob("*") if re.search(r"\.(aiff?|wav)$", p.name) and "silence" not in p.name
                   and not re.search(RECIPES[name].get("leave", "(?!)"), p.name))
    sample = paths[:: max(1, len(paths) // 16)]
    votes = list(pool.map(examine, [(name, p, None) for p in sample]))
    total = {r: float(np.mean([v.get(r, 0) for v in votes])) for r in votes[0]}
    rate = max(total, key=total.get)
    print(f"{name}: the files say {next(iter(votes[0]))} Hz; notes in the right place, in tune, at each rate:", {r: round(t, 2) for r, t in total.items()})
    return list(pool.map(examine, [(name, p, rate) for p in paths]))


def loudness(x, sr, how):
    """RMS of the tone: a held note's steady level, or the loudest fifth of a second of a struck one."""
    if struck(how):
        return float(level(x[: int(1.0 * sr)], sr, 0.2).max())
    return float(np.percentile(level(x, sr)[: int(1.5 * sr)], 80))


# ---- choosing -------------------------------------------------------------------------------

def rising(takes):
    """The longest run that never falls back: a chromatic recording climbs. What is left out was misheard."""
    best = []
    for i, t in enumerate(takes):
        before = max((best[j] for j in range(i) if takes[j]["midi"] < t["midi"] + 0.5), key=len, default=[])
        best.append(before + [i])
    keep = set(max(best, key=len, default=[]))
    return [t for i, t in enumerate(takes) if i in keep], [t for i, t in enumerate(takes) if i not in keep]


def doubtful(t):
    """Why a take is not to be used, if it is not."""
    if t["clipped"] > 3:
        return "clipped"
    if db(t["rms"] / t["room"]) < 14:
        return "hardly louder than the room"
    sharp = t["first"] - t["midi"]                                            # a struck string starts sharp and settles; if it seems to start
    if not (-0.25 if struck(t["how"]) else -0.4) < sharp < 0.4:               # flat, that is the body, ringing at a pitch of its own
        return f"starts or dies away as {t['first']:.1f}"
    if t["how"] == "pizz" and t["below"] > 0.02:
        return "another string sounds an octave below"
    if t["named"] and struck(t["how"]):                                       # it was only looked for near the name
        return None
    if not struck(t["how"]):
        return "too short to be drawn out" if 0.75 * t["tone"] - 0.15 < 0.25 else None      # the player's rule
    apart = 9 if t["yin"] is None else abs((t["yin"] - t["midi"] + 6) % 12 - 6)
    if t["cost"] > 2 or (apart > 0.5 and t["cost"] > 0.9):
        return "no clear pitch"


def alike(t, u):
    """Whether two takes are one recording, cut and levelled twice. (Two plucks of one string reach 0.98.)"""
    if t["how"] != u["how"] or t["dyn"] == u["dyn"] or abs(t["midi"] - u["midi"]) > 0.15:
        return False
    a, b = (sosfiltfilt(butter(4, 0.6 * float(hz(v["midi"])), "hp", fs=v["rate"], output="sos"), v["sound"]) for v in (t, u))
    size = 2 * max(len(a), len(b))
    r = np.fft.irfft(np.fft.rfft(a, size) * np.conj(np.fft.rfft(b, size)))
    return np.abs(r).max() > 0.99 * np.sqrt((a ** 2).sum() * (b ** 2).sum())


def fault(t):
    """What counts against a take when there are several of one pitch. Mostly: how far up the string it
    was played. A violinist takes G4 on the D string, not in the twelfth position on the G; and not
    on an open string either, which cannot have vibrato, unless there is no other way."""
    out = abs(t["midi"] - round(t["midi"])) + max(0, 30 - db(t["rms"] / t["room"])) / 5
    if struck(t["how"]):
        out += t["cost"] + 4 * t["torn"]
    else:
        out += 4 * max(0, 1.4 - t["tone"])                                    # too short to be drawn out into a long one
    strings = RECIPES[t["inst"]].get("open")
    if strings:
        up = round(t["midi"]) - strings[t["string"]]
        out += (2 if up == 0 and strings[t["string"]] != min(strings.values()) else 0) + 0.5 * max(0, up - 7)
    return float(out)


def choose(files):
    """One take per pitch, loudness and way of playing; and what was left out, with the reason."""
    takes, left_out = [], []
    for f in files:
        run, stray = rising(f["takes"])
        left_out += [(t, "out of order") for t in stray]
        for t in run:
            why = doubtful(t)
            if why:
                left_out.append((t, why))
            else:
                takes.append(t)
    if any(RECIPES[t["inst"]].get("drum") for t in takes):                    # nobody retuned a drum between strokes
        drum = lambda t: re.match(r"\D+\d", Path(t["path"]).name)[0]
        tuned = {d: np.median([t["midi"] for t in takes if drum(t) == d]) for d in map(drum, takes)}
        left_out += [(t, "another drum rings louder") for t in takes if abs(t["midi"] - tuned[drum(t)]) > 0.4]
        takes = [t for t in takes if abs(t["midi"] - tuned[drum(t)]) <= 0.4]
    usual = {k: np.median([db(t["rms"]) for t in takes if (t["how"], t["dyn"]) == k]) for k in {(t["how"], t["dyn"]) for t in takes}}
    stands_out = lambda t: abs(db(t["rms"]) - usual[t["how"], t["dyn"]])
    takes.sort(key=stands_out)                                                # of one recording filed under two dynamics, keep the one it fits
    kept = []
    for t in takes:
        if any(alike(t, u) for u in kept):
            left_out.append((t, "the same recording as another loudness"))
        else:
            kept.append(t)
    best = {}
    for t in sorted(kept, key=fault):
        best.setdefault((t["how"], t["dyn"], round(t["midi"])), t)
    best = {k: t for k, t in best.items() if f"{k[0]}-{k[1]}-{k[2]}" not in RECIPES[t["inst"]].get("without", ())}
    every = RECIPES[takes[0]["inst"]].get("every")
    if every:
        has = {d: {q for _, dyn, q in best if dyn == d} for d in {k[1] for k in best}}
        good = [q for q in sorted(set().union(*has.values())) if all(q in v or q > max(v) for v in has.values())]
        keep = good[:1]
        while keep[-1] < good[-1]:
            keep.append(max(q for q in good if q <= keep[-1] + every or q == good[good.index(keep[-1]) + 1]))
        best = {k: t for k, t in best.items() if k[2] in keep}
    return list(best.values()), left_out


# ---- cutting and measuring ------------------------------------------------------------------

def cut(t, x):
    """The note by itself at 44.1 kHz, peak at 0.9, and the gain that was taken out."""
    sr, how = t["rate"], t["how"]
    a, b = t["start"], t["stop"]
    x = x[max(0, a - sr // 4): b]                                             # some run-up for the filter
    a -= max(0, a - sr // 4)
    x = sosfiltfilt(butter(2, min(100, 0.6 * float(hz(t["midi"]))), "hp", fs=sr, output="sos"), x)     # rumble and mains hum
    if struck(how):
        env = db(level(x, sr, 0.004))
        k = a + int(np.argmax(env[a: a + int(0.3 * sr)]))
        quiet = np.flatnonzero(env[:k] < env[k] - 25)
        a = max(0, (quiet[-1] if len(quiet) else a) - int(0.004 * sr))
        slow = db(level(x, sr, 0.05))
        gone = np.flatnonzero(slow[k:] < max(slow[k] - RING_DB, db(t["room"]) + 4))
        b = min(len(x), k + (int(gone[0]) + int(0.05 * sr) if len(gone) else len(x)), a + int(KEEP[how] * sr))
        rise, fade = 0.002, 0.08 if b < a + int(KEEP[how] * sr) else 0.4
    else:
        b = min(len(x), a + int(KEEP[how] * sr))
        rise, fade = 0.01, 0.05
    note = x[a:b].copy()
    if sr != RATE:
        g = np.gcd(sr, RATE)
        note = resample_poly(note, RATE // g, sr // g)
    # An mp3 is made of blocks of 1152. Safari drops one too many, 26 ms off the front, when lame has to
    # fill more than one of them at the end; at this length it never does.
    note = note[: (len(note) + 288) // 1152 * 1152 - 288]
    rise, fade = int(rise * RATE), min(int(fade * RATE), len(note) // 2)
    note[:rise] *= np.linspace(0, 1, rise)
    note[-fade:] *= np.linspace(1, 0, fade)
    gain = float(np.abs(note).max() / 0.9)
    return note / gain, gain


def measure(d, sr, how):
    """What the player needs to know, from the sound as it comes out of the mp3."""
    rms = loudness(d, sr, how)
    env = level(d, sr, 0.004 if struck(how) else 0.01)
    speaks = float(np.argmax(env > 0.7 * rms) / sr)
    over = np.flatnonzero(level(d, sr) > (env.max() / 100 if struck(how) else 0.35 * rms))
    return rms, speaks, min(float(over[-1] / sr), len(d) / sr - 0.05)


def write(job):
    """Cut, encode and measure every chosen note of one source file."""
    path, takes, out = job
    raw, _ = load(Path(path), RECIPES[takes[0]["inst"]])
    notes = []
    for t in takes:
        note, gain = cut(t, raw)
        name = f"{t['inst']}-{t['how']}-{t['dyn']}-{round(t['midi'])}"
        mp3 = out / f"{name}.mp3"
        with tempfile.NamedTemporaryFile(suffix=".wav") as wav:
            sf.write(wav.name, note, RATE, subtype="PCM_16")
            # lame's own tag tells a decoder how much padding to drop, so all browsers agree where the note
            # starts. WebKit ignores the tag ffmpeg writes, and would start every note 13 ms late.
            subprocess.run(["lame", "--quiet", RECIPES[t["inst"]].get("quality", QUALITY[t["how"]]), "-m", "m", wav.name, str(mp3)], check=True)
        d, sr = sf.read(mp3)
        rms, speaks, until = measure(d, sr, t["how"])
        notes.append(dict(file=name, inst=t["inst"], how=t["how"], dyn=t["dyn"], midi=round(t["midi"], 3), speaks=round(speaks, 4), until=round(until, 3),
                          rms=round(rms * gain, 6), scale=round(gain, 6), seconds=round(len(d) / sr, 3)))
    return notes


def build(downloads, bank, names):
    """Each instrument is made aside, then its files, the index and the leavings are dealt with in
    that order: whoever is playing from the bank meanwhile never misses a note."""
    aside = bank / "aside"
    (bank / "notes").mkdir(parents=True, exist_ok=True)
    index = bank / "index.json"
    old = json.loads(index.read_text()) if index.exists() else dict(instruments={}, notes=[])
    dropped = {n["file"] for n in old["notes"] if n["inst"] not in RECIPES}
    if dropped:
        old["instruments"] = {k: v for k, v in old["instruments"].items() if k in RECIPES}
        old["notes"] = [n for n in old["notes"] if n["file"] not in dropped]
        save(bank, old)
        for file in dropped:
            (bank / "notes" / f"{file}.mp3").unlink(missing_ok=True)
    with cf.ProcessPoolExecutor() as pool:
        for name in names:
            files = survey(pool, downloads, name)
            chosen, left_out = choose(files)
            aside.mkdir(exist_ok=True)
            by_path = {}
            for t in chosen:
                by_path.setdefault(t["path"], []).append(t)
            notes = [n for ns in pool.map(write, [(p, ts, aside) for p, ts in by_path.items()]) for n in ns]
            notes.sort(key=lambda n: (n["how"], DYNAMICS.index(n["dyn"]), n["midi"]))
            pitches = [round(n["midi"]) for n in notes]
            old["instruments"][name] = {"source": RECIPES[name]["source"], "from": min(pitches), "to": max(pitches)}
            gone = {n["file"] for n in old["notes"] if n["inst"] == name} - {n["file"] for n in notes}
            old["notes"] = [n for n in old["notes"] if n["inst"] != name] + notes
            for f in aside.iterdir():
                f.rename(bank / "notes" / f.name)
            save(bank, old)
            for file in gone:
                (bank / "notes" / f"{file}.mp3").unlink(missing_ok=True)
            called = lambda t: f"{t['how']} {t['dyn']} {round(t['midi'])}"
            above = {called(t): round(float(db(t["rms"] / t["room"]))) for t in sorted(chosen, key=lambda t: t["rms"] / t["room"])}
            print("  less than 20 dB above the noise of the room:", {k: v for k, v in above.items() if v < 20} or "none",
                  "| attack missing in the source:", [called(t) for t in chosen if t["torn"]] or "none")
            print(f"  {sum(len(f['takes']) for f in files)} notes heard, {len(left_out)} left out, {len(notes)} kept")
            for t, why in left_out:
                print("    left out:", Path(t["path"]).name, f"at {t['attack'] / t['rate']:.1f} s, {t['midi']:.1f}: {why}")
    aside.rmdir()


def save(bank, index):
    """The index, with a program for everything the bank can play in full. Swapped in whole: someone may be reading it."""
    index["programs"] = {str(p): [dict(zip(("inst", "how", "to"), e)) for e in entries] for p, entries in PROGRAMS.items()
                         if all(e[0] in index["instruments"] for e in entries)}
    for about in index["instruments"].values():
        about.pop("programs", None)                                           # where an older index kept them
    fresh = bank / "index.json.new"
    fresh.write_text(json.dumps({k: index[k] for k in ("programs", "instruments", "notes")}, separators=(",", ":")))
    fresh.rename(bank / "index.json")


# ---- attacking the result -------------------------------------------------------------------

def inspect(job):
    n, path = job
    d, sr = sf.read(path)
    env = level(d, sr, 0.005)
    at = int(n["speaks"] * sr)
    w = ringing(d[at:], sr, n["midi"]) if struck(n["how"]) else d[at + int(0.03 * sr):][: int(0.4 * sr)]
    f, a = peaks(d[at:][: int(0.06 * sr)] if w is None else w, sr, 0.7 * hz(n["midi"]), 24, 0.01)
    near = refine(f, a, n["midi"]) if len(f) else None
    k = np.maximum(1, np.round(f / hz(n["midi"])))
    fit = np.abs(f / (k * hz(n["midi"])) - 1) < 0.03
    odd = (a[fit & (k % 2 == 1)] ** 2).sum() / max((a ** 2).sum(), 1e-12) if len(f) else 1.0
    m = np.abs(np.fft.rfft(d * np.hanning(len(d)))) ** 2
    hzs = np.fft.rfftfreq(len(d), 1 / sr)
    return dict(n, bytes=path.stat().st_size, peak=float(np.abs(d).max()), start=float(db(env[: int(0.003 * sr)].max()) - db(n["rms"] / n["scale"])),
                off=None if near is None else 100 * (near - n["midi"]), tone=float((a[fit] ** 2).sum() / max((a ** 2).sum(), 1e-12)) if len(f) else 0.0,
                half=between(f, a, n["midi"]),
                odd=float(10 * np.log10(odd + 1e-9)), bright=float(np.sqrt((m * hzs ** 2).sum() / m.sum())), level=float(db(n["rms"])))


def check(bank):
    index = json.loads((bank / "index.json").read_text())
    with cf.ProcessPoolExecutor() as pool:
        notes = list(pool.map(inspect, [(n, bank / "notes" / f"{n['file']}.mp3") for n in index["notes"]], chunksize=16))
    assert len({n["file"] for n in notes}) == len(notes), "two notes share a file name"
    stray = {p.stem for p in (bank / "notes").glob("*")} - {n["file"] for n in notes}
    assert not stray, f"files not in the index: {sorted(stray)[:5]}"
    for inst in index["instruments"]:
        mine = [n for n in notes if n["inst"] == inst]
        print(f"\n{inst}: {len(mine)} notes, {sum(n['bytes'] for n in mine) / 1e6:.1f} MB, {np.mean([n['bytes'] for n in mine]) / 1e3:.0f} KB each, largest {max(n['bytes'] for n in mine) / 1e3:.0f} KB")
        for how in sorted({n["how"] for n in mine}):
            layers = {d: {round(n["midi"]): n for n in mine if n["how"] == how and n["dyn"] == d} for d in DYNAMICS}
            layers = {d: v for d, v in layers.items() if v}
            for d, v in layers.items():
                got = sorted(v)
                ns = list(v.values())
                bend = max(min(abs(q - n["midi"]) for n in ns) for q in range(got[0], got[-1] + 1))
                print(f"  {how} {d}: {got[0]}-{got[-1]}, missing {[q for q in range(got[0], got[-1]) if q not in v] or 'none'}, most bend {100 * bend:.0f} cents;",
                      f"speaks {1000 * np.median([n['speaks'] for n in ns]):.0f} ms, at most {1000 * max(n['speaks'] for n in ns):.0f};",
                      f"lasts {np.median([n['until'] for n in ns]):.1f} s, at least {min(n['until'] for n in ns):.1f}; level {np.median([n['level'] for n in ns]):.0f} dB")
            for low, high in zip(list(layers), list(layers)[1:]):
                both = sorted(set(layers[low]) & set(layers[high]))
                if not both:
                    continue
                step = [layers[high][q]["level"] - layers[low][q]["level"] for q in both]
                tone = np.mean([layers[high][q]["bright"] > layers[low][q]["bright"] for q in both])
                print(f"  {how} {high} over {low}: median {np.median(step):.0f} dB, worst {min(step):.0f}; out of order at {[q for q, s in zip(both, step) if s < 0] or 'none'}; brighter in {100 * tone:.0f}% of pitches")
        worst = lambda key, k=4, **kw: ", ".join(f"{n['file'][len(inst) + 1:]} {key(n):.2f}" for n in sorted(mine, key=key, **kw)[:k])
        print("  pitch read again from the mp3, cents off:", worst(lambda n: 999 if n["off"] is None else abs(n["off"]), reverse=True))
        print("  share of the sound that is the note's own partials, least:", worst(lambda n: n["tone"]))
        print("  share an octave below would explain, most:", worst(lambda n: n["half"], reverse=True))
        print("  odd partials against the whole, dB, least (none at all: an octave too low):", worst(lambda n: n["odd"]))
        print("  level in the first 3 ms against the note, dB, highest:", worst(lambda n: n["start"], reverse=True))
        print("  peak, highest:", worst(lambda n: n["peak"], 2, reverse=True))


def main():
    command, *rest = sys.argv[1:]
    if command == "check":
        return check(Path(rest[0]))
    if command == "fetch":
        return fetch(Path(rest[0]), rest[1:] or list(RECIPES))
    build(Path(rest[0]), Path(rest[1]), rest[2:] or list(RECIPES))


if __name__ == "__main__":
    main()
