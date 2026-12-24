"""The recordings that the shelf is cut from, each into a folder of its own, with the terms it came under on that day.

Usage: python3 -I scripts/sounds/get.py <folder> [names]

Where each is, and on which terms, stands in src/strudel/sounds/works.json: what is credited is what was fetched.
What is fetched is data: nothing in it is run, no path in it leaves its folder, and nothing that is not
sound, text or MIDI is written. Small servers are asked for one thing at a time, with a pause after each.
SOURCE.json in each folder says where it came from, the terms, and every file's length and SHA-256.
"""
import datetime
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

WORKS = json.loads((Path(__file__).parents[2] / "src/strudel/sounds/works.json").read_text())
KEEP = (".wav", ".flac", ".mp3", ".mid", ".midi", ".txt", ".md", ".pdf", ".json", ".csv", ".sfz")
TERMS = re.compile(r"[^/]*(licen[cs]e|copying|readme|credits|authors)[^/]*(\.(txt|md|pdf|html))?|[^/]+\.sfz", re.I)
AGENT = {"User-Agent": "sound-library-fetch/1"}
PAUSE = 1.5
MOST = 400                                                                     # megabytes from one repository: more is asked for first

# Which files of each repository: a round robin or two and one microphone, not all there is.
GITHUB = {
    "virtuosity-drums": r"Samples/((oh|lofi)/(kick|snare|hh|ride|flatride|crash|htom|ltom)/|kickmic/kick/|snaremic/snare/).*",
    "big-rusty-drums": r"Samples/((kick_24/kick|snare_14/(center|sidestick|rimshot|brush|bstir)|tom_1[48]/center|tom_22/center|hihat_14/(tc|lc|ho|open|chik|tc_brush)|ride_22/(rd|bl|brush)|crash_17/cr|china_18/cn)/).*vl\d+_rr[12]\.flac",
    "world-percussion": r"samples/.*",
    "black-and-blue-basses": r"Samples/darkblack/(reg|stac)/.*_f_rr1\.wav|Samples/darkblack/stac/.*rr1\.wav",
    "jrhodes": r".*-mono\.flac",
    "old-piano": r"samples/[^/]*\.flac",
    "caveman-cosmonaut": r"Samples/(all_all_all|flutes|tremolo|clarinet|bass_all).*",
    "hang": r"samples/.*",
    "glass": r"samples/.*_0[1-3]\.flac",
    "erhu": r"Samples/(sus|stac)/.*rr1\.wav",
    "hungarian-zither": r"Samples/(down|mel)/.*rr[12]\.flac",
    "guitars": r"Samples/(black/ord/twang_.*_mf_rr1|black/btb/btb_.*rr1)\.wav",
    "switchangel-pad": r".*\.wav",
}

# Sent to the laptops' project by the people who recorded them.
ARCHIVE = {"khadaroo": "EshanKhadaroo44.zip", "berklee-1": "Berklee44v1.zip", "berklee-5": "Berklee44v5.zip", "berklee-12": "Berklee44v12.zip", "openpathmusic": "OpenPathMusic44V1.zip"}

# Single files out of what can be 2 GB.
ZENODO = {
    "beijing-opera": ("beijing_opera_percussion_instrument_1.0.zip", r".*"),
    "solar": ("Solar_Sample_Pack_I.zip", r".*/(Percussion|Coronal_Mass_Ejection_Sonification)/.*|.*/Atmospheric/(Record_Static|Solar_Presence/Low|Solar_Rotational_Hum/(Solar_Hum_Loop_More|ACE)|Solar_Wind_Velocity_Filtered_Low_Space_Rumble_Loop|Unremarkable).*|.*/FX/(Explosion|Bird_Tweets|Raw_HARP_Data)/.*|.*/FX/(lion_roar|whistler|LOW_DROP|ZAPS|WIND_2004)[^/]*|.*/FX/Proton_Beam[^/]*/Proton_Beam_[^/]*|.*/FX/Electro_Magnetic_Chorus/(TRIMMED_SHORTER|Electron)[^/]*|.*/FX/WIND/Incredible[^/]*/KICK[^/]*4\.wav|.*\.(txt|md|pdf)"),
    "detmold": ("DetmoldSRIR_v01.zip", r"SetA_SingleSources/Data/(Brahmssaal/DummyHead/C1S1R[25]|SommerTheater/DummyHead/C1S1R[25])\.wav|SetC_DenseKH_LSOrchestra/Data/DummyHead/S1R(10|168|290|470)\.wav|.*\.txt"),
}
YELLOWSTONE = WORKS["yellowstone"]["link"].rsplit("/", 1)[0] + "/"
CHANGES = WORKS["sounds-of-changes"]["link"].removesuffix("sounds/")


def ask(url, headers={}, method="GET"):
    """A server that is busy is asked again later, and not a third time soon. One that says no is not asked again."""
    for wait in (20, 60, 180, None):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={**AGENT, **headers}, method=method), timeout=120)
        except urllib.error.HTTPError as answer:
            if wait is None or answer.code not in (429, 502, 503, 504):
                raise
            time.sleep(wait)


