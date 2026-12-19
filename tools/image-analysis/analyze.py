"""Turn street photos into appearance data for the map generator.

  python tools/image-analysis/analyze.py --map maps/<id> --manifest photos.json --provider manual

Manifest: [{"id", "file", "lat", "lon", "heading", "buildingId"?, "author"?, "license"?, "sourceUrl"?}]   heading: compass degrees, 0 = north.
A provider looks at one photo and returns objects that follow schema.json. To add a vision model later, write a
class with the same analyze() method and register it in PROVIDERS; nothing else changes.
"""
import argparse
import json
import math
import sys
from pathlib import Path
from typing import Protocol

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "map-generator"))
from geom import cross_at, dist, edges, project  # noqa: E402
from validate import check  # noqa: E402

HERE = Path(__file__).resolve().parent
SCHEMA = json.loads((HERE / "schema.json").read_text("utf-8"))
MIN_CONFIDENCE = 0.5
# Offsets from the photo's centre line, so a slightly wrong compass reading still finds the building.
RAYS = (0, -6, 6, -12, 12)


class Provider(Protocol):
    def analyze(self, photo: dict, folder: Path) -> list[dict]:
        """Results for one photo, each valid against schema.json."""


class ManualProvider:
    """Reads <photo file>.analysis.json, written by a person."""

    def analyze(self, photo, folder):
        path = folder / (photo["file"] + ".analysis.json")
        if not path.exists():
            raise FileNotFoundError(f"photo {photo['id']}: {path} does not exist")
        data = json.loads(path.read_text("utf-8"))
        return data if isinstance(data, list) else [data]


PROVIDERS = {"manual": ManualProvider}


def match(photo, buildings, origin, reach=80, rays=RAYS):
    """Building the photo looks at: the explicit ID, or the first facade along the viewing direction."""
    if photo.get("buildingId"):
        return photo["buildingId"]
    if photo.get("heading") is None or photo.get("lat") is None:
        return None
    p = project(photo["lat"], photo["lon"], origin["lat"], origin["lon"])
    for off in rays:
        a = math.radians(photo["heading"] + off)
        q, best = (p[0] + math.sin(a) * reach, p[1] - math.cos(a) * reach), None
        for f in buildings:
            for c, d in edges([tuple(v) for v in f["geometry"]["coordinates"][0][:-1]]):
                hit = cross_at(p, q, c, d)
                if hit and (best is None or hit[0] < best[0]):
                    best = (hit[0], f["properties"]["parent"] or f["properties"]["id"])
        if best:
            return best[1]
    return None


def to_appearance(observations):
    """Map observations onto the generator's appearance fields; weak guesses are dropped."""
    out, extra = {}, {}
    names = {"buildingColor": "wallColor", "buildingStyle": "style", "balcony": "balcony", "landmarkFeatures": "features",
             "rooftop": "rooftop", "facade": "facade", "parts": "parts"}
    for key, seen in observations.items():
        if seen["confidence"] < MIN_CONFIDENCE:
            continue
        entry = {"value": seen["value"], "confidence": seen["confidence"]}
        if key in names:
            out[names[key]] = entry
        elif key == "windowLayout":
            out["windowType"] = {**entry, "value": seen["value"]["type"]}
            if "spacing" in seen["value"]:
                out["windowSpacing"] = {**entry, "value": seen["value"]["spacing"]}
        else:
            # No appearance field yet (floors and arcade belong to geometry): kept for review and manual overrides.
            extra[key] = entry
    return out, extra


def credit(photo_ids, photos):
    """Says which photos an observation rests on, with author and licence where the manifest has them."""
    known = {p["id"]: p for p in photos}
    out = []
    for i in photo_ids:
        if i not in known:
            raise ValueError(f"result refers to photo {i}, which is not in the manifest")
        by = ", ".join(v for v in (known[i].get("author"), known[i].get("license")) if v)
        out.append(f"{i} ({by})" if by else i)
    return f"photo {'; '.join(out)}"


def analyze(photos, folder, provider, buildings, origin, log=print):
    merged, review, unmatched = {}, {}, []
    for photo in photos:
        for result in provider.analyze(photo, folder):
            check(result, SCHEMA, SCHEMA)
            target = result.get("buildingId") or match(photo, buildings, origin)
            if not target:
                unmatched.append(photo["id"])
                continue
            note = credit([photo["id"], *result.get("basedOn", [])], photos)
            fields, extra = to_appearance(result["observations"])
            for store, values in ((merged, fields), (review, extra)):
                for key, entry in values.items():
                    have = store.setdefault(target, {}).get(key)
                    if not have or entry["confidence"] > have["confidence"]:
                        store[target][key] = {**entry, "note": note}
    for photo_id in unmatched:
        log(f"[image-analysis] photo {photo_id} matches no building; add buildingId to the manifest")
    return {"buildings": merged, "review": review, "unmatched": unmatched}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--map", required=True)
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--provider", default="manual", choices=sorted(PROVIDERS))
    args = ap.parse_args(argv)
    folder, manifest = Path(args.map), Path(args.manifest)
    buildings = json.loads((folder / "buildings.geojson").read_text("utf-8"))["features"]
    origin = json.loads((folder / "metadata.json").read_text("utf-8"))["origin"]
    result = analyze(json.loads(manifest.read_text("utf-8")), manifest.parent, PROVIDERS[args.provider](), buildings, origin)
    (folder / "photo-analysis.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", "utf-8", newline="\n")
    print(f"[image-analysis] {len(result['buildings'])} buildings -> {folder / 'photo-analysis.json'}; now re-run the map generator")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
