"""Street furniture. Mapped OSM features first, procedural fill-in second; nothing may block a walkway."""
import math

from geom import at, centroid, dist, inside, length, locate, point_line, point_ring, point_segment, rng_for
from roads import MAJOR, holds, on_asphalt

# Space each object needs when it is placed.
RADIUS = {"tree": 0.55, "bush": 0.6, "streetlight": 0.3, "signal": 0.3, "pedSignal": 0.25, "busStop": 1.6, "totem": 0.5,
          "youbike": 0.42, "scooter": 0.75, "bin": 0.35, "postbox": 0.7, "vending": 0.6, "utilityBox": 0.9, "roadSign": 0.25,
          "mrtExit": 3.0, "bench": 0.9, "locker": 1.1, "fountain": 0.4, "planter": 0.7, "cone": 0.3, "playground": 2.5}
# Solid core the player collides with.
COLLIDER = {"tree": 0.3, "streetlight": 0.15, "signal": 0.2, "pedSignal": 0.12, "busStop": 0.35, "totem": 0.35, "youbike": 0.4,
            "scooter": 0.42, "bin": 0.3, "postbox": 0.6, "vending": 0.55, "utilityBox": 0.7, "roadSign": 0.1, "mrtExit": 1.9,
            "bench": 0.5, "locker": 0.8, "fountain": 0.3, "planter": 0.5, "playground": 1.8, "greenGate": 1.2}
AMENITIES = {"waste_basket": "bin", "post_box": "postbox", "vending_machine": "vending", "parcel_locker": "locker",
             "drinking_water": "fountain", "bench": "bench"}


def yaw(d):
    """Rotation about +y that turns a model's +z front towards direction d."""
    return round(math.atan2(d[0], d[1]), 4)


def right(d):
    """Right-hand side of travel direction d (x east, z south)."""
    return (-d[1], d[0])


class Placer:
    def __init__(self, buildings, roads, walks, zebra, walls, reach):
        self.buildings, self.roads, self.walks, self.zebra = buildings, roads, walks, zebra
        self.walls, self.reach, self.items, self.reserved = walls, reach, [], []

    def blocked(self, p, r, walkway=0.9):
        if dist((0, 0), p) > self.reach:
            return "outside"
        for b in self.buildings:
            if not b["minHeight"] and (inside(p, b["ring"]) or point_ring(p, b["ring"]) < r + 0.15):
                return "building"
        if on_asphalt(p, self.roads, r * 0.6):
            return "road"
        if any(point_line(p, w["line"]) < r + walkway for w in self.walks):
            return "walkway"
        for c in self.zebra:
            if point_line(p, c["line"]) < r + c["width"] / 2 + 0.4 or min(dist(p, c["line"][0]), dist(p, c["line"][-1])) < r + 2.4:
                return "crossing"
        if any(dist(p, q) < r + rr for q, rr in self.reserved):
            return "reserved"
        if any(dist(p, (o["x"], o["z"])) < r + RADIUS.get(o["type"], 0.5) + 0.1 for o in self.items):
            return "object"
        if any(point_segment(p, a, b)[0] < r + 0.15 for a, b in self.walls):
            return "wall"
        return None

    def add(self, kind, p, rot=0.0, origin="procedural", force=False, nudge=0.0, walkway=0.9, **props):
        if not force:
            spots = [p]
            for ring in (1, 2, 3, 4) if nudge else ():
                spots += [(p[0] + math.cos(k * math.pi / 6) * nudge * ring / 4,
                           p[1] + math.sin(k * math.pi / 6) * nudge * ring / 4) for k in range(12)]
            p = next((q for q in spots if not self.blocked(q, RADIUS.get(kind, 0.5), walkway)), None)
            if p is None:
                return None
        item = {"type": kind, "x": round(p[0], 2), "z": round(p[1], 2), "rot": round(rot, 4), "source": origin, **props}
        self.items.append(item)
        return item


def nearest_road(p, roads, classes=None):
    pool = [r for r in roads if r["surface"] == "asphalt" and (not classes or r["class"] in classes)]
    return min(pool, key=lambda r: point_line(p, r["line"]), default=None)


def facing_road(p, roads, classes=None):
    road = nearest_road(p, roads, classes)
    if not road:
        return 0.0
    q, _ = at(road["line"], locate(road["line"], p))
    l = dist(p, q) or 1
    return yaw(((q[0] - p[0]) / l, (q[1] - p[1]) / l))