class Remote(io.RawIOBase):
    """A file on a server, read where it is needed."""

    def __init__(self, url):
        self.url, self.at = url, 0
        with ask(url, {"Range": "bytes=0-0"}) as r:
            self.length = int(r.headers["Content-Range"].split("/")[1])

    def readable(self):
        return True

    seekable = readable

    def tell(self):
        return self.at

    def seek(self, offset, whence=0):
        self.at = offset + (0, self.at, self.length)[whence]
        return self.at

    def readinto(self, into):
        if self.at >= self.length:
            return 0
        until = min(self.length, self.at + len(into)) - 1
        with ask(self.url, {"Range": f"bytes={self.at}-{until}"}) as r:
            if r.status != 206:
                raise OSError(f"{r.status}: gives all or nothing")
            got = r.read()
        time.sleep(PAUSE / 5)
        into[: len(got)] = got
        self.at += len(got)
        return len(got)


def inside(folder, name):
    """Where a file goes, or None for what has no business here."""
    path = PurePosixPath(name.replace("\\", "/"))
    if path.is_absolute() or ".." in path.parts or path.parts[0] == "__MACOSX" or any(p.startswith(".") for p in path.parts):
        return None
    if path.suffix.lower() not in KEEP and not TERMS.fullmatch(path.name):
        return None
    return folder.joinpath(*path.parts)


def write(folder, name, data):
    to = inside(folder, name)
    if to is None:
        return print(f"    left out: {name}")
    to.parent.mkdir(parents=True, exist_ok=True)
    to.write_bytes(data)


def unpack(folder, archive, wanted=r".*"):
    for member in archive.infolist():
        if not member.is_dir() and (member.external_attr >> 28) != 0xA and not member.filename.startswith("__MACOSX") and re.fullmatch(wanted, member.filename):
            write(folder, member.filename, archive.read(member))


def megabytes(repository, commit, chosen):
    """How much that would be, before any of it is fetched."""
    top = {n.split("/")[0] for n in chosen if "/" in n}
    size, asked = 0, set(chosen)
    for tree in sorted(top) or [""]:
        with ask(f"https://api.github.com/repos/{repository}/git/trees/{commit}:{urllib.parse.quote(tree)}?recursive=1") as r:
            for it in json.load(r)["tree"]:
                size += it.get("size", 0) if (f"{tree}/" if tree else "") + it["path"] in asked else 0
    return size / 1e6


def github(folder, url, wanted):
    repository, run = url.removeprefix("https://github.com/"), {"env": {**os.environ, "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1", "GIT_LITERAL_PATHSPECS": "1", "GIT_TERMINAL_PROMPT": "0"}, "check": True}
    with tempfile.TemporaryDirectory(dir=folder.parent, prefix=".clone-") as clone:
        git = ["git", "-C", clone, "-c", "core.hooksPath=/dev/null", "-c", "core.symlinks=false", "-c", "core.quotePath=false"]
        subprocess.run(["git", "clone", "-q", "--depth", "1", "--filter=blob:none", "--no-checkout", url, clone], **run)
        commit = subprocess.run([*git, "rev-parse", "HEAD"], capture_output=True, text=True, **run).stdout.strip()
        names = [n for n in subprocess.run([*git, "ls-tree", "-r", "-z", "--name-only", "HEAD"], capture_output=True, text=True, **run).stdout.split("\0") if n]
        sounds = [n for n in names if re.fullmatch(wanted, n) and n.lower().endswith((".wav", ".flac"))]
        # The instrument files say which note a recording is, and how far off it was.
        terms = [n for n in names if TERMS.fullmatch(PurePosixPath(n).name) and (n.endswith(".sfz") or n.count("/") < 2)]
        chosen = [n for n in dict.fromkeys(sounds + terms) if inside(folder, n)]
        if (much := megabytes(repository, commit, chosen)) > MOST:
            raise OSError(f"{much:.0f} MB, and at most {MOST} were agreed on")
        subprocess.run([*git, "checkout", "-q", "HEAD", "--pathspec-from-file=-", "--pathspec-file-nul"], input="\0".join(chosen).encode(), **run)
        for name in chosen:
            write(folder, name, (Path(clone) / name).read_bytes())
    return {"from": url, "commit": commit}


def archive_org(folder, url, file):
    item = url.rsplit("/", 1)[1]
    with ask(f"https://archive.org/metadata/{item}") as r:
        about = json.load(r)
    (folder / "archive-org.json").write_text(json.dumps(about, indent=1))
    time.sleep(PAUSE)
    with ask(f"https://archive.org/download/{item}/{file}") as r:
        data = r.read()
    said = next(f["md5"] for f in about["files"] if f["name"] == file)
    if hashlib.md5(data).hexdigest() != said:
        raise OSError(f"{file} is not what archive.org says it is")
    unpack(folder, zipfile.ZipFile(io.BytesIO(data)))
    return {"from": url, "file": file, "sha256": hashlib.sha256(data).hexdigest(), "licence": about["metadata"]["licenseurl"]}


