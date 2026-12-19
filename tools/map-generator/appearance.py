"""Stylised appearance for every building. Each field records its origin.

Precedence: manual > photo > osm > procedural.
"""
from buildings import source
from geom import area, dist, edges, inside, point_ring, rng_for

RANK = {"procedural": 0, "osm": 1, "photo": 2, "manual": 3}

PALETTES = {
    "walkup": (["#f0e2c4", "#e9c9b4", "#c9dbcb", "#f1ead9", "#dba58d", "#c3d3dc", "#f0d8a8", "#b9d2cb", "#e6d3dc", "#c98a72"],
               ["#8fa08d", "#a9745c", "#7d8f98", "#b58c5a"], ["#b7aa9a", "#a3a69c", "#9aa8a0"]),
    "tower": (["#eadbc6", "#c9977c", "#efe8da", "#c3cbd0", "#e3c2ae", "#b9c7bb"], ["#8d6f5c", "#6f7f86", "#a58a6a"], ["#a9a196", "#b5ab9e"]),
    "office": (["#dfe4e2", "#b8cbd2", "#ece4d4", "#a9bcc4", "#d9c3b0", "#c7d3c8"], ["#5f7480", "#7b6a5c", "#4f6f73"], ["#9fa09b", "#aaa499"]),
    "hotel": (["#efe4d0", "#d9bf9c", "#dcd8d2"], ["#8c6b4a", "#5e6f73"], ["#a59d92"]),
    "school": (["#d98f72", "#e9dfca", "#c97f66", "#ead9b4"], ["#a8654c", "#7f8f80"], ["#b0a798", "#a7a79d"]),
    "shed": (["#cfc7b8", "#bfc7c1"], ["#7d8f98"], ["#8fa3a0", "#a98a78"]),
    "exit": (["#d7dcdc"], ["#3b6fb0"], ["#c3cccc"]),
}
WINDOWS = {"walkup": ["slide", "slide", "grid"], "tower": ["slide", "bay"], "office": ["ribbon", "curtain", "pair"],
           "hotel": ["pair", "bay"], "school": ["school"], "shed": ["none"], "exit": ["none"]}

# Invented shop names: categories and positions follow OSM, trademarks are never reproduced.
SHOPS = {
    "convenience": (["晴天便利店", "好鄰便利", "日日超商", "小路口商店"], ["#2f8f6b", "#d9663f", "#3d78b4"]),
    "cafe": (["慢慢咖啡", "巷口咖啡", "午後珈琲", "白貓咖啡"], ["#6b4c3a", "#3f5b52"]),
    "restaurant": (["阿明麵館", "福來小吃", "老街牛肉麵", "春天食堂", "大碗公滷肉飯", "三姐妹水餃"], ["#c2452f", "#d98a2b", "#8f2f2b"]),
    "fast_food": (["晨光早餐", "圓圓漢堡", "炸雞小隊"], ["#e08a2c", "#c94f3a"]),
    "tea": (["青杉茶飲", "一口茶", "圓珠子茶舖"], ["#e2b33c", "#5d9a74"]),
    "bank": (["安禾銀行", "新禾銀行", "禾豐銀行"], ["#2c5c8a", "#2f7a5c"]),
    "pharmacy": (["康寧藥局", "百草藥局"], ["#3a9a63", "#2e86a5"]),
    "clinic": (["微笑牙醫", "安心診所", "明亮眼科"], ["#4a9fb5", "#5f8fc0"]),
    "electronics": (["電光電子", "零件屋", "方塊電腦", "小齒輪數位"], ["#3a5fa0", "#d0a22c", "#3f4a5a"]),
    "clothes": (["布衣坊", "織日服飾"], ["#a65a78", "#4d4a5c"]),
    "lottery": (["好運彩券行"], ["#d23b36"]),
    "kindergarten": (["小樹幼兒園"], ["#7fb356"]),
    "books": (["半日書店", "舊頁書房"], ["#7a5a3c", "#4b6a5a"]),
    "hardware": (["永興五金", "大同水電行"], ["#3f6ea5", "#c06a2c"]),
    "salon": (["剪刀手髮廊", "小花美髮"], ["#c25b7c", "#5c4f78"]),
    "laundry": (["白雲洗衣"], ["#4a90c0"]),
    "lobby": ([""], ["#6f655a"]),
    "shutter": ([""], ["#9aa3a5"]),
}
OSM_SHOPS = {"dentist": "clinic", "clinic": "clinic", "doctors": "clinic", "computer": "electronics", "mobile_phone": "electronics",
             "electronics": "electronics", "photo": "electronics", "food_court": "restaurant", "bar": "restaurant",
             "ice_cream": "tea", "supermarket": "convenience", "hairdresser": "salon"}
STREET_MIX = {
    "major": ["restaurant", "cafe", "tea", "pharmacy", "electronics", "clothes", "books", "bank", "salon", "fast_food", "lobby"],
    "minor": ["restaurant", "hardware", "salon", "laundry", "shutter", "shutter", "fast_food", "lobby", "electronics"],
}


def style_of(b):
    tags = {**b["parentTags"], **{k: v for k, v in b["tags"].items() if k != "building:part"}}
    kind, floors = tags.get("building", "yes"), b["floors"]["value"]
    if b.get("metro"):
        return "exit", "osm"
    if kind in ("university", "school", "college", "public"):
        return "school", "osm"
    if kind == "hotel":
        return "hotel", "osm"
    if kind in ("commercial", "office", "retail"):
        return "office", "osm"
    if kind in ("apartments", "residential", "house"):
        return ("walkup" if floors <= 7 else "tower"), "osm"
    if floors == 1:
        return "shed", "procedural"
    return ("walkup" if floors <= 7 else "office"), "procedural"


