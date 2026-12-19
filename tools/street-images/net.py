"""HTTP for the providers: one request at a time, retry with backoff, host allow-list for image files."""
import gzip
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

MAX_IMAGE = 25 * 1024 * 1024
MAGIC = ((b"\xff\xd8\xff", ".jpg"), (b"\x89PNG\r\n\x1a\n", ".png"), (b"RIFF", ".webp"))


class NetError(RuntimeError):
    pass


def user_agent():
    """Wikimedia asks for contact details. They are personal, so they are sent only if the operator sets them."""
    contact = os.environ.get("STREET_IMAGES_CONTACT", "").strip()
    return "street-image-collector/1.0 (" + (contact or "offline research tool") + ")"


def open_url(request, timeout=60):
    return urllib.request.urlopen(request, timeout=timeout)


class Client:
    def __init__(self, opener=open_url, sleep=time.sleep, attempts=4, pause=0.1):
        self.opener, self.sleep, self.attempts, self.pause = opener, sleep, attempts, pause

    def _read(self, url, data=None, secret=None, limit=None):
        host = urllib.parse.urlparse(url).netloc
        last = None
        for attempt in range(self.attempts):
            request = urllib.request.Request(url, data=data, headers={"User-Agent": user_agent(), "Accept-Encoding": "gzip"})
            if secret:  # not forwarded when the server redirects, and never part of a message
                request.add_unredirected_header("Authorization", secret)
            wait = 2 * 2 ** attempt
            try:
                with self.opener(request) as response:
                    body = response.read() if limit is None else response.read(limit + 1)
                    final = response.geturl()
                self.sleep(self.pause)
                return body, final
            except urllib.error.HTTPError as error:
                last = f"HTTP {error.code}"
                if error.code not in (408, 429) and error.code < 500:
                    break
                after = (error.headers or {}).get("Retry-After", "")
                wait = min(120, int(after)) if after.isdigit() else wait
            except OSError as error:  # URLError and timeouts
                last = type(error).__name__
            if attempt + 1 < self.attempts:
                self.sleep(wait)
        raise NetError(f"{host}: {last}")

    def json(self, url, params=None, post=False, secret=None):
        query = urllib.parse.urlencode(params or {})
        if not post and query:
            url += "?" + query
        body, _ = self._read(url, query.encode() if post else None, secret)
        try:
            return json.loads((gzip.decompress(body) if body[:2] == b"\x1f\x8b" else body).decode("utf-8"))
        except (ValueError, OSError, EOFError):
            raise NetError(f"{urllib.parse.urlparse(url).netloc}: the answer is not JSON") from None

    def image(self, url, hosts):
        """(bytes, file extension). Only https, only the provider's own hosts, only real image data."""
        check_host(url, hosts)
        body, final = self._read(url, limit=MAX_IMAGE)
        check_host(final, hosts)
        if len(body) > MAX_IMAGE:
            raise NetError("image is larger than 25 MB")
        for magic, ext in MAGIC:
            if body.startswith(magic) and (ext != ".webp" or body[8:12] == b"WEBP"):
                return body, ext
        raise NetError("the download is not a JPEG, PNG or WebP image")


def check_host(url, hosts):
    parts = urllib.parse.urlparse(url)
    if parts.scheme != "https" or not any(parts.hostname == h or (parts.hostname or "").endswith("." + h) for h in hosts):
        raise NetError("image address is outside the provider's hosts")
