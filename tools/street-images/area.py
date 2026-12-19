"""The part of a map package the photo tools need, in the map's own metres (x east, z south)."""
import json
import math
import sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1]
for folder in ("map-generator", "image-analysis"):
    sys.path.insert(0, str(TOOLS / folder))
from geom import centroid, inside, point_ring, project  # noqa: E402

SECTORS = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")


def compass(x, z):
    return math.degrees(math.atan2(x, -z)) % 360


class Area:
    """radius: where coverage is measured. search: a bit wider, since photos of the edge are taken from outside it."""

    def __init__(self, map_id, lat, lon, radius, margin, buildings, roads, hints=None):
        self.map_id, self.lat, self.lon, self.radius, self.search = map_id, lat, lon, radius, radius + margin
        self.origin, self.volumes, self.roads = {"lat": lat, "lon": lon}, buildings, roads
        self.hints = {"search": [], "aliases": {}, "groups": [], "elsewhere": [], "magneticDeclination": 0, **(hints or {})}
        #: One entry per real building; a building modelled in several volumes counts once.
        self.buildings = {}
        for f in buildings:
            p, ring = f["properties"], [tuple(v) for v in f["geometry"]["coordinates"][0][:-1]]
            b = self.buildings.setdefault(p["parent"] or p["id"], {"name": None, "rings": []})
            b["rings"].append(ring)
            if p.get("name") and (b["name"] is None or p["id"] == (p["parent"] or p["id"])):
                b["name"] = p["name"]
        for b in self.buildings.values():
            b["distance"] = self.away((0, 0), b)
            b["center"] = centroid(max(b["rings"], key=len))
            b["counted"] = b["distance"] <= radius
        named = {*self.hints["aliases"], *(i for g in self.hints["groups"] for i in g["buildings"])}
        if named - set(self.buildings):
            raise ValueError(f"images.json names buildings that are not on the map: {sorted(named - set(self.buildings))}")

    @classmethod
    def load(cls, folder):
        def read(name):
            return json.loads((folder / name).read_text("utf-8"))
        meta, hints = read("metadata.json"), folder / "images.json"
        return cls(meta["id"], meta["origin"]["lat"], meta["origin"]["lon"], meta["radius"], meta["margin"],
                   read("buildings.geojson")["features"], read("roads.geojson")["features"],
                   json.loads(hints.read_text("utf-8")) if hints.exists() else None)

    def point(self, lat, lon):
        return project(lat, lon, self.lat, self.lon)

    def distance(self, lat, lon):
        return math.hypot(*self.point(lat, lon))

    @staticmethod
    def away(p, building):
        """Distance from a point to the building's footprint, 0 inside it."""
        return 0.0 if any(inside(p, r) for r in building["rings"]) else min(point_ring(p, r) for r in building["rings"])
