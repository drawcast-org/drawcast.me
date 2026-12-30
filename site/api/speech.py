"""The voice at https://drawcast.me/speech (vercel.json rewrites it here): says one step of a script.

It runs Pokka (https://huggingface.co/bgub/pokka, Apache-2.0) on the function's CPU. scripts/fetch-voice.mjs puts the
model beside this file during the deployment's build. The player (src/player/speech.ts) asks once for each step, in order
and many at a time. Vercel may send many of them to one instance, which says them one by one, first come, first served:
the player starts on the first steps while the last are still being said.

    POST {"sentences": ["...", "..."], "sample": "the start of the whole narration"}

answers with {"audio": an MP3 of the sentences in base64, "sentences": [{"seconds": 1.9, "words": [[0, 3, 0.02], ...]}]}.
A sentence's seconds leave out the silence after it. Its words are where each begins and ends in the sentence, in code
points, and when it is said, so that a drawing starts on its word. Nothing is stored, and the text is not logged.

A GET wakes an instance and answers when it has spoken once. The MCP server sends a few when a model reads the guide,
since a script follows soon after.
"""

import base64
import collections
import io
import json
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler
from pathlib import Path

import numpy as np
import soundfile
from pokka import PokkaTTS
from pokka.frontend.frontend import detect_language

MODEL = Path(__file__).resolve().parent / "_voice"

# What one request may ask for. A step is one to three sentences, and src/shared/text.ts splits long ones.
MAX_BYTES = 16_384
MAX_SENTENCES = 24
MAX_CHARACTERS = 1_200

# Between two sentences of a step; the player's SENTENCE_GAP in src/player/timing.ts.
GAP = 0.28

# The voice that reads each language, where it is not the one Pokka would pick.
VOICES = {"en": "en-us-f2"}

# Loaded while the instance starts, so that no request waits for it twice.
voice = PokkaTTS.from_pretrained(str(MODEL), backend="cpu")


class Line:
    """A lock that lets requests in as they came. A plain one picks any of those waiting, and the first step could be last."""

    def __init__(self):
        self.lock = threading.Lock()
        self.waiting = collections.deque()
        self.busy = False

    def __enter__(self):
        with self.lock:
            if not self.busy:
                self.busy = True
                return
            mine = threading.Event()
            self.waiting.append(mine)
        mine.wait()

    def __exit__(self, *_):
        with self.lock:
            if self.waiting:
                self.waiting.popleft().set()
            else:
                self.busy = False


# One at a time: two requests on one instance would only slow each other down.
turn = Line()


class Refused(Exception):
    """A request that cannot be answered, with its HTTP status."""

    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def language_of(text):
    """The language to read `text` in. Asian scripts are told apart here, since the text may have more English in it."""
    if re.search(r"[\u3040-\u30ff]", text):
        return "ja"
    if re.search(r"[\uac00-\ud7af]", text):
        return "ko"
    if re.search(r"[\u3400-\u9fff]", text):
        return "zh"
    # a few plain letters are too little to tell a language by
    if text.isascii() and sum(c.isalpha() for c in text) < 24:
        return "en"
    return detect_language(text)


def read_request(body):
    try:
        asked = json.loads(body)
        sentences = asked["sentences"]
        sample = asked.get("sample") or " ".join(sentences)
    except (ValueError, KeyError, TypeError, AttributeError):
        raise Refused(400, 'Send {"sentences": ["..."]}.') from None
    if not isinstance(sample, str) or not isinstance(sentences, list) or not sentences or not all(isinstance(s, str) and s.strip() for s in sentences):
        raise Refused(400, '"sentences" must be a list of sentences.')
    if len(sentences) > MAX_SENTENCES or sum(map(len, sentences)) > MAX_CHARACTERS:
        raise Refused(413, f"One request may have {MAX_SENTENCES} sentences and {MAX_CHARACTERS} characters.")
    return sentences, sample[:600]


def say(sentence, language):
    """The sound of one sentence, and when its words are said. A reading that did not end by itself is tried again with another seed."""
    if not any(c.isalnum() for c in sentence):
        # given marks alone, the voice makes something up
        return np.zeros(round(0.3 * voice.SAMPLE_RATE), dtype=np.float32), []
    for seed in (470, 471, 472):
        sound, info = voice.generate(sentence, lang=language, voice=VOICES.get(language), seed=seed, timestamps=True)
        if not any(chunk.get("hit_cap") for chunk in info["chunks"]):
            break
    words = [[w["char_start"], w["char_end"], round(float(w["start_s"]), 3)] for w in info["words"]]
    return np.asarray(sound, dtype=np.float32), words


def speak(sentences, sample):
    language = language_of(sample)
    gap = np.zeros(round(GAP * voice.SAMPLE_RATE), dtype=np.float32)
    parts, spoken = [], []
    with turn:
        for sentence in sentences:
            sound, words = say(sentence, language)
            if parts:
                parts.append(gap)
            parts.append(sound)
            spoken.append({"seconds": round(len(sound) / voice.SAMPLE_RATE, 3), "words": words})
    sound = np.concatenate(parts)
    peak = float(np.abs(sound).max()) if len(sound) else 0
    if peak < 0.001:
        raise Refused(422, "There is nothing to say in this text.")
    # every step equally loud, near enough
    sound *= min(4.0, 0.89 / peak)
    out = io.BytesIO()
    soundfile.write(out, sound, voice.SAMPLE_RATE, format="MP3", subtype="MPEG_LAYER_III")
    return {"audio": base64.b64encode(out.getvalue()).decode(), "sentences": spoken}


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        started = time.perf_counter()
        try:
            length = int(self.headers.get("content-length") or 0)
            if length > MAX_BYTES:
                raise Refused(413, "The request is too large.")
            answer = speak(*read_request(self.rfile.read(length)))
        except Refused as e:
            return self.answer(e.status, "text/plain; charset=utf-8", str(e).encode())
        except Exception as e:  # the message could quote the text, so only its kind is logged
            print(f"speech failed: {type(e).__name__}", file=sys.stderr)
            return self.answer(500, "text/plain; charset=utf-8", b"The voice failed.")
        self.answer(200, "application/json", json.dumps(answer).encode(), {
            "server-timing": f"speech;dur={(time.perf_counter() - started) * 1000:.0f}",
        })

    def do_GET(self):
        with turn:
            say("The voice is ready.", "en")
        self.answer(200, "text/plain; charset=utf-8", b"The voice is ready.")

    def answer(self, status, kind, body, headers=None):
        self.send_response(status)
        for name, value in {
            "content-type": kind,
            "content-length": str(len(body)),
            "cache-control": "no-store",
            # a chat's frame has no origin of its own
            "access-control-allow-origin": "*",
            "timing-allow-origin": "*",
            "x-content-type-options": "nosniff",
            **(headers or {}),
        }.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass
