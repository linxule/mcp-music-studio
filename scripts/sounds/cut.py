"""Cuts the acoustic half of the shelf out of what get.py fetched.

A drum: so many layers from soft to loud, so many takes of each, that is, hits as near as can be to the middle of
their layer. All equally loud: the gain of a note says how loud it is, its force only which recording it gets. The
microphones of one hit stay together as they were.
An instrument: a note every few keys, on the pitch it says, by what it measures and not by what its file is called.

Usage: uv run --with numpy --with scipy --with soundfile python3 -I scripts/sounds/cut.py <downloads> <folder> [names]
"""
import concurrent.futures as cf
import json
import re
import shutil
import subprocess
import sys
import tempfile
from fractions import Fraction
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

sys.path.insert(0, str(Path(__file__).parent))
from finish import LOUD, PEAK, finished, highest, trimmed, write  # noqa: E402
from measure import RATE, loudness, pitch_of, power, read, resampled  # noqa: E402

# Seconds after which nobody misses it, layers and takes; a cymbal keeps its two sides.
DRUM = dict(bd=(0.9, 3, 2), sd=(1.0, 3, 3), rim=(0.6, 2, 2), hh=(0.5, 3, 3), oh=(1.8, 2, 2), rd=(2.2, 2, 2), cr=(3.4, 1, 2), sp=(1.6, 1, 3), lt=(1.6, 2, 2), mt=(1.3, 2, 2), ht=(1.1, 2, 2), cp=(0.7, 2, 3), perc=(1.2, 2, 2), sh=(0.5, 1, 4), tb=(0.8, 1, 3), cb=(0.8, 2, 2), misc=(3.0, 1, 1))
WIDE = ("cr", "misc")
MOST = 10 ** (-1 / 20)
# A gong is not a kick, though it stands in its place.
LONGER = {"opera_bd": 2.8, "opera_hh": 1.6, "opera_perc": 1.6}

V, R = "virtuosity-drums/Samples/", "big-rusty-drums/Samples/"
A = "world-percussion/samples/"
O, J, U, P = "beijing-opera/*/*__ajaysm__", "berklee-12/Berklee44v12/", "solar/Solar_Sample_Pack_I/", "openpathmusic/*/"


def trio(drum, name, close=None, much=0.8):
    return [(f"{V}oh/{drum}/oh_{drum}_{name}_{{}}.flac", 1.0)] + ([(f"{V}{close}/{drum}/{close}_{drum}_{name}_{{}}.flac", much)] if close else [])


def rusty(drum, name, close, much):
    return [(f"{R}{drum}/oh/{name}_{{}}.flac", 1.0), (f"{R}{drum}/{close}/{name}_{{}}.flac", much)]


def one(*patterns):
    return [(pattern, 1.0) for pattern in patterns]


