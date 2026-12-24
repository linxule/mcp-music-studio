"""The voices of the drum machine of 1980 that everybody means by "808", computed from what its circuits do.

No recording is in here. The numbers were read off the machine: where its waves cross zero, how fast they fall, at
which pitch its circuits ring. Every voice takes what the machine has a knob for, and a pitch, which it had not.
"""
import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.signal import butter, lfilter, sosfilt

RATE = 48000
OVER = 4
SR = RATE * OVER                                                               # squares and saturation need the room


def t(seconds):
    return np.arange(int(seconds * SR)) / SR


def filt(x, kind, freq, order=2):
    return sosfilt(butter(order, np.minimum(freq, 0.49 * SR), kind, fs=SR, output="sos"), x)


def ring(x, freq, q):
    """What a circuit that rings at one pitch makes of it."""
    w = 2 * np.pi * freq / SR
    a = np.sin(w) / (2 * q)
    return lfilter([a, 0, -a], [1 + a, -2 * np.cos(w), 1 - a], x)


def fall(time, seconds):
    """Gone by 60 dB after so many seconds."""
    return np.exp(-6.91 * np.maximum(time, 0) / seconds)


def hiss(n, rng):
    return rng.normal(0, 0.33, n)


# ------------------------------------------------------------------- the kick
REST = 49.6                                                                    # where it comes to rest, in hertz
# The trigger holds the circuit high for six milliseconds: where these first waves cross zero, and how far they go.
CROSS, TOP = [0, 1.90, 5.97, 13.60, 21.83, 30.90], [0.86, -0.92, 0.72, -1.0, 0.78]


def kick(decay, tone=0.5, hertz=REST, sigh=1.0):
    """`decay` in seconds until it is gone, 0.1 to 3.7 in the machine; `tone` 0 to 1 is how much of the trigger comes through; `sigh` is how far its pitch leans on its level."""
    cross, top = list(CROSS), list(TOP)
    level = lambda ms: 0.92 * 10 ** (-3 * (ms - 17) / 1000 / decay)
    while cross[-1] < 1000 * decay * 1.05 + 40:
        # While it is loud a transistor leaks on the way down: those halves are over sooner. That is the sigh.
        down, at = len(top) % 2 == 1, cross[-1]
        much, late = level(at + 5), np.exp(-(at - 30.9) / 13)
        half = 500 / REST - sigh * ((2.7 * max(0, much - 0.42) ** 1.15 if down else 0.95 * max(0, much - 0.35)) + (0.55 if down else 0.25) * late)
        cross.append(at + half)
        top.append((-1 if down else 0.93 + 0.07 * (1 - min(1, much / 0.8))) * level(at + half / 2))
    stretch = REST / hertz
    cross = np.array(cross) * stretch / 1000
    # The trigger does not wait for a lower note.
    middle = (cross[:-1] + cross[1:]) / 2
    time = t(cross[-2])
    phase = PchipInterpolator(cross, np.pi * np.arange(len(cross)))(time)
    height = np.exp(PchipInterpolator(np.concatenate([[0], middle]), np.log(np.abs([top[0], *top])))(time))
    skew = 0.03 * height * (np.sin(phase) ** 2 - 0.5)                           # it goes a little further down than up
    click = filt((time < 0.001).astype(float), "lowpass", 300 * 30 ** tone, 1) * (0.12 + 0.30 * tone)
    return height * np.sin(phase) - skew + click * np.exp(-time / 0.0012)