def storefronts(b, style, pois, seed):
    """Split street-facing ground edges into bays and put mapped businesses where OSM has them."""
    bays = []
    if style in ("school", "shed", "exit") or b["minHeight"]:
        return bays
    ring = edges(b["ground"])
    for i, ((a, c), side) in enumerate(zip(ring, b["facades"])):
        l = dist(a, c)
        if side not in ("major", "minor") or l < 3.2:
            continue
        n = max(1, round(l / (4.6 if style == "walkup" else 6.0)))
        rng = rng_for(seed, b["id"], "shop", i)
        for k in range(n):
            kind = rng.choice(STREET_MIX[side])
            if k == n // 2 and style in ("office", "hotel", "tower"):
                kind = "lobby"
            bays.append({"edge": i, "t0": round(k / n, 4), "t1": round((k + 1) / n, 4), "type": kind,
                         "source": "procedural", "_s": rng.random()})
    used = set()
    for poi_id, p, tags in pois:
        if not (inside(p, b["ring"]) or point_ring(p, b["ring"]) < 4):
            continue
        raw = tags.get("shop") or tags.get("amenity")
        kind = OSM_SHOPS.get(raw, raw)
        if kind not in SHOPS:
            continue
        options = []
        for j, bay in enumerate(bays):
            if j not in used:
                a, c = ring[bay["edge"]]
                m = (bay["t0"] + bay["t1"]) / 2
                options.append((dist(p, (a[0] + (c[0] - a[0]) * m, a[1] + (c[1] - a[1]) * m)), j))
        if options:
            j = min(options)[1]
            used.add(j)
            bays[j].update(type=kind, source="osm", osmId=f"node/{poi_id}")
    for bay in bays:
        names, colors = SHOPS[bay["type"]]
        s = bay.pop("_s")
        bay["name"] = names[int(s * len(names))]
        bay["color"] = colors[int(s * 97) % len(colors)]
        bay["nameSource"] = "procedural"
    return bays


def defaults(b, pois, seed):
    rng = rng_for(seed, b["parent"] or b["id"], "look")
    style, origin = style_of(b)
    walls, accents, roofs = PALETTES[style]
    floors, tags = b["floors"]["value"], b["tags"]
    look = {
        "style": source(style, origin),
        "wallColor": source(tags.get("building:colour", rng.choice(walls)), "osm" if "building:colour" in tags else "procedural"),
        "accentColor": source(rng.choice(accents), "procedural"),
        "roofColor": source(rng.choice(roofs), "procedural"),
        "windowType": source(rng.choice(WINDOWS[style]), "procedural"),
        "windowSpacing": source(round(rng.uniform(2.7, 3.5), 2), "procedural"),
        "balcony": source({"walkup": 0.55, "tower": 0.7, "hotel": 0.25}.get(style, 0), "procedural"),
        "ironCage": source(round(rng.uniform(0.3, 0.7), 2) if style == "walkup" else 0, "procedural"),
        "acUnits": source({"walkup": 0.6, "tower": 0.35, "school": 0.3, "office": 0.08}.get(style, 0), "procedural"),
        "roofShape": source(tags.get("roof:shape", "flat"), "osm" if "roof:shape" in tags else "procedural"),
        "features": source([], "procedural"),
    }
    own = rng_for(seed, b["id"], "roof")
    size, top = area(b["ring"]), []
    if not b["part"] or size > 90:
        if size > 60 and style != "exit":
            top.append("stairhouse")
        if style in ("walkup", "tower", "school") and size > 50:
            top.append("watertank")
        if style == "walkup" and floors >= 3 and own.random() < 0.55:
            top.append("addition")
        if style in ("office", "hotel", "tower"):
            top.append("machinery")
        if own.random() < 0.35 and size > 80:
            top.append("garden")
    look["rooftop"] = source(top, "procedural")
    look["storefronts"] = source(storefronts(b, style, pois, seed), "procedural", "per-bay source inside")
    # Filled from photos or by hand; src/world/facade.ts describes the fields. Empty = the style decides.
    look["facade"] = source({}, "procedural")
    look["parts"] = source([], "procedural")
    return look


def merge(look, extra, origin):
    """Apply a layer of fields; a weaker origin never replaces a stronger one."""
    for field, raw in extra.items():
        if field not in look:
            raise ValueError(f"unknown appearance field '{field}'")
        entry = dict(raw) if isinstance(raw, dict) and "value" in raw else {"value": raw}
        if RANK[origin] >= RANK[look[field]["source"]]:
            look[field] = {"value": entry["value"], "source": origin,
                           **{k: entry[k] for k in ("note", "confidence") if entry.get(k) is not None}}
    return look


def build(all_buildings, pois, seed, photo, overrides):
    known = {b["id"] for b in all_buildings} | {b["parent"] for b in all_buildings}
    for origin, layer in (("photo", photo), ("overrides", overrides)):
        for missing in sorted(set(layer) - known):
            print(f"[appearance] warning: {origin} entry {missing} matches no building")
    out = {}
    for b in all_buildings:
        look = defaults(b, pois, seed)
        for key in (b["parent"], b["id"]):
            merge(look, photo.get(key, {}), "photo")
        for key in (b["parent"], b["id"]):
            manual = {k: v for k, v in overrides.get(key, {}).items() if k not in ("floors", "height", "arcade")}
            merge(look, manual, "manual")
        out[b["id"]] = look
    return out