# drum: the ways it is hit, `:0`, `:1` and so on; each by its microphones, whose files differ in nothing but their beginning. {} is the number of the hit, {1|2} one of these.
KITS = {
    "trio": dict(
        bd=[trio("kick", "snoff", "kickmic")], sd=[trio("snare", n, "snaremic") for n in ("center", "rimshot", "buzz", "flam")], rim=[trio("snare", "crossstick", "snaremic")],
        hh=[trio("hh", "closed"), trio("hh", "pedal"), trio("hh", "34")], oh=[trio("hh", "half"), trio("hh", "open")], rd=[trio("ride", "ride"), trio("ride", "bell"), trio("flatride", "ride")],
        cr=[trio("crash", "crash"), trio("crash", "sizzle")], sp=[trio("hh", "splash")], lt=[trio("ltom", "center")], mt=[trio("htom", "offcenter")], ht=[trio("htom", "center")],
        cp=[trio("snare", "stickshot1", "snaremic")], cb=[trio("ltom", "rimshot")], perc=[trio("snare", "stickshot2", "snaremic"), trio("ltom", "crossstick")],
    ),
    "garage": dict(
        bd=[rusty("kick_24/kick", "k", "kick", 0.9)], sd=[rusty(f"snare_14/{d}", n, "top", 0.8) for d, n in (("center", "sn_center"), ("rimshot", "sn_rims"), ("brush", "sn_b"))], rim=[rusty("snare_14/sidestick", "sn_ss", "top", 0.8)],
        hh=[rusty("hihat_14/tc", "ht_tc", "cl", 0.5), rusty("hihat_14/chik", "ht_chik", "cl", 0.5), rusty("hihat_14/lc", "ht_lc", "cl", 0.5)], oh=[rusty("hihat_14/ho", "ht_ho", "cl", 0.5), rusty("hihat_14/open", "ht_open", "cl", 0.5)],
        rd=[rusty("ride_22/rd", "rd", "cl", 0.5), rusty("ride_22/bl", "rd_bl", "cl", 0.5)], cr=[rusty("crash_17/cr", "cr", "cl", 0.4), rusty("china_18/cn", "cn", "cl", 0.4)],
        lt=[rusty("tom_22/center", "t22", "cl", 0.9)], mt=[rusty("tom_18/center", "t18", "cl", 0.9)], ht=[rusty("tom_14/center", "t14", "cl", 0.9)],
    ),
    "hands": dict(
        bd=[one(A + "CajonFlamenco/{106|107|109|110|115|203|206|205|212|111|204|222|211|208|209|210}.flac")], sd=[one(A + "CajonFlamenco/{101|102|216|201|214|104|219|105|103|221|202}.flac")], rim=[one(A + "Claves/{}.flac")], cp=[one(A + "HandClap/{}.flac")],
        hh=[one(A + "EggShaker/soft_{}.wav")], oh=[one(A + "Tambourine/fast_{}.wav")], rd=[one(A + "EggShaker/slow_{}.wav")], cr=[one(A + "Tambourine/0{}.flac")], cb=[one(A + "Castanets/{}.flac")], sh=[one(A + "Maracas/01_{}.flac"), one(A + "Maracas/02_{}.flac")], tb=[one(A + "Tambourine/0{}.flac")],
        lt=[one(A + "LowConga/v{}.flac")], mt=[one(A + "Conga/v{}.flac")], ht=[one(A + "HighConga/v{}.flac")], perc=[one(A + "Darbuka/doom_{}.flac"), one(A + "Darbuka/tak_{}.flac"), one(A + "Darbuka/pa_{}.flac"), one(A + "Bongos/1_{}.flac"), one(A + "Bongos/2_{}.flac"), one(A + "MutedConga/v{}.flac")],
    ),
    "opera": dict(
        # The strokes that the owner heard and chose; behind them all there are, from soft to loud.
        bd=[one(O + "daluo-{01|02|03|04}.wav"), one(O + "daluo-{}.wav")], sd=[one(O + "bangu-{01|02|03|04|05|06|07|08}.wav"), one(O + "bangu-{}.wav")], hh=[one(O + "xiaoluo-{}.wav")],
        cr=[one(O + "naobo-{01|02|03|04}.wav"), one(O + "naobo-{}.wav")], oh=[one(O + "naobo-{}.wav")], rim=[one(O + "bangu-{}.wav")], perc=[one(O + "xiaoluo-{01|02|03|04}.wav"), one(O + "bangu-{}.wav")],
    ),
}
# Single hits, each chosen by itself. In round brackets: takes of one sound. A number behind a name: so many semitones higher.
K = "berklee-1/Berklee44v1/"
LOOSE = {
    "junk": dict(
        bd=[(J + "dumpster_hit2", J + "dumpster_hit3"), (J + "thump1", J + "thump2"), J + "DoorSlam2", J + "vinyl_hit_1"], sd=[(J + "trash_drum_1", J + "trash_drum_2"), (J + "boardSlam_2X4_1", J + "boardSlam_2X4_2"), (J + "Trashcan_resonant_hit1", J + "Trashcan_resonant_hit2")],
        cp=[(J + "wooden_clap1", J + "wooden_clap2"), J + "reverbslap1"], rim=[(J + "tin_can_1", J + "tin_can_2"), (J + "clonk1", J + "clonk2"), J + "wood_box_1"], hh=[(J + "key_on_metal_1", J + "key_on_metal_2"), (J + "small_metal_hit1a", J + "small_metal_hit2a"), (J + "hairbrush_on_mug", J + "hairbrush_on_mug2")],
        oh=[(J + "metal_hit_short1", J + "metal_hit_short2", J + "metal_hit_short3"), (J + "pan_hit_1", J + "pan_hit_2")], cr=[J + "banging_a_grill1", J + "glass_break2", J + "metal_reverb_hit3"], rd=[(J + "rail_hit_2", J + "rail_hit_3"), J + "pan_pot1"],
        cb=[(J + "Bang Tin 1", J + "Bang Tin 2"), (J + "barel_strike1", J + "barel_strike2")], lt=[(J + "waterbottle_hit1", J + "waterbottle_hit3")], mt=[(J + "trash_can_1", J + "trash_can_2")], ht=[J + "pipe_hit_1"],
        sh=[(K + "egg_shaker1", K + "egg_shaker2")], perc=[(J + "wine_bottle1", J + "wine_bottle2"), (J + "plastic_bottle_pop1", J + "plastic_bottle_pop2"), (J + "coke_can1", J + "coke_can2"), J + "paper_bag", J + "asthmainhaler2", J + "metal_beam_hit2", J + "dirt_can_1"],
    ),
    "sun": dict(
        bd=[U + "Percussion/Kick/Kick_Processed_Final_Distortion_*", U + "Percussion/Kick/Kick_Processed_Final__*ISOLATED", U + "Percussion/Kick/Kick_Processed_Final__*SHORT"], sd=[U + "Percussion/SNARE_*"], rim=[U + "Percussion/RIM_*"], cp=[(U + "Percussion/SNARE_*", 5)],
        hh=[U + "Percussion/HIHAT_*"], oh=[U + "Percussion/Shakers/Solar_Shaker_2"], sh=[U + f"Percussion/Shakers/Solar_Shaker_{n}" for n in range(1, 6)], cr=[U + "FX/Explosion/EXPLOSION_SHORT_*", U + "FX/Explosion/EXPLOSION_MEDIUM_*"], rd=[U + "Percussion/Shakers/Solar_Shaker_4"],
        lt=[(U + "Percussion/Kick/Kick_Processed_Final__*ISOLATED", 12)], mt=[(U + "Percussion/Kick/Kick_Processed_Final__*ISOLATED", 17)], ht=[(U + "Percussion/Kick/Kick_Processed_Final__*ISOLATED", 22)], cb=[(U + "Percussion/RIM_*", 9)],
        perc=[U + "FX/ZAPS_*", U + "FX/LOW_DROP_FX_HARP_Plasma*", U + "FX/whistler_*"],
    ),
}
# The same, without a kit around them.
M = "berklee-5/Berklee44v5/"
SINGLE = {
    "tabla": [P + "tabla-" + n for n in ("hi-na", "hi-tin", "hi-tun", "hi-tuut", "hi-tuh", "lo-geh", "lo-keh", "lo-geh-gliss")],
    "mouth": [M + n for n in ("mouth_pop_1", "mouth_pop_2", "mouth_pop_1a", "mouth_pop_2a", "mouth_bubbles_1", "whistle_1")],
}
# Strokes out of one recording: when each begins, in seconds, and how much of it is taken.
STROKES = {
    "jawharp": (K + "jews-harp1", (0.28, 0.78, 1.34, 2.21, 3.09, 3.49, 3.89, 4.29, 5.06, 6.28, 6.58, 6.95, 7.34), 0.5),
    "staplegun": ("sounds-of-changes/69ce75b285ea0", (1.88, 4.48, 5.01, 10.65), 0.42),
}
LENGTH = dict(tabla=1.5, mouth=3.0)
LEVEL = dict(tabla=-13, mouth=-15, jawharp=-14, staplegun=-13)

