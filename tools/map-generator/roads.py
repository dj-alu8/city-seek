"""Road surfaces, junction-aware markings, crossings, stop lines and traffic lanes."""
import math

from geom import at, cross_at, dist, edges, length, locate, offset_line, point_line, point_segment, segments
from osm import number

LANE = 3.2
ASPHALT = {"primary", "secondary", "tertiary", "residential", "unclassified", "service", "busway", "living_street", "trunk"}
MAJOR = {"primary", "secondary", "tertiary", "trunk"}
DEFAULT_WIDTH = {"primary": 13, "secondary": 13, "trunk": 13, "tertiary": 9, "residential": 6, "unclassified": 5.5,
                 "living_street": 5, "service": 4.5, "busway": 3.6, "pedestrian": 5, "footway": 2.2}


def is_surface(tags):
    return (tags.get("tunnel") in (None, "no", "building_passage") and tags.get("indoor") != "yes"
            and number(tags.get("layer"), 0) >= 0 and (number(tags.get("level"), 0) or 0) >= 0)


def collect(osm, buildings, reach):
    roads, walks = [], []
    for i, line, tags in osm.tagged_ways("highway"):
        kind = tags["highway"]
        if kind not in DEFAULT_WIDTH and kind != "cycleway":
            continue
        if not is_surface(tags) or point_line((0, 0), line) > reach:
            continue
        base = {"id": f"way/{i}", "class": kind, "name": tags.get("name"), "line": line, "tags": tags}
        if kind in ASPHALT or (kind == "pedestrian" and tags.get("area") != "yes"):
            lanes = int(number(tags.get("lanes"), 0) or 0)
            width, origin = number(tags.get("width")), "osm"
            if not width:
                width, origin = (lanes * LANE + 0.8, "osm") if lanes else (DEFAULT_WIDTH[kind], "procedural")
            if kind not in MAJOR and kind != "busway":
                gap = min((building_gap(line, b["ground"]) for b in buildings if not b["minHeight"]), default=99)
                width = max(2.6, min(width, 2 * gap - 0.6))
            roads.append({**base, "lanes": lanes, "width": round(width, 2), "widthSource": origin,
                          "oneway": tags.get("oneway") == "yes",
                          "surface": "asphalt" if kind in ASPHALT else "paving"})
        else:
            walks.append({**base, "crossing": kind == "cycleway" and "crossing" in tags or tags.get("footway") == "crossing"})
    return roads, walks


def building_gap(line, ring):
    best = 1e9
    for a, b in segments(line):
        for c, d in edges(ring):
            if cross_at(a, b, c, d):
                return 0
            best = min(best, point_segment(a, c, d)[0], point_segment(b, c, d)[0],
                       point_segment(c, a, b)[0], point_segment(d, a, b)[0])
            if best == 0:
                return 0
    return best


def on_asphalt(p, roads, margin=0.0, skip=None):
    return any(r is not skip and r["surface"] == "asphalt" and point_line(p, r["line"]) < r["width"] / 2 + margin for r in roads)


def in_junction(p, direction, road, roads):
    """True where another carriageway crosses at an angle, so lane paint must stop."""
    for r in roads:
        if r is road or r["surface"] != "asphalt":
            continue
        if r["class"] == "service" and road["class"] in MAJOR:
            continue
        for a, b in segments(r["line"]):
            l = dist(a, b)
            if l and point_segment(p, a, b)[0] < r["width"] / 2:
                if abs(direction[0] * (b[0] - a[0]) / l + direction[1] * (b[1] - a[1]) / l) < 0.82:
                    return True
    return False


def crossings(osm, roads, walks, reach):
    """Zebra crossings: [line, width, signal, source]. Mapped ways first, then lone nodes."""
    out = []
    lights = [p for _, p, t in osm.tagged_nodes("highway") if t["highway"] == "crossing" and "signals" in str(t.get("crossing"))]
    for w in walks:
        if w["crossing"]:
            signal = "signals" in str(w["tags"].get("crossing")) or any(point_line(p, w["line"]) < 1.2 for p in lights)
            out.append({"line": w["line"], "width": 4.0, "signal": signal, "id": w["id"]})
    for i, p, tags in osm.tagged_nodes("highway"):
        if tags["highway"] != "crossing" or tags.get("crossing") == "unmarked" or dist((0, 0), p) > reach:
            continue
        if any(point_line(p, c["line"]) < 2 for c in out):
            continue
        road = min((r for r in roads if r["surface"] == "asphalt"), key=lambda r: point_line(p, r["line"]), default=None)
        if not road or point_line(p, road["line"]) > 1:
            continue
        _, d = at(road["line"], locate(road["line"], p))
        h = road["width"] / 2 + 0.3
        out.append({"line": [(p[0] - d[1] * h, p[1] + d[0] * h), (p[0] + d[1] * h, p[1] - d[0] * h)], "width": 3.0,
                    "signal": "signals" in str(tags.get("crossing")), "id": f"node/{i}"})
    return out


