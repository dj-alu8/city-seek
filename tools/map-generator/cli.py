"""Generate a map package from OpenStreetMap.

  python tools/map-generator/cli.py --config maps/<id>/source.json
  python tools/map-generator/cli.py --lat 25.03 --lon 121.56 --radius 150 --id my-map
"""
import argparse
import sys
from pathlib import Path

from fetch_osm import FetchError, fetch
from package import build_package, read

ROOT = Path(__file__).resolve().parents[2]


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", help="JSON file with lat, lon, radius, id, name, spawn, seed")
    ap.add_argument("--lat", type=float)
    ap.add_argument("--lon", type=float)
    ap.add_argument("--radius", type=float)
    ap.add_argument("--id")
    ap.add_argument("--photo-analysis", help="JSON written by tools/image-analysis (default: maps/<id>/photo-analysis.json)")
    ap.add_argument("--overrides", help="copied to the map's overrides.json only when that file does not exist yet")
    ap.add_argument("--refresh", action="store_true", help="ignore the cached OSM download")
    args = ap.parse_args(argv)
    config = read(args.config, {}) if args.config else {}
    config.update({k: getattr(args, k) for k in ("lat", "lon", "radius", "id") if getattr(args, k) is not None})
    missing = [k for k in ("lat", "lon", "radius", "id") if k not in config]
    if missing:
        ap.error("missing " + ", ".join(missing))
    config = {"seed": config["id"], "name": {"zh": config["id"], "en": config["id"]}, "spawn": [0, 0, 0], "dataKind": "real",
              "attribution": "© OpenStreetMap contributors (ODbL)", **config}
    out = ROOT / "maps" / config["id"]
    if args.overrides and not (out / "overrides.json").exists():
        out.mkdir(parents=True, exist_ok=True)
        (out / "overrides.json").write_bytes(Path(args.overrides).read_bytes())
    try:
        raw = fetch(config["lat"], config["lon"], config["radius"] + config.get("margin", 60) + 20, ROOT / ".cache" / "osm", args.refresh)
    except FetchError as error:
        print(error, file=sys.stderr)
        return 2
    build_package(raw, config, out, read(args.photo_analysis or out / "photo-analysis.json", None))
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
