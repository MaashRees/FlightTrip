"""Prix FICTIFS, pour développer sans appeler Kiwi (PRICE_SOURCE=demo).

Ils dépendent de la distance et varient de façon stable : le même vol donne
toujours le même prix le même jour. Chaque réponse porte `demo: true`, et
l'interface doit l'afficher.
"""

from datetime import date, datetime, time, timedelta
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


def _offer(a: dict, b: dict, day: date, price: int, stops: int, hour: int, km: float) -> dict:
    minutes = round(km / 830 * 60 + 35 + stops * 130)
    leave = datetime.combine(day, time(hour, 5 * int(12 * _noise(a["id"], b["id"], hour))))
    land = leave + timedelta(minutes=minutes)
    return {
        "price": price, "duration_min": minutes, "stops": stops,
        "from_iata": None, "to_iata": None, "departure": leave.isoformat(), "arrival": land.isoformat(),
        "airlines": [], "segments": [], "bags": {"personal": 1, "cabin": 1, "checked": 0},
        "cabin_bag": True, "url": None,
    }


def quote(legs: list[tuple[dict, dict, date]], today: date, adults: float = 1) -> dict:
    result = []
    for a, b, day in legs:
        km = haversine_km(a, b)
        stops = 0 if km < 5500 else 1 if km < 13000 else 2
        price = round(leg_price(a, b, day, today) * adults)
        offer = _offer(a, b, day, price, stops, 6 + int(8 * _noise(a["id"], b["id"], day)), km)
        offer["options"] = [
            _offer(a, b, day, round(price * 1.18), stops, 9, km),
            _offer(a, b, day, round(price * 1.35), max(0, stops - 1), 15, km),
            _offer(a, b, day, round(price * 1.1), stops + 1, 20, km),
        ]
        offer["others"] = [_offer(a, b, day, round(price * 1.5), stops, 12, km)]
        result.append({"from": a["id"], "to": b["id"], "date": day.isoformat(), "problem": None, "seen_at": None,
                       "offer": offer})
    history = []
    for back in range(HISTORY_DAYS - 1, -1, -1):
        seen = today - timedelta(days=back)
        history.append({
            "date": seen.isoformat(),
            "total": round(sum(leg_price(a, b, day, seen) for a, b, day in legs) * adults),
        })
    return {
        "demo": True, "currency": "EUR", "total": sum(l["offer"]["price"] for l in result),
        "legs": result, "history": history, "filters": "",
    }
