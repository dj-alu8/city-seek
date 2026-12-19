"""Collect openly licensed street photos for a map and measure which buildings they cover.

  python tools/street-images/collect.py --map maps/<id> [--provider commons ...] [--offline]

Runs offline tools only; the game never calls these services. Set MAPILLARY_TOKEN to include Mapillary.
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import licenses  # noqa: E402
import match as matching  # noqa: E402
import quality  # noqa: E402
import subjects  # noqa: E402
from area import Area  # noqa: E402
from library import Library  # noqa: E402
from net import Client, NetError  # noqa: E402
from providers import PROVIDERS  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


def queries(area):
    """Landmark searches: names distinctive enough to stand alone, plus the ones listed in the map's images.json."""
    grouped = {i for g in area.hints["groups"] for i in g["buildings"]}
    own = [b["name"] for k, b in sorted(area.buildings.items()) if b["name"] and len(b["name"]) >= 4 and k not in grouped]
    return list(dict.fromkeys(f'"{q}"' for q in [*area.hints["search"], *own]))


def search(provider, area, names, log):
    """Photos inside the search area, and photos elsewhere or without position whose text names a building of the map."""
    found, seen, failed = {}, set(), []
    for p in provider.near(area):
        seen.add(p["id"])
        if p["lat"] is not None and area.distance(p["lat"], p["lon"]) <= area.search:
            found[p["id"]] = {**p, "foundBy": "position"}
    nearby = len(found)
    log(f"[street-images] {provider.name}: {nearby} by position; searching names")
    for q in queries(area):
        try:
            photos = provider.named(q)
        except (NetError, ValueError) as error:
            failed.append(q)
            log(f"[street-images] {provider.name}: search for {q!r} failed - {error}")
            continue
        for p in photos:
            if p["id"] in seen:
                continue
            seen.add(p["id"])
            if matching.by_name(p, area, names) or (p["lat"] is not None and area.distance(p["lat"], p["lon"]) <= area.search):
                found[p["id"]] = {**p, "foundBy": "name"}
    log(f"[street-images] {provider.name}: {len(found) - nearby} more by name")
    return list(found.values()), failed


def judge(photo, area, credit):
    subject = subjects.classify(photo)
    other = matching.elsewhere(photo, area)
    photo["credit"] = credit
    photo["distance"] = round(area.distance(photo["lat"], photo["lon"]), 1) if photo["lat"] is not None else None
    photo["license"] = licenses.assess(photo, subjects.restrictions(subject))
    photo["problems"] = subject + (["the text names another place"] if other else []) + quality.size_problems(photo)
    photo.update(file=None, pixels={}, duplicateOf=None)
    return photo


def download(photos, library, clients, hosts, log):
    """Local copies, where the licence allows them. Files of an earlier run are reused."""
    library.images.mkdir(parents=True, exist_ok=True)
    accepted = {k for k, c in library.corrections["photos"].items() if c.get("decision") == "accepted"}
    failed = 0
    for photo in photos:
        if not photo["license"]["allowLocalStorage"] or (photo["problems"] and photo["id"] not in accepted):
            continue
        have = next((f for f in library.images.glob(photo["id"] + ".*") if f.suffix != ".part"), None)
        if not have and photo["imageUrl"] and clients is not None:
            try:
                body, ext = clients.image(photo["imageUrl"], hosts[photo["provider"]])
            except NetError as error:
                failed += 1
                log(f"[street-images] {photo['id']}: {error}")
                continue
            have = library.images / (photo["id"] + ext)
            part = have.with_suffix(".part")
            part.write_bytes(body)
            part.replace(have)
        if have:
            photo["file"] = f"images/{have.name}"
    return failed


def collect(area, library, client, names=None, offline=False, measure=quality.measure, log=print):
    photos, state = [], {}
    earlier = {}
    for p in library.data["photos"]:
        earlier.setdefault(p["provider"], []).append(p)
    hosts = {}
    for name, cls in PROVIDERS.items():
        provider = cls(client)
        hosts[name] = provider.hosts
        why = "not selected" if names and name not in names else "offline run" if offline else provider.unavailable()
        result, status = earlier.get(name, []), "skipped"
        if not why:
            try:
                fresh, missed = search(provider, area, library.names, log)
                if missed:  # what those searches found before is still worth having
                    have = {p["id"] for p in fresh}
                    result, status = fresh + [p for p in result if p["id"] not in have], "incomplete"
                    provider.notes.append(f"{len(missed)} name searches failed, earlier results kept; run again: {', '.join(missed)}")
                else:
                    result, status = fresh, "ok"
            except (NetError, ValueError, KeyError, TypeError) as error:
                status, why = "failed", f"{type(error).__name__}: {error}"
        notes = provider.notes + ([why] if why else [])
        if why and result:
            notes.append(f"{len(result)} photos kept from an earlier run")
        if why:
            log(f"[street-images] {name}: {status} - {why}")
        state[name] = {"status": status, "photos": len(result), "notes": notes}
        photos += [judge(p, area, provider.credit) for p in result]

    failed = download(photos, library, None if offline else client, hosts, log)
    files = [p["file"].split("/")[1] for p in photos if p["file"]]
    log(f"[street-images] {len(files)} local copies; checking quality")
    pixels, warning = measure(library.images, files)
    for p in photos:
        if p["file"]:
            p["pixels"] = pixels.get(p["file"].split("/")[1], {})
            p["problems"] += quality.pixel_problems(p["pixels"])
    quality.mark_duplicates(photos, area)
    if warning:
        log(f"[street-images] {warning}")
        state["pixel checks"] = {"status": "skipped", "photos": 0, "notes": [warning]}
    if failed:
        state["downloads"] = {"status": "incomplete", "photos": 0, "notes": [f"{failed} images failed; run again to fetch them"]}
    return library.save(photos, state)


def library_for(map_folder, out=None):
    area = Area.load(Path(map_folder))
    return area, Library(Path(out) if out else ROOT / "photo-library" / area.map_id, area)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--map", required=True)
    ap.add_argument("--out", help="library folder, default photo-library/<map id>")
    ap.add_argument("--provider", action="append", choices=sorted(PROVIDERS))
    ap.add_argument("--offline", action="store_true", help="re-evaluate the stored photos without any request")
    args = ap.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
    area, library = library_for(args.map, args.out)
    report = collect(area, library, Client(), args.provider, args.offline)
    p, b = report["photos"], report["buildings"]
    print(f"[street-images] found {p['found']} photos, {p['foundInside']} of them taken within {area.radius} m")
    print(f"[street-images] usable {p['usable']} ({p['usableInside']} within {area.radius} m); status {p['byStatus']}")
    print(f"[street-images] buildings covered {b['covered']} / {b['total']} ({b['share']:.0%})")
    print(f"[street-images] report: {library.folder / 'coverage.md'}   review: python tools/street-images/review.py --map {args.map}")
    return 1 if any(s["status"] == "failed" for s in report["providers"].values()) else 0


if __name__ == "__main__":
    sys.exit(main())