def chains(roads):
    """Join one-way major carriageways into continuous driving lines."""
    pool = [r for r in roads if r["oneway"] and (r["class"] in MAJOR or r["class"] == "busway") and length(r["line"]) > 1]
    used, out = set(), []

    def turn(a, b):
        u, v = at(a["line"], length(a["line"]))[1], at(b["line"], 0)[1]
        return math.acos(max(-1, min(1, u[0] * v[0] + u[1] * v[1])))

    def nxt(r):
        c = [(turn(r, o), o["id"], o) for o in pool if o is not r and dist(r["line"][-1], o["line"][0]) < 0.05]
        c = [q for q in c if q[0] < 0.6]
        return min(c)[2] if c else None

    following = {r["id"]: nxt(r) for r in pool}
    targets = {o["id"] for o in following.values() if o}
    for r in sorted(pool, key=lambda r: (r["id"] in targets, r["id"])):
        if r["id"] in used:
            continue
        chain = []
        while r and r["id"] not in used:
            used.add(r["id"])
            chain.append(r)
            r = following[r["id"]]
        line = list(chain[0]["line"])
        for c in chain[1:]:
            line += c["line"][1:]
        if length(line) > 60:
            out.append({"line": line, "roads": chain, "lanes": max(1, min(c["lanes"] or 1 for c in chain)), "class": chain[0]["class"]})
    return out


def stops(road, zebra):
    """Arc lengths where a driving line first reaches each signalised crossing."""
    found = []
    s0 = 0.0
    for a, b in segments(road["line"]):
        for c in zebra:
            if not c["signal"]:
                continue
            for p, q in segments(c["line"]):
                hit = cross_at(a, b, p, q)
                if hit:
                    sin = abs((b[0] - a[0]) * (q[1] - p[1]) - (b[1] - a[1]) * (q[0] - p[0])) / (dist(a, b) * dist(p, q) or 1)
                    if sin > 0.5:
                        found.append(s0 + hit[0] * dist(a, b) - (c["width"] / 2) / sin)
        s0 += dist(a, b)
    return sorted(found)


def holds(road, zebra, roads):
    """Stops that guard a junction ahead; the crossing on the far side of a junction is not one of them."""
    line, total = road["line"], length(road["line"])

    def junction(s0, s1):
        s = max(0.0, s0)
        while s <= min(total, s1):
            if in_junction(*at(line, s), road, roads):
                return True
            s += 2
        return False

    return [s for s in stops(road, zebra) if s > 8 and junction(s + 3, s + 30) and not junction(s - 18, s - 2)]