# Pieces of a place, minutes of which somebody recorded: from here to there, in seconds. `:0` and so on.
PLACES = {
    "wolves": [("yellowstone/yell-YELLWolves20160111T20ms2.mp3", 12, 24), ("yellowstone/yell-YELLWolvesDec252013.mp3", 4, 16)], "frogs": [("yellowstone/yell-ChorusFrogs.mp3", 5, 17), ("yellowstone/yell-YELLSpadefootToads20150520T14ms.mp3", 5, 17)],
    "elk": [("yellowstone/yell-ElkBugle1.mp3", 2, 9), ("yellowstone/yell-ElkBugle2.mp3", 1, 9)],
    "workshop": [(f"sounds-of-changes/{n}.wav", begin, end) for n, begin, end in (("69ce695066227", 3, 9), ("69ce6b66a7db5", 9.2, 14), ("69ce715e9cff8", 7, 13), ("69ce76d2ec88b", 3.7, 12))],
    "solarwind": [(U + "Atmospheric/Solar_Rotational_Hum/ACE_Solar_Hum_2.wav", 0, 12), (U + "FX/Electro_Magnetic_Chorus/TRIMMED_SHORTER_*.wav", 0, 12), (U + "FX/lion_roar_event3*.wav", 0, 8), (U + "Coronal*/Solar_CME_Sparkle.wav", 0, 11)],
}
# Two bars each, to the sample. In these nothing sounds on from one beat to the next: drums alone.
Q = "khadaroo/*/"
LOOPS = [Q + n + ".wav" for n in ("100bpm_Junk Funk_a", "100bpm_Junk Funk_c", "80bpm_Eleven Steps to Heaven_g", "84bpm_Buck dance_b", "110bpm_Pan Ik Wrap Around_h", "120bpm_Haarp Attack_d")]
# Clicks in the file as we have it: from there three samples jump away and back.
CLICKS = {"80bpm_Eleven Steps to Heaven_g": (110693, 118043, 220944)}
# Clouds that somebody has let grow; they are not cut to any beat.
CLOUDS = {"angelpad": [(f"switchangel-pad/{n}_switch_angel_pad.wav", begin, end) for n, begin, end in ((10, 2, 16), (11, 0.5, 15), (12, 0, 5.5), (13, 0, 9), (14, 0, 15))]}

