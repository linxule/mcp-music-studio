"""Four drum machines of our own, from nothing: what their circuits do, computed. Nobody's recording is in them.

boom   the machine of 1980: resonant circuits, six square waves for the metal; and its kick as a bass, boom_bass
punch  hard and forward: a swept sine driven into saturation, cymbals with the steps of an early sampler
tin    small and dry: a rhythm box beside an organ
dust   the other three in a small room, played too fast into an old sampler and slowed down again: 26 kHz, 12 bits

Every drum with a pitch is in tune (A = 440).

Usage: uv run --with numpy --with scipy --with soundfile python3 scripts/sounds/machines.py <folder>
"""
import json
import sys
from pathlib import Path

import numpy as np
from scipy.signal import fftconvolve, resample_poly

import eight
from eight import OVER, SR, fall, filt, t
from finish import LOUD, finished, write

rng = np.random.default_rng(808)


def note(name):
    return 440 * 2 ** (({"C": -9, "C#": -8, "D": -7, "D#": -6, "E": -5, "F": -4, "F#": -3, "G": -2, "G#": -1, "A": 0, "A#": 1, "B": 2}[name[:-1]] + 12 * (int(name[-1]) - 4)) / 12)


def swept(time, start, end, tau, phase=0.0):
    """A sine that falls from one pitch to another."""
    return np.sin(phase + 2 * np.pi * (end * time + (start - end) * tau * (1 - np.exp(-time / tau))))


def hiss(n):
    return rng.normal(0, 0.33, n)


def squares(time, freqs):
    return sum(np.sign(np.sin(2 * np.pi * f * time + p)) for f, p in zip(freqs, rng.uniform(0, 6.28, len(freqs)))) / len(freqs)


def clap(seconds, centre, burst=0.010, count=3):
    """Hands that do not meet at once, and the room behind them."""
    time = t(seconds)
    env = np.zeros(len(time))
    for i in range(count):
        at = int((i * burst + rng.uniform(-0.0012, 0.0012) * (i > 0)) * SR)
        env[max(0, at):] = np.maximum(env[max(0, at):], fall(time[: len(time) - max(0, at)], 0.035))
    at = int(count * burst * SR)
    env[at:] = np.maximum(env[at:], 0.75 * fall(time[: len(time) - at], seconds * 0.9))
    x = hiss(len(time)) * env
    return filt(x, "bandpass", [centre * 0.62, centre * 1.7]) + 0.25 * filt(x, "highpass", 3500)


def boom():
    """The machine of 1980, voice by voice: eight.py. Its kicks, skins and clave are put in tune, each on the nearest G or D; the cowbell stays as wrong as it was."""
    own = np.random.default_rng(1980)
    g = note("G1")
    return dict(
        bd=[eight.kick(0.95, 0.5, g), eight.kick(0.33, 0.6, g), eight.kick(1.7, 0.4, g), eight.kick(3.4, 0.3, g), driven(eight.kick(1.1, 0.8, g), 3.0)],
        sd=[eight.snare(*knobs, own) for knobs in ((0.5, 0.5), (0.35, 0.22), (0.5, 1.0), (1.0, 0.12))],
        cp=[eight.clap(own), eight.clap(own, 0.45), eight.clap(own, 1.6, 1.25, 4)],
        hh=[eight.hat(s, own, True) for s in (0.105, 0.065, 0.16)],
        oh=[eight.hat(s, own) for s in (0.75, 0.38, 1.5)],
        cr=[eight.cymbal(2.4, 0.5, own), eight.cymbal(1.3, 0.8, own), eight.cymbal(4.2, 0.1, own)],
        rd=[eight.cymbal(1.6, 0.0, own)],
        cb=[eight.cowbell(), eight.cowbell(decay=0.3)],
        lt=[eight.skin(note("G2"), 0.62, own)], mt=[eight.skin(note("D3"), 0.5, own)], ht=[eight.skin(note("G3"), 0.4, own)],
        rim=[eight.rim()], sh=[eight.maracas(own), eight.maracas(own)],
        perc=[eight.clave(note("D#7")), eight.skin(note("G3"), 0.5), eight.skin(note("D4"), 0.36), eight.skin(note("G4"), 0.28)],
    )


