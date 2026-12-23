# /// script
# dependencies = ["fonttools"]
# ///
"""The engine's music font, as outlines: `uv run scripts/build-glyphs.py` after an engine upgrade.

The page draws notes as shapes. A host that blocks embedded fonts, a font that arrives
late, or a page saved to a file would otherwise show empty boxes.
"""
import base64, hashlib, io, json, pathlib, re

from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont

root = pathlib.Path(__file__).parent.parent
source = (root / "vendor/abc2svg/font.js").read_bytes()
data = re.search(rb"base64,([^\"]+)\"", source).group(1).replace(b"\\\n", b"").replace(b"\n", b"")
font = TTFont(io.BytesIO(base64.b64decode(data)))
per_em = font["head"].unitsPerEm


class Path(BasePen):
    """Outlines for a size of 1000, y down, in whole numbers, each step relative to the last."""

    def __init__(self, glyphs):
        super().__init__(glyphs)
        self.out, self.at = [], (0, 0)

    def to(self, command, *points):
        points = [(round(x * 1000 / per_em), round(-y * 1000 / per_em)) for x, y in points]
        numbers = "".join(f"{n:+d}" for x, y in points for n in (x - self.at[0], y - self.at[1]))
        self.out.append(command + numbers.lstrip("+"))
        self.at = points[-1]

    def _moveTo(self, p): self.to("m", p); self.start = self.at
    def _lineTo(self, p): self.to("l", p)
    def _curveToOne(self, a, b, c): self.to("c", a, b, c)
    def _qCurveToOne(self, a, b): self.to("q", a, b)
    def _closePath(self): self.out.append("z"); self.at = self.start


glyphs = font.getGlyphSet()
shapes = {}
for code, name in sorted(font.getBestCmap().items()):
    pen = Path(glyphs)
    glyphs[name].draw(pen)
    if pen.out:
        shapes[f"{code:x}"] = [round(glyphs[name].width * 1000 / per_em), "".join(pen.out)]

(root / "src/page/glyphs.ts").write_text(
    "/** Written by scripts/build-glyphs.py from the engine's music font (SIL OFL, vendor/abc2svg/OFL.txt): code point → [advance, outline] at size 1000. */\n"
    f'export const FONT_SHA256 = "{hashlib.sha256(source).hexdigest()}";\n'
    f"export const GLYPHS: Record<string, [advance: number, outline: string]> = {json.dumps(shapes, separators=(',', ':'))};\n"
)
print(len(shapes), "glyphs", per_em, "per em")
