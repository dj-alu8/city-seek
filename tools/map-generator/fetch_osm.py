"""Download OpenStreetMap data with retry, mirrors, an OSM API fallback and a local cache.

If every source fails this raises: the pipeline never substitutes invented data.
"""
import datetime
import hashlib
import json
import math
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

OVERPASS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
OSM_API = "https://api.openstreetmap.org/api/0.6/map.json"
HEADERS = {"User-Agent": "virtual-map-generator/0.1", "Accept": "application/json"}


class FetchError(RuntimeError):
    pass


def bbox(lat, lon, radius):
    dlat = radius / 110574
    dlon = radius / (111320 * math.cos(math.radians(lat)))
    return (lat - dlat, lon - dlon, lat + dlat, lon + dlon)


def http_json(url, data=None, timeout=90):
    request = urllib.request.Request(url, data=data, headers=HEADERS)
    with urllib.request.urlopen(request, timeout=timeout) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if not payload.get("elements"):
        raise ValueError("response contains no elements")
    return payload


def sources(lat, lon, radius):
    s, w, n, e = (round(v, 7) for v in bbox(lat, lon, radius))
    query = f"[out:json][timeout:60];nwr({s},{w},{n},{e});(._;>;);out body;"
    body = urllib.parse.urlencode({"data": query}).encode()
    for url in OVERPASS:
        yield url, body
    yield f"{OSM_API}?bbox={w},{s},{e},{n}", None


def fetch(lat, lon, radius, cache_dir, refresh=False, attempts=3, get=http_json, sleep=time.sleep, log=print):
    key = hashlib.sha256(f"{lat:.7f},{lon:.7f},{radius}".encode()).hexdigest()[:16]
    cache = Path(cache_dir) / f"{key}.json"
    if cache.exists() and not refresh:
        log(f"[fetch] cache {cache}")
        return json.loads(cache.read_text("utf-8"))
    errors = []
    for attempt in range(attempts):
        for url, body in sources(lat, lon, radius):
            host = urllib.parse.urlparse(url).netloc
            try:
                payload = get(url, body)
            except (OSError, ValueError) as error:  # URLError, HTTPError and timeouts are OSErrors
                errors.append(f"{host}: {error}")
                log(f"[fetch] {host} failed: {error}")
                continue
            now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            result = {
                "source": host,
                "timestamp": payload.get("osm3s", {}).get("timestamp_osm_base") or now,
                "elements": payload["elements"],
            }
            cache.parent.mkdir(parents=True, exist_ok=True)
            cache.write_text(json.dumps(result, ensure_ascii=False), "utf-8")
            log(f"[fetch] {len(result['elements'])} elements from {host}")
            return result
        if attempt + 1 < attempts:
            sleep(4 * 2 ** attempt)
    raise FetchError("All OpenStreetMap sources failed; run the command again later.\n" + "\n".join(errors))