def mapped(place, osm, seed):
    """Everything OpenStreetMap already knows about."""
    roads, buildings = place.roads, place.buildings
    stations = [(p, t) for _, p, t in osm.tagged_nodes("railway") if t["railway"] == "station" and t.get("name")]
    station = min(stations, key=lambda s: dist((0, 0), s[0]), default=(None, {}))[1]
    names = {"station": station.get("name", ""), "stationEn": station.get("name:en", "")}
    for _, p, t in osm.tagged_nodes("railway"):
        if t["railway"] != "subway_entrance" or dist((0, 0), p) > place.reach:
            continue
        ref, rot = t.get("ref", ""), facing_road(p, roads, MAJOR)
        if any(b.get("metro") and point_ring(p, b["ring"]) < 8 for b in buildings):
            place.add("totem", p, rot, "osm", nudge=5, ref=ref, **names)
        elif not place.add("mrtExit", p, rot, "osm", nudge=3, ref=ref, walkway=0.3, **names):
            place.add("totem", p, rot, "osm", nudge=6, ref=ref, **names)
    for _, p, t in osm.tagged_nodes("highway"):
        if t["highway"] == "bus_stop":
            place.add("busStop", p, facing_road(p, roads, MAJOR | {"busway"}), "osm", nudge=5, walkway=0.3, name=t.get("name", "公車站"))
    for _, p, t in osm.tagged_nodes("amenity"):
        if t["amenity"] in AMENITIES and not str(t.get("level", "0")).startswith("-"):
            place.add(AMENITIES[t["amenity"]], p, facing_road(p, roads), "osm", nudge=2)
        elif t["amenity"] == "bicycle_rental":
            road = nearest_road(p, roads, MAJOR)
            if road:
                _, d = at(road["line"], locate(road["line"], p))
                for k in range(-5, 6):
                    place.add("youbike", (p[0] + d[0] * k * 0.95, p[1] + d[1] * k * 0.95), facing_road(p, roads, MAJOR), "osm", walkway=0.35)
    for _, p, t in osm.tagged_nodes("natural"):
        if t["natural"] == "tree":
            place.add("tree", p, 0, "osm", nudge=1, size=1.0, variant=0)
    for i, line, t in osm.tagged_ways("natural"):
        if t["natural"] == "tree_row":
            for k in range(int(length(line) / 7.5) + 1):
                rng = rng_for(seed, "row", i, k)
                place.add("tree", at(line, k * 7.5)[0], rng.uniform(0, 6.28), "osm", nudge=1.2, walkway=0.5,
                          size=round(rng.uniform(0.85, 1.2), 2), variant=i % 3)
    for _, line, t in osm.tagged_ways("leisure"):
        if t["leisure"] == "playground":
            place.add("playground", centroid(line[:-1]) if line[0] == line[-1] else line[0], 0, "osm", nudge=4)


def signals(place):
    """Taiwan uses horizontal heads on mast arms, standing at the kerb beside the stop line."""
    roads = place.roads

    def free(q):
        return not on_asphalt(q, roads, 0.2) and not any(inside(q, b["ring"]) for b in place.buildings)

    for r in roads:
        if r["class"] not in MAJOR:
            continue
        ahead = holds(r, place.zebra, roads)
        if not ahead:
            continue
        p, d = at(r["line"], ahead[0] + 1.0)
        n, off = right(d), r["width"] / 2 + 0.8
        for extra in (0, 0.7, 1.4, 2.2, 3):
            q = (p[0] + n[0] * (off + extra), p[1] + n[1] * (off + extra))
            if free(q):
                place.add("signal", q, yaw((-d[0], -d[1])), "osm", force=True, group=0 if abs(d[0]) < abs(d[1]) else 1,
                          arm=round(min(7.5, r["width"] * 0.5 + extra), 1))
                break
    for c in place.zebra:
        if not c["signal"]:
            continue
        for end, other in ((c["line"][0], c["line"][-1]), (c["line"][-1], c["line"][0])):
            l = dist(end, other) or 1
            d = ((other[0] - end[0]) / l, (other[1] - end[1]) / l)
            for side in (2.6, -2.6, 3.4, -3.4):
                q = (end[0] - d[0] * 0.3 - d[1] * side, end[1] - d[1] * 0.3 + d[0] * side)
                if free(q) and all(dist(q, (o["x"], o["z"])) > 1 for o in place.items) and all(point_line(q, w["line"]) > 0.8 for w in place.walks):
                    # Walkers go while the parallel traffic has green.
                    place.add("pedSignal", q, yaw(d), "osm", force=True, group=0 if abs(d[0]) < abs(d[1]) else 1)
                    break


