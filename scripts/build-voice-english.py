# /// script
# requires-python = ">=3.10"
# dependencies = ["torch", "numpy", "ziglang==0.17.1"]
# ///
"""Makes voice/darian, the English voice that runs in the viewer's browser: Darian (https://github.com/AustinAWay/Darian-Voice,
MIT) at a pinned commit, its core compiled to WebAssembly. The result is committed, so a normal build needs none of this.
Run it only to take a newer version:

    uv run scripts/build-voice-english.py

Needs git and uv, which fetches Python's packages: the Zig compiler, and PyTorch to read the layout of the model.
"""
import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

COMMIT = "757bff9493bce7b95f9e99ead1dc57ad47288d60"
OUT = Path(__file__).resolve().parent.parent / "voice" / "darian"
EXPORTS = ["bank_size", "bank", "fold", "project", "norm", "attend", "mix", "synth", "__heap_base"]


def run(*command):
    subprocess.run([str(part) for part in command], check=True)


def text(source, target):
    target.write_bytes(source.read_bytes().replace(b"\r\n", b"\n"))


OUT.mkdir(parents=True, exist_ok=True)
zig = [sys.executable, "-m", "ziglang"]
with TemporaryDirectory(ignore_cleanup_errors=True) as folder:
    work = Path(folder)
    source = work / "darian"
    run("git", "init", "--quiet", source)
    run("git", "-C", source, "fetch", "--quiet", "--depth", "1", "https://github.com/AustinAWay/Darian-Voice.git", COMMIT)
    run("git", "-C", source, "-c", "core.autocrlf=false", "checkout", "--quiet", "FETCH_HEAD")
    package = source / "darian"

    objects = []
    for name in sorted(package.glob("*.cpp")):
        objects.append(work / f"{name.stem}.o")
        run(*zig, "c++", "-c", "-std=c++17", "-target", "wasm32-freestanding", "-mcpu=generic+simd128", "-ffast-math", "-O3",
            "-fno-exceptions", "-fno-rtti", "-fno-sanitize=undefined", name, "-o", objects[-1])
    run(*zig, "wasm-ld", "--no-entry", "--strip-all", "--allow-undefined", *[f"--export={name}" for name in EXPORTS],
        *objects, "-o", OUT / "darian.wasm")

    sys.path.insert(0, str(source))
    from darian import web

    lexicon = (package / "weights" / "english.lex").read_bytes()
    voice, weights = web.voice((package / "weights" / "clear.bin").read_bytes())
    # the player speaks in one style
    voice["profiles"] = {"neutral": voice["profiles"]["neutral"]}
    (OUT / "clear.bin").write_bytes(weights)
    (OUT / "english.lex").write_bytes(lexicon)
    config = json.dumps({"voice": voice, "language": web.language(lexicon)}, separators=(",", ":"))
    (OUT / "clear.json").write_bytes(config.encode())
    for name in ("engine.mjs", "language.mjs"):
        text(package / name, OUT / name)
    text(source / "LICENSE", OUT / "LICENSE")
    text(package / "weights" / "CMUDICT-LICENSE", OUT / "CMUDICT-LICENSE")
