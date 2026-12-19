"""KartaView (formerly OpenStreetCam). No key. Photos are CC BY-SA 4.0 under its Terms of Use ("Open Source License").

The 2.0 photo search answers with an empty list in places where the older 1.0 "nearby-photos" list has photos, so the
1.0 list finds them and the 2.0 photo record supplies address, size and processing state.
"""
from net import NetError

from .base import ImageProvider, number, photo

API = "https://api.kartaview.org"
REACH = 500  # the 1.0 radius is approximate; ask wide and measure here


class KartaViewProvider(ImageProvider):
    name = "kartaview"
    hosts = ("kartaview.org", "openstreetcam.org")
    credit = "© Grab and KartaView Contributors"

    def near(self, area):
        radius = max(REACH, round(area.search))
        rows = {}
        for page in range(1, 41):
            answer = self.client.json(f"{API}/1.0/list/nearby-photos/", {"lat": area.lat, "lng": area.lon, "radius": radius,
                                                                         "ipp": 1000, "page": page}, post=True)
            items = answer.get("currentPageItems") or []
            fresh = [i for i in items if i["id"] not in rows]
            rows.update((i["id"], i) for i in fresh)
            if len(items) < 1000 or not fresh:
                break
        found, outside = [], []
        for row in rows.values():
            lat, lon = number(row.get("lat")), number(row.get("lng"))
            if lat is None or lon is None:
                continue
            away = area.distance(lat, lon)
            if away <= area.search:
                found.append(self.read(row, self.detail(row["id"])))
            else:
                outside.append(away)
        if outside:
            self.notes.append(f"{len(outside)} photos lie outside the search area, the nearest {min(outside):.0f} m from the centre")
        return [p for p in found if p]

    def detail(self, key):
        answer = self.client.json(f"{API}/2.0/photo/{int(key)}")
        data = (answer.get("result") or {}).get("data")
        if not data:
            raise NetError(f"api.kartaview.org: photo {key} has no record")
        return data

    def read(self, row, data):
        if data.get("visibility", "public") != "public" or data.get("status", "active") != "active":
            return None
        heading = number(data.get("heading"))
        pano = (row.get("projection") or data.get("projection")) == "SPHERE" or data.get("fieldOfView") == "360"
        sequence = row.get("sequence_id")
        return photo(
            self.name, row["id"], title=f"KartaView {sequence}/{row.get('sequence_index')}", author=row.get("username"),
            sourceUrl=f"https://kartaview.org/details/{sequence}/{row.get('sequence_index')}/track-info",
            imageUrl=data.get("imageProcUrl") or data.get("fileurlProc"),
            licenseName="CC BY-SA 4.0", licenseUrl="https://creativecommons.org/licenses/by-sa/4.0/",
            capturedAt=(row.get("shot_date") or "")[:19].replace(" ", "T") or None,
            lat=number(row["lat"]), lon=number(row["lng"]), heading=heading % 360 if heading is not None else None,
            headingSource="compass" if heading is not None else None, fov=360 if pano else number(data.get("fieldOfView")),
            panorama=pano, width=int(number(data.get("width")) or 0) or None, height=int(number(data.get("height")) or 0) or None,
            sequence=sequence, providerQuality=number(data.get("qualityLevel")),
        )
