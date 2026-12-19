"""Small 2D geometry helpers (stdlib only). Points are (x, z) metres: x east, z south."""
import hashlib
import math
import random


def project(lat, lon, lat0, lon0):
    """Local tangent-plane projection on the WGS84 ellipsoid; good to centimetres below ~2 km."""
    a, e2 = 6378137.0, 0.00669437999014
    p = math.radians(lat0)
    w = math.sqrt(1 - e2 * math.sin(p) ** 2)
    east = math.radians(lon - lon0) * (a / w) * math.cos(p)
    north = math.radians(lat - lat0) * a * (1 - e2) / w ** 3
    return (east, -north)


def rng_for(seed, *keys):
    digest = hashlib.sha256("|".join(map(str, (seed,) + keys)).encode()).digest()
    return random.Random(int.from_bytes(digest[:8], "big"))


def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def area(ring):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in edges(ring)) / 2


def centroid(ring):
    s = area(ring)
    if abs(s) < 1e-9:
        return (sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))
    cx = cz = 0.0
    for a, b in edges(ring):
        k = a[0] * b[1] - b[0] * a[1]
        cx += (a[0] + b[0]) * k
        cz += (a[1] + b[1]) * k
    return (cx / (6 * s), cz / (6 * s))


def edges(ring):
    return [(ring[i], ring[(i + 1) % len(ring)]) for i in range(len(ring))]


def segments(line):
    return list(zip(line, line[1:]))


def clean_ring(points, tolerance=0.12):
    """Open ring with positive area, without duplicate or collinear vertices."""
    ring = []
    for p in points:
        if not ring or dist(ring[-1], p) > 0.15:
            ring.append(p)
    while len(ring) > 1 and dist(ring[0], ring[-1]) <= 0.15:
        ring.pop()
    changed = True
    while changed and len(ring) > 3:
        changed = False
        for i in range(len(ring)):
            if point_segment(ring[i], ring[i - 1], ring[(i + 1) % len(ring)])[0] < tolerance:
                ring.pop(i)
                changed = True
                break
    return ring if area(ring) > 0 else ring[::-1]


def point_segment(p, a, b):
    """(distance, parameter 0..1) from p to segment ab."""
    dx, dz = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dz * dz
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2))
    return dist(p, (a[0] + dx * t, a[1] + dz * t)), t


def point_line(p, line):
    return min(point_segment(p, a, b)[0] for a, b in segments(line))


def point_ring(p, ring):
    return min(point_segment(p, a, b)[0] for a, b in edges(ring))


def inside(p, ring):
    x, z = p
    hit = False
    for (ax, az), (bx, bz) in edges(ring):
        if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax:
            hit = not hit
    return hit


def cross_at(a, b, c, d):
    """Parameters (t on ab, u on cd) where the segments intersect, else None."""
    rx, rz, sx, sz = b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]
    den = rx * sz - rz * sx
    if abs(den) < 1e-9:
        return None
    t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den
    u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den
    return (t, u) if 0 <= t <= 1 and 0 <= u <= 1 else None


def length(line):
    return sum(dist(a, b) for a, b in segments(line))


def at(line, s):
    """(point, unit direction) at arc length s."""
    for a, b in segments(line):
        l = dist(a, b)
        if l and (s <= l or b is line[-1]):
            return lerp(a, b, min(1.0, s / l)), ((b[0] - a[0]) / l, (b[1] - a[1]) / l)
        s -= l
    a, b = line[-2], line[-1]
    l = dist(a, b) or 1
    return b, ((b[0] - a[0]) / l, (b[1] - a[1]) / l)


def locate(line, p):
    """Arc length of the point on line closest to p."""
    best, where, s = 1e18, 0.0, 0.0
    for a, b in segments(line):
        d, t = point_segment(p, a, b)
        if d < best:
            best, where = d, s + t * dist(a, b)
        s += dist(a, b)
    return where


def offset_line(line, off):
    """Shift to the right-hand side of travel (x east, z south) by off metres."""
    out = []
    for i, p in enumerate(line):
        n = []
        for a, b in ([(line[i - 1], p)] if i else []) + ([(p, line[i + 1])] if i + 1 < len(line) else []):
            l = dist(a, b) or 1
            n.append((-(b[1] - a[1]) / l, (b[0] - a[0]) / l))
        nx, nz = sum(q[0] for q in n) / len(n), sum(q[1] for q in n) / len(n)
        k = max(0.5, nx * nx + nz * nz)
        out.append((p[0] + nx / k * off, p[1] + nz / k * off))
    return out


def inset_edges(ring, insets):
    """Move each edge inwards by its own distance; None when the result is not a valid ring."""
    n = len(ring)
    moved = []
    for (a, b), d in zip(edges(ring), insets):
        l = dist(a, b)
        ix, iz = -(b[1] - a[1]) / l * d, (b[0] - a[0]) / l * d
        moved.append(((a[0] + ix, a[1] + iz), (b[0] + ix, b[1] + iz)))
    out = []
    for i in range(n):
        (a, b), (c, d) = moved[i - 1], moved[i]
        rx, rz, sx, sz = b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]
        den = rx * sz - rz * sx
        if abs(den) < 1e-3 * math.hypot(rx, rz) * math.hypot(sx, sz):
            if dist(b, c) > 0.05:
                return None
            out.append(c)
            continue
        t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den
        out.append((a[0] + rx * t, a[1] + rz * t))
    if area(out) < 0.35 * area(ring):
        return None
    for i, (a, b) in enumerate(edges(out)):
        o = edges(ring)[i]
        if (b[0] - a[0]) * (o[1][0] - o[0][0]) + (b[1] - a[1]) * (o[1][1] - o[0][1]) <= 0:
            return None
        if not (inside(a, ring) or point_ring(a, ring) < 0.05):
            return None
        for j in range(i + 2, n):
            if (j + 1) % n != i and cross_at(a, b, *edges(out)[j]):
                return None
    return out


def rounded(points, nd=2):
    return [[round(p[0], nd) + 0.0, round(p[1], nd) + 0.0] for p in points]