# Rooms, for `.ir()`: the sound of one clap of the hands in them.
ROOMS = {"concerthall": ("detmold/*/*/Brahmssaal/DummyHead/C1S1R5.wav", 1.4)}


class Tune:
    """An instrument. Its files say a note, and at times in an octave of their own; what they are is measured."""

    def __init__(self, files, note, every=3, seconds=4.0, loud=-17.5, layers=1, low=0, high=127, wide=False, sure=0.75, prompt=False, but=()):
        self.files, self.note, self.every, self.seconds, self.loud, self.layers, self.low, self.high, self.wide, self.sure, self.prompt, self.but = files, note, every, seconds, loud, layers, low, high, wide, sure, prompt, but


NOTE = r"([A-Ga-g](?:#|b)?)(-?\d)"
TUNES = {
    "darkbass": Tune("black-and-blue-basses/Samples/darkblack/reg/*.wav", "_?" + NOTE + "_", 3, 4, -16, high=62),
    "rhodes": Tune("jrhodes/*/*-mono.flac", "__?" + NOTE + "_", 5, 5, layers=2), "parlour": Tune("old-piano/samples/*.flac", "/" + NOTE + "\\.", 3, 5, low=28, high=100),
    "comboorgan": Tune("caveman-cosmonaut/Samples/all_all_all_*.wav", "_" + NOTE + "\\.", 4, 3, -18), "zither": Tune("hungarian-zither/Samples/mel/*_rr1.flac", "_" + NOTE + "_", 3, 5),
    "twang": Tune("guitars/Samples/black/ord/*.wav", "_" + NOTE + "_", 3, 5), "erhu": Tune("erhu/Samples/sus/*_rr1.wav", "_" + NOTE + "_", 2, 2.4, prompt=True),
    "hang": Tune("hang/samples/*_02.flac", "/" + NOTE + "_", 1, 3.5, -17), "glasses": Tune("glass/samples/*_01.flac", "/" + NOTE + "_", 1, 2.4, -18.5),
    # The men below, the women above: one voice from A2 to C6. On their C3 the men take a second to agree.
    "aah": [Tune("berklee-5/*/malevoices_aa2_*.wav", "_" + NOTE + "\\.", 1, 3.4, high=56, prompt=True, but=(48,)), Tune("berklee-5/*/femalevoices_aa2_*.wav", "_" + NOTE + "\\.", 1, 3.4, low=57, prompt=True)],
    "ooh": [Tune("berklee-5/*/malevoices_oo2_*.wav", "_" + NOTE + "\\.", 1, 3.4, -18.5, high=56, prompt=True), Tune("berklee-5/*/femalevoices_oo2_*.wav", "_" + NOTE + "\\.", 1, 3.4, low=57, prompt=True)],
}

NAMES = ("c", "c#", "d", "d#", "e", "f", "f#", "g", "g#", "a", "a#", "b")
called = lambda midi: f"{NAMES[midi % 12]}{midi // 12 - 1}"
number = lambda letter, octave: {"c": 0, "d": 2, "e": 4, "f": 5, "g": 7, "a": 9, "b": 11}[letter[0].lower()] + {"#": 1, "b": -1}.get(letter[1:], 0) + 12 * (int(octave) + 1)


def found(downloads, pattern):
    """The one file that a pattern stands for."""
    files = sorted(p for p in (downloads.glob(pattern) if pattern.endswith((".wav", ".mp3", ".flac")) else [*downloads.glob(pattern + ".wav"), *downloads.glob(pattern + ".flac")]))
    if not files:
        raise SystemExit(f"nothing at {pattern}")
    return files[0]