def driven(x, much):
    """Into the red. Leaning to one side brings the octave with it, and that is what a telephone can play of a low note."""
    x = much * x / np.abs(x).max()
    y = np.tanh(x + 0.35) - np.tanh(0.35)
    return filt(filt(y, "highpass", 22, 1), "lowpass", 7000, 1)


# Every four semitones: nothing is bent by more than two.
BASS_LOUD = -13
BASS = ("C1", "E1", "G#1", "C2", "E2", "G#2", "C3")


def bass():
    """The kick left ringing and put in tune: what is meant today by "an 808". Its pitch still sighs at first, less than in the machine."""
    def one(name, much, tone):
        x = eight.kick(3.6 if name[-1] == "1" else 2.6, tone, note(name), 0.18)
        return driven(x, much) if much else x
    return {name: [one(name, 0, 0.35), one(name, 1.6, 0.5), one(name, 6.0, 0.9)] for name in BASS}


def stepped(x, bits, rate):
    """As an early sampler keeps it: so many levels, so many values a second, each held until the next."""
    hold = max(1, round(SR / rate))
    top = np.abs(x).max()
    x = np.repeat(x[::hold], hold)[: len(x)] / top
    return np.round(x * 2 ** (bits - 1)) / 2 ** (bits - 1) * top


def bronze(seconds, low, high, seed, strokes=260):
    """A cymbal: hundreds of tones that have nothing to do with each other, the high ones gone first."""
    own = np.random.default_rng(seed)
    n = int(seconds * 1.15 * SR)
    f = np.exp(own.uniform(np.log(low), np.log(high), strokes))
    weight = own.uniform(0.3, 1, strokes) * (f / high) ** 0.25
    time = np.arange(n) / SR
    x = np.zeros(n)
    for freq, w, p in zip(f, weight, own.uniform(0, 6.28, strokes)):
        x += w * np.sin(2 * np.pi * freq * time + p) * np.exp(-6.91 * time / (seconds * (0.35 + 0.65 * (low / freq) ** 0.35)))
    return x / np.abs(x).max() + 0.5 * filt(hiss(n), "highpass", low * 1.5) * fall(time, min(0.05, seconds * 0.5))


def punch():
    kit = {}

    def bd(ring, drive, start, tau):
        time = t(ring * 1.1 + 0.03)
        body = swept(time, start, note("G1"), tau) * fall(np.maximum(0, time - 0.03), ring)
        click = filt(hiss(len(time)), "bandpass", [900, 6000]) * fall(time, 0.012) + 0.5 * np.exp(-time / 0.0004)
        return np.tanh(drive * (body + 0.28 * click)) / np.tanh(drive)

    def sd(snap, ring, drop):
        time = t(0.45)
        shell = swept(time, note("G3") * drop, note("G3"), 0.012) * fall(time, 0.13) + 0.55 * swept(time, note("D4") * drop, note("D4"), 0.010) * fall(time, 0.10)
        wires = filt(hiss(len(time)), "lowpass", 7800) * fall(time, ring) + 0.6 * filt(hiss(len(time)), "highpass", 2500) * fall(time, ring * 0.7)
        return np.tanh(1.5 * (shell + snap * wires))

    def tom(pitch, ring):
        time = t(ring * 1.1)
        x = swept(time, note(pitch) * 1.9, note(pitch), 0.022) * fall(time, ring) + 0.35 * swept(time, note(pitch) * 2.9, note(pitch) * 1.5, 0.018) * fall(time, ring * 0.6)
        return np.tanh(1.4 * (x + 0.25 * filt(hiss(len(time)), "lowpass", 2500) * fall(time, 0.03)))

    def plate(seconds, low, high, seed):
        return stepped(bronze(seconds, low, high, seed), 6, 32000)

    kit["bd"] = [bd(*a) for a in ((0.30, 2.0, 260, 0.018), (0.20, 1.5, 320, 0.012), (0.42, 2.6, 230, 0.022), (0.75, 1.8, 240, 0.020), (0.26, 4.5, 280, 0.026))]
    kit["sd"] = [sd(*a) for a in ((0.8, 0.22, 1.5), (0.5, 0.15, 1.3), (1.3, 0.30, 1.6), (0.9, 0.11, 2.0))]
    kit["cp"] = [np.tanh(2.2 * clap(0.28, 1250)), np.tanh(2.2 * clap(0.18, 1500, 0.008)), np.tanh(1.6 * clap(0.5, 1150, 0.011, 4))]
    kit["hh"] = [plate(s, 4200, 14000, 3) for s in (0.09, 0.055, 0.14)]
    kit["oh"] = [plate(s, 3800, 14000, 3) for s in (0.5, 0.3, 0.9)]
    kit["cr"] = [plate(1.9, 900, 14000, 5), plate(1.2, 1300, 14500, 7)]
    kit["rd"] = [plate(1.7, 2100, 12500, 11), plate(1.0, 520, 9000, 13)]
    kit["lt"], kit["mt"], kit["ht"] = [tom("G2", 0.48)], [tom("C3", 0.40)], [tom("F3", 0.33)]
    time = t(0.09)
    kit["rim"] = [np.tanh(3 * filt(sum(np.sin(2 * np.pi * f * time) for f in (220, 500, 1000)) * fall(time, 0.045), "highpass", 200))]
    kit["sh"] = [filt(hiss(int(0.11 * SR)), "bandpass", [4500, 13000]) * np.minimum(1, t(0.11) / 0.02) * fall(np.maximum(0, t(0.11) - 0.02), 0.08)]
    time = t(0.45)
    kit["cb"] = [np.tanh(1.8 * filt(squares(time, (note("E5"), note("B5"))), "bandpass", [600, 4200]) * (0.6 * fall(time, 0.05) + 0.4 * fall(time, 0.35)))]
    kit["perc"] = [tom("C4", 0.2), tom("G4", 0.15)]
    return kit


