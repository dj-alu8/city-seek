"""Index raw OSM elements in local coordinates."""
from geom import dist, project


def number(value, default=None):
    try:
        return float(str(value).split(";")[0].replace("m", "").strip())
    except ValueError:
        return default


class Osm:
    def __init__(self, elements, lat0, lon0):
        self.nodes, self.ways, self.relations = {}, {}, {}
        for e in elements:
            if e["type"] == "node":
                self.nodes[e["id"]] = (project(e["lat"], e["lon"], lat0, lon0), e.get("tags", {}))
        for e in elements:
            if e["type"] == "way":
                points = [self.nodes[n][0] for n in e.get("nodes", []) if n in self.nodes]
                if len(points) > 1:
                    self.ways[e["id"]] = (points, e.get("tags", {}))
            elif e["type"] == "relation":
                self.relations[e["id"]] = (e.get("members", []), e.get("tags", {}))

    def tagged_nodes(self, key):
        return [(i, p, t) for i, (p, t) in sorted(self.nodes.items()) if key in t]

    def tagged_ways(self, key):
        return [(i, p, t) for i, (p, t) in sorted(self.ways.items()) if key in t]

    def outer_ring(self, relation_id):
        """Join outer members of a multipolygon; None when incomplete."""
        lines = [list(self.ways[m["ref"]][0]) for m in self.relations[relation_id][0]
                 if m["type"] == "way" and m.get("role") in ("outer", "") and m["ref"] in self.ways]
        if not lines:
            return None
        ring = lines.pop(0)
        while lines and dist(ring[0], ring[-1]) > 0.01:
            for i, line in enumerate(lines):
                if dist(line[0], ring[-1]) < 0.01:
                    ring += lines.pop(i)[1:]
                    break
                if dist(line[-1], ring[-1]) < 0.01:
                    ring += lines.pop(i)[::-1][1:]
                    break
            else:
                return None
        return ring if dist(ring[0], ring[-1]) < 0.01 else None