def major_kerb(place, r, rng):
    total, kerb = length(r["line"]), r["width"] / 2
    s = rng.uniform(4, 10)
    while s < total:
        p, d = at(r["line"], s)
        n = right(d)
        place.add("streetlight", (p[0] + n[0] * (kerb + 0.7), p[1] + n[1] * (kerb + 0.7)), yaw((-n[0], -n[1])), tall=True)
        s += 26
    s, off = rng.uniform(9, 16), kerb + 1.45
    while s < total - 8:
        p, d = at(r["line"], s)
        n = right(d)
        kind = rng.choice(["scooters", "scooters", "scooters", "utilityBox", "planter", "planter", "bench", "tree"])
        if kind != "scooters":
            extra = {"tree": {"size": round(rng.uniform(0.75, 1), 2), "variant": rng.randrange(3)}, "utilityBox": {"art": rng.randrange(4)}}.get(kind, {})
            place.add(kind, (p[0] + n[0] * off, p[1] + n[1] * off), yaw(n), **extra)
            s += rng.uniform(6, 12)
            continue
        count, bay = rng.randint(6, 10), []
        for k in range(count):
            b, _ = at(r["line"], min(total, s + k * 0.95))
            q = (b[0] + n[0] * off, b[1] + n[1] * off)
            if not place.blocked(q, 0.45, 0.8):
                bay.append(q)
        if len(bay) >= 4:
            place.items.append({"type": "motoBay", "x": round((bay[0][0] + bay[-1][0]) / 2, 2), "z": round((bay[0][1] + bay[-1][1]) / 2, 2),
                                "rot": yaw(n), "source": "procedural", "length": round(dist(bay[0], bay[-1]) + 0.95, 2)})
            for q in bay:
                if rng.random() < 0.84:
                    place.add("scooter", q, yaw((-n[0], -n[1])) + rng.uniform(-0.12, 0.12), force=True, color=rng.randrange(8))
        s += count * 0.95 + rng.uniform(5, 14)


def alley_side(place, r, rng):
    total, side = length(r["line"]), rng.choice((-1, 1))
    s = rng.uniform(4, 9)
    while s < total - 4:
        _, d = at(r["line"], s)
        n = (right(d)[0] * side, right(d)[1] * side)
        count = rng.randint(3, 7)
        for k in range(count):
            b, _ = at(r["line"], min(total, s + k * 0.95))
            off = r["width"] / 2 + 0.95
            q = (b[0] + n[0] * off, b[1] + n[1] * off)
            if not place.blocked(q, 0.45):
                place.add("scooter", q, yaw((-n[0], -n[1])) + rng.uniform(-0.1, 0.1), force=True, color=rng.randrange(8))
        s += count * 0.95 + rng.uniform(4, 10)
        b, _ = at(r["line"], min(total, s))
        off = r["width"] / 2 + 0.6
        place.add(rng.choice(["planter", "streetlight", "planter", "cone"]), (b[0] + n[0] * off, b[1] + n[1] * off), yaw((-n[0], -n[1])))
        if rng.random() < 0.4:
            side = -side


def fill(place, osm, seed):
    named = set()
    for r in place.roads:
        total, rng = length(r["line"]), rng_for(seed, r["id"], "kerb")
        if r["class"] in MAJOR and r["oneway"] and total > 12:
            major_kerb(place, r, rng)
        elif r["surface"] == "asphalt" and r["class"] not in MAJOR and r["class"] != "busway" and total > 14:
            alley_side(place, r, rng)
        if r["name"] and r["name"] not in named and total > 10:
            for s in (total - 3, 3, total / 2):
                p, d = at(r["line"], s)
                n, off = right(d), r["width"] / 2 + 0.5
                if place.add("roadSign", (p[0] + n[0] * off, p[1] + n[1] * off), yaw((-d[0], -d[1])), "osm", nudge=2.5, walkway=0.4, name=r["name"]):
                    named.add(r["name"])
                    break
    for i, line, t in osm.tagged_ways("leisure"):
        if t["leisure"] != "park" or line[0] != line[-1]:
            continue
        ring, rng = line[:-1], rng_for(seed, "park", i)
        xs, zs = [p[0] for p in ring], [p[1] for p in ring]
        for _ in range(int((max(xs) - min(xs)) * (max(zs) - min(zs)) / 45)):
            p = (rng.uniform(min(xs), max(xs)), rng.uniform(min(zs), max(zs)))
            kind, rot, size, look = rng.choice(["tree", "tree", "bush", "bench", "bush"]), rng.uniform(0, 6.28), round(rng.uniform(0.9, 1.35), 2), rng.randrange(3)
            if not inside(p, ring) or point_ring(p, ring) < 1.5:
                continue
            if kind != "tree":
                place.add(kind, p, rot, walkway=1.2)
            elif all(dist(p, (o["x"], o["z"])) > 4.5 for o in place.items if o["type"] == "tree"):
                place.add("tree", p, rot, walkway=1.2, size=size, variant=look)


def generate(osm, buildings, roads, walks, zebra, walls, spawn, overrides, seed, reach):
    place = Placer(buildings, roads, walks, zebra, walls, reach)
    place.reserved.append((spawn, 1.5))
    for entry in overrides.get("add", []):
        o = dict(entry)
        place.add(o.pop("type"), (o.pop("x"), o.pop("z")), o.pop("rot", 0.0), "manual", force=True, **o)
    mapped(place, osm, seed)
    signals(place)
    fill(place, osm, seed)
    return [o for o in place.items if not any(
        o["type"] == q["type"] and dist((o["x"], o["z"]), (q["x"], q["z"])) < q.get("within", 1) for q in overrides.get("remove", []))]
