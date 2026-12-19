"""Assemble, validate and write a map package."""
import json
import math
from collections import deque
from pathlib import Path

import appearance
import buildings as bld
import objects
import roads as rds
from geom import area, at, clean_ring, cross_at, dist, inside, length, point_ring, point_segment, rounded, segments
from osm import Osm, number

SCHEMA_VERSION = 1
PLAYER_RADIUS = 0.35
AREAS = {("leisure", "park"): "park", ("leisure", "playground"): "playground", ("leisure", "pitch"): "pitch", ("landuse", "grass"): "grass",
         ("natural", "water"): "water", ("landuse", "construction"): "construction", ("amenity", "university"): "campus",
         ("amenity", "school"): "campus", ("amenity", "parking"): "parking"}


def read(path, default):
    path = Path(path) if path else None
    return json.loads(path.read_text("utf-8")) if path and path.exists() else default


def areas(osm, reach):
    out = []
    shapes = [("way", i, line, tags) for i, (line, tags) in sorted(osm.ways.items())]
    shapes += [("relation", i, osm.outer_ring(i), tags) for i, (_, tags) in sorted(osm.relations.items())]
    for prefix, i, line, tags in shapes:
        if not line:
            continue
        kind = next((v for (k, w), v in AREAS.items() if tags.get(k) == w), None)
        if not kind and tags.get("highway") == "pedestrian" and tags.get("area") == "yes":
            kind = "plaza"
        near = min(point_segment((0, 0), a, b)[0] for a, b in segments(line)) < reach or inside((0, 0), line)
        if kind and dist(line[0], line[-1]) < 0.01 and near and number(tags.get("layer"), 0) >= 0:
            ring = clean_ring(line)
            if len(ring) > 2:
                out.append({"id": f"{prefix}/{i}", "kind": kind, "ring": ring, "name": tags.get("name"), "source": "osm"})
    return sorted(out, key=lambda a: -area(a["ring"]))


def medians(osm, roads, reach):
    """Planted strips under tree rows that stand between two carriageways."""
    out = []
    for i, line, tags in osm.tagged_ways("natural"):
        if tags["natural"] != "tree_row":
            continue
        total, run, s = length(line), [], 0.0
        while s <= total + 2:
            p, d = at(line, min(s, total))
            kerb = [next((k * 0.25 for k in range(1, 49) if rds.on_asphalt((p[0] - d[1] * side * k * 0.25, p[1] + d[0] * side * k * 0.25), roads)), 0)
                    for side in (1, -1)]
            ok = all(k > 0.3 for k in kerb) and dist((0, 0), p) < reach and s <= total
            if ok:
                l, r = (max(0.1, k - 0.5) for k in kerb)
                run.append(((p[0] - d[1] * l, p[1] + d[0] * l), (p[0] + d[1] * r, p[1] - d[0] * r)))
            elif len(run) > 1:
                out.append({"id": f"way/{i}/median", "kind": "median", "ring": clean_ring([a for a, _ in run] + [b for _, b in run][::-1]),
                            "name": None, "source": "procedural"})
            if not ok:
                run = []
            s += 2
    return out


