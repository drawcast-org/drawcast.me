"""ElevenLabs adapter for a drawcast narration request.

One take per step (better prosody), with character timestamps used to cut
sentence ranges and give drawcast exact token start times.

usage: python3 promo/elevenlabs-tts.py request.json result.json

Reads the key from ELEVENLABS_API_KEY. Writes WAVs to ./audio, cached by text,
so a re-render only pays for sentences whose text changed.
"""
import base64
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.request

VOICE_ID = "TX3LPaxmHKxFdv7VOQHJ"  # Liam - Energetic, Social Media Creator
MODEL_ID = "eleven_multilingual_v2"
SETTINGS = {"stability": 0.45, "similarity_boost": 0.8, "style": 0.35, "use_speaker_boost": True, "speed": 1.05}
OUT_DIR = "audio"

req_path, res_path = sys.argv[1], sys.argv[2]
req = json.load(open(req_path))
os.makedirs(OUT_DIR, exist_ok=True)

step_texts = [" ".join(s["text"] for s in st["sentences"]) for st in req["steps"]]


def synth(i, text):
    key = hashlib.sha256(json.dumps([VOICE_ID, MODEL_ID, SETTINGS, text]).encode()).hexdigest()[:16]
    base = os.path.join(OUT_DIR, f"step-{i + 1}-{key}")
    if not os.path.exists(base + ".json"):
        prev_text = step_texts[i - 1] if i > 0 else None
        next_text = step_texts[i + 1] if i + 1 < len(step_texts) else None
        body = {"text": text, "model_id": MODEL_ID, "voice_settings": SETTINGS}
        if prev_text:
            body["previous_text"] = prev_text
        if next_text:
            body["next_text"] = next_text
        r = urllib.request.Request(
            f"https://api.elevenlabs.io/v1/text-to-speech/{VOICE_ID}/with-timestamps?output_format=mp3_44100_128",
            data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json", "xi-api-key": os.environ.get("ELEVENLABS_API_KEY", "proxy-injected")},
        )
        data = json.load(urllib.request.urlopen(r, timeout=120))
        open(base + ".mp3", "wb").write(base64.b64decode(data["audio_base64"]))
        json.dump(data["alignment"], open(base + ".json", "w"))
        print(f"synthesized step {i + 1} ({len(text)} chars)", file=sys.stderr)
    if not os.path.exists(base + ".wav"):
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", base + ".mp3", "-ac", "1", "-ar", "44100",
                        "-c:a", "pcm_s16le", base + ".wav"], check=True)
    dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                         "-of", "csv=p=0", base + ".wav"]).decode().strip())
    return base, json.load(open(base + ".json")), dur


sentences_out = []
for i, st in enumerate(req["steps"]):
    if not st["sentences"]:
        continue
    text = step_texts[i]
    base, al, dur = synth(i, text)
    chars = al["characters"]
    starts = al["character_start_times_seconds"]
    ends = al["character_end_times_seconds"]
    assert "".join(chars) == text, (i, "".join(chars), text)
    lower = text.lower().replace("’", "'")

    # Character offset of each sentence in the take.
    offsets, cur = [], 0
    for s in st["sentences"]:
        o = text.index(s["text"], cur)
        offsets.append(o)
        cur = o + len(s["text"])

    for k, s in enumerate(st["sentences"]):
        o0, o1 = offsets[k], offsets[k] + len(s["text"])
        start = starts[o0]
        end = ends[o1 - 1]
        # Keep a little breath around the words, without crossing into the neighbour.
        lo = 0.0 if k == 0 else ends[offsets[k - 1] + len(st["sentences"][k - 1]["text"]) - 1]
        hi = dur if k == len(st["sentences"]) - 1 else starts[offsets[k + 1]]
        start_ms = int(max(lo, start - 0.04) * 1000) if k == 0 else int(max(lo, start - 0.02) * 1000)
        end_ms = int(min(hi, end + (0.18 if k == len(st["sentences"]) - 1 else 0.06)) * 1000)

        # Token starts: find each token in order in the sentence text.
        tok_ms, cur = [], o0
        sent_lower = lower
        for t in s["tokens"]:
            pat = r"\b" + re.escape(t.lower()).replace("'", "['\u2019]") + r"\b"
            m = re.compile(pat).search(sent_lower, cur, o1)
            if not m:
                tok_ms = None
                print(f"warning: token {t!r} not found in {s['id']}", file=sys.stderr)
                break
            ms = int(starts[m.start()] * 1000)
            ms = max(ms, start_ms, (tok_ms[-1] + 1) if tok_ms else 0)
            ms = min(ms, end_ms - 1)
            tok_ms.append(ms)
            cur = m.end()
        entry = {"id": s["id"], "audio": base + ".wav",
                 "startMs": start_ms, "endMs": end_ms}
        if tok_ms:
            entry["tokenStartsMs"] = tok_ms
        sentences_out.append(entry)

result = {"version": req["version"], "fingerprint": req["fingerprint"], "sentences": sentences_out}
json.dump(result, open(res_path, "w"), indent=1)
total = sum(e["endMs"] - e["startMs"] for e in sentences_out) / 1000
print(f"wrote {res_path}: {len(sentences_out)} sentences, {total:.1f} s of speech", file=sys.stderr)
