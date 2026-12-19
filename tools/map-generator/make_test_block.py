"""Build maps/test-block from invented elements. It is NOT a real place and is labelled dataKind: test.

It runs through exactly the same pipeline as a real map, which keeps the engine and the generator honest.
"""
import math
import sys
from pathlib import Path

from package import build_package

ROOT = Path(__file__).resolve().parents[2]
CONFIG = {"id": "test-block", "name": {"zh": "測試街區", "en": "Test block"}, "lat": 0.0, "lon": 0.0, "radius": 60, "margin": 40,
          "seed": "test-block-1", "spawn": [0, 9, 0], "startTime": 17.6, "dataKind": "test",
          "attribution": "虛構測試資料，不是真實地點"}


def elements():
    out, ids = [], iter(range(1, 10000))

    def node(x, z, **tags):
        i = next(ids)
        # Inverse of geom.project at the equator.
        out.append({"type": "node", "id": i, "lon": math.degrees(x / 6378137.0),
                    "lat": math.degrees(-z / (6378137.0 * (1 - 0.00669437999014))), "tags": {k.replace("__", ":"): v for k, v in tags.items()}})
        return i

    def way(points, **tags):
        nodes = [node(*p) for p in points]
        if tags.pop("closed", False):
            nodes.append(nodes[0])
        out.append({"type": "way", "id": next(ids), "nodes": nodes, "tags": {k.replace("__", ":"): v for k, v in tags.items()}})

    def house(x, z, w, d, levels, kind="apartments", **tags):
        way([(x, z), (x + w, z), (x + w, z + d), (x, z + d)], closed=True, building=kind, building__levels=str(levels), **tags)

    way([(-110, 0), (110, 0)], highway="residential", name="測試路", width="7")
    way([(20, -110), (20, 110)], highway="residential", name="樣本街", width="6")
    way([(-110, 6), (14, 6)], highway="footway")
    way([(-110, -6), (14, -6)], highway="footway")
    for k, (w, levels, kind) in enumerate([(14, 4, "apartments"), (12, 5, "apartments"), (16, 7, "commercial"), (12, 4, "apartments")]):
        house(-62 + k * 18, -24, w, 14, levels, kind)
    for k, levels in enumerate([5, 4, 3]):
        house(28, -60 + k * 18, 13, 14, levels)
    house(30, 12, 16, 12, 2, "school", name="測試小學")
    way([(-50, 12), (10, 12), (10, 48), (-50, 48)], closed=True, leisure="park", name="測試公園")
    way([(-36, 24), (-20, 22), (-16, 34), (-32, 38)], closed=True, natural="water")
    way([(-46, 14), (6, 14)], natural="tree_row")
    node(-39, -10, shop="convenience")
    node(-52, -10, amenity="cafe")
    return out


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    build_package({"source": "synthetic test data", "timestamp": None, "elements": elements()}, CONFIG, ROOT / "maps" / "test-block")
