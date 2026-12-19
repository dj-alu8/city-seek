"""Building volumes: parts, layers, heights and which edges face a street."""
from geom import area, centroid, clean_ring, dist, edges, inset_edges, inside, point_line, point_ring
from osm import number

GROUND_HEIGHT = 4.0
FLOOR_HEIGHT = 3.3
ARCADE_DEPTH = 3.0


def source(value, origin, note=None):
    out = {"value": value, "source": origin}
    if note:
        out["note"] = note
    return out


def collect(osm, reach):
    found = []
    candidates = [("way", i, p, t) for i, p, t in osm.tagged_ways("building")]
    candidates += [("way", i, p, t) for i, p, t in osm.tagged_ways("building:part") if "building" not in t]
    for i, (_, t) in sorted(osm.relations.items()):
        if "building" in t:
            ring = osm.outer_ring(i)
            if ring:
                candidates.append(("relation", i, ring, t))
    for kind, i, points, tags in candidates:
        if tags.get("building") in ("no", "roof") or tags.get("location") == "underground" or number(tags.get("layer"), 0) < 0:
            continue
        ring = clean_ring(points)
        if len(ring) < 3 or area(ring) < 6:
            continue
        if min(dist((0, 0), p) for p in ring) > reach:
            continue
        found.append({"id": f"{kind}/{i}", "ring": ring, "tags": tags, "part": "building" not in tags, "parent": None})
    outlines = [b for b in found if not b["part"]]
    result = []
    covered = {}
    for b in found:
        if not b["part"]:
            continue
        c = centroid(b["ring"])
        parents = [o for o in outlines if inside(c, o["ring"])]
        if parents:
            parent = min(parents, key=lambda o: area(o["ring"]))
            b["parent"] = parent["id"]
            covered[parent["id"]] = covered.get(parent["id"], 0) + area(b["ring"])
    for b in found:
        # Parts replace an outline only when they really describe it; nested parts may exceed 100 %.
        if not b["part"] and covered.get(b["id"], 0) >= 0.5 * area(b["ring"]):
            continue
        if b["part"] and b["parent"] and covered[b["parent"]] < 0.5 * area(next(o for o in outlines if o["id"] == b["parent"])["ring"]):
            continue
        b["parentTags"] = next((o["tags"] for o in outlines if o["id"] == b["parent"]), {})
        result.append(b)
    return result


def measure(b, rng):
    """Floors and height, with where each number came from."""
    tags = b["tags"]
    levels, height = number(tags.get("building:levels")), number(tags.get("height"))
    if levels:
        b["floors"] = source(int(max(1, levels)), "osm")
    elif height:
        b["floors"] = source(max(1, round((height - GROUND_HEIGHT) / FLOOR_HEIGHT) + 1), "osm", "derived from height")
    else:
        size = area(b["ring"])
        floors = 1 if size < 30 else rng.choice([4, 5, 5, 6, 7]) if size < 450 else rng.choice([8, 10, 12])
        b["floors"] = source(floors, "procedural", "OSM has no level or height tag")
    floors = b["floors"]["value"]
    b["height"] = source(height, "osm") if height else source(
        round(GROUND_HEIGHT + (floors - 1) * FLOOR_HEIGHT, 2), b["floors"]["source"], "derived from floors")
    b["minHeight"] = number(tags.get("min_height")) or (4.5 if number(tags.get("layer"), 0) > 0 else 0)
    if b["minHeight"]:
        b["height"]["value"] = max(b["height"]["value"], b["minHeight"] + 3.5)


def facades(b, all_buildings, roads):
    """Per edge: 'major' or 'minor' street, 'open', or 'blind' against a neighbour."""
    near = [o for o in all_buildings if o is not b and dist(centroid(o["ring"]), centroid(b["ring"])) < 110]
    out = []
    for a, c in edges(b["ring"]):
        l = dist(a, c)
        nx, nz = (c[1] - a[1]) / l, -(c[0] - a[0]) / l
        mx, mz = (a[0] + c[0]) / 2, (a[1] + c[1]) / 2
        kind = "open"
        for step in range(1, 33):
            p = (mx + nx * step / 2, mz + nz * step / 2)
            if any(inside(p, o["ring"]) for o in near):
                if step <= 5:
                    kind = "blind"
                break
            road = next((r for r in roads if r["surface"] == "asphalt" and point_line(p, r["line"]) < r["width"] / 2), None)
            if road:
                kind = "major" if road["class"] in ("primary", "secondary") or road["class"] == "busway" else "minor"
                if kind == "major" or step <= 12:
                    break
                kind = "open"
                break
        out.append(kind)
    b["facades"] = out


def arcade(b, enabled):
    """Recess the ground floor behind a covered walkway along major streets (騎樓)."""
    b["ground"] = b["ring"]
    b["arcade"] = False
    if not enabled or b["minHeight"] or b["floors"]["value"] < 3:
        return
    insets = [ARCADE_DEPTH if f == "major" and dist(a, c) > 5 else 0.0 for f, (a, c) in zip(b["facades"], edges(b["ring"]))]
    if not any(insets):
        return
    ring = inset_edges(b["ring"], insets)
    if ring and all(point_ring(p, b["ring"]) < 12 for p in ring):
        b["ground"], b["arcade"] = ring, True
