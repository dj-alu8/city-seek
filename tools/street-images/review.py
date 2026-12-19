"""Local photo review page. Listens on this computer only and needs no internet connection.

  python tools/street-images/review.py --map maps/<id> [--port 5190]
"""
import argparse
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
from collect import library_for  # noqa: E402
from licenses import FLAGS  # noqa: E402
from match import COUNTS  # noqa: E402

PAGE = Path(__file__).with_name("review")
STATIC = {"/": ("index.html", "text/html; charset=utf-8"), "/review.js": ("review.js", "text/javascript; charset=utf-8"),
          "/review.css": ("review.css", "text/css; charset=utf-8")}
TYPES = {".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
CSP = ("default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; "
       "base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


def payload(area, library):
    photos = []
    for v in library.views():
        spot = area.point(v["lat"], v["lon"]) if v["lat"] is not None else None
        photos.append({**v, "x": spot and round(spot[0], 1), "z": spot and round(spot[1], 1)})
    return {
        "map": area.map_id, "radius": area.radius, "search": area.search, "counts": COUNTS, "flags": FLAGS,
        "buildings": [{"id": k, "name": b["name"], "rings": b["rings"], "counted": b["counted"]} for k, b in area.buildings.items()],
        "roads": [{"name": f["properties"].get("name"), "width": f["properties"].get("width") or 3, "line": f["geometry"]["coordinates"]}
                  for f in area.roads if f["properties"].get("kind") == "road" and f["geometry"]["type"] == "LineString"],
        "photos": photos,
    }


def make_server(load, port):
    """load() returns (area, library) fresh from disk, so a collection run in between is picked up."""
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def allowed(self):
            # Other web pages must neither read the library (DNS rebinding) nor change it (cross-site requests).
            hosts = {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}
            origin = self.headers.get("Origin")
            return self.headers.get("Host") in hosts and (origin is None or origin in {f"http://{h}" for h in hosts})

        def reply(self, status, body, kind="application/json; charset=utf-8"):
            if not isinstance(body, bytes):
                body = json.dumps(body, ensure_ascii=False).encode()
            self.send_response(status)
            for key, value in (("Content-Type", kind), ("Content-Length", str(len(body))), ("Content-Security-Policy", CSP),
                               ("X-Content-Type-Options", "nosniff"), ("Referrer-Policy", "no-referrer"),
                               ("Cross-Origin-Resource-Policy", "same-origin"), ("Cache-Control", "no-store")):
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = unquote(urlparse(self.path).path)
            if not self.allowed():
                return self.reply(403, {"error": "forbidden"})
            if path == "/favicon.ico":
                return self.reply(204, b"")
            if path in STATIC:
                name, kind = STATIC[path]
                return self.reply(200, (PAGE / name).read_bytes(), kind)
            with lock:
                area, library = load()
                if path == "/api/data":
                    return self.reply(200, payload(area, library))
                known = {"/" + p["file"] for p in library.data["photos"] if p["file"]}
            file = library.folder / path[1:]
            if path in known and file.suffix in TYPES and file.resolve().parent == library.images.resolve() and file.exists():
                return self.reply(200, file.read_bytes(), TYPES[file.suffix])
            return self.reply(404, {"error": "not found"})

        def do_POST(self):
            if not self.allowed() or self.headers.get("Content-Type", "").split(";")[0] != "application/json":
                return self.reply(403, {"error": "forbidden"})
            size = self.headers.get("Content-Length", "")
            if self.path != "/api/correct" or not size.isdigit() or int(size) > 20_000:
                return self.reply(404, {"error": "not found"})
            try:
                data = json.loads(self.rfile.read(int(size)))
                with lock:
                    area, library = load()
                    library.correct(data["id"], data["correction"])
                    return self.reply(200, payload(area, library))
            except (ValueError, KeyError, TypeError) as error:
                return self.reply(400, {"error": str(error)})

        def log_message(self, *args):
            pass

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--map", required=True)
    ap.add_argument("--out")
    ap.add_argument("--port", type=int, default=5190)
    args = ap.parse_args(argv)
    if not library_for(args.map, args.out)[1].data["photos"]:
        sys.exit("The library is empty. Run collect.py (npm run images:taipei) first.")
    server = make_server(lambda: library_for(args.map, args.out), args.port)
    print(f"Photo review: http://127.0.0.1:{server.server_port}/   (Ctrl+C stops it)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
