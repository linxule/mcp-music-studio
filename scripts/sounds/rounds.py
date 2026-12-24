"""Where the held sounds of the shelf go round: looked for as thoroughly as those of the recorded instruments,
by the same search (scripts/recordings/loops.py). Writes src/strudel/sounds/rounds.json: for each file the
seconds between which it goes round.

Usage: uv run --with numpy --with scipy --with soundfile python3 -I scripts/sounds/rounds.py <name> ...
"""
import json
import sys
from pathlib import Path

from scipy.signal import resample_poly

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "scripts/recordings"), str(ROOT / "scripts/sounds")]
import loops  # noqa: E402
from measure import RATE, read  # noqa: E402

files = ROOT / "worker/static/sounds/1"
shelf = json.loads((ROOT / "src/strudel/sounds/shelf.json").read_text())
rounds, worst = {}, 0
for name in sys.argv[1:]:
    for file in (file for ways in shelf[name].values() for file in ways):
        x = resample_poly(read(files / file)[0].mean(axis=1), 147, 160)
        assert RATE * 147 == loops.RATE * 160
        got = loops.search(x, 0.1, len(x) / loops.RATE - 0.45)
        if not got:
            raise SystemExit(f"{file}: nothing in it goes round")
        start, length = got
        rounds[file] = [round(start / loops.RATE, 4), round((start + length) / loops.RATE, 5)]
        drop, jump, *_, alike = loops.heard(x, start, length)
        worst = max(worst, drop)
        print(f"  {file:20} {length / loops.RATE:.2f} s, drop {drop:.1f} jump {jump:.1f} dB, alike {alike:.2f}")
lines = ",\n".join(f"  {json.dumps(file)}: {json.dumps(at)}" for file, at in rounds.items())
(ROOT / "src/strudel/sounds/rounds.json").write_text(f"{{\n{lines}\n}}\n")
print(f"{len(rounds)} go round; the deepest drop is {worst:.1f} dB")
