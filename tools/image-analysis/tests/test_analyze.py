import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import analyze as ia  # noqa: E402
from validate import check  # noqa: E402

ORIGIN = {"lat": 25.0, "lon": 121.0}


def building(i, x, z):
    ring = [[x, z], [x + 10, z], [x + 10, z + 10], [x, z + 10], [x, z]]
    return {"geometry": {"coordinates": [ring]}, "properties": {"id": i, "parent": None}}


BUILDINGS = [building("way/near", 20, -5), building("way/behind", 40, -5), building("way/north", -5, -40)]


class ImageAnalysis(unittest.TestCase):
    def test_example_is_valid_and_covers_every_item(self):
        data = json.loads((ia.HERE / "examples/example-1.jpg.analysis.json").read_text("utf-8"))
        check(data, ia.SCHEMA, ia.SCHEMA)
        self.assertEqual(set(data["observations"]), set(ia.SCHEMA["properties"]["observations"]["properties"]))
        self.assertEqual(len(data["observations"]), 14)

    def test_schema_rejects_bad_data(self):
        for seen in ({"buildingColor": {"value": "red", "confidence": 1}}, {"floorCount": {"value": 3, "confidence": 2}}, {"nonsense": {}},
                     {"arcade": {"value": "yes", "confidence": 1}},
                     {"facade": {"value": {"sides": {"0": {"wall": "grey"}}}, "confidence": 1}}, {"parts": {"value": [{"kind": "logo", "edge": 0, "at": 0}], "confidence": 1}}, {"floorCount": {"value": True, "confidence": 1}}):
            with self.assertRaises(ValueError):
                check({"photoId": "a", "observations": seen}, ia.SCHEMA, ia.SCHEMA)

    def test_heading_picks_the_nearest_facade(self):
        photo = {"id": "a", "lat": 25.0, "lon": 121.0, "heading": 90}
        self.assertEqual(ia.match(photo, BUILDINGS, ORIGIN), "way/near")
        self.assertEqual(ia.match({**photo, "heading": 0}, BUILDINGS, ORIGIN), "way/north")
        self.assertIsNone(ia.match({**photo, "heading": 225}, BUILDINGS, ORIGIN))

    def test_explicit_id_wins(self):
        self.assertEqual(ia.match({"id": "a", "lat": 25.0, "lon": 121.0, "heading": 90, "buildingId": "way/x"}, BUILDINGS, ORIGIN), "way/x")

    def test_best_confidence_wins_and_weak_guesses_are_dropped(self):
        class Fake:
            def analyze(self, photo, folder):
                c = {"a": 0.6, "b": 0.9, "c": 0.2}[photo["id"]]
                return [{"photoId": photo["id"], "observations": {"buildingColor": {"value": f"#{photo['id'] * 6}", "confidence": c}}}]

        photos = [{"id": i, "buildingId": "way/near" if i != "c" else "way/north"} for i in "abc"]
        out = ia.analyze(photos, Path("."), Fake(), BUILDINGS, ORIGIN, log=lambda *_: None)
        self.assertEqual(out["buildings"]["way/near"]["wallColor"]["value"], "#bbbbbb")
        self.assertNotIn("way/north", out["buildings"])

    def test_notes_credit_every_photo_used(self):
        class Fake:
            def analyze(self, photo, folder):
                return [{"photoId": photo["id"], "basedOn": ["b"], "observations": {"buildingColor": {"value": "#aabbcc", "confidence": 1}}}] if photo["id"] == "a" else []

        photos = [{"id": "a", "buildingId": "way/near", "author": "Someone", "license": "CC BY 4.0"}, {"id": "b"}]
        out = ia.analyze(photos, Path("."), Fake(), BUILDINGS, ORIGIN)
        self.assertEqual(out["buildings"]["way/near"]["wallColor"]["note"], "photo a (Someone, CC BY 4.0); b")
        with self.assertRaises(ValueError):
            ia.analyze(photos[:1], Path("."), Fake(), BUILDINGS, ORIGIN)


if __name__ == "__main__":
    unittest.main()