def wall_segments(osm, roads, walks, buildings, reach):
    """Boundary walls, opened wherever a mapped path or gate passes through."""
    gates = [p for _, p, t in osm.tagged_nodes("barrier") if t["barrier"] in ("gate", "entrance", "lift_gate", "bollard")]
    gates += [p for _, p, _ in osm.tagged_nodes("entrance") if not any(point_ring(p, b["ring"]) < 1 for b in buildings)]
    paths = [r["line"] for r in roads] + [w["line"] for w in walks]
    out = []
    for i, line, tags in osm.tagged_ways("barrier"):
        if tags["barrier"] not in ("wall", "fence", "retaining_wall", "hedge"):
            continue
        for a, b in segments(line):
            l = dist(a, b)
            if l < 0.3 or point_segment((0, 0), a, b)[0] > reach:
                continue
            gaps = []
            for path in paths:
                for p, q in segments(path):
                    hit = cross_at(a, b, p, q)
                    if hit:
                        gaps.append((hit[0] * l - 2.2, hit[0] * l + 2.2))
            for g in gates:
                d, t = point_segment(g, a, b)
                if d < 1.2:
                    gaps.append((t * l - 2.2, t * l + 2.2))
            s = 0.0
            for g0, g1 in sorted(gaps) + [(l, l)]:
                if g0 - s > 0.5:
                    p0 = (a[0] + (b[0] - a[0]) * s / l, a[1] + (b[1] - a[1]) * s / l)
                    p1 = (a[0] + (b[0] - a[0]) * g0 / l, a[1] + (b[1] - a[1]) * g0 / l)
                    if not any(inside(((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2), x["ring"]) for x in buildings):
                        out.append({"line": [p0, p1], "id": f"way/{i}", "kind": tags["barrier"]})
                s = max(s, g1)
    return out


def reachability(buildings, walls, items, spawn, radius, cell=0.5):
    """Flood fill of everything a player can walk to: (number of free cells, reached cells)."""
    n, m, blocked = int(radius / cell), PLAYER_RADIUS, set()

    def mark(points, pad, test):
        xs, zs = [p[0] for p in points], [p[1] for p in points]
        for i in range(max(-n, math.floor((min(xs) - pad) / cell)), min(n, math.ceil((max(xs) + pad) / cell)) + 1):
            for j in range(max(-n, math.floor((min(zs) - pad) / cell)), min(n, math.ceil((max(zs) + pad) / cell)) + 1):
                if (i, j) not in blocked and test((i * cell, j * cell)):
                    blocked.add((i, j))

    for b in buildings:
        if not b["minHeight"]:
            ring = b["ground"]
            mark(ring, m, lambda p: inside(p, ring) or point_ring(p, ring) < m)
    for w in walls:
        a, b = w["line"]
        mark((a, b), 1, lambda p: point_segment(p, a, b)[0] < m + 0.15)
    for o in items:
        r, q = objects.COLLIDER.get(o["type"]), (o["x"], o["z"])
        if r:
            mark([q], r + m, lambda p: dist(p, q) < r + m)
    start = (round(spawn[0] / cell), round(spawn[1] / cell))
    if start in blocked:
        raise ValueError("spawn point is inside an obstacle")
    seen, queue = {start}, deque([start])
    while queue:
        i, j = queue.popleft()
        for k in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
            if k not in seen and k not in blocked and math.hypot(*k) * cell < radius - 1:
                seen.add(k)
                queue.append(k)
    free = sum(1 for i in range(-n, n + 1) for j in range(-n, n + 1) if math.hypot(i, j) * cell < radius - 1 and (i, j) not in blocked)
    return free, seen


def check_events(events, reached):
    def near(x, z, r):
        k, c = int(r / 0.5) + 1, (round(x / 0.5), round(z / 0.5))
        return any((c[0] + i, c[1] + j) in reached for i in range(-k, k + 1) for j in range(-k, k + 1) if math.hypot(i, j) * 0.5 <= r)

    problems = [f"event '{e['id']}' cannot be reached on foot" for e in events["interactables"] + events["npcs"]
                if not near(e["x"], e["z"], e.get("radius", 1.5))]
    problems += [f"npc '{n['id']}' path point {p} is blocked" for n in events["npcs"] for p in n.get("path", []) if not near(p[0], p[1], 0.75)]
    if problems:
        raise ValueError("; ".join(problems))


def feature(geometry, coordinates, properties):
    return {"type": "Feature", "geometry": {"type": geometry, "coordinates": coordinates}, "properties": properties}


def polygon(ring, properties):
    pts = rounded(ring)
    return feature("Polygon", [pts + [pts[0]]], properties)


def prepare_buildings(osm, overrides, seed, reach):
    entrances = [p for _, p, t in osm.tagged_nodes("railway") if t["railway"] == "subway_entrance"]
    volumes = bld.collect(osm, reach)
    for b in volumes:
        manual = {**overrides.get(b["parent"], {}), **overrides.get(b["id"], {})}
        bld.measure(b, appearance.rng_for(seed, b["id"], "levels"))
        if "floors" in manual and not b["part"]:
            b["floors"] = bld.source(manual["floors"]["value"], "manual", manual["floors"].get("note"))
            b["height"] = bld.source(round(bld.GROUND_HEIGHT + (b["floors"]["value"] - 1) * bld.FLOOR_HEIGHT, 2), "manual", "derived from floors")
        b["ground"] = b["ring"]
        b["metro"] = b["tags"].get("building") in ("transportation", "train_station") and any(point_ring(p, b["ring"]) < 6 for p in entrances)
        if "height" in manual:
            b["height"] = bld.source(manual["height"]["value"], "manual", manual["height"].get("note"))
        b["wantArcade"] = manual.get("arcade", {}).get("value")
    return volumes


def build_package(raw, config, out_dir, photo=None, log=print):
    out_dir = Path(out_dir)
    overrides = read(out_dir / "overrides.json", {})
    seed, radius = config["seed"], config["radius"]
    reach = radius + config.get("margin", 60)
    osm = Osm(raw["elements"], config["lat"], config["lon"])

    volumes = prepare_buildings(osm, overrides.get("buildings", {}), seed, reach)
    roads, walks = rds.collect(osm, volumes, reach)
    for b in volumes:
        bld.facades(b, volumes, roads)
        style, _ = appearance.style_of(b)
        bld.arcade(b, b["wantArcade"] if b["wantArcade"] is not None else style in ("walkup", "tower", "office", "hotel"))
    zebra = rds.crossings(osm, roads, walks, reach)
    pois = [(i, p, t) for i, (p, t) in sorted(osm.nodes.items())
            if ("shop" in t or "amenity" in t) and not str(t.get("level", "0")).startswith("-")]
    looks = appearance.build(volumes, pois, seed, (photo or {}).get("buildings", {}), overrides.get("buildings", {}))
    walls = wall_segments(osm, roads, walks, volumes, reach)
    spawn = tuple(config["spawn"][:2])
    items = objects.generate(osm, volumes, roads, walks, zebra, [tuple(w["line"]) for w in walls], spawn,
                             overrides.get("objects", {}), seed, reach)
    ground = areas(osm, reach) + medians(osm, roads, reach)
    for a in overrides.get("areas", []):
        ground.append({"id": a["id"], "kind": a["kind"], "ring": [tuple(p) for p in a["ring"]], "name": a.get("name"), "source": "manual"})

    free, reached = reachability(volumes, walls, items, spawn, radius)
    ratio = len(reached) / free
    if ratio < 0.6:
        raise ValueError(f"only {ratio:.0%} of open ground is reachable from the spawn point")
    events = read(out_dir / "events.json", {"npcs": [], "interactables": []})
    check_events(events, reached)

    lines = [feature("LineString", rounded(r["line"]), {
        "kind": "road", "id": r["id"], "class": r["class"], "name": r["name"], "width": r["width"], "widthSource": r["widthSource"],
        "surface": r["surface"], "source": "osm"}) for r in roads]
    lines += [feature("LineString", rounded(w["line"]), {"kind": "path", "id": w["id"], "class": w["class"], "width": 2.2, "source": "osm"})
              for w in walks if not w["crossing"]]
    lines += [feature("LineString", rounded(w["line"]), {"kind": "wall", "id": w["id"], "class": w["kind"], "source": "osm"}) for w in walls]
    lines += [feature("LineString", rounded(m["line"]), {
        "kind": "marking", "type": m["type"], "width": m["width"], "color": m["color"],
        "source": "osm" if m["type"] == "zebra" else "procedural"}) for m in rds.markings(roads, zebra, reach)]
    lines += [polygon(a["ring"], {"kind": "area", "id": a["id"], "type": a["kind"], "name": a["name"], "source": a["source"]}) for a in ground]

    entrances = [p for _, p, t in osm.tagged_nodes("railway") if t["railway"] == "subway_entrance"]
    houses, counts = [], {}
    for b in volumes:
        props = {"id": b["id"], "parent": b["parent"], "name": b["tags"].get("name") or b["parentTags"].get("name"),
                 "floors": b["floors"], "height": b["height"], "minHeight": b["minHeight"], "facades": b["facades"],
                 "arcade": b["arcade"], "metro": b["metro"], "source": "osm"}
        if b["metro"]:
            props["entrance"] = rounded([min(entrances, key=lambda p: point_ring(p, b["ring"]))])[0]
        if b["arcade"]:
            props["ground"] = rounded(b["ground"])
        houses.append(polygon(b["ring"], props))
        counts[b["floors"]["source"]] = counts.get(b["floors"]["source"], 0) + 1

    local = {"type": "FeatureCollection", "crs": {"type": "name", "properties": {"name": "local-metres:x-east,z-south"}}}
    metadata = {
        "schemaVersion": SCHEMA_VERSION, "id": config["id"], "name": config["name"], "dataKind": config["dataKind"],
        "origin": {"lat": config["lat"], "lon": config["lon"]}, "radius": radius, "margin": reach - radius, "seed": seed,
        "spawn": {"x": spawn[0], "z": spawn[1], "facing": config["spawn"][2] if len(config["spawn"]) > 2 else 0,
                  "quarter": config.get("quarter", 0)},
        "startTime": config.get("startTime", 15.5), "attribution": config["attribution"],
        "osm": {"source": raw["source"], "timestamp": raw["timestamp"]},
        "stats": {"volumes": len(volumes), "roads": len(roads), "objects": len(items), "floorSources": dict(sorted(counts.items())),
                  "walkableRatio": round(ratio, 3)},
    }
    output = {
        "metadata.json": metadata,
        "roads.geojson": {**local, "features": lines},
        "buildings.geojson": {**local, "features": houses},
        "appearance.json": {"buildings": looks},
        "objects.json": {"objects": items, "colliders": objects.COLLIDER,
                         "traffic": [{**t, "line": rounded(t["line"])} for t in rds.traffic(roads, zebra)]},
    }
    out_dir.mkdir(parents=True, exist_ok=True)

    def write(name, data, pretty):
        text = json.dumps(data, ensure_ascii=False, indent=2 if pretty else None, separators=None if pretty else (",", ":"))
        (out_dir / name).write_text(text + "\n", "utf-8", newline="\n")

    for name, data in output.items():
        write(name, data, name == "metadata.json")
    # Hand-written files are created once and never overwritten.
    for name, empty in (("overrides.json", {"buildings": {}, "objects": {"add": [], "remove": []}, "areas": []}), ("events.json", events)):
        if not (out_dir / name).exists():
            write(name, empty, True)
    log(f"[package] {config['id']}: {metadata['stats']}")
    return output
