# /// script
# dependencies = ["fonttools", "brotli"]
# ///
"""The faces of the pages, cut down to the letters they need: `uv run scripts/build-faces.py`.

They travel inside each page, so every kilobyte counts: Latin with its accents, from
Portuguese to Polish and Turkish, and the signs a score uses. Everything else falls to
the reader's own fonts. The subsets have names of their own, as the licence asks of a
changed font whose name is reserved.
"""
import hashlib, io, pathlib, urllib.request

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

SOURCE = "https://raw.githubusercontent.com/google/fonts/ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl/"
FACES = [
    ("title", "Studio Title", 300, "cormorantgaramond/CormorantGaramond%5Bwght%5D.ttf", "b20b7d9626dd956b2c5e558692ad328b1f19e3275e2782db4fa07670d83f35e0"),
    ("text", "Studio Text", 400, "ebgaramond/EBGaramond%5Bwght%5D.ttf", "ef9512f92f6d579e5dc75af59a5a4b1b8b47d2eda89e00b954d44520e5369027"),
    ("italic", "Studio Text", 400, "ebgaramond/EBGaramond-Italic%5Bwght%5D.ttf", "bba2c4499c93c9612b90b9825d32b07da52fce2fe57562a1eb6b833553f93c4e"),
    ("mono", "Studio Mono", None, "ibmplexmono/IBMPlexMono-Regular.ttf", "6a3412f058c7d8dfd9170c41e85ade48e5156ecb89356110ca57a0a27734af46"),
]
LETTERS = [
    *range(0x20, 0x7F), *range(0xA0, 0x180), *range(0x218, 0x21C),
    *map(ord, "–—‘’‚“”„†•…′″−←↑→↓♭♮♯"),
]

out = pathlib.Path(__file__).parent.parent / "src/marks/faces"
for file, name, weight, path, expected in FACES:
    data = urllib.request.urlopen(SOURCE + path).read()
    found = hashlib.sha256(data).hexdigest()
    if found != expected:
        raise SystemExit(f"{path} is not the font this was made from: {found}")
    font = TTFont(io.BytesIO(data))
    if weight:
        font = instantiateVariableFont(font, {"wght": weight})
    options = subset.Options(flavor="woff2", layout_features=["kern", "liga", "lnum", "locl"], hinting=False, notdef_outline=True, name_IDs=[0, 1, 2, 4, 6, 13, 14])
    cut = subset.Subsetter(options)
    cut.populate(unicodes=LETTERS)
    cut.subset(font)
    for record in font["name"].names:
        if record.nameID in (1, 4):
            record.string = name
        elif record.nameID == 6:
            record.string = name.replace(" ", "")
    font.flavor = "woff2"
    font.save(out / f"{file}.woff2")
    print(f"{file}: {len(font.getBestCmap())} characters, {(out / f'{file}.woff2').stat().st_size} bytes")
