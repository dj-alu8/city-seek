import http.client
import io
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import collect  # noqa: E402
import licenses  # noqa: E402
import match as matching  # noqa: E402
import quality  # noqa: E402
import review  # noqa: E402
import subjects  # noqa: E402
from area import Area  # noqa: E402
from library import Library  # noqa: E402
from net import Client, NetError  # noqa: E402
from providers import commons  # noqa: E402
from providers.base import ImageProvider, photo  # noqa: E402
from providers.commons import CommonsProvider, taken  # noqa: E402
from providers.kartaview import KartaViewProvider  # noqa: E402
from providers.mapillary import MapillaryProvider  # noqa: E402

LAT, LON = 10.0, 20.0
M = 1 / 110600  # one metre in degrees of latitude, close enough here
JPEG = b"\xff\xd8\xff" + b"0" * 50
BY_SA = {"licenseName": "CC BY-SA 4.0", "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/"}


def building(key, x, z, name=None, parent=None, size=10):
    ring = [[x, z], [x + size, z], [x + size, z + size], [x, z + size], [x, z]]
    return {"properties": {"id": key, "parent": parent, "name": name}, "geometry": {"type": "Polygon", "coordinates": [ring]}}


def make_area(**hints):
    road = {"properties": {"kind": "road", "name": "Main Street", "width": 6}, "geometry": {"type": "LineString", "coordinates": [[-90, 0], [90, 0]]}}
    return Area("toy", LAT, LON, 100, 50, [
        building("way/1", -5, -40, "North Tower"), building("way/2", 30, -5, "Library"), building("way/2b", 32, -3, parent="way/2", size=4),
        building("way/3", -60, 20), building("way/4", 120, 0, "Far House")], [road], hints)


def shot(key="1", x=0, z=0, **fields):
    base = {"title": "View", "author": "A", "lat": LAT - z * M, "lon": LON + x * M / 0.985, "width": 2000, "height": 1500,
            "imageUrl": "https://img.example/a.jpg", "sourceUrl": "https://example/" + key, **BY_SA}
    return photo("commons", key, **{**base, **fields})


def judged(area, *shots):
    return [collect.judge(s, area, None) for s in shots]


class Response(io.BytesIO):
    def __init__(self, body, url="https://img.example/a.jpg"):
        super().__init__(body)
        self.url = url

    def geturl(self):
        return self.url


class FakeClient:
    """Answers by URL; no test in this file reaches the network."""
    def __init__(self, answers=None):
        self.answers, self.calls = answers or {}, []

    def json(self, url, params=None, post=False, secret=None):
        self.calls.append((url, params, secret))
        answer = self.answers[url]
        return answer(params) if callable(answer) else answer

    def image(self, url, hosts):
        self.calls.append((url, None, None))
        return JPEG, ".jpg"


class Net(unittest.TestCase):
    def client(self, *answers):
        self.requests, self.waits, queue = [], [], list(answers)

        def opener(request):
            self.requests.append(request)
            answer = queue.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return answer
        return Client(opener, self.waits.append)

    def test_retries_server_errors_and_respects_retry_after(self):
        busy = urllib.error.HTTPError("u", 429, "", {"Retry-After": "7"}, None)
        self.assertEqual(self.client(busy, Response(b"{}")).json("https://api.example/x"), {})
        self.assertEqual(self.waits[0], 7)
        with self.assertRaises(NetError):
            self.client(urllib.error.HTTPError("u", 403, "", {}, None)).json("https://api.example/x")
        self.assertEqual(len(self.requests), 1)

    def test_secret_is_not_forwarded_or_reported(self):
        client = self.client(urllib.error.HTTPError("u", 401, "", {}, None))
        with self.assertRaises(NetError) as caught:
            client.json("https://api.example/x", secret="OAuth hidden")
        self.assertEqual(self.requests[0].unredirected_hdrs["Authorization"], "OAuth hidden")
        self.assertNotIn("Authorization", self.requests[0].headers)
        self.assertNotIn("hidden", str(caught.exception))

    def test_images_come_from_known_hosts_and_are_images(self):
        self.assertEqual(self.client(Response(JPEG)).image("https://img.example/a.jpg", ("example",))[1], ".jpg")
        for url, answer in (("http://img.example/a", Response(JPEG)), ("https://example.evil/a", Response(JPEG)),
                            ("https://img.example/a", Response(JPEG, "https://evil.test/a")), ("https://img.example/a", Response(b"<html>"))):
            with self.assertRaises(NetError):
                self.client(answer).image(url, ("img.example",))


