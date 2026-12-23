"""Recherche de villes et adresse de leurs photos."""

import json
import re
import unicodedata
from functools import lru_cache
from hashlib import md5
from pathlib import Path
from urllib.parse import quote

MOSAIC = re.compile(r"montage|collage|mosa", re.I)  # une vraie vue est plus lisible
DATA = Path(__file__).parent / "data" / "cities.json"


def fold(text: str) -> str:
    """« São Paulo » -> « sao paulo », pour chercher sans accents ni tirets."""
    text = unicodedata.normalize("NFKD", text.replace("’", "'"))
    text = "".join(c for c in text if not unicodedata.combining(c)).lower()
    return " ".join(text.replace("-", " ").replace("'", " ").split())


def picture(filename: str) -> dict:
    """Miniatures Wikimedia Commons (largeurs standard) et page qui crédite l'auteur."""
    name = filename.replace(" ", "_")
    h = md5(name.encode()).hexdigest()
    path, enc = f"{h[0]}/{h[:2]}", quote(name)
    base = "https://upload.wikimedia.org/wikipedia/commons"
    thumb = f"{base}/thumb/{path}/{enc}"
    return {
        "file": filename,
        "small": f"{thumb}/500px-{enc}",
        "large": f"{thumb}/960px-{enc}",
        "original": f"{base}/{path}/{enc}",
        "page": f"https://commons.wikimedia.org/wiki/File:{enc}",
    }


class Cities:
    def __init__(self, path: Path = DATA):
        self.by_id: dict[int, dict] = {}
        self.index: list[tuple[str, list[str], dict]] = []
        for c in json.loads(path.read_text(encoding="utf-8")):
            self.by_id[c["id"]] = c
            self.index.append((fold(c["name"]), [fold(a) for a in c["alias"]], c))
        self.search = lru_cache(maxsize=2048)(self._search)

    def get(self, city_id: int) -> dict | None:
        return self.by_id.get(city_id)

    def _search(self, q: str, limit: int) -> list[dict]:
        """`q` est déjà normalisé. À rang égal, la plus peuplée d'abord."""
        found = []
        for name, aliases, c in self.index:
            if name == q:
                rank = 0
            elif q in aliases:
                rank = 1
            elif name.startswith(q):
                rank = 2
            elif any(a.startswith(q) for a in aliases):
                rank = 3
            elif f" {q}" in name:
                rank = 4
            else:
                continue
            # Une grande ville au nom proche passe avant un village au nom exact.
            found.append((c["pop"] * (1, 0.8, 0.3, 0.15, 0.1)[rank], c))
        found.sort(key=lambda f: -f[0])
        return [public(c) for _, c in found[:limit]]


def public(c: dict) -> dict:
    image, banner = c.get("photo"), c.get("banner")
    if not image or (banner and MOSAIC.search(image)):
        image = banner or image
    return {
        "id": c["id"], "name": c["name"], "cc": c["cc"], "lat": c["lat"], "lng": c["lng"],
        "photo": picture(image) if image else None,
    }