def bent(x, semitones):
    """Higher by so much, and shorter."""
    ratio = Fraction(2 ** (-semitones / 12)).limit_denominator(1200)
    return resample_poly(x, ratio.numerator, ratio.denominator, axis=0) if ratio != 1 else x


def struck(x):
    """From the stroke on: what was heard before it was the hand that came."""
    env = power(x, 0.004)
    first = np.flatnonzero(env > env.max() * 10 ** -2.2)[0]
    return trimmed(x[max(0, first - int(0.003 * RATE)):])


def encoded(path, x, quality="-V3"):
    """An MP3 that begins where it begins in all browsers: scripts/recordings/build.py says why."""
    path.parent.mkdir(parents=True, exist_ok=True)
    x = x[: max(1, (len(x) + 288) // 1152) * 1152 - 288].copy()
    fade = min(len(x) // 2, int(0.01 * RATE))
    x[-fade:] *= np.linspace(1, 0, fade)[:, None]
    with tempfile.NamedTemporaryFile(suffix=".wav") as wav:
        # What comes out goes higher than what went in, by a little and not always the same. Then it is made so much softer.
        for _ in range(3):
            sf.write(wav.name, x, RATE, subtype="PCM_16")
            subprocess.run(["lame", "--quiet", quality, "-m", "m" if x.shape[1] == 1 else "j", wav.name, str(path)], check=True)
            if (over := highest(read(path)[0]).max() / MOST) <= 1:
                break
            x /= over * 1.005
    return path.stat().st_size


def prompt(x):
    """A voice and a bow take their time to speak, and a note would be late by that. It begins when it is nearly there."""
    env = power(x, 0.02)
    there = np.flatnonzero(env > env[: int(1.2 * RATE)].max() * 0.1)[0]
    x = x[max(0, there - int(0.01 * RATE)):].copy()
    x[: int(0.025 * RATE)] *= np.linspace(0, 1, int(0.025 * RATE))[:, None] ** 2
    return x


def as_loud(xs, loud):
    """All of them as loud as each other: as asked, or as far as the one with the highest peak lets them, with nothing held down."""
    at = min([loud] + [loudness(x) + 20 * np.log10(PEAK / highest(x).max()) for x in xs])
    return [x * 10 ** ((at - loudness(x)) / 20) for x in xs], at


def hits(downloads, drum):
    """Every hit that all of its microphones have: its number, and its files."""
    found = {}
    for pattern, _ in drum:
        before, only, after = re.fullmatch(r"(.*)\{([\d|]*)\}(.*)", pattern).groups()
        for path in downloads.glob(f"{before}*{after}"):
            m = re.fullmatch(re.escape(before).replace(r"\*", "[^/]*") + r"([\w-]*?\d)" + re.escape(after), str(path.relative_to(downloads)))
            if m and (not only or m[1] in only.split("|")):
                found.setdefault(m[1], []).append(path)
    return {number: files for number, files in found.items() if len(files) == len(drum)}


def mixed(files, drum):
    sounds = [read(path)[0] for path in files]
    n = min(len(x) for x in sounds)
    y = np.zeros((n, 2))
    for x, (_, much) in zip(sounds, drum):
        y += much * (x[:n] if x.shape[1] == 2 else np.repeat(x[:n, :1], 2, axis=1))
    return y


def ended(x, seconds):
    """Not longer than so many seconds, and let go gently."""
    n = int(seconds * RATE)
    if len(x) <= n:
        return x
    x, fade = x[:n].copy(), int(min(0.4, seconds / 3) * RATE)
    x[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 2
    return x


def cut_drum(job):
    downloads, out, kit, drum, i, way = job
    seconds, layers, takes = DRUM[drum]
    seconds = LONGER.get(f"{kit}_{drum}", seconds)
    every = hits(downloads, way)
    if not every:
        raise SystemExit(f"{kit}_{drum}:{i}: nothing at {way[0][0]}")
    sounds = sorted(((loudness(x), number, x) for number, x in ((n, mixed(files, way)) for n, files in every.items())), key=lambda it: it[0])
    # Too soft to be of use: 30 dB under the loudest is the noise of the room by the time it is as loud as the others.
    sounds = [it for it in sounds if it[0] > sounds[-1][0] - 30]
    # Few hits, or all of them much alike: then they are takes of one.
    if len(sounds) < layers * takes or sounds[-1][0] - sounds[0][0] < 6:
        layers = 1
    takes = min(takes if layers > 1 else max(takes, 4), len(sounds))
    size, short, chosen = 0, 0, []
    for layer in range(layers):
        # As the player chooses: the loudest layer for an ordinary note and above, the others under it. A crash that was hit softly is none.
        middle = ((0.88, 0.45, 0.15)[layers - 1 - layer] if layers > 1 else 0.88 if drum in ("cr", "sp") else 0.5) * (len(sounds) - 1)
        first = int(np.clip(round(middle - (takes - 1) / 2), 0, len(sounds) - takes))
        for take, (level, number, x) in enumerate(sounds[first:first + takes]):
            x = ended(trimmed(x), seconds)
            if drum not in WIDE:
                x = x.mean(axis=1, keepdims=True)
            x, missing = finished(x, LOUD.get(drum, LOUD["perc"]))
            short = max(short, missing)
            # A cymbal in stereo is half a megabyte without loss: it would come after its beat.
            size += encoded(out / kit / f"{drum}-{i}-{layer + 1}{take + 1}.mp3", x, "-V2") if drum in WIDE else write(out / kit / f"{drum}-{i}-{layer + 1}{take + 1}.flac", x)
            chosen.append(f"{number} {level:.0f}")
    name = f"{kit}/{drum}-{i}-{layers}x{takes}.{'mp3' if drum in WIDE else 'flac'}"
    return [f"{kit}_{drum}", i, None, name], size, f"{kit}_{drum}:{i} {layers}x{takes} of {len(every)} {size / 1e3:.0f} KB{f' SHORT {short:.1f} dB' if short > 1 else ''} [{', '.join(chosen)}]"


def cut_single(job):
    downloads, out, name, i, way, seconds, loud = job
    takes = way if isinstance(way, tuple) else (way,)
    semitones = takes[1] if len(takes) == 2 and isinstance(takes[1], (int, float)) else 0
    takes = takes[:1] if semitones else takes
    folder, stem = name.split("_", 1) if "_" in name else (name, "")
    size, short = 0, 0
    for take, pattern in enumerate(takes):
        x = ended(struck(bent(read(found(downloads, pattern))[0], semitones)), seconds)
        x, missing = finished(x if name.endswith(tuple(f"_{d}" for d in WIDE)) else x.mean(axis=1, keepdims=True), loud)
        short = max(short, missing)
        size += write(out / folder / f"{f'{stem}-' if stem else ''}{i}{f'-1{take + 1}' if len(takes) > 1 else ''}.flac", x)
    file = f"{folder}/{f'{stem}-' if stem else ''}{i}{f'-1x{len(takes)}' if len(takes) > 1 else ''}.flac"
    return [[name, i, None, file]], size, f"{name}:{i} {len(takes)} takes {size / 1e3:.0f} KB{f' SHORT {short:.1f} dB' if short > 1 else ''}"


def cut_place(job):
    downloads, out, name, i, (pattern, begin, end) = job
    x, _ = read(found(downloads, pattern))
    x = x[int(begin * RATE):int(end * RATE)].copy()
    fade = int(min(0.3, len(x) / RATE / 6) * RATE)
    x[:fade] *= np.linspace(0, 1, fade)[:, None]
    x[-fade:] *= np.linspace(1, 0, fade)[:, None]
    x, _ = finished(x, -18)
    file = f"{name}/{i}.mp3"
    size = encoded(out / file, x, "-V4")
    return [[name, i, None, file]], size, f"{name}:{i} {len(x) / RATE:.1f} s {size / 1e3:.0f} KB"


def cut_loop(job):
    downloads, out, i, pattern = job
    path = found(downloads, pattern)
    raw, rate = sf.read(path, dtype="float64", always_2d=True)
    for at in CLICKS.get(path.stem, ()):
        raw[at:at + 3] = np.linspace(raw[at - 1], raw[at + 3], 5)[1:4]
    x = resampled(raw, rate).mean(axis=1, keepdims=True)
    # Played once, it does not break off.
    x[-96:] *= np.linspace(1, 0, 96)[:, None]
    (x,), at = as_loud([x], -13)
    file = f"drumloop/{i}.flac"
    size = write(out / file, x)
    return [["drumloop", i, None, file]], size, f"drumloop:{i} {pattern.rsplit('/', 1)[1]} {len(x) / RATE:.3f} s {at:.0f} LU {size / 1e3:.0f} KB"


def cut_room(job):
    downloads, out, name, (pattern, seconds) = job
    x = ended(struck(read(found(downloads, pattern))[0]), seconds)
    x *= PEAK / highest(x).max()
    size = write(out / f"{name}/0.flac", x)
    return [[name, 0, None, f"{name}/0.flac"]], size, f"{name} {len(x) / RATE:.1f} s {size / 1e3:.0f} KB"


def beside(x, midi, most=0.9):
    """How far a tone is from the note it is said to be, in semitones, by its partials; None when nothing stands where they should."""
    w = x[int(0.05 * RATE):int(1.5 * RATE)]
    size = 1 << 19
    p = np.abs(np.fft.rfft(w * np.hanning(len(w)), size)) ** 2
    f0, off = 440 * 2 ** ((midi - 69) / 12), []
    for k in range(1, 9):
        lo, hi = (int(k * f0 * 2 ** (d / 12) * size / RATE) for d in (-most, most))
        if hi >= len(p) or k * f0 > 9000:
            break
        at = lo + int(p[lo:hi].argmax())
        if p[at] > 12 * np.median(p[lo:hi]) and p[at] > 1e-3 * p.max() and lo < at < hi - 1:
            off.append((12 * np.log2(at * RATE / size / k / f0), p[at] ** 0.25 * (1.5 if k == 1 else 1)))
    if not off:
        return None
    # What most of its partials say.
    off.sort()
    weight = np.cumsum([w for _, w in off])
    return off[int(np.searchsorted(weight, weight[-1] / 2))][0]


def notes_of(downloads, name, tune):
    """`(note, layer, sound)` for every few keys, each on its pitch; and what is to be known of the tuning."""
    takes = []
    for path in sorted(downloads.glob(tune.files)):
        m = re.search(tune.note, "/" + path.name)
        if not m:
            continue
        x = trimmed(read(path)[0])
        mono = x.mean(axis=1)
        pitch, sure = pitch_of(mono[int(0.05 * RATE):int(1.4 * RATE)]) if len(mono) > 0.3 * RATE else (None, 0)
        takes.append([number(m[1], m[2]), pitch if sure > tune.sure else None, loudness(x), x])
    known = [p - n for n, p, _, _ in takes if p is not None]
    if len(known) < 3:
        raise SystemExit(f"{name}: no pitch to be found in {len(takes)} files")
    # Which octave they mean, by most of them; then how far off each is. One that is clearly another note than its name says is that note.
    octave = 12 * round(float(np.median(known)) / 12)
    notes, off, other = {}, [], 0
    for n, p, level, x in takes:
        at = n + octave
        if p is not None and 0.9 < abs(p - at) < 11:
            again = beside(x.mean(axis=1), round(p))
            if again is not None and beside(x.mean(axis=1), at) is None:
                at, other = round(p), other + 1
        own = beside(x.mean(axis=1), at)
        if own is None:
            continue
        off.append(own)
        if tune.low <= at <= tune.high and at not in tune.but:
            notes.setdefault(at, []).append((level, own, x))
    cut, last = [], -99
    for at in sorted(notes):
        if at - last < tune.every:
            continue
        last = at
        ways = sorted(notes[at], key=lambda it: it[0])
        for layer in range(tune.layers):
            _, own, x = ways[round(((0.5,) if tune.layers == 1 else (0.3, 0.95))[layer] * (len(ways) - 1))]
            x = ended(prompt(bent(x, -own)) if tune.prompt else bent(x, -own), tune.seconds)
            cut.append((at, layer, x if tune.wide else x.mean(axis=1, keepdims=True)))
    return cut, f"{octave // 12:+d} octaves, {100 * float(np.median(off)):+.0f} cents, worst {100 * max(abs(o) for o in off):.0f}, unread {len(takes) - len(off)}/{len(takes)}, another note {other}"


def cut_tune(job):
    downloads, out, name, tunes = job
    tunes = tunes if isinstance(tunes, list) else [tunes]
    parts = [notes_of(downloads, name, tune) for tune in tunes]
    cut, layers = [note for part, _ in parts for note in part], tunes[0].layers
    ready, level = as_loud([x for _, _, x in cut], tunes[0].loud)
    size, rows = 0, []
    for (at, layer, _), x in zip(cut, ready):
        stem = f"{name}/{called(at).replace('#', 's')}"
        size += encoded(out / (f"{stem}-{layer + 1}1.mp3" if layers > 1 else f"{stem}.mp3"), x)
        if layer == 0:
            rows.append([name, 0, called(at), f"{stem}-{layers}x1.mp3" if layers > 1 else f"{stem}.mp3"])
    return rows, size, f"{name:12} {len(rows)} notes {rows[0][2]} to {rows[-1][2]}, {'; '.join(said for _, said in parts)}, {level:.1f} LU, {size / 1e3:.0f} KB"


def cut_strokes(job):
    downloads, out, name, (pattern, begins, seconds) = job
    x, rows, size = read(found(downloads, pattern))[0].mean(axis=1, keepdims=True), [], 0
    for i, at in enumerate(begins):
        y, _ = finished(ended(struck(x[int((at - 0.015) * RATE):int((at + seconds + 0.1) * RATE)]), seconds), LEVEL[name])
        size += write(out / f"{name}/{i}.flac", y)
        rows.append([name, i, None, f"{name}/{i}.flac"])
    return rows, size, f"{name} {len(rows)} strokes {size / 1e3:.0f} KB"


def origins():
    """Of every sound the one work it is cut from: the folder that get.py put that into, which is its name in works.json."""
    drums = [(f"{kit}_{drum}", ways) for kits in (KITS, LOOSE) for kit, its in kits.items() for drum, ways in its.items()]
    others = [*SINGLE.items(), *PLACES.items(), *CLOUDS.items(), *STROKES.items(), ("drumloop", LOOPS), *ROOMS.items(), *((name, [tune.files for tune in (own if isinstance(own, list) else [own])]) for name, own in TUNES.items())]

    def paths(it):
        return [it] if isinstance(it, str) else [p for one in it for p in paths(one)] if isinstance(it, (list, tuple)) else []

    works = {name: sorted({path.split("/")[0] for path in paths(ways)}) for name, ways in drums + others}
    if mixed := {name: of for name, of in works.items() if len(of) != 1}:
        raise SystemExit(f"to be credited to one work each: {mixed}")
    return {name: of[0] for name, of in works.items()}


def main(downloads, folder, names):
    out = folder / "acoustic"
    wanted = lambda name: not names or name.split("_")[0] in names
    jobs = [(cut_drum, (downloads, out, kit, drum, i, way)) for kit, drums in KITS.items() for drum, ways in drums.items() for i, way in enumerate(ways) if wanted(kit)]
    jobs += [(cut_single, (downloads, out, f"{kit}_{drum}", i, way, DRUM[drum][0], LOUD.get(drum, LOUD["perc"]))) for kit, drums in LOOSE.items() for drum, ways in drums.items() for i, way in enumerate(ways) if wanted(kit)]
    jobs += [(cut_single, (downloads, out, name, i, way, LENGTH[name], LEVEL[name])) for name, ways in SINGLE.items() for i, way in enumerate(ways) if wanted(name)]
    jobs += [(cut_place, (downloads, out, name, i, piece)) for name, pieces in PLACES.items() for i, piece in enumerate(pieces) if wanted(name)]
    jobs += [(cut_place, (downloads, out, name, i, piece)) for name, pieces in CLOUDS.items() for i, piece in enumerate(pieces) if wanted(name)]
    jobs += [(cut_strokes, (downloads, out, name, strokes)) for name, strokes in STROKES.items() if wanted(name)]
    jobs += [(cut_loop, (downloads, out, i, pattern)) for i, pattern in enumerate(LOOPS) if wanted("drumloop")]
    jobs += [(cut_room, (downloads, out, name, room)) for name, room in ROOMS.items() if wanted(name)]
    jobs += [(cut_tune, (downloads, out, name, tune)) for name, tune in TUNES.items() if wanted(name)]
    listed = out / "files.json"
    if not names:
        shutil.rmtree(out, ignore_errors=True)
        out.mkdir(parents=True)
    rows, total = [row for row in json.loads(listed.read_text()) if not wanted(row[0])] if listed.exists() and names else [], 0
    with cf.ProcessPoolExecutor(4) as pool:
        for done in [pool.submit(work, job) for work, job in jobs]:
            try:
                more, size, said = done.result()
            except SystemExit as problem:
                print("  NOT:", problem, flush=True)
                continue
            rows += [more] if isinstance(more[0], str) else more
            total += size
            print(said, flush=True)
    listed.write_text(json.dumps(rows))
    (out / "origins.json").write_text(json.dumps(origins()))
    print(f"{len({row[0] for row in rows})} sounds, {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), sys.argv[3:])
