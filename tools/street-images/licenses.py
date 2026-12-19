"""What may be done with a photo. Anything not recognised here is treated as not allowed.

This is a careful reading of the published terms, not legal advice. Sources and dates are written into every library.
"""
import re

FLAGS = ("allowLocalStorage", "allowRedistribution", "allowModification", "allowAIAnalysis", "allowGameAsset")
CHECKED = "2026-12-19"
CC_FAQ = "https://creativecommons.org/faq/"
CC_AI = "https://creativecommons.org/using-cc-licensed-works-for-ai-training-2/"

PLATFORMS = {
    "commons": {
        "terms": "https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia",
        "basis": "stated by the uploader on each file page", "perFile": True,
        "conditions": ["Wikimedia gives no warranty that the stated licence is right: check the file page before publishing.",
                       "Personality, trademark and privacy rights are not covered by the licence."],
    },
    "mapillary": {
        "terms": "https://www.mapillary.com/terms", "basis": "platform terms, section 3 (effective 2024-02-15)", "perFile": False,
        "conditions": ["Show the Mapillary logo and link back when photos are served from another server.",
                       "Do not undo the blur on faces and number plates or identify people.",
                       "Commercial use only to improve, train or develop products and services, or for a client (section 12)."],
    },
    "kartaview": {
        "terms": "https://kartaview.org/terms", "basis": "platform terms (last modified 2025-06-17)", "perFile": False,
        "conditions": ["Credit “© Grab and KartaView Contributors”."],
    },
}

# kind: (storage, redistribution, modification, AI analysis, game asset), obligations
ATTRIBUTE = "Name the author, the source and the licence, and say if the photo was changed."
RULES = {
    "cc0": ((True, True, True, True, True), []),
    "by": ((True, True, True, True, True), [ATTRIBUTE]),
    "by-sa": ((True, True, True, True, True), [ATTRIBUTE, "Adaptations (edited photos, textures, models derived from the photo) "
                                               "must be shared under the same licence."]),
    # The project may be used commercially one day, so NC and ND photos can only be kept for reference.
    "by-nc": ((True, False, False, False, False), [ATTRIBUTE, "Non-commercial use only."]),
    "by-nc-sa": ((True, False, False, False, False), [ATTRIBUTE, "Non-commercial use only; share alike."]),
    "by-nd": ((True, True, False, False, False), [ATTRIBUTE, "No adaptations."]),
    "by-nc-nd": ((True, False, False, False, False), [ATTRIBUTE, "Non-commercial use only; no adaptations."]),
}
URL = re.compile(r"^(?:https?:)?//creativecommons\.org/(?:licenses/([a-z-]+)/([\d.]+)|publicdomain/(zero)/([\d.]+))(?:/|$)", re.I)
NAME = re.compile(r"^CC[ -]?(?:(0|ZERO)|(BY(?:-(?:NC|ND|SA))*))(?:[ -]?([\d.]+))?(?: .*)?$", re.I)


def identify(name, url):
    """(kind, version) if name and address state the same Creative Commons licence, else None."""
    u, n = URL.match(url or ""), NAME.match((name or "").strip())
    if not u or not n:
        return None
    kind, version = ("cc0", u[4]) if u[3] else (u[1].lower(), u[2])
    if ("cc0" if n[1] else n[2].lower()) != kind or (n[3] and n[3] != version):
        return None
    return (kind, version) if kind in RULES else None


def assess(photo, restricted=()):
    """Licence record of a photo. `restricted` lists why its subject has rights of its own (artworks, people)."""
    platform, found = PLATFORMS.get(photo["provider"]), identify(photo["licenseName"], photo["licenseUrl"])
    problems = []
    if not found:
        problems.append("the licence is missing or not one this tool knows")
    if not platform:
        problems.append("the terms of the platform have not been reviewed")
    problems += [f"marked on the file page: {w}" for w in photo.get("licenseWarnings") or []]
    if problems:
        values, obligations = (False,) * 5, []
    else:
        values, obligations = RULES[found[0]]
        values, obligations = list(values), list(obligations)
        if found[0] != "cc0" and not photo["author"]:
            values[1] = values[4] = False
            problems.append("no author is given, so the photo cannot be credited")
        if photo.get("restrictions"):
            values[4] = False
            problems.append(f"other restrictions: {photo['restrictions']}")
        if restricted:
            values[4] = False
            problems += list(restricted)
        obligations += platform["conditions"] if not platform["perFile"] else []
    return {
        "name": photo["licenseName"], "url": photo["licenseUrl"], "confirmed": bool(found) and not any(
            "marked on" in p or "platform" in p for p in problems),
        "basis": platform["basis"] if platform else None, "terms": platform["terms"] if platform else None,
        "checked": CHECKED, "problems": problems, "obligations": obligations, **dict(zip(FLAGS, values)),
    }


def evidence():
    return {"checked": CHECKED, "platforms": PLATFORMS, "aiAnalysis": [CC_FAQ, CC_AI],
            "rules": {k: dict(zip(FLAGS, v[0])) for k, v in RULES.items()}}