class Licences(unittest.TestCase):
    def flags(self, **fields):
        record = licenses.assess(shot(**fields))
        return [record[f] for f in licenses.FLAGS]

    def test_rules(self):
        cc = "https://creativecommons.org/"
        self.assertEqual(self.flags(), [True] * 5)
        self.assertEqual(self.flags(licenseName="CC0", licenseUrl="http://creativecommons.org/publicdomain/zero/1.0/deed.en", author=None), [True] * 5)
        self.assertEqual(self.flags(licenseName="CC BY-NC 2.0", licenseUrl=cc + "licenses/by-nc/2.0/"), [True, False, False, False, False])
        self.assertEqual(self.flags(licenseName="CC BY-ND 2.0", licenseUrl=cc + "licenses/by-nd/2.0/"), [True, True, False, False, False])

    def test_doubt_means_no(self):
        for fields in ({"licenseName": None}, {"licenseUrl": None}, {"licenseName": "Attribution"}, {"licenseName": "CC BY 4.0"},
                       {"licenseName": "CC BY-SA 3.0"}, {"licenseUrl": "https://evil.test/licenses/by-sa/4.0/"}, {"licenseWarnings": ["Deletion requests"]}):
            self.assertEqual(self.flags(**fields), [False] * 5, fields)
        self.assertEqual(licenses.assess({**shot(), "provider": "new"})["allowLocalStorage"], False)

    def test_missing_author_and_rights_in_the_subject(self):
        self.assertEqual(self.flags(author=None), [True, False, True, True, False])
        record = licenses.assess(shot(), subjects.restrictions(subjects.classify(shot(categories=["Statues in X"]))))
        self.assertTrue(record["allowLocalStorage"])
        self.assertFalse(record["allowGameAsset"])


class Providers(unittest.TestCase):
    def test_commons_merges_portions_and_reads_metadata(self):
        page = {"pageid": 5, "title": "File:North Tower.jpg"}
        info = {"url": "https://upload.wikimedia.org/a.jpg", "mime": "image/jpeg", "width": 400, "height": 300, "sha1": "x",
                "extmetadata": {"Artist": {"value": "<a href='x'>Ann &amp; Bo</a>"}, "LicenseShortName": {"value": "CC0"},
                                "DateTimeOriginal": {"value": "Taken on&nbsp;3 June 2019"}},
                "metadata": [{"name": "GPSImgDirection", "value": "900/10"}, {"name": "GPSImgDirectionRef", "value": "M"}]}
        portions = [
            {"continue": {"c": "1"}, "query": {"pages": [{**page, "categories": [{"title": "Category:A"}]}]}},
            {"query": {"pages": [{**page, "imageinfo": [info], "coordinates": [{"lat": 1, "lon": 2, "type": "camera"}],
                                  "categories": [{"title": "Category:Deletion requests May", "hidden": True}]}]}}]
        client = FakeClient({"https://commons.wikimedia.org/w/api.php": lambda params: portions[1 if "c" in params else 0]})
        got = CommonsProvider(client).near(make_area())[0]
        self.assertEqual((got["title"], got["author"], got["capturedAt"], got["heading"], got["headingSource"], got["lat"]),
                         ("North Tower", "Ann & Bo", "2019-06-03", 90, "exif-magnetic", 1))
        self.assertEqual((got["categories"], got["licenseWarnings"]), (["A"], ["Deletion requests May"]))

    def test_dates(self):
        self.assertEqual([taken(v) for v in ("2018:04:23 11:18:48", "2018", "<b>unknown</b>", None)], ["2018-04-23T11:18:48", "2018", None, None])

    def test_mapillary_needs_a_token_and_keeps_it_out_of_the_url(self):
        image = {"id": "9", "captured_at": 1600000000000, "compass_angle": 10, "computed_compass_angle": 20, "creator": {"username": "u"},
                 "geometry": {"coordinates": [LON, LAT]}, "thumb_2048_url": "https://x.fbcdn.net/a"}
        client = FakeClient({"https://graph.mapillary.com/images": {"data": [image]}})
        with mock.patch.dict(os.environ, {"MAPILLARY_TOKEN": ""}):
            self.assertIn("MAPILLARY_TOKEN", MapillaryProvider(client).unavailable())
        with mock.patch.dict(os.environ, {"MAPILLARY_TOKEN": "secret"}):
            got = MapillaryProvider(client).near(make_area())[0]
        self.assertEqual((got["heading"], got["headingSource"], got["capturedAt"]), (20, "computed", "2020-09-13T12:26:40Z"))
        self.assertNotIn("secret", str(client.calls[0][:2]))

    def test_kartaview_measures_distance_itself(self):
        row = {"id": "1", "lat": LAT, "lng": LON, "sequence_id": "7", "sequence_index": "2", "username": "u", "projection": "SPHERE"}
        client = FakeClient({"https://api.kartaview.org/1.0/list/nearby-photos/": {"currentPageItems": [row, {**row, "id": "2", "lat": LAT + 300 * M}]},
                             "https://api.kartaview.org/2.0/photo/1": {"result": {"data": {"heading": "75", "imageProcUrl": "https://cdn.kartaview.org/a"}}}})
        provider = KartaViewProvider(client)
        got = provider.near(make_area())
        self.assertEqual([(p["id"], p["panorama"], p["heading"]) for p in got], [("kartaview-1", True, 75)])
        self.assertIn("1 photos lie outside", provider.notes[0])


