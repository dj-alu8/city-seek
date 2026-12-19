"""Wikimedia Commons, MediaWiki Action API. No key. The licence is stated per file.

https://www.mediawiki.org/wiki/Extension:GeoData   https://www.mediawiki.org/wiki/API:Etiquette (serial requests)
"""
import html
import math
import re

from .base import ImageProvider, number, photo

API = "https://commons.wikimedia.org/w/api.php"
FIELDS = {
    "prop": "imageinfo|coordinates|categories", "coprop": "type|dim", "coprimary": "all", "colimit": 500,
    "cllimit": 500, "clprop": "hidden", "iiprop": "url|size|mime|sha1|extmetadata|metadata", "iiurlwidth": 1280,
    "iiextmetadatalanguage": "zh",
}

BUSY = re.compile(r"busy|ratelimited|maxlag|readonly|internal_api_error", re.I)
# Hidden maintenance categories that put the stated licence in doubt.
DOUBT = re.compile(r"deletion|disputed|copyright violation|review needed|no permission|no source|missing(?! SDC).*(licen|permission|source)"
                   r"|unknown copyright|possibly not free|derivative works? .*question", re.I)


def plain(value):
    text = re.sub(r"<(style|script)\b.*?</\1>", " ", str(value or ""), flags=re.S | re.I)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]*>", " ", text))).strip()


def ratio(value):
    """EXIF numbers arrive as 12.5 or "56977/252"."""
    top, _, bottom = str(value).partition("/")
    top, bottom = number(top), number(bottom or 1)
    return top / bottom if top is not None and bottom else None


def taken(value):
    """ISO date or date-time from "2018-04-23 11:18:48" or "Taken on 12 March 2008"; None when unclear."""
    text = plain(value)
    m = re.search(r"(\d{4})[-:](\d\d)[-:](\d\d)(?:[ T](\d\d:\d\d(?::\d\d)?))?", text)
    if m:
        return f"{m[1]}-{m[2]}-{m[3]}" + (f"T{m[4]}" if m[4] else "")
    m = re.search(r"(\d{1,2}) ([A-Z][a-z]+) (\d{4})", text)
    months = "January February March April May June July August September October November December".split()
    if m and m[2] in months:
        return f"{m[3]}-{months.index(m[2]) + 1:02}-{int(m[1]):02}"
    m = re.search(r"\b(\d{4})(-\d\d)?\b", text)
    return m[0] if m else None


class CommonsProvider(ImageProvider):
    name = "commons"
    hosts = ("wikimedia.org",)

    def __init__(self, client):
        super().__init__(client)
        self.known = set()  # page IDs already fetched in this run

    def ask(self, params):
        """One API answer. Commons reports a busy server as an error inside a normal answer, which must not read as "nothing found"."""
        for wait in (5, 15, 30, 60, None):
            answer = self.client.json(API, {"action": "query", "format": "json", "formatversion": 2, **params}, post=True)
            code = (answer.get("error") or {}).get("code")
            if not code:
                return answer
            if wait is None or not BUSY.search(code):
                raise ValueError(f"commons: {code}")
            self.client.sleep(wait)

    def query(self, **generator):
        """All pages of one generator query, with every property; the API hands properties out in portions."""
        pages, more = {}, {}
        for _ in range(60):
            answer = self.ask({**FIELDS, **generator, **more})
            for page in answer.get("query", {}).get("pages", []):
                have = pages.setdefault(page["pageid"], page)
                for key, value in page.items():
                    if key == "categories" and have is not page:
                        have[key] = have.get(key, []) + value
                    elif value:
                        have[key] = value
            more = answer.get("continue")
            if not more:
                self.known.update(pages)
                return [self.read(p) for p in pages.values() if p.get("imageinfo")]
        raise ValueError("commons: the result list does not end")

    def near(self, area):
        return self.query(generator="geosearch", ggscoord=f"{area.lat}|{area.lon}", ggsradius=max(10, round(area.search)),
                          ggslimit=500, ggsnamespace=6, ggsprimary="all")

    def named(self, query):
        # One portion of 50 is enough: results are sorted by relevance.
        answer = self.ask({"list": "search", "srsearch": query, "srnamespace": 6, "srlimit": 50, "srinfo": "", "srprop": ""})
        ids = [str(hit["pageid"]) for hit in answer.get("query", {}).get("search", [])
               if hit["pageid"] not in self.known]
        return self.query(pageids="|".join(ids)) if ids else []

    def read(self, page):
        info = page["imageinfo"][0]
        ext = {k: v.get("value") for k, v in (info.get("extmetadata") or {}).items()}
        exif = {m["name"]: m["value"] for m in info.get("metadata") or [] if isinstance(m, dict) and "name" in m}
        # "camera" is where the photographer stood; an "object" position says nothing about the viewpoint.
        spot = next((c for c in page.get("coordinates", []) if c.get("type", "camera") in ("camera", None, "")), None)
        heading = ratio(exif["GPSImgDirection"]) if "GPSImgDirection" in exif else None
        north = {"M": "exif-magnetic", "T": "exif-true"}.get(exif.get("GPSImgDirectionRef"), "exif")
        focal = ratio(exif.get("FocalLengthIn35mmFilm"))
        groups = [(c["title"].split(":", 1)[-1], c.get("hidden")) for c in page.get("categories", [])]
        wide = (info.get("width") or 0) >= (info.get("height") or 0)
        return photo(
            self.name, page["pageid"], title=re.sub(r"^File:|\.\w+$", "", page["title"]),
            description=plain(ext.get("ImageDescription"))[:600], author=plain(ext.get("Artist"))[:200] or None,
            categories=[name for name, hidden in groups if not hidden],
            licenseWarnings=[name for name, hidden in groups if hidden and DOUBT.search(name)],
            sourceUrl=info.get("descriptionurl"), imageUrl=info.get("thumburl") or info.get("url"), mime=info.get("mime"),
            licenseName=plain(ext.get("LicenseShortName")) or None, licenseUrl=ext.get("LicenseUrl"),
            restrictions=plain(ext.get("Restrictions")), capturedAt=taken(ext.get("DateTimeOriginal")),
            lat=number(spot["lat"]) if spot else None, lon=number(spot["lon"]) if spot else None,
            heading=heading % 360 if heading is not None else None, headingSource=north if heading is not None else None,
            fov=fov(focal, wide), width=info.get("width"), height=info.get("height"), sha1=info.get("sha1"),
        )


def fov(focal, wide):
    """Horizontal field of view from the 35 mm equivalent focal length."""
    return round(math.degrees(2 * math.atan((36 if wide else 24) / 2 / focal))) if focal and focal > 0 else None