# ------------------------------------------------------------- the constants
# Fitted to the machine at several positions of its knobs at once; seconds, hertz and shares.
C = dict(
    snare=dict(low=172, high=340, low_ring=0.208, high_ring=0.0914, low_hit=0.273, high_hit=0.19, high_much=0.878, tone_low=0.84, wire_from=1780, wire_to=3010, wire_much=15.2, wire_curve=1.27, wire_early=0.0302, wire_late=0.234, wire_share=0.0649, knock=0.0763),
    hat=dict(centre=11100, q=1.35, low=3790, last=6590, top=9000, closed_top=37400, drive=1.81, knock=0.000232, open_centre=7100, open_q=4.5, open_low=6000),
    cymbal=dict(up=6410, up_q=1.41, down=5760, down_q=0.943, hit=0.287, hit_late=0.591, share=0.98, high=0.329, high_from=9830, low_much=0.55, tone_low=0.435, high_much=0.211, tone_high=0.557, slow=0.141, top=11500),
    skin=dict(bend=0.0991, curve=8.11, start=0.774, knock=1.02, knock_to=1800, room=0.155, room_from=191, room_to=454, room_top=800, room_ring=0.684, room_like=0.753, wait=0.00648),
    rim=dict(high=1710, low=475, high_ring=0.019, low_ring=0.22, low_much=0.611, curve=0.602, back=0.346, until=0.00908, shut=0.000469, from_=3670),
    clave=dict(ring=0.0701, second=0.75, second_much=0.0727, second_ring=0.012, knock=0.0152),
    cowbell=dict(low_much=0.456, high_much=0.848, centre=1010, q=5.56, from_=648, hit=0.0748, share=0.873, middle=0.916, middle_share=0.495),
    maracas=dict(from_=4370, begin=0.126, curve=1.25, up=0.0197, down=0.0186),
    clap=dict(spread=0.00834, each=0.00237, last=0.024, centre=1230, q=1.44, much=2.66, air=0.195, room=0.384, room_centre=966, room_q=2.19, room_ring=0.213, room_late=1.21, room_share=0.306, top=6750),
)


def bounded(time, seconds):
    return 1 - np.exp(-np.maximum(time, 0) / seconds)


# ------------------------------------------------------------------ the snare
def snare(tone=0.5, snappy=0.5, rng=None, tune=1.0):
    """Two circuits that ring, and noise behind a gate of its own."""
    c, time = C["snare"], t(0.32)
    low = np.sin(2 * np.pi * c["low"] * tune * time + 0.5) * (c["low_hit"] * fall(time, 0.008) + fall(time, c["low_ring"]))
    high = np.sin(2 * np.pi * c["high"] * tune * time + 0.5) * (c["high_hit"] * fall(time, 0.012) + fall(time, c["high_ring"]))
    wires = filt(filt(hiss(len(time), rng), "highpass", c["wire_from"], 2), "lowpass", c["wire_to"], 1)
    gate = bounded(time, 0.0012) * (c["wire_share"] * fall(time, c["wire_early"]) + (1 - c["wire_share"]) * fall(time, c["wire_late"]))
    knock = filt((time < 0.0004).astype(float), "highpass", 800, 1)
    return low * (1 - c["tone_low"] * tone) + c["high_much"] * tone * high + c["wire_much"] * snappy ** c["wire_curve"] * wires * gate + c["knock"] * knock


# ------------------------------------------------------------------ the metal
SIX = (205.3, 304.4, 369.6, 522.7, 540.0, 800.0)


def metal(seconds, rng):
    """Six square waves that have no interval in common. Hats and cymbal are cut from the same piece."""
    time = t(seconds)
    return sum(np.sign(np.sin(2 * np.pi * f * time + p)) for f, p in zip(SIX, rng.uniform(0, 2 * np.pi, 6))) / 6


def hat(gate, rng, closed=False):
    """`gate` in seconds until it is gone: 0.09 closed, 0.4 to 1.4 open."""
    c, x = C["hat"], metal(gate * 1.1 + 0.02, rng)
    time = np.arange(len(x)) / SR
    y = ring(filt(x, "highpass", c["low" if closed else "open_low"], 3), *((c["centre"], c["q"]) if closed else (c["open_centre"], c["open_q"]))) * bounded(time, 0.0004) * fall(time, gate)
    y = filt(filt(np.tanh(c["drive"] * y) / c["drive"], "highpass", c["last"], 2), "lowpass", c["closed_top" if closed else "top"], 1)
    return y + c["knock"] * filt((time < 0.0006).astype(float), "highpass", 100, 1)


def cymbal(decay, tone, rng):
    """Three ways out of the metal: the low one and the high one share the `tone`, the middle rings on."""
    c, x = C["cymbal"], metal(decay * 1.1, rng)
    time = np.arange(len(x)) / SR
    up, down = ring(x, c["up"], c["up_q"]), ring(x, c["down"], c["down_q"])
    hit = filt(up, "highpass", 6200, 3) * bounded(time, 0.0006) * (c["share"] * fall(time, decay * c["hit"]) + (1 - c["share"]) * fall(time, decay * c["hit_late"]))
    high = filt(up, "highpass", c["high_from"], 3) * fall(time, decay * c["high"])
    low = filt(down, "highpass", 2300, 2) * bounded(time, c["slow"]) * fall(time, decay)
    return filt(hit + (c["high_much"] + c["tone_high"] * tone) * high + (c["low_much"] - c["tone_low"] * tone) * low, "lowpass", c["top"], 1)


