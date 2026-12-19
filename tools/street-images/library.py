"""The local photo library: photo-library/<map id>/

  library.json       everything found by the tool; rewritten by each run
  corrections.json   decisions made by people; only the review page writes it, a new run never touches it
  images/            at most 1280 px wide for Commons; only photos whose licence allows a local copy
  manifest.json      usable photos in the format of tools/image-analysis/analyze.py
  game-assets.json   photos a person approved and whose licence allows it
  ATTRIBUTION.md, coverage.json, coverage.md
"""
import json
import os

import coverage
import licenses
import match as matching

VERSION = 1
DECISIONS = ("accepted", "rejected")


def read(path, default):
    return json.loads(path.read_text("utf-8")) if path.exists() else default


def write(path, data):
    """Replace in one step, so an interrupted run leaves the old file intact."""
    text = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    temp = path.with_name(path.name + ".tmp")
    temp.write_text(text, "utf-8", newline="\n")
    os.replace(temp, path)


def check_correction(entry, photo, area):
    """The entry with known fields only. Raises ValueError with a message for the reviewer."""
    if not isinstance(entry, dict) or set(entry) - {"buildings", "heading", "decision", "gameAsset", "note"}:
        raise ValueError("unknown field in the correction")
    out = {}
    if entry.get("buildings") is not None:
        ids = entry["buildings"]
        if not isinstance(ids, list) or len(ids) > 10 or any(not isinstance(i, str) or i not in area.buildings for i in ids):
            raise ValueError("unknown building ID")
        out["buildings"] = list(dict.fromkeys(ids))
    if entry.get("heading") is not None:
        heading = entry["heading"]
        if isinstance(heading, bool) or not isinstance(heading, (int, float)) or not 0 <= heading <= 360:
            raise ValueError("the direction has to be between 0 and 360 degrees")
        out["heading"] = heading % 360
    if entry.get("decision") is not None:
        if entry["decision"] not in DECISIONS:
            raise ValueError("unknown decision")
        out["decision"] = entry["decision"]
    if entry.get("note"):
        out["note"] = str(entry["note"])[:500]
    if entry.get("gameAsset"):
        if not photo["license"]["allowGameAsset"]:
            raise ValueError("the licence of this photo does not allow use in the game")
        if not photo["file"] or status(photo, out) != "usable":
            raise ValueError("only usable photos with a local copy can become game assets")
        out["gameAsset"] = True
    return out


def status(photo, correction):
    if correction.get("decision") == "rejected":
        return "rejected"
    if not (photo["license"]["allowLocalStorage"] and photo["license"]["allowGameAsset"]):
        # A clear licence on, say, a photo of a statue: the subject is the reason, not the licence.
        about_subject = photo["license"]["confirmed"] and photo["problems"] and correction.get("decision") != "accepted"
        return "rejected" if about_subject else "unlicensed"
    if correction.get("decision") != "accepted":
        if photo["problems"]:
            return "rejected"
        if photo["duplicateOf"]:
            return "duplicate"
    return "usable"


def resolve(photo, correction, area, names):
    """Tool result and human decision combined. The stored record itself is left unchanged."""
    view = {**photo, "correction": correction, "status": status(photo, correction)}
    if "heading" in correction:
        view.update(heading=correction["heading"], headingSource="manual")
    view["trueHeading"] = matching.true_heading(view, area)
    if "buildings" in correction:
        view["matches"] = [{"id": i, "confidence": 1.0, "method": "manual"} for i in correction["buildings"]]
    else:
        view["matches"] = matching.match(view, area, names)
    good = [m for m in view["matches"] if m["confidence"] >= matching.COUNTS]
    view["buildingId"] = good[0]["id"] if good else None
    view["gameAsset"] = bool(correction.get("gameAsset")) and view["status"] == "usable" and bool(photo["file"])
    return view


class Library:
    def __init__(self, folder, area):
        self.folder, self.area, self.images = folder, area, folder / "images"
        self.names = matching.names_of(area)
        self.data = read(folder / "library.json", {"photos": [], "providers": {}})
        self.corrections = read(folder / "corrections.json", {"version": VERSION, "photos": {}})

    def views(self):
        known = self.corrections["photos"]
        return [resolve(p, known.get(p["id"], {}), self.area, self.names) for p in self.data["photos"]]

    def correct(self, photo_id, entry):
        photo = next((p for p in self.data["photos"] if p["id"] == photo_id), None)
        if photo is None:
            raise ValueError("unknown photo")
        entry = check_correction(entry, photo, self.area)
        if entry:
            self.corrections["photos"][photo_id] = entry
        else:
            self.corrections["photos"].pop(photo_id, None)
        self.corrections["photos"] = dict(sorted(self.corrections["photos"].items()))
        write(self.folder / "corrections.json", self.corrections)
        return self.publish()

    def save(self, photos, providers):
        self.folder.mkdir(parents=True, exist_ok=True)
        self.data = {"version": VERSION, "map": self.area.map_id, "area": {"radius": self.area.radius, "search": self.area.search},
                     "licenses": licenses.evidence(), "providers": providers, "photos": sorted(photos, key=lambda p: p["id"])}
        write(self.folder / "library.json", self.data)
        if not (self.folder / "corrections.json").exists():
            write(self.folder / "corrections.json", self.corrections)
        return self.publish()

    def publish(self):
        """Rewrite everything derived from the library and the corrections."""
        views = self.views()
        usable = [v for v in views if v["status"] == "usable"]
        write(self.folder / "manifest.json", [
            {"id": v["id"], "file": v["file"], "lat": v["lat"], "lon": v["lon"], "heading": v["trueHeading"],
             **({"buildingId": v["buildingId"]} if v["buildingId"] else {})}
            for v in usable if v["file"] and v["license"]["allowAIAnalysis"]])
        approved = [v for v in views if v["gameAsset"]]
        write(self.folder / "game-assets.json", [
            {k: v[k] for k in ("id", "file", "title", "author", "sourceUrl", "capturedAt", "buildingId", "license")} for v in approved])
        write(self.folder / "ATTRIBUTION.md", attribution([v for v in views if v["file"]]))
        report = coverage.report(views, self.area, self.data["providers"])
        write(self.folder / "coverage.json", report)
        write(self.folder / "coverage.md", coverage.markdown(report))
        return report


def md(text):
    """Untrusted text as plain Markdown table content."""
    out = " ".join(str(text or "").split())
    for c in "\\|[]<>*_`":
        out = out.replace(c, "\\" + c)
    return out


def attribution(views):
    lines = ["# Photo credits", "", "| Photo | Author | Source | Licence |", "| --- | --- | --- | --- |"]
    for v in views:
        credit = " · ".join(filter(None, [v["author"], v.get("credit")]))
        lines.append(f"| {md(v['title'])} | {md(credit)} | <{v['sourceUrl']}> | {md(v['license']['name'])} <{v['license']['url']}> |")
    return "\n".join(lines) + "\n"
