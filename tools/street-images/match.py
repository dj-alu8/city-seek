"""Which building does a photo show? Every answer carries its method and a confidence."""
import math
import re
import unicodedata

from area import compass
from analyze import RAYS, match as facade_ahead  # the matcher that later consumes the manifest

COUNTS = 0.5      # from here on a match counts towards coverage
NAME_REACH = 350  # a photo naming a building but taken farther away is more likely to carry a wrong position
PANO_REACH, PANO_SHARE = 40, 0.04  # metres; share of the full circle


def fold(text):
    """Comparable form: width, case and the 台/臺 variant do not matter."""
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", text or "")).casefold().replace("台", "臺")


def names_of(area):
    """{building id: ([names], [context words, one of which has to appear as well])}"""
    out = {}
    for key, b in area.buildings.items():
        group = next((g for g in area.hints["groups"] if key in g["buildings"]), None)
        own = [b["name"]] if b["name"] else []
        if not group and own and len(own[0]) < 4:
            own = []  # a name this short, such as "library", says nothing without context
        out[key] = ([fold(n) for n in own], [fold(a) for a in area.hints["aliases"].get(key, [])],
                    [fold(w) for w in group["context"]] if group else [])
    return out


def mentions(text, name):
    """Whole words for Latin names, plain containment for Chinese ones."""
    if name.isascii():
        return re.search(rf"(?<![a-z0-9]){re.escape(name)}(?![a-z0-9])", text) is not None
    return name in text


def by_name(photo, area, names):
    title, about = fold(photo["title"]), fold(photo["description"])
    labels = [fold(c) for c in photo["categories"]]
    everything = " ".join([title, about, *labels])
    spot = area.point(photo["lat"], photo["lon"]) if photo["lat"] is not None else None
    found = []
    for key, (own, aliases, context) in names.items():
        usable = aliases + (own if not context or any(mentions(everything, w) for w in context) else [])
        if not usable or (spot and area.away(spot, area.buildings[key]) > NAME_REACH):
            continue
        if any(mentions(title, n) for n in usable):
            found.append((key, 0.85, "name in title"))
        elif any(mentions(c, n) for n in usable for c in labels):
            found.append((key, 0.7, "name in category"))
        elif any(mentions(about, n) for n in usable):
            found.append((key, 0.6, "name in description"))
    return found


def true_heading(photo, area):
    heading = photo["heading"]
    if heading is not None and photo["headingSource"] == "exif-magnetic":
        heading += area.hints["magneticDeclination"]
    return heading % 360 if heading is not None else None


def by_heading(photo, area):
    heading = true_heading(photo, area)
    if photo["lat"] is None or (heading is None and not photo["panorama"]):
        return []
    spot = area.point(photo["lat"], photo["lon"])
    if photo["panorama"]:
        seen = {}
        for angle in range(0, 360, 5):
            key = facade_ahead({"lat": photo["lat"], "lon": photo["lon"], "heading": angle}, area.volumes, area.origin, PANO_REACH, (0,))
            seen[key] = seen.get(key, 0) + 5 / 360
        return [(k, 0.6, "visible in panorama") for k, share in seen.items() if k and share >= PANO_SHARE]
    if any(area.away(spot, b) == 0 for b in area.buildings.values()):
        within = min(area.buildings, key=lambda k: area.away(spot, area.buildings[k]))
        return [(within, 0.3, "position lies inside this building")]
    sure = {"exif": 0.6, "exif-magnetic": 0.65, "compass": 0.65}.get(photo["headingSource"], 0.7)
    for off in RAYS:
        key = facade_ahead({"lat": photo["lat"], "lon": photo["lon"], "heading": heading + off}, area.volumes, area.origin, rays=(0,))
        if key:
            return [(key, sure if off == 0 else 0.5, "viewing direction")]
    return []


def nearby(photo, area, count=3, reach=40):
    """Candidates for a person to choose from; being close is not evidence, so they never count."""
    if photo["lat"] is None:
        return []
    spot = area.point(photo["lat"], photo["lon"])
    ranked = sorted((area.away(spot, b), k) for k, b in area.buildings.items())
    return [(k, 0.2, "nearby") for d, k in ranked[:count] if d <= reach]


def match(photo, area, names):
    """Matches sorted by confidence: [{"id", "confidence", "method"}]."""
    best = {}
    named, aimed = by_name(photo, area, names), by_heading(photo, area)
    texts = {k for k, _, _ in named}
    for key, sure, how in named + aimed + nearby(photo, area):
        have = best.get(key)
        if have and how == "viewing direction":  # name and direction agree
            have.update(confidence=min(0.95, round(have["confidence"] + 0.1, 2)), method=have["method"] + " + viewing direction")
        elif not have:
            if texts and how == "viewing direction":
                sure = 0.4  # the text names another building; leave it as a candidate
            best[key] = {"id": key, "confidence": sure, "method": how}
    return sorted(best.values(), key=lambda m: (-m["confidence"], m["id"]))


def elsewhere(photo, area):
    """The photo's own text places it somewhere else, so its coordinates cannot be trusted."""
    texts = [fold(photo["title"]), fold(photo["description"]), *(fold(c) for c in photo["categories"])]
    return next((w for w in area.hints["elsewhere"] if any(mentions(t, fold(w)) for t in texts)), None)


__all__ = ["COUNTS", "compass", "elsewhere", "match", "names_of", "true_heading"]