# ------------------------------------------------------------------- the skins
def skin(hertz, decay, rng=None):
    """A tom has some noise behind it, low and longer than the hit: the shell. A conga has none: no `rng`."""
    c, time = C["skin"], t(max(decay, 0.25 if rng else 0) * 1.15)
    level = fall(time, decay)
    # Two diodes hold it high while it is loud.
    phase = 2 * np.pi * hertz * np.cumsum(1 + (c["bend"] * level ** c["curve"] + c["start"] * np.exp(-time / 0.003) if rng else 0.012 * level)) / SR
    x = np.sin(phase) * level * bounded(time, 0.0006) + c["knock"] * filt((time < 0.0008).astype(float), "lowpass", c["knock_to"], 2)
    if rng:
        shell = filt(filt(hiss(len(time), rng), "bandpass", [c["room_from"], c["room_to"]], 1), "lowpass", c["room_top"], 2)
        x = x + 10 * c["room"] * shell * bounded(time, c["wait"]) * fall(time, c["room_ring"] + c["room_like"] * (decay - 0.5))
    return x


def rim():
    c, time = C["rim"], t(0.05)
    x = np.sin(2 * np.pi * c["high"] * time) * fall(time, c["high_ring"]) - c["low_much"] * np.sin(2 * np.pi * c["low"] * time) * fall(time, c["low_ring"])
    # A transistor that only opens one way makes it hard; what is left after ten milliseconds does not open it any more.
    y = np.maximum(x, 0) ** c["curve"] - c["back"] * np.maximum(-x, 0)
    return filt(y / (1 + np.exp((time - c["until"]) / c["shut"])), "highpass", c["from_"], 1)


def clave(hertz=2450.0):
    c, time = C["clave"], t(0.09)
    x = np.sin(2 * np.pi * hertz * time) * fall(time, c["ring"]) + c["second_much"] * np.sin(2 * np.pi * hertz * c["second"] * time) * fall(time, c["second_ring"])
    return x + c["knock"] * filt((time < 0.0008).astype(float), "lowpass", 2500, 1)


def cowbell(hertz=(558.0, 827.0), decay=0.75):
    c, time = C["cowbell"], t(decay * 1.1)
    x = c["low_much"] * np.sign(np.sin(2 * np.pi * hertz[0] * time)) + c["high_much"] * np.sign(np.sin(2 * np.pi * hertz[1] * time))
    x = filt(ring(x, c["centre"], c["q"]), "highpass", c["from_"], 1)
    gate = c["share"] * fall(time, c["hit"]) + (1 - c["share"]) * (c["middle_share"] * fall(time, c["middle"]) + (1 - c["middle_share"]) * fall(time, decay))
    return x * gate * bounded(time, 0.0005)


def maracas(rng):
    c, time = C["maracas"], t(0.06)
    gate = np.where(time < c["up"], c["begin"] + (1 - c["begin"]) * (time / c["up"]) ** c["curve"], fall(time - c["up"], c["down"]))
    return filt(hiss(len(time), rng), "highpass", c["from_"], 3) * gate


def clap(rng, room=1.0, spread=1.0, hands=3):
    """Hands that do not meet at once: the same noise let through three times in a hurry, then once with the room behind it."""
    c, time = C["clap"], t(0.25 + 0.9 * room)
    gap, gate = c["spread"] * spread, np.zeros(len(time))
    for i in range(hands):
        late = time - i * gap
        gate = np.maximum(gate, np.where((late >= 0) & (late < gap), np.exp(-np.maximum(late, 0) / c["each"]), 0))
    late = time - hands * gap
    gate = np.maximum(gate, np.where(late >= 0, np.exp(-np.maximum(late, 0) / c["last"]), 0))
    noise = hiss(len(time), rng)
    body = filt(ring(noise, c["centre"], c["q"]), "highpass", 550, 1) * c["much"] + c["air"] * filt(noise, "highpass", 1500, 1)
    tail = filt(ring(hiss(len(time), rng), c["room_centre"], c["room_q"]), "highpass", 500, 1) * bounded(late + 0.02, 0.004)
    return filt(body * gate + c["room"] * room * tail * (c["room_share"] * fall(late, c["room_ring"]) + (1 - c["room_share"]) * fall(late, c["room_late"])), "lowpass", c["top"], 1)
