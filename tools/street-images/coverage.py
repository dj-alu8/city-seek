"""Which buildings and streets of the area have a usable photo, and where are the gaps?"""
import math
from collections import Counter

from area import SECTORS, compass
from geom import area as ring_area, at, length, point_line
from match import COUNTS

NEAR = 40     # a street point counts as photographed when a usable photo was taken this close
STEP = 5


def place(x, z, radius):
    """(sector name, "inner" | "outer")"""
    return SECTORS[round(compass(x, z) / 45) % 8], "inner" if math.hypot(x, z) <= radius / 2 else "outer"


def report(views, area, providers):
    inside = [v for v in views if v["lat"] is not None and v["distance"] <= area.radius]
    usable = [v for v in views if v["status"] == "usable"]
    shown = {}
    for v in usable:
        for m in v["matches"]:
            if m["confidence"] >= COUNTS:
                shown.setdefault(m["id"], []).append((m["confidence"], v["id"], m["method"]))
    counted = {k: b for k, b in area.buildings.items() if b["counted"]}
    covered = sorted(k for k in counted if k in shown)
    spots = [area.point(v["lat"], v["lon"]) for v in usable if v["lat"] is not None]

    roads = {}
    for f in area.roads:
        p, line = f["properties"], [tuple(c) for c in f["geometry"]["coordinates"]] if f["geometry"]["type"] == "LineString" else []
        if p.get("kind") != "road" or len(line) < 2:
            continue
        entry = roads.setdefault(p.get("name") or None, {"meters": 0, "photographed": 0})
        total = length(line)
        for i in range(int(total // STEP) + 1):
            q = at(line, min(i * STEP, total))[0]
            if math.hypot(*q) <= area.radius:
                entry["meters"] += STEP
                entry["photographed"] += STEP * any(math.dist(q, s) <= NEAR for s in spots)
    roads = {k: v for k, v in roads.items() if v["meters"]}

    cells = {}
    for key, b in counted.items():
        cell = cells.setdefault(place(*b["center"], area.radius), {"buildings": [], "missing": []})
        cell["buildings"].append(key)
        if key not in shown:
            cell["missing"].append(key)
    gaps = []
    for (sector, ring), cell in cells.items():
        centre = [sum(area.buildings[k]["center"][i] for k in cell["missing"] or cell["buildings"]) / len(cell["missing"] or cell["buildings"])
                  for i in (0, 1)]
        gaps.append({"sector": sector, "ring": ring, "buildings": len(cell["buildings"]), "missing": sorted(cell["missing"]),
                     "usablePhotosTakenHere": sum(math.hypot(*s) <= area.radius and place(*s, area.radius) == (sector, ring) for s in spots),
                     "nearRoads": near_roads(centre, area)})
    gaps.sort(key=lambda g: (-len(g["missing"]), g["sector"], g["ring"]))

    footprint = {k: sum(abs(ring_area(r)) for r in b["rings"]) for k, b in counted.items()}
    return {
        "map": area.map_id, "radius": area.radius, "searchRadius": area.search,
        "photos": {
            "found": len(views), "foundInside": len(inside), "foundInMargin": sum(v["lat"] is not None and v["distance"] > area.radius for v in views),
            "foundWithoutPosition": sum(v["lat"] is None for v in views),
            "usable": len(usable), "usableInside": sum(v["status"] == "usable" for v in inside),
            "usableShowingBuildingInside": sum(any(m["id"] in counted and m["confidence"] >= COUNTS for m in v["matches"]) for v in usable),
            "usableWithHeading": sum(v["heading"] is not None for v in usable),
            "approvedForGame": sum(v["gameAsset"] for v in views), "correctedByHand": sum(bool(v["correction"]) for v in views),
            "byStatus": dict(sorted(Counter(v["status"] for v in views).items())),
            "problems": dict(Counter(r for v in views if v["status"] == "rejected" for r in v["problems"]).most_common()),
            "licenses": dict(Counter(str(v["license"]["name"]) for v in usable).most_common()),
        },
        "providers": providers,
        "buildings": {
            "total": len(counted), "covered": len(covered), "share": round(len(covered) / len(counted), 3) if counted else 0,
            "footprintShare": round(sum(footprint[k] for k in covered) / (sum(footprint.values()) or 1), 3),
            "coveredList": [{"id": k, "name": counted[k]["name"], "photos": len(shown[k]), "confidence": max(shown[k])[0],
                             "bestPhoto": min(shown[k], key=lambda s: (-s[0], s[1]))[1]} for k in covered],
            "missingList": [{"id": k, "name": counted[k]["name"], "distance": round(counted[k]["distance"]),
                             "sector": place(*counted[k]["center"], area.radius)[0], "nearRoads": near_roads(counted[k]["center"], area, 1)}
                            for k in sorted(counted, key=lambda k: counted[k]["distance"]) if k not in shown],
        },
        "streets": [{"name": k, **v, "share": round(v["photographed"] / v["meters"], 2)}
                    for k, v in sorted(roads.items(), key=lambda kv: -kv[1]["meters"])],
        "areas": gaps,
    }


def near_roads(p, area, count=2):
    best = {}
    for f in area.roads:
        props = f["properties"]
        if props.get("kind") == "road" and props.get("name") and f["geometry"]["type"] == "LineString":
            d = point_line(p, [tuple(c) for c in f["geometry"]["coordinates"]])
            best[props["name"]] = min(d, best.get(props["name"], 1e9))
    return [n for n, _ in sorted(best.items(), key=lambda kv: kv[1])[:count]]


ZH = dict(zip(SECTORS, ("北", "東北", "東", "東南", "南", "西南", "西", "西北")))
RINGS = {"inner": "內圈", "outer": "外圈"}
STATUS = {"usable": "可用", "rejected": "內容或品質不符", "duplicate": "重複", "unlicensed": "授權未確認或不允許"}


def markdown(r):
    from library import md
    p, b = r["photos"], r["buildings"]
    out = [f"# 照片覆蓋率：{r['map']}", "",
           f"量測範圍為中心 {r['radius']} 公尺，搜尋範圍 {r['searchRadius']} 公尺。由 `npm run images:*` 與 Photo Review 頁面產生。", "",
           "| 項目 | 數量 |", "| --- | --- |",
           f"| 找到的照片（含範圍外緣與無座標者） | {p['found']} |",
           f"| 其中拍攝位置在 {r['radius']} 公尺內 | {p['foundInside']} |",
           f"| 可用照片 | {p['usable']} |",
           f"| 可用且拍攝位置在 {r['radius']} 公尺內 | {p['usableInside']} |",
           f"| 可用且拍到範圍內建築 | {p['usableShowingBuildingInside']} |",
           f"| 可用且有拍攝方向 | {p['usableWithHeading']} |",
           f"| 人工核准為遊戲素材 | {p['approvedForGame']} |",
           f"| 建築覆蓋率 | {b['covered']} / {b['total']}（{b['share']:.0%}；依占地面積 {b['footprintShare']:.0%}） |", "",
           "## 來源", "", "| 來源 | 狀態 | 照片 | 備註 |", "| --- | --- | --- | --- |"]
    out += [f"| {k} | {v['status']} | {v['photos']} | {md('; '.join(v['notes']))} |" for k, v in r["providers"].items()]
    out += ["", "## 篩選結果", "", "| 結果 | 照片 |", "| --- | --- |", *(f"| {STATUS[k]} | {n} |" for k, n in p["byStatus"].items()),
            *(f"| 不符原因：{md(k)} | {n} |" for k, n in p["problems"].items()),
            "", "一張照片可能有多個不符原因。", "", "## 缺乏照片的區域", "", "| 方位 | 缺照片／建築 | 在此拍攝的可用照片 | 鄰近道路 |", "| --- | --- | --- | --- |"]
    out += [f"| {ZH[g['sector']]}・{RINGS[g['ring']]} | {len(g['missing'])} / {g['buildings']} | {g['usablePhotosTakenHere']} | {md('、'.join(g['nearRoads']))} |"
            for g in r["areas"] if g["missing"]]
    out += ["", "## 道路", "", f"可用照片拍攝點 {NEAR} 公尺內的路段比例。", "", "| 道路 | 範圍內長度 | 比例 |", "| --- | --- | --- |"]
    out += [f"| {md(s['name'] or '（無名道路）')} | {s['meters']} m | {s['share']:.0%} |" for s in r["streets"]]
    out += ["", "## 已有照片的建築", "", "| 建築 | OSM ID | 照片 | 最高信心 |", "| --- | --- | --- | --- |"]
    out += [f"| {md(c['name'] or '（無名）')} | {c['id']} | {c['photos']} | {c['confidence']:.2f} |" for c in b["coveredList"]]
    out += ["", "## 缺照片的建築", "", "| 建築 | OSM ID | 距中心 | 方位 | 最近道路 |", "| --- | --- | --- | --- | --- |"]
    out += [f"| {md(m['name'] or '（無名）')} | {m['id']} | {m['distance']} m | {ZH[m['sector']]} | {md('、'.join(m['nearRoads']))} |" for m in b["missingList"]]
    return "\n".join(out) + "\n"