def tin():
    kit = {}

    def drum(pitch, ring, bend=1.12, knock=0.15):
        time = t(ring * 1.1)
        return swept(time, note(pitch) * bend, note(pitch), 0.008) * fall(time, ring) + knock * filt(np.exp(-time / 0.0005), "bandpass", [300, 3000])

    def sd(ring, tone):
        time = t(0.25)
        shell = np.concatenate([tone * drum("A#3", 0.09), np.zeros(len(time))])[: len(time)]
        return shell + 0.8 * filt(hiss(len(time)), "bandpass", [1800, 9000]) * fall(time, ring)

    def plate(seconds):
        time = t(seconds * 1.1)
        return filt(squares(time, (245, 306, 365, 415, 437, 619)), "bandpass", [6200, 11500], 3) * fall(time, seconds) + 0.35 * filt(hiss(len(time)), "highpass", 7500) * fall(time, seconds * 0.8)

    def jingle(seconds):
        time = t(seconds * 1.1)
        rings = sum(np.sin(2 * np.pi * f * time + p) for f, p in ((4186, 0), (5920, 1), (7458, 2), (8870, 3)))
        return (0.3 * rings + filt(hiss(len(time)), "highpass", 5000)) * np.minimum(1, time / 0.004) * fall(time, seconds)

    def scraped(seconds, teeth):
        time = t(seconds)
        x = np.zeros(len(time))
        for i in range(teeth):
            at = int(seconds * 0.92 * (i / teeth) ** 1.15 * SR)
            tick = fall(time[: len(time) - at], 0.012) * np.sin(2 * np.pi * 2600 * time[: len(time) - at])
            x[at:] += tick * (0.5 + 0.5 * i / teeth)
        return filt(x, "highpass", 900)

    kit["bd"] = [drum("B1", r, 1.25, k) for r, k in ((0.20, 0.25), (0.13, 0.4), (0.32, 0.15))]
    kit["sd"] = [sd(r, tone) for r, tone in ((0.13, 0.5), (0.08, 0.3), (0.19, 0.8))]
    kit["hh"] = [plate(s) for s in (0.06, 0.04)]
    kit["oh"] = [plate(s) for s in (0.3, 0.5)]
    kit["cr"] = [plate(1.0)]
    kit["tb"] = [jingle(0.18), jingle(0.09)]
    kit["rim"] = [drum("D6", 0.035, 1.02, 0.5)]
    time = t(0.3)
    kit["cb"] = [filt(squares(time, (note("C5"), note("F#5") * 1.02)), "bandpass", [700, 5000]) * fall(time, 0.16)]
    kit["sh"] = [filt(hiss(int(0.08 * SR)), "highpass", 6500, 3) * np.minimum(1, t(0.08) / 0.008) * fall(t(0.08), 0.06)]
    kit["lt"], kit["mt"], kit["ht"] = [drum("D3", 0.26)], [drum("G3", 0.20)], [drum("C4", 0.16)]
    kit["perc"] = [drum("D#7", 0.05, 1.0, 0.0), drum("E4", 0.12), drum("A4", 0.10), scraped(0.16, 9), scraped(0.42, 26)]
    return kit