class Matching(unittest.TestCase):
    def best(self, area, **fields):
        found = matching.match(shot(**fields), area, matching.names_of(area))
        return (found[0]["id"], found[0]["confidence"], found[0]["method"]) if found else None

    def test_direction_and_names(self):
        area = make_area()
        self.assertEqual(self.best(area, heading=2, headingSource="exif-true"), ("way/1", 0.7, "viewing direction"))
        self.assertEqual(self.best(area, heading=90, headingSource="exif-true")[0], "way/2")
        self.assertEqual(self.best(area, title="north tower at night")[:2], ("way/1", 0.85))
        self.assertEqual(self.best(area, title="North Tower", heading=0, headingSource="exif-true")[1], 0.95)
        self.assertEqual(self.best(area, title="Northern Towers")[2], "nearby")

    def test_text_outranks_a_contradicting_direction(self):
        found = matching.match(shot(title="North Tower", heading=90), make_area(), matching.names_of(make_area()))
        self.assertEqual([m["id"] for m in found if m["confidence"] >= matching.COUNTS], ["way/1"])

    def test_closeness_alone_never_counts(self):
        self.assertLess(self.best(make_area())[1], matching.COUNTS)
        self.assertLess(self.best(make_area(), x=35, heading=0)[1], matching.COUNTS)  # position inside a building

    def test_short_names_need_context(self):
        self.assertNotEqual(self.best(make_area(groups=[{"context": ["Tech College"], "buildings": ["way/2"]}]), title="Library", x=-80, z=-80), "way/2")
        area = make_area(groups=[{"context": ["Tech College"], "buildings": ["way/2"]}])
        self.assertEqual(self.best(area, title="Library of the Tech College")[0], "way/2")
        self.assertIsNone(self.best(area, title="Library", lat=None, lon=None))

    def test_wrong_position_and_panorama(self):
        self.assertIsNone(self.best(make_area(), title="North Tower", x=2000))
        seen = matching.match(shot(panorama=True, heading=0), make_area(), {})
        self.assertEqual({m["id"] for m in seen if m["confidence"] >= matching.COUNTS}, {"way/1", "way/2"})

    def test_magnetic_direction_is_corrected(self):
        area = make_area(magneticDeclination=-10)
        self.assertEqual(matching.true_heading(shot(heading=5, headingSource="exif-magnetic"), area), 355)
        self.assertEqual(matching.true_heading(shot(heading=5, headingSource="exif-true"), area), 5)


