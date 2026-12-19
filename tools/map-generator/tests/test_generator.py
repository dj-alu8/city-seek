import contextlib
import io
import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import appearance  # noqa: E402
import buildings as bld  # noqa: E402
import fetch_osm  # noqa: E402
import make_test_block as block  # noqa: E402
from geom import clean_ring, inset_edges, project, rng_for  # noqa: E402
from osm import Osm  # noqa: E402
from package import build_package  # noqa: E402

FILES = ["metadata.json", "roads.geojson", "buildings.geojson", "appearance.json", "objects.json"]


def square(x, z, size):
    return [(x, z), (x + size, z), (x + size, z + size), (x, z + size), (x, z)]


class FakeOsm:
    relations = {}

    def __init__(self, ways):
        self.ways = ways

    def tagged_ways(self, key):
        return [(i, p, t) for i, (p, t) in sorted(self.ways.items()) if key in t]


def generate(folder, photo=None, log=lambda *_: None):
    raw = {"source": "test", "timestamp": None, "elements": block.elements()}
    with contextlib.redirect_stdout(io.StringIO()):
        return build_package(raw, block.CONFIG, folder, photo, log)


class Geometry(unittest.TestCase):
    def test_projection_matches_geodesic_distance(self):
        # One degree of latitude at 25°N is 110,773.2 m and of longitude 100,949.7 m (WGS84 series expansion).
        x, z = project(25.001, 121.001, 25.0, 121.0)
        self.assertAlmostEqual(x, 100.9497, delta=0.02)
        self.assertAlmostEqual(-z, 110.7732, delta=0.02)

    def test_inset_moves_only_the_requested_edge(self):
        ring = clean_ring(square(0, 0, 10))
        out = inset_edges(ring, [3, 0, 0, 0])
        self.assertEqual(sorted(round(p[1]) for p in out), [3, 3, 10, 10])


class Buildings(unittest.TestCase):
    def test_underground_is_skipped_and_parts_replace_the_outline(self):
        osm = FakeOsm({1: (square(0, 0, 20), {"building": "yes", "building:levels": "9"}),
                       2: (square(0, 0, 15), {"building:part": "yes", "building:levels": "4"}),
                       3: (square(40, 0, 20), {"building": "yes", "layer": "-1"}),
                       4: (square(80, 0, 20), {"building": "yes"}),
                       5: (square(81, 1, 4), {"building:part": "yes"}),
                       6: (square(0, 40, 10), {"building": "yes", "layer": "1"})})
        found = {b["id"]: b for b in bld.collect(osm, 200)}
        self.assertEqual(set(found), {"way/2", "way/4", "way/6"})
        self.assertEqual(found["way/2"]["parent"], "way/1")
        bld.measure(found["way/6"], rng_for("s", 1))
        self.assertGreater(found["way/6"]["minHeight"], 3)

    def test_height_records_its_origin(self):
        b = {"ring": square(0, 0, 10)[:-1], "tags": {"building:levels": "5"}}
        bld.measure(b, rng_for("s", 1))
        self.assertEqual((b["floors"]["value"], b["floors"]["source"]), (5, "osm"))
        b = {"ring": square(0, 0, 10)[:-1], "tags": {}}
        bld.measure(b, rng_for("s", 1))
        self.assertEqual(b["floors"]["source"], "procedural")


class Precedence(unittest.TestCase):
    def test_manual_beats_photo_beats_osm(self):
        look = {"wallColor": {"value": "#111111", "source": "osm"}}
        appearance.merge(look, {"wallColor": {"value": "#222222", "confidence": 0.8}}, "photo")
        self.assertEqual(look["wallColor"], {"value": "#222222", "source": "photo", "confidence": 0.8})
        appearance.merge(look, {"wallColor": "#333333"}, "manual")
        appearance.merge(look, {"wallColor": "#444444"}, "photo")
        self.assertEqual((look["wallColor"]["value"], look["wallColor"]["source"]), ("#333333", "manual"))

    def test_unknown_field_is_an_error(self):
        with self.assertRaises(ValueError):
            appearance.merge({}, {"wallColour": "#fff"}, "manual")