def zenodo(folder, doi, file, wanted):
    record = doi.rsplit(".", 1)[1]
    with ask(f"https://zenodo.org/api/records/{record}") as r:
        about = json.load(r)
    (folder / "zenodo.json").write_text(json.dumps(about, indent=1))
    time.sleep(PAUSE)
    remote = Remote(f"https://zenodo.org/api/records/{record}/files/{file}/content")
    unpack(folder, zipfile.ZipFile(io.BufferedReader(remote, 1 << 20)), wanted)
    return {"from": f"https://zenodo.org/records/{record}", "file": file, "md5 of the whole": about["files"][0]["checksum"], "doi": about.get("doi"), "licence": about["metadata"]["license"]["id"], "makers": [c["name"] for c in about["metadata"]["creators"]]}


def enough(files, most):
    """The shorter ones, as many as go into so many megabytes."""
    chosen, sum_ = [], 0
    for size, name, url in sorted(files):
        if sum_ + size <= most * 1e6:
            chosen.append((name, url))
            sum_ += size
    print(f"    {len(chosen)} of {len(files)} files, {sum_ / 1e6:.0f} MB")
    return chosen


def sizes(urls):
    for url in urls:
        time.sleep(PAUSE / 3)
        try:
            with ask(url, method="HEAD") as r:
                yield int(r.headers["Content-Length"] or 0), url.rsplit("/", 1)[1], url
        except urllib.error.HTTPError as answer:
            print(f"    {answer.code} {url}")


def yellowstone(folder):
    with ask(f"{YELLOWSTONE}soundlibrary.htm") as r:
        page = r.read()
    (folder / "terms-page.txt").write_bytes(page)
    found = {}
    for name in sorted(set(re.findall(r"sounds-[\w-]+\.htm", page.decode()))):
        time.sleep(PAUSE)
        with ask(YELLOWSTONE + name) as r:
            text = r.read().decode("utf-8", "replace")
        (folder / f"{name}.txt").write_text(text)
        for url in re.findall(r"https://www\.nps\.gov/[\w/.-]+\.mp3", text):
            found[url] = name
    for name, url in enough(list(sizes(sorted(found))), 60):
        time.sleep(PAUSE)
        with ask(url) as r:
            write(folder, name, r.read())
    return {"from": WORKS["yellowstone"]["link"], "pages": found}


def changes(folder):
    with ask(f"{CHANGES}use-the-sounds/") as r:
        (folder / "terms-page.txt").write_bytes(r.read())
    with ask(f"{CHANGES}sounds/") as r:
        page = r.read()
    (folder / "sounds-page.txt").write_bytes(page)
    urls = sorted(set(re.findall(rf"{CHANGES}soundfiles/\w+/\w+\.wav", page.decode("utf-8", "replace"))))
    for name, url in enough(list(sizes(urls)), 40):
        time.sleep(PAUSE)
        with ask(url) as r:
            write(folder, name, r.read())
    return {"from": WORKS["sounds-of-changes"]["link"]}


def main(root, names):
    jobs = {
        **{name: (lambda to, url=WORKS[name]["link"], wanted=wanted: github(to, url, wanted)) for name, wanted in GITHUB.items()},
        **{name: (lambda to, url=WORKS[name]["link"], file=file: archive_org(to, url, file)) for name, file in ARCHIVE.items()},
        **{name: (lambda to, url=WORKS[name]["link"], it=it: zenodo(to, url, *it)) for name, it in ZENODO.items()},
        "yellowstone": yellowstone, "sounds-of-changes": changes,
    }
    if jobs.keys() != WORKS.keys():
        raise SystemExit(f"works.json and this file do not name the same: {sorted(jobs.keys() ^ WORKS.keys())}")
    root.mkdir(parents=True, exist_ok=True)
    problems = 0
    for name in names or jobs:
        folder = root / name
        if (folder / "SOURCE.json").exists():
            continue
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir()
        try:
            about = jobs[name](folder)
        except Exception as problem:
            problems += 1
            print(f"{name:24} FAILED {type(problem).__name__}: {problem}", flush=True)
            continue
        files = {str(p.relative_to(folder)): [p.stat().st_size, hashlib.sha256(p.read_bytes()).hexdigest()] for p in sorted(folder.rglob("*")) if p.is_file()}
        (folder / "SOURCE.json").write_text(json.dumps({"licence": WORKS[name]["licence"], **about, "fetched": datetime.date.today().isoformat(), "files": files}, indent=1, ensure_ascii=False))
        sounds = [n for n in files if n.lower().endswith((".wav", ".flac", ".mp3", ".mid", ".midi"))]
        print(f"{name:24} {len(sounds):5} sounds {sum(files[n][0] for n in sounds) / 1e6:7.1f} MB  {WORKS[name]['licence']}", flush=True)
    sys.exit(problems > 0)


main(Path(sys.argv[1]).resolve(), sys.argv[2:])
