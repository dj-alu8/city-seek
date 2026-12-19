"""What a photo shows, judged by its title and categories. Only a pre-filter: a person can overrule it on the review page."""
import re

# (reason, pattern). Words for things that are not a view of a street or a building from outside.
NOT_STREET = [
    ("inside a building or train", r"\binteriors?\b|\bindoor|escalator|platform screen door|MRT trains|trains? at |車站內|站內|走廊"),
    ("event or people", r"meetup|changing of the|honou?r guard|parade|protest|\bportrait|group photo|\bselfie|cosplay|\bwomen\b"
                        r"|\bwom[ae]n's|Photos by .*people|聚會|合照|人像|美女"),
    ("food", r"^food\b|\bfood by|related to food|cuisine|\bdish(es)?\b|noodle dishes|beef noodles in|料理"),
    ("plant or animal", r"unidentified plants|rhododendron|\bflowers?\b|\bflora\b|\bbirds?\b|\bcats\b|\bdogs\b|杜鵑花|植物"),
    ("vehicle", r"on vehicles|itasha"),
    ("object or detail", r"mannequin|helmet|joss paper|barometer|\brulers?\b|t-squares?|blueprint|藍圖|collections of bricks|roof tiles"
                         r"|wooden chairs|fire extinguisher|testing machine|試驗機|模型|information board|解說牌"
                         r"|safety mirror|wooden windows"),
    ("artwork", r"statue|sculptur|\bmurals?\b|graffiti|\bstele\b|calligraphy by|銅像|雕像|雕塑|壁畫|塗鴉"),
    ("temple ceremony or detail", r"joss|altar"),
]
# Categories also list what merely stands in the picture, such as parked scooters, so these words count in titles only.
IN_TITLE = [
    ("vehicle", r"motor scooter|motorcycle|\b(left|right) side (on|passing)\b"),
    ("object or detail", r"road name sign|\bwindows?\b|窗戶|招牌$"),
]
# Rights next to copyright in the photo itself. Freedom of panorama in Taiwan and several other places covers buildings,
# not sculptures or paintings; people have personality rights.
RESTRICTED = {
    "artwork": "shows an artwork, which freedom of panorama does not cover everywhere",
    "event or people": "shows recognisable people",
}
PATTERNS = [(reason, re.compile(pattern, re.I)) for reason, pattern in NOT_STREET]
TITLE_PATTERNS = [(reason, re.compile(pattern, re.I)) for reason, pattern in IN_TITLE]


def classify(photo):
    """Reasons why the photo is probably not a street view; empty for a normal one."""
    texts = [photo["title"], *photo["categories"]]
    found = [reason for reason, pattern in PATTERNS if any(pattern.search(t) for t in texts)]
    found += [reason for reason, pattern in TITLE_PATTERNS if pattern.search(photo["title"])]
    return list(dict.fromkeys(found))


def restrictions(reasons):
    return [RESTRICTED[r] for r in reasons if r in RESTRICTED]
