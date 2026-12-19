from .commons import CommonsProvider
from .kartaview import KartaViewProvider
from .mapillary import MapillaryProvider

PROVIDERS = {p.name: p for p in (CommonsProvider, MapillaryProvider, KartaViewProvider)}
