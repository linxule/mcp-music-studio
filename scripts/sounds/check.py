"""Decodes every file of the shelf and measures it: nothing broken, silent or over the top, and all takes of a stroke as loud
as each other. When all is well it writes down which files those were (worker/static-sounds.checked). Only these go into the
archive (scripts/recordings/files.mjs), and a test compares what lies there with it.

Usage: uv run --with numpy --with scipy --with soundfile python3 -I scripts/sounds/check.py
"""
import concurrent.futures as cf
import hashlib
import json
import re
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from finish import highest  # noqa: E402
from measure import db, loudness, read  # noqa: E402

ROOT = Path(__file__).parents[2]
SHELF, CHECKED = ROOT / "worker/static/sounds/1", ROOT / "worker/static-sounds.checked"
TOP = -1.0
LONGEST = 20


def measured(path):
    name = str(path.relative_to(SHELF))
    try:
        x, _ = read(path)
    except Exception as problem:
        return name, None, f"cannot be decoded: {problem}"
    seconds = len(x) / 48000
    if not 0.02 < seconds < LONGEST:
        return name, None, f"{seconds:.3f} s"
    peak, loud = 2 * db(highest(x).max()), loudness(x)
    if peak > TOP + 0.005:
        return name, loud, f"peak at {peak:.2f} dB"
    if loud < -45 and "/" in name and name.split("/")[0] not in ("chapel", "concerthall"):
        return name, loud, f"nobody hears it: {loud:.0f} LU"
    return name, loud, None


def main():
    # What the player asks for, takes and all; and nothing besides lies there.
    wanted = set()
    for own in json.loads((ROOT / "src/strudel/sounds/shelf.json").read_text()).values():
        for written in own if isinstance(own, list) else [w for ways in own.values() for w in ways]:
            m = re.fullmatch(r"(.*-)(\d)x(\d)(\.\w+)", written)
            wanted |= {f"{m[1]}{layer}{take}{m[4]}" for layer in range(1, int(m[2]) + 1) for take in range(1, int(m[3]) + 1)} if m else {written}
    there = {str(p.relative_to(SHELF)) for p in SHELF.rglob("*") if p.is_file() and p.name not in ("strudel.json", "LICENSE", ".DS_Store")}
    problems = [f"{name}: is not there" for name in sorted(wanted - there)] + [f"{name}: nobody asks for it" for name in sorted(there - wanted)]
    with cf.ProcessPoolExecutor(4) as pool:
        rows = list(pool.map(measured, [SHELF / name for name in sorted(wanted & there)], chunksize=16))
    problems += [f"{name}: {what}" for name, _, what in rows if what]
    strokes = {}
    for name, loud, _ in rows:
        if loud is not None and (m := re.fullmatch(r"(\w+/\w+-\d+)-\d\d\.\w+", name)):
            strokes.setdefault(m[1], []).append(loud)
    problems += [f"{name}: its takes are {max(all_) - min(all_):.1f} dB apart" for name, all_ in strokes.items() if max(all_) - min(all_) > 1]
    print("\n".join(problems) or f"{len(rows)} files, {len(strokes)} strokes with several takes: all well")
    if problems:
        sys.exit(1)
    each = "".join(f"{hashlib.sha256((SHELF / name).read_bytes()).hexdigest()}  {name}\n" for name, _, _ in rows)
    CHECKED.write_text(f"{hashlib.sha256(each.encode()).hexdigest()}  {len(rows)} files\n")


if __name__ == "__main__":
    main()