def dust(kits):
    """Sampled from the others as people did: the record at 45, the sampler full, then slowed down again."""
    old = 26040

    # What tells a sampled kick from a circuit's: something above 1 kHz is still there when the hit is over. About 22 dB under it, in the samplers
    # of the eighties; without a room this was 40. Lower, a kick only seems dull.
    time = t(0.16)
    walls = filt(hiss(len(time)), "bandpass", [350, 6000]) * fall(time, 0.16)
    walls /= np.sqrt((walls ** 2).sum())

    def through(x, down, drive, crackle):
        x = np.concatenate([x / np.abs(x).max(), np.zeros(len(walls) // 2)])
        x = x + 0.4 * fftconvolve(filt(x, "highpass", 250), walls)[: len(x)]
        fast = resample_poly(x, 100, round(100 * 2 ** (down / 12)))                # sped up: less memory
        fast = np.tanh(drive * fast / np.abs(fast).max()) / np.tanh(drive)
        floor = hiss(len(fast)) * 0.02 + (rng.uniform(0, 1, len(fast)) < 25 / SR) * rng.normal(0, 0.25, len(fast)) * crackle
        kept = stepped(fast + filt(floor, "bandpass", [200, 9000]), 12, old)
        slow = resample_poly(kept, round(100 * 2 ** (down / 12)), 100)              # and down again: the steps come within hearing
        return filt(slow, "lowpass", 9500, 2)

    b, p, s = kits["boom"], kits["punch"], kits["tin"]
    pick = dict(
        bd=[p["bd"][0], b["bd"][0], p["bd"][2], s["bd"][0]], sd=[p["sd"][0], b["sd"][2], p["sd"][3], s["sd"][2]], cp=[p["cp"][0], b["cp"][2]],
        hh=[p["hh"][0], s["hh"][0], p["hh"][2]], oh=[p["oh"][1], s["oh"][0]], cr=[p["cr"][1]], rd=[p["rd"][0]], rim=[p["rim"][0], s["rim"][0]],
        lt=[p["lt"][0]], mt=[p["mt"][0]], ht=[p["ht"][0]], tb=[s["tb"][0]], sh=[b["sh"][1]], cb=[s["cb"][0]], perc=[s["perc"][1], s["perc"][4]],
    )
    return {drum: [through(x, 5, 2.2 if drum in ("bd", "sd", "cp") else 1.3, 1.0 if drum in ("bd", "sd") else 0.3) for x in hits] for drum, hits in pick.items()}


def main(folder):
    kits = dict(boom=boom(), punch=punch(), tin=tin())
    kits["dust"] = dust(kits)
    rows, size, short = [], 0, []
    for kit, drums in kits.items():
        for drum, hits in drums.items():
            for i, x in enumerate(hits):
                x = resample_poly(np.nan_to_num(x) / np.abs(x).max(), 1, OVER)
                x, missing = finished(x, LOUD[drum])
                if missing > 0.5:
                    short.append(f"{kit}_{drum}:{i} {missing:.1f}")
                file = f"{kit}/{drum}-{i}.flac"
                size += write(folder / file, x)
                rows.append([f"{kit}_{drum}", i, None, file])
    for name, takes in bass().items():
        for i, x in enumerate(takes):
            x, missing = finished(resample_poly(x / np.abs(x).max(), 1, OVER), BASS_LOUD)
            if missing > 0.5:
                short.append(f"{name}:{i} {missing:.1f}")
            file = f"boom/bass-{name.replace('#', 's').lower()}-{i}.flac"
            size += write(folder / file, x)
            rows.append(["boom_bass", i, name.lower(), file])
    (folder / "files.json").write_text(json.dumps(rows))
    print(f"{len(rows)} sounds, {size / 1e6:.2f} MB; not as loud as they should be: {', '.join(short) or 'none'}")


if __name__ == "__main__":
    main(Path(sys.argv[1]) / "shelf")