class Quality(unittest.TestCase):
    def test_problems(self):
        self.assertEqual(quality.size_problems(shot(width=640, height=480)), ["too small"])
        self.assertEqual(quality.size_problems(shot(mime="image/gif")), ["file type image/gif"])
        self.assertEqual(quality.pixel_problems({"sharpness": 3, "brightness": 10}), ["blurred", "too dark"])

    def test_duplicates_keep_the_better_photo_in_any_order(self):
        area = make_area()
        for order in (1, -1):
            photos = judged(area, shot("a", width=900, height=600), shot("b", width=4000, height=3000), shot("c"))
            photos[0]["pixels"], photos[1]["pixels"], photos[2]["pixels"] = ({"hash": h} for h in ("00ff", "00fe", "ffff0000ffff0000"))
            quality.mark_duplicates(photos[::order], area)
            self.assertEqual([p["duplicateOf"] for p in photos], ["commons-b", None, None])

    def test_missing_browser_is_reported(self):
        def run(*args, **kwargs):
            raise FileNotFoundError
        self.assertIn("skipped", quality.measure(Path("."), ["a.jpg"], run)[1])


class FakeProvider(ImageProvider):
    name, hosts = "commons", ("img.example",)
    photos, fail = [], False

    def near(self, area):
        if self.fail:
            raise NetError("down")
        return [dict(p) for p in self.photos]


class Rules(unittest.TestCase):
    def test_a_busy_search_is_retried_and_never_means_no_photos(self):
        busy, waits = {"error": {"code": "cirrussearch-too-busy-error"}}, []
        answers = [busy, {"query": {"search": []}}]
        client = FakeClient({commons.API: lambda params: answers.pop(0)})
        client.sleep = waits.append
        self.assertEqual(CommonsProvider(client).named("X"), [])
        self.assertEqual(waits, [5])
        client.answers = {commons.API: busy}
        with self.assertRaises(ValueError):
            CommonsProvider(client).named("X")

    def test_parked_scooters_do_not_reject_a_street_view(self):
        self.assertEqual(subjects.classify(shot(title="Shop front", categories=["Parked motor scooters in X", "Windows in X"])), [])
        self.assertEqual(subjects.classify(shot(title="Motor scooter")), ["vehicle"])

    def test_hints_must_name_buildings_of_the_map(self):
        with self.assertRaises(ValueError):
            make_area(aliases={"way/999": ["Nowhere"]})