def markings(roads, zebra, reach):
    out = []

    def paint(kind, points, width, color="white"):
        if min(dist((0, 0), p) for p in points) <= reach:
            out.append({"type": kind, "line": points, "width": width, "color": color})

    for r in roads:
        if r["surface"] != "asphalt":
            continue
        line, total, w = r["line"], length(r["line"]), r["width"]
        minor = r["class"] not in MAJOR and r["class"] != "busway"
        ahead = [] if minor else [s - 0.8 for s in holds(r, zebra, roads)]
        crossing_at = [locate(line, at(c["line"], length(c["line"]) / 2)[0]) for c in zebra
                       if any(cross_at(a, b, p, q) for a, b in segments(line) for p, q in segments(c["line"]))]

        def clear(s, p, d):
            if in_junction(p, d, r, roads) or any(abs(s - c) < 3.2 for c in crossing_at):
                return False
            return not any(hold - 5.6 < s < hold + 4 for hold in ahead)

        def run(kind, off, width, color, dash=None, gap=0.0):
            s, start = 0.0, None
            step = 0.5
            shifted = offset_line(line, off)
            k = length(shifted) / total if total else 1
            begin = None
            while s <= total + 1e-6:
                p, d = at(shifted, s * k)
                ok = clear(s, p, d) and (not dash or (s % (dash + gap)) < dash)
                if ok and begin is None:
                    begin = s
                if begin is not None and (not ok or s + step > total):
                    if s - begin > 0.9:
                        n = max(1, int((s - begin) / 6))
                        paint(kind, [at(shifted, (begin + (s - begin) * i / n) * k)[0] for i in range(n + 1)], width, color)
                    begin = None
                s += step

        if not minor:
            left, right = -w / 2 + 0.35, w / 2 - 0.35
            lanes = max(1, r["lanes"])
            run("edge", right, 0.12, "white")
            if r["oneway"]:
                run("median", left, 0.14, "yellow")
            for i in range(1, lanes):
                run("lane", -w / 2 + 0.4 + (w - 0.8) * i / lanes, 0.12, "white", 4.0, 6.0)
            for hold in ahead:
                p, d = at(line, hold)
                n = (-d[1], d[0])
                for s, width in ((hold, 0.4), (hold - 5.2, 0.4)):
                    q, _ = at(line, s)
                    paint("stop", [(q[0] + n[0] * left, q[1] + n[1] * left), (q[0] + n[0] * right, q[1] + n[1] * right)], width)
                for i in range(lanes):
                    off = -w / 2 + 0.4 + (w - 0.8) * (i + 0.5) / lanes
                    q, d2 = at(line, hold - 2.6)
                    c = (q[0] + n[0] * off, q[1] + n[1] * off)
                    out.append({"type": "moto-box", "line": [c, (c[0] + d2[0], c[1] + d2[1])], "width": 2.6, "color": "white"})
                    q, d2 = at(line, max(1, hold - 13))
                    c = (q[0] + n[0] * off, q[1] + n[1] * off)
                    turn = "right" if i == lanes - 1 and lanes > 1 else "straight"
                    out.append({"type": f"arrow-{turn}", "line": [c, (c[0] + d2[0], c[1] + d2[1])], "width": 1.6, "color": "white"})
        else:
            side = r["tags"].get("sidewalk")
            if side in ("left", "right") and w > 4:
                off = (w / 2 - 0.75) * (1 if side == "right" else -1)
                run("green-walk", off, 1.3, "green")
            elif w > 3.4:
                for off in (-w / 2 + 0.25, w / 2 - 0.25):
                    run("edge", off, 0.1, "white")
            if r["class"] in ("residential", "unclassified", "service") and total > 25 and r["name"]:
                q, d = at(line, min(10, total / 2))
                if not in_junction(q, d, r, roads):
                    out.append({"type": "slow", "line": [q, (q[0] + d[0], q[1] + d[1])], "width": 2.0, "color": "white"})
    for c in zebra:
        total = length(c["line"])
        s = 0.3
        while s < total:
            p, d = at(c["line"], s)
            road = min((r for r in roads if r["surface"] == "asphalt"), key=lambda r: point_line(p, r["line"]) - r["width"] / 2)
            if point_line(p, road["line"]) < road["width"] / 2 - 0.15:
                _, rd = at(road["line"], locate(road["line"], p))
                # Bars run with the traffic, stretched so the crossing keeps its walking width.
                k = c["width"] / 2 / max(0.5, abs(rd[0] * -d[1] + rd[1] * d[0]))
                paint("zebra", [(p[0] - rd[0] * k, p[1] - rd[1] * k), (p[0] + rd[0] * k, p[1] + rd[1] * k)], 0.45)
            s += 0.95
    return out


def traffic(roads, zebra):
    result = []
    for i, c in enumerate(chains(roads)):
        _, d = at(c["line"], length(c["line"]) / 2)
        group = 0 if abs(d[0]) < abs(d[1]) else 1
        spread = min(r["width"] for r in c["roads"]) - 0.8
        # One hold per junction: crossings closer than 60 m belong to the same one.
        hold = []
        for s in stops(c, zebra):
            if not hold or s - hold[-1] > 60:
                hold.append(s)
        for lane in range(c["lanes"]):
            off = -spread / 2 + spread * (lane + 0.5) / c["lanes"]
            result.append({"id": f"lane-{i}-{lane}", "line": offset_line(c["line"], off), "stops": [round(s - 1.0, 2) for s in hold],
                           "group": group, "bus": c["class"] == "busway"})
    return result
