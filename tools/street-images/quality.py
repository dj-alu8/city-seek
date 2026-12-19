"""Low-quality and duplicate photos. Pixels are measured by measure.mjs in the local Chrome; without it only sizes count."""
import json
import math
import subprocess
from pathlib import Path

MIN_LONG, MIN_SHORT = 800, 500
MIN_SHARPNESS, DARK, BRIGHT = 25, 35, 235
SAME_LOOK = 5  # differing bits out of 64
TYPES = ("image/jpeg", "image/png", "image/webp")


def measure(folder, names, run=subprocess.run):
    """({file name: {hash, sharpness, brightness}}, warning or None)"""
    if not names:
        return {}, None
    script = Path(__file__).with_name("measure.mjs")
    try:
        done = run(["node", str(script), str(folder)], input=json.dumps(names), capture_output=True, text=True,
                   encoding="utf-8", timeout=900)
    except (OSError, subprocess.TimeoutExpired) as error:
        return {}, f"pixel checks were skipped ({type(error).__name__})"
    if done.returncode:
        return {}, f"pixel checks were skipped ({(done.stderr.strip().splitlines() or ['no message'])[0][:160]})"
    return json.loads(done.stdout), None


def size_problems(photo):
    if photo["mime"] not in TYPES:
        return [f"file type {photo['mime']}"]
    w, h = photo["width"], photo["height"]
    return ["too small"] if w and h and (max(w, h) < MIN_LONG or min(w, h) < MIN_SHORT) else []


def pixel_problems(pixels):
    if not pixels:
        return []
    if pixels.get("error"):
        return ["the image cannot be decoded"]
    out = ["blurred"] if pixels["sharpness"] < MIN_SHARPNESS else []
    return out + (["too dark"] if pixels["brightness"] < DARK else ["too bright"] if pixels["brightness"] > BRIGHT else [])


def turn(a, b):
    return abs((a - b + 180) % 360 - 180)


def same(a, b, area):
    if a["sha1"] and a["sha1"] == b["sha1"]:
        return "same file"
    if a.get("pixels", {}).get("hash") and b.get("pixels", {}).get("hash"):
        if (int(a["pixels"]["hash"], 16) ^ int(b["pixels"]["hash"], 16)).bit_count() <= SAME_LOOK:
            return "looks the same"
    if a["sequence"] and a["sequence"] == b["sequence"] and a["provider"] == b["provider"] and None not in (a["heading"], b["heading"]):
        if math.dist(area.point(a["lat"], a["lon"]), area.point(b["lat"], b["lon"])) < 4 and turn(a["heading"], b["heading"]) < 15:
            return "next frame of the same drive"
    return None


def mark_duplicates(photos, area):
    """Keeps the better of two equal photos: no problems, usable licence, then resolution. Order-independent."""
    def rank(p):
        return (bool(p["problems"]), not p["license"]["allowGameAsset"], p["lat"] is None, p["heading"] is None,
                -(p["width"] or 0) * (p["height"] or 0), p["id"])
    kept = []
    for p in sorted(photos, key=rank):
        p["duplicateOf"] = None
        for k in kept:
            why = same(p, k, area)
            if why:
                p["duplicateOf"], p["duplicateReason"] = k["id"], why
                break
        else:
            kept.append(p)