class Pipeline(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.area, self.folder = make_area(), Path(temp.name) / "lib"
        patch = mock.patch.object(collect, "PROVIDERS", {"commons": FakeProvider})
        patch.start()
        self.addCleanup(patch.stop)
        FakeProvider.fail = False
        FakeProvider.photos = [shot("n", heading=0, headingSource="exif-true"), shot("e", title="Office", licenseName="Attribution"),
                               shot("s", title="Statue"), shot("far", z=120, title="Alley")]

    def run_it(self, **kwargs):
        self.client = FakeClient()
        return collect.collect(self.area, Library(self.folder, self.area), self.client, measure=lambda f, n: ({}, None), log=lambda *_: None, **kwargs)

    def test_report_counts(self):
        r = self.run_it()
        p = r["photos"]
        self.assertEqual((p["found"], p["foundInside"], p["foundInMargin"], p["usable"], p["usableInside"]), (4, 3, 1, 2, 1))
        self.assertEqual(p["byStatus"], {"rejected": 1, "unlicensed": 1, "usable": 2})
        self.assertEqual((r["buildings"]["total"], r["buildings"]["covered"]), (3, 1))
        self.assertEqual([m["id"] for m in r["buildings"]["missingList"]], ["way/2", "way/3"])
        self.assertIn("1 / 3（33%", (self.folder / "coverage.md").read_text("utf-8"))

    def test_only_licensed_photos_are_stored_and_nothing_is_an_asset_by_itself(self):
        self.run_it()
        self.assertEqual(sorted(f.name for f in (self.folder / "images").iterdir()), ["commons-far.jpg", "commons-n.jpg"])
        self.assertEqual(json.loads((self.folder / "game-assets.json").read_text("utf-8")), [])
        self.assertEqual(json.loads((self.folder / "manifest.json").read_text("utf-8"))[1]["buildingId"], "way/1")

    def test_a_failed_name_search_keeps_the_earlier_photos(self):
        self.run_it()
        FakeProvider.photos = FakeProvider.photos[:1]
        with mock.patch.object(FakeProvider, "named", side_effect=ValueError("busy")):
            self.assertEqual(self.run_it()["photos"]["found"], 4)
        self.assertEqual(Library(self.folder, self.area).data["providers"]["commons"]["status"], "incomplete")

    def test_corrections_survive_new_runs(self):
        self.run_it()
        Library(self.folder, self.area).correct("commons-n", {"buildings": ["way/3"], "gameAsset": True})
        r = self.run_it()
        self.assertEqual(self.client.calls, [])  # files are reused
        self.assertEqual([c["id"] for c in r["buildings"]["coveredList"]], ["way/3"])
        self.assertEqual(r["photos"]["approvedForGame"], 1)
        # A licence that turns out to be unclear later takes the approval away again.
        FakeProvider.photos[0]["licenseName"] = None
        self.assertEqual(self.run_it()["photos"]["approvedForGame"], 0)

    def test_provider_failure_keeps_earlier_photos(self):
        self.run_it()
        FakeProvider.fail = True
        r = self.run_it()
        self.assertEqual((r["photos"]["found"], r["providers"]["commons"]["status"]), (4, "failed"))

    def test_offline_run_gives_the_same_result(self):
        first = self.run_it()
        second = self.run_it(offline=True)
        self.assertEqual(first["buildings"], second["buildings"])
        self.assertEqual(first["photos"], second["photos"])

    def test_people_cannot_overrule_the_licence(self):
        self.run_it()
        library = Library(self.folder, self.area)
        for key, entry in (("commons-e", {"gameAsset": True}), ("commons-s", {"decision": "accepted", "gameAsset": True}), ("nope", {}),
                           ("commons-n", {"buildings": ["way/99"]}), ("commons-n", {"heading": 400}), ("commons-n", {"license": "CC0"}),
                           ("commons-n", {"decision": "rejected", "gameAsset": True})):
            with self.assertRaises(ValueError):
                library.correct(key, entry)
        library.correct("commons-e", {"decision": "accepted"})
        self.assertEqual({v["id"]: v["status"] for v in library.views()}["commons-e"], "unlicensed")

    def test_review_server(self):
        self.run_it()
        server = review.make_server(lambda: (self.area, Library(self.folder, self.area)), 0)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

        def ask(method, path, body=None, **headers):
            c = http.client.HTTPConnection("127.0.0.1", server.server_port)
            c.request(method, path, body, {k.replace("_", "-"): v for k, v in headers.items()})
            answer = c.getresponse()
            return answer.status, answer.read()
        self.assertEqual(ask("GET", "/")[0], 200)
        self.assertEqual(len(json.loads(ask("GET", "/api/data")[1])["photos"]), 4)
        self.assertEqual(ask("GET", "/images/commons-n.jpg"), (200, JPEG))
        for path in ("/library.json", "/images/../library.json", "/images/%2e%2e/library.json", "/images/none.jpg"):
            self.assertEqual(ask("GET", path)[0], 404)
        self.assertEqual(ask("GET", "/api/data", Host="evil.test")[0], 403)
        body = json.dumps({"id": "commons-n", "correction": {"heading": 90}})
        self.assertEqual(ask("POST", "/api/correct", body, Content_Type="text/plain")[0], 403)
        self.assertEqual(ask("POST", "/api/correct", body, Content_Type="application/json", Origin="https://evil.test")[0], 403)
        status, answer = ask("POST", "/api/correct", body, Content_Type="application/json")
        self.assertEqual((status, {p["id"]: p for p in json.loads(answer)["photos"]}["commons-n"]["buildingId"]), (200, "way/2"))
        self.assertEqual(ask("POST", "/api/correct", '{"id": "x"}', Content_Type="application/json")[0], 400)


if __name__ == "__main__":
    unittest.main()
