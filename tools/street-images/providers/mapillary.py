"""Mapillary API v4. Needs a free access token in MAPILLARY_TOKEN (from the Mapillary developer dashboard).

https://www.mapillary.com/developer/api-documentation   Photos are CC BY-SA under section 3 of the Terms of Use.
The terms forbid undoing the blur on faces and number plates, and scraping outside the published API.
"""
import datetime
import math
import os

from net import NetError

from .base import ImageProvider, number, photo

API = "https://graph.mapillary.com/images"
FIELDS = ("id,captured_at,computed_geometry,geometry,computed_compass_angle,compass_angle,camera_type,is_pano,width,"
          "height,sequence,creator,quality_score,thumb_2048_url")
LIMIT = 2000


class MapillaryProvider(ImageProvider):
    name = "mapillary"
    hosts = ("fbcdn.net", "mapillary.com")
    credit = "Mapillary"

    def unavailable(self):
        return None if os.environ.get("MAPILLARY_TOKEN") else "MAPILLARY_TOKEN is not set; get a free token from Mapillary"

    def near(self, area):
        dlat = area.search / 110574
        dlon = area.search / (111320 * math.cos(math.radians(area.lat)))
        box = (area.lon - dlon, area.lat - dlat, area.lon + dlon, area.lat + dlat)
        return [self.read(i) for i in self.box(box)]

    def box(self, box, depth=0):
        """Dense streets exceed the limit of one answer, so a full box is split into four."""
        answer = self.client.json(API, {"fields": FIELDS, "limit": LIMIT, "bbox": ",".join(f"{v:.7f}" for v in box)},
                                  secret="OAuth " + os.environ["MAPILLARY_TOKEN"])
        if "error" in answer:
            raise NetError(f"graph.mapillary.com: error {answer['error'].get('code')}")
        found = answer.get("data", [])
        if len(found) < LIMIT or depth == 3:
            return found
        w, s, e, n = box
        x, y = (w + e) / 2, (s + n) / 2
        parts = [p for b in ((w, s, x, y), (x, s, e, y), (w, y, x, n), (x, y, e, n)) for p in self.box(b, depth + 1)]
        return list({p["id"]: p for p in parts}.values())

    def read(self, image):
        where = (image.get("computed_geometry") or image.get("geometry") or {}).get("coordinates") or [None, None]
        computed = number(image.get("computed_compass_angle"))
        heading = computed if computed is not None else number(image.get("compass_angle"))
        stamp, user = number(image.get("captured_at")), (image.get("creator") or {}).get("username")
        pano = bool(image.get("is_pano"))
        return photo(
            self.name, image["id"], title=f"Mapillary {image['id']}", author=user,
            sourceUrl=f"https://www.mapillary.com/app/?pKey={image['id']}&focus=photo", imageUrl=image.get("thumb_2048_url"),
            licenseName="CC BY-SA 4.0", licenseUrl="https://creativecommons.org/licenses/by-sa/4.0/",
            capturedAt=datetime.datetime.fromtimestamp(stamp / 1000, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if stamp else None,
            lat=number(where[1]), lon=number(where[0]), heading=heading % 360 if heading is not None else None,
            headingSource=None if heading is None else "computed" if computed is not None else "compass",
            fov=360 if pano else None, panorama=pano, width=image.get("width"), height=image.get("height"),
            sequence=image.get("sequence"), providerQuality=number(image.get("quality_score")),
        )
