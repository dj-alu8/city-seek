"""Top-down SVG of a generated map with the raw OSM geometry drawn over it in red, to check real-world fidelity.

  python tools/map-generator/preview.py maps/<id>/source.json out.svg
"""
import sys
from pathlib import Path

from fetch_osm import fetch
from osm import Osm
from package import read

ROOT = Path(__file__).resolve().parents[2]
AREA = {"park": "#a9c98a", "grass": "#b9d39a", "water": "#8fc1d8", "construction": "#d8b98a", "campus": "#e9e2cf",
        "pitch": "#8fbf8a", "median": "#a9c98a", "playground": "#e3b58a", "plaza": "#e2dccf", "parking": "#c9c9c9"}
DOT = {"tree": "#3f8a3f", "scooter": "#7a3fa0", "signal": "#ff0000", "pedSignal": "#ff8800", "busStop": "#0044ff",
       "streetlight": "#e0b000", "mrtExit": "#0090ff", "totem": "#00c8ff", "youbike": "#ffb000", "roadSign": "#007700"}


def main(config_path, target):
    config = read(config_path, None)
    folder = Path(config_path).parent
    raw = fetch(config["lat"], config["lon"], config["radius"] + config.get("margin", 60) + 20, ROOT / ".cache" / "osm")
    osm, r = Osm(raw["elements"], config["lat"], config["lon"]), config["radius"]
    roads, houses = (read(folder / f, None)["features"] for f in ("roads.geojson", "buildings.geojson"))
    out = []

    def line(points, color, width, extra=""):
        out.append(f'<polyline points="{" ".join(f"{p[0]:.2f},{p[1]:.2f}" for p in points)}" fill="none" stroke="{color}" stroke-width="{width}" {extra}/>')

    def poly(points, fill, extra=""):
        out.append(f'<polygon points="{" ".join(f"{p[0]:.2f},{p[1]:.2f}" for p in points)}" fill="{fill}" {extra}/>')

    for f in roads:
        if f["properties"]["kind"] == "area":
            poly(f["geometry"]["coordinates"][0], AREA.get(f["properties"]["type"], "#ddd"))
    for f in roads:
        p = f["properties"]
        if p["kind"] == "road":
            line(f["geometry"]["coordinates"], "#777" if p["surface"] == "asphalt" else "#cdbfa8", p["width"], 'stroke-linejoin="round"')
    for f in roads:
        p, c = f["properties"], f["geometry"]["coordinates"]
        if p["kind"] == "path":
            line(c, "#cbb", 1)
        elif p["kind"] == "wall":
            line(c, "#402010", 0.6)
        elif p["kind"] == "marking":
            line(c, {"white": "#fff", "yellow": "#fd0", "green": "#6b6"}[p["color"]], p["width"])
    for f in houses:
        p = f["properties"]
        poly(f["geometry"]["coordinates"][0], f"hsl(30,30%,{max(35, 85 - p['floors']['value'] * 2)}%)", 'stroke="#333" stroke-width="0.2"')
        if p.get("ground"):
            poly(p["ground"], "none", 'stroke="#06c" stroke-width="0.3"')
    for o in read(folder / "objects.json", None)["objects"]:
        out.append(f'<circle cx="{o["x"]}" cy="{o["z"]}" r="{0.9 if o["type"] in ("signal", "busStop", "mrtExit") else 0.45}" fill="{DOT.get(o["type"], "#333")}"/>')
    for key, color in (("building", "#e00000"), ("building:part", "#e00000"), ("highway", "#e000c0")):
        for _, points, _ in osm.tagged_ways(key):
            line(points, color, 0.25, 'stroke-dasharray="1.5 1"')
    Path(target).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-r} {-r} {2 * r} {2 * r}" width="1500" height="1500">'
                            f'<rect x="{-r}" y="{-r}" width="{2 * r}" height="{2 * r}" fill="#efe9dc"/>{"".join(out)}</svg>', "utf-8")


if __name__ == "__main__":
    main(*sys.argv[1:3])
