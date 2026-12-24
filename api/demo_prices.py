"""Prix FICTIFS, pour développer sans appeler Kiwi (PRICE_SOURCE=demo).

Ils dépendent de la distance et varient de façon stable : le même vol donne
toujours le même prix le même jour. Chaque réponse porte `demo: true`, et
l'interface doit l'afficher.
"""

from datetime import date, timedelta
from hashlib import sha256
from math import pi, sin

from .geo import haversine_km

HISTORY_DAYS = 60


def _noise(*parts) -> float:
    digest = sha256("|".join(map(str, parts)).encode()).digest()
    return int.from_bytes(digest[:6], "big") / 2**48


def leg_price(a: dict, b: dict, flight_day: date, seen_on: date) -> int:
    km, key = haversine_km(a, b), (a["id"], b["id"], flight_day)
    base = (28 + 0.055 * km) * (0.8 + 0.6 * _noise(*key))
    t = seen_on.toordinal()
    wave = 0.09 * sin(2 * pi * (t / (17 + 14 * _noise(*key, "p")) + _noise(*key, "q")))
    return round(base * (1 + wave + 0.05 * (_noise(*key, t) - 0.5)))


def quote(legs: list[tuple[dict, dict, date]], today: date) -> dict:
    result = []
    for a, b, day in legs:
        km = haversine_km(a, b)
        stops = 0 if km < 5500 else 1 if km < 13000 else 2
        result.append({
            "from": a["id"], "to": b["id"], "date": day.isoformat(), "problem": None, "seen_at": None,
            "offer": {
                "price": leg_price(a, b, day, today),
                "duration_min": round(km / 830 * 60 + 35 + stops * 130), "stops": stops,
                "from_iata": None, "to_iata": None, "departure": None, "arrival": None,
                "airlines": [], "cabin_bag": True, "url": None,
            },
        })
    history = []
    for back in range(HISTORY_DAYS - 1, -1, -1):
        seen = today - timedelta(days=back)
        history.append({
            "date": seen.isoformat(),
            "total": sum(leg_price(a, b, day, seen) for a, b, day in legs),
        })
    return {
        "demo": True, "currency": "EUR", "total": sum(l["offer"]["price"] for l in result),
        "legs": result, "history": history,
    }
