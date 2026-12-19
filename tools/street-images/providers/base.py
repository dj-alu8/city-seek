"""What every photo source has to offer. Register new ones in providers/__init__.py."""
from abc import ABC, abstractmethod


def photo(provider, key, **fields):
    """One candidate. Unknown values stay None: nothing is guessed here."""
    record = {
        "id": f"{provider}-{key}", "provider": provider, "title": "", "description": "", "categories": [],
        "author": None, "sourceUrl": None, "imageUrl": None, "mime": "image/jpeg",
        "licenseName": None, "licenseUrl": None, "restrictions": "", "licenseWarnings": [],
        "capturedAt": None, "lat": None, "lon": None,
        "heading": None, "headingSource": None, "fov": None, "panorama": False,
        "width": None, "height": None, "sha1": None, "sequence": None, "providerQuality": None,
    }
    unknown = set(fields) - set(record)
    if unknown:
        raise TypeError(f"unknown photo fields: {sorted(unknown)}")
    return {**record, **fields}


class ImageProvider(ABC):
    name: str
    #: Hosts image files may be downloaded from.
    hosts: tuple = ()
    #: Credit the platform itself asks for, next to the photographer.
    credit: str | None = None

    def __init__(self, client):
        self.client = client
        #: Remarks for the report, for example about photos just outside the area.
        self.notes = []

    def unavailable(self):
        """Why the provider cannot run now (a missing token, for example), or None."""
        return None

    @abstractmethod
    def near(self, area):
        """Photos taken inside area.search metres around area.lat, area.lon."""

    def named(self, query):
        """Photos whose text mentions the query. Sources without text search return nothing."""
        return []


def number(value):
    try:
        out = float(value)
    except (TypeError, ValueError):
        return None
    return out if out == out and abs(out) != float("inf") else None