class Fetch(unittest.TestCase):
    def test_retries_then_falls_back_then_caches(self):
        calls, waits = [], []
        answer = {"elements": [{"type": "node", "id": 1, "lat": 25.0, "lon": 121.0}]}

        def get(url, *args, **kwargs):
            calls.append(url)
            if "api.openstreetmap.org" not in url:
                raise OSError("HTTP 502")
            return answer

        with tempfile.TemporaryDirectory() as d:
            args = dict(get=get, sleep=waits.append, log=lambda *_: None)
            first = fetch_osm.fetch(25.0, 121.0, 100, Path(d), False, **args)
            self.assertEqual(len(first["elements"]), 1)
            self.assertGreater(len(calls), 2)
            self.assertEqual(waits, sorted(waits))
            n = len(calls)
            self.assertEqual(fetch_osm.fetch(25.0, 121.0, 100, Path(d), False, **args)["elements"], first["elements"])
            self.assertEqual(len(calls), n)

    def test_total_failure_never_invents_data(self):
        def get(*_, **__):
            raise OSError("offline")

        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(fetch_osm.FetchError):
                fetch_osm.fetch(25.0, 121.0, 100, Path(d), False, get=get, sleep=lambda _: None, log=lambda *_: None)
            self.assertEqual(list(Path(d).glob("*.json")), [])


class Package(unittest.TestCase):
    def test_two_runs_are_identical_and_manual_files_survive(self):
        with tempfile.TemporaryDirectory() as d:
            a, b = Path(d) / "a", Path(d) / "b"
            generate(a)
            mine = '{"buildings": {}, "objects": {"add": [], "remove": []}, "areas": []}   '
            (a / "overrides.json").write_text(mine, "utf-8")
            before = {f: (a / f).read_bytes() for f in FILES}
            generate(a)
            generate(b)
            for f in FILES:
                self.assertEqual(before[f], (a / f).read_bytes(), f)
                self.assertEqual(before[f], (b / f).read_bytes(), f)
            self.assertEqual((a / "overrides.json").read_text("utf-8"), mine)

    def test_photo_and_manual_layers_reach_the_output(self):
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d)
            first = next(iter(generate(folder)["appearance.json"]["buildings"]))
            (folder / "overrides.json").write_text(json.dumps(
                {"buildings": {first: {"wallColor": {"value": "#abcdef", "note": "seen"}, "floors": {"value": 3}}}}), "utf-8")
            photo = {"buildings": {first: {"wallColor": {"value": "#000000"}, "balcony": {"value": 0.9, "confidence": 0.7}}}}
            out = generate(folder, photo)
            look = out["appearance.json"]["buildings"][first]
            self.assertEqual(look["wallColor"], {"value": "#abcdef", "source": "manual", "note": "seen"})
            self.assertEqual(look["balcony"]["source"], "photo")
            props = next(f["properties"] for f in out["buildings.geojson"]["features"] if f["properties"]["id"] == first)
            self.assertEqual((props["floors"]["value"], props["floors"]["source"]), (3, "manual"))

    def test_unreachable_event_is_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d)
            generate(folder)
            (folder / "events.json").write_text(json.dumps({"npcs": [], "interactables": [{"id": "x", "x": -55, "z": -17, "radius": 1}]}), "utf-8")
            with self.assertRaises(ValueError):
                generate(folder)

    def test_objects_stay_clear_of_buildings_and_roads(self):
        with tempfile.TemporaryDirectory() as d:
            out = generate(Path(d))
        osm = Osm(block.elements(), 0, 0)
        self.assertTrue(osm.tagged_ways("building"))
        from geom import inside, point_line
        rings = [f["geometry"]["coordinates"][0][:-1] for f in out["buildings.geojson"]["features"]]
        roads = [f for f in out["roads.geojson"]["features"] if f["properties"]["kind"] == "road"]
        self.assertEqual(len(roads), 2)
        self.assertGreater(len(out["objects.json"]["objects"]), 20)
        for o in out["objects.json"]["objects"]:
            p = (o["x"], o["z"])
            self.assertFalse(any(inside(p, r) for r in rings), o)
            self.assertTrue(all(point_line(p, f["geometry"]["coordinates"]) >= f["properties"]["width"] / 2 - 0.02 for f in roads), o)
            self.assertFalse(math.isnan(o["rot"]))


if __name__ == "__main__":
    unittest.main()
