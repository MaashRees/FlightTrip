"""Recherche de vols par l'accès officiel de Kiwi.com pour les programmes.

https://mcp.kiwi.com est public et sans clé (https://www.kiwi.com/en/pages/mcp/).
Il est pensé pour les assistants : rester sur de petits volumes.
"""

import json
import urllib.error
import urllib.request
from datetime import date
from math import asin, cos, radians, sin, sqrt
from pathlib import Path

URL = "https://mcp.kiwi.com/"
AIRPORTS = json.loads((Path(__file__).parent / "data" / "airports.json").read_text(encoding="utf-8"))
NEAR_KM = 150  # au-delà, Kiwi a compris une autre ville du même nom


class KiwiError(Exception):
    """Kiwi n'a pas répondu, ou pas comme prévu."""


def _km(a: tuple, b: tuple) -> float:
    lat1, lat2 = radians(a[0]), radians(b[0])
    h = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin(radians(b[1] - a[1]) / 2) ** 2
    return 2 * 6371 * asin(min(1.0, sqrt(h)))


def is_near(iata: str, point: tuple) -> bool:
    airport = AIRPORTS.get(iata)
    return bool(airport) and _km(airport, point) <= NEAR_KM


def nearest_airport(point: tuple) -> str:
    """Le grand aéroport le plus proche à moins de 120 km, sinon le plus proche tout court."""
    ranked = sorted((_km(a, point), code) for code, a in AIRPORTS.items())
    large = [code for km, code in ranked if km <= 120 and AIRPORTS[code][2]]
    return large[0] if large else ranked[0][1]


def _call(fly_from: str, fly_to: str, first: date, last: date, extra: dict | None = None) -> list[dict]:
    arguments = {
        "flyFrom": fly_from, "flyTo": fly_to, "currency": "EUR", "locale": "fr",
        "departureDate": first.strftime("%d/%m/%Y"), "departureDateTo": last.strftime("%d/%m/%Y"),
        **(extra or {}),
    }
    request = urllib.request.Request(
        URL,
        json.dumps({
            "jsonrpc": "2.0", "id": 1, "method": "tools/call",
            "params": {"name": "search-flight", "arguments": arguments},
        }).encode(),
        {
            "Content-Type": "application/json", "Accept": "application/json, text/event-stream",
            "MCP-Protocol-Version": "2025-06-18", "User-Agent": "FlightTrip/0.1",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=40) as r:
            body = r.read().decode()
        if not body.lstrip().startswith("{"):  # flux d'événements
            body = next(l[5:] for l in body.splitlines() if l.startswith("data:"))
        result = json.loads(body)["result"]
        found = result["structuredContent"]
        if result.get("isError") or found.get("error"):
            raise KiwiError(str(found.get("error")))
        if found["currency"] != "EUR":
            raise KiwiError(f"devise inattendue : {found['currency']}")
        return found["itineraries"]
    except (urllib.error.URLError, TimeoutError, OSError, StopIteration, ValueError, KeyError, TypeError) as e:
        raise KiwiError(f"{type(e).__name__}: {e}") from e


def search(origin: tuple, dest: tuple, first: date, last: date, wider: tuple | None = None,
           spend=lambda: None, extra: dict | None = None) -> list[dict]:
    """Vols du moins cher au plus cher. `origin` et `dest` : (nom, (lat, lng)).
    `extra` : filtres passés tels quels à Kiwi (voyageurs, classe, escales, horaires, bagages).

    Premier essai avec les noms, pour couvrir tous les aéroports d'une ville. Sans
    résultat valable, second et dernier essai avec les codes, sur les dates `wider`.
    `spend` est appelé avant chaque appel à Kiwi ; il lève KiwiError pour l'empêcher.
    """
    def keep(found):
        good = [
            i for i in found
            if is_near(i["outbound"]["from"], origin[1]) and is_near(i["outbound"]["to"], dest[1])
        ]
        return sorted(good, key=lambda i: i["price"])

    spend()
    flights = keep(_call(origin[0], dest[0], first, last, extra))
    if flights:
        return flights
    a, b = nearest_airport(origin[1]), nearest_airport(dest[1])
    if a == b:
        return []
    spend()
    found = _call(a, b, *(wider or (first, last)), extra)
    return sorted(
        (i for i in found if i["outbound"]["from"] == a and i["outbound"]["to"] == b),
        key=lambda i: i["price"],
    )
