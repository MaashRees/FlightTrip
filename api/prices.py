"""Prix réels : recherche, mise en mémoire et suivi quotidien.

Seuls des vols (ville, ville, date) sont enregistrés, jamais qui les a demandés.
"""

import json
import logging
import os
import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from . import kiwi

log = logging.getLogger("uvicorn.error")

FRESH = timedelta(hours=6)       # un prix plus récent est réutilisé tel quel
RECENT = timedelta(hours=36)     # au-delà, un prix ne peut plus déclencher d'alerte
WATCH_DAYS = 30                  # un vol n'est plus suivi 30 jours après la dernière visite
MAX_PER_DAY = int(os.getenv("KIWI_MAX_PER_DAY") or 400)
VISITOR_SHARE = 0.75             # le reste du quota est gardé pour le relevé quotidien et les alertes
FLEX = timedelta(days=3)         # élargissement si aucun vol le jour voulu
ON_SALE = timedelta(days=366)    # plus loin, les compagnies ne vendent pas encore : rien à chercher

SCHEMA = """
CREATE TABLE IF NOT EXISTS offers (
  from_id INTEGER, to_id INTEGER, flight_day TEXT, seen_day TEXT, seen_at TEXT, offer TEXT,
  PRIMARY KEY (from_id, to_id, flight_day, seen_day)
);
CREATE TABLE IF NOT EXISTS watched (
  from_id INTEGER, to_id INTEGER, flight_day TEXT, last_asked TEXT,
  PRIMARY KEY (from_id, to_id, flight_day)
);
"""


def connect() -> sqlite3.Connection:
    path = Path(os.getenv("DATA_DIR") or Path(__file__).parent.parent / "data") / "prices.db"
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(path, check_same_thread=False)
        db.executescript(SCHEMA)
    except (OSError, sqlite3.OperationalError) as e:
        log.warning("Historique non conservé, %s inaccessible : %s", path, e)
        db = sqlite3.connect(":memory:", check_same_thread=False)
        db.executescript(SCHEMA)
    return db


def summarize(flight: dict) -> dict:
    """Ce que l'application affiche d'un vol Kiwi."""
    out = flight["outbound"]
    url = flight.get("bookingUrl") or ""
    return {
        "price": round(flight["price"]),
        "duration_min": round(out["durationSeconds"] / 60),
        "stops": out["stops"],
        "from_iata": out["from"], "to_iata": out["to"],
        "departure": out["departureTime"], "arrival": out["arrivalTime"],
        "airlines": list(dict.fromkeys(s["carrierName"] for s in out["segments"])),
        "cabin_bag": bool((flight.get("baggage") or {}).get("cabinBag")),
        "url": url if url.startswith("https://") else None,
    }


def on_sale(key: tuple) -> bool:
    """Vol à venir que les compagnies vendent déjà."""
    today = date.today()
    return today.isoformat() <= key[2] <= (today + ON_SALE).isoformat()


class Prices:
    def __init__(self, get_city):
        self.get_city = get_city
        self.db = connect()
        self.lock = threading.Lock()
        self.pool = ThreadPoolExecutor(3, thread_name_prefix="kiwi")
        self.busy: dict[tuple, threading.Lock] = {}
        self.count = (date.today(), 0)
        self.also_watch = set  # vols suivis sans limite de durée (alertes)

    def _rows(self, sql: str, args: tuple = ()) -> list[tuple]:
        with self.lock, self.db:
            return self.db.execute(sql, args).fetchall()

    def _spend(self, for_visitor: bool) -> None:
        """Compte un appel à Kiwi. Les demandes des visiteurs n'ont droit qu'à une part du quota."""
        with self.lock:
            day, used = self.count
            used = used if day == date.today() else 0
            limit = int(MAX_PER_DAY * VISITOR_SHARE) if for_visitor else MAX_PER_DAY
            if used >= limit:
                raise kiwi.KiwiError("limite quotidienne de recherches atteinte")
            self.count = (date.today(), used + 1)

    def stale(self, keys: list[tuple]) -> int:
        """Nombre de vols à venir sans prix récent : ceux qu'une demande ferait chercher chez Kiwi."""
        now = datetime.now(timezone.utc)
        stale = 0
        for key in set(keys):
            if not on_sale(key):
                continue
            known = self.latest(key)
            stale += not known or now - known[0] >= FRESH
        return stale

    def latest(self, key: tuple) -> tuple[datetime, dict | None] | None:
        rows = self._rows(
            "SELECT seen_at, offer FROM offers WHERE from_id=? AND to_id=? AND flight_day=? "
            "ORDER BY seen_at DESC LIMIT 1", key)
        return (datetime.fromisoformat(rows[0][0]), json.loads(rows[0][1])) if rows else None

    def refresh(self, key: tuple, for_visitor: bool = True) -> tuple[datetime, dict | None]:
        """Prix récent d'un vol. Deux demandes simultanées ne font qu'une recherche."""
        with self.lock:
            busy = self.busy.setdefault(key, threading.Lock())
        try:
            with busy:
                known = self.latest(key)
                now = datetime.now(timezone.utc)
                if known and now - known[0] < FRESH:
                    return known
                a, b, day = self.get_city(key[0]), self.get_city(key[1]), date.fromisoformat(key[2])
                place = lambda c: (c["name"].split(" (")[0], (c["lat"], c["lng"]))
                wider = (max(date.today(), day - FLEX), day + FLEX)
                flights = kiwi.search(place(a), place(b), day, day, wider, lambda: self._spend(for_visitor))
                offer = summarize(flights[0]) if flights else None
                self._rows(
                    "INSERT OR REPLACE INTO offers VALUES (?,?,?,?,?,?)",
                    (*key, date.today().isoformat(), now.isoformat(), json.dumps(offer, ensure_ascii=False)))
                return now, offer
        finally:
            with self.lock:  # sinon la table grandit à chaque vol demandé
                if self.busy.get(key) is busy and not busy.locked():
                    del self.busy[key]

    def _leg(self, key: tuple) -> dict:
        problem = None
        try:
            if not on_sale(key):  # vol passé, ou pas encore en vente : le dernier prix connu suffit
                seen, offer = self.latest(key) or (None, None)
                if not offer and key[2] > date.today().isoformat():
                    problem = "later"
            else:
                seen, offer = self.refresh(key)
        except kiwi.KiwiError as e:
            log.warning("Kiwi, vol %s : %s", key, e)
            seen, offer = self.latest(key) or (None, None)
            problem = None if offer else "error"
        if not offer and not problem:
            problem = "none"
        return {
            "from": key[0], "to": key[1], "date": key[2], "problem": problem,
            "seen_at": seen.isoformat() if seen else None, "offer": offer,
        }

    def quote(self, legs: list[tuple[dict, dict, date]]) -> dict:
        today = date.today()
        keys = [(a["id"], b["id"], day.isoformat()) for a, b, day in legs]
        for key in keys:
            if on_sale(key):
                self._rows("INSERT OR REPLACE INTO watched VALUES (?,?,?,?)", (*key, today.isoformat()))
        result = list(self.pool.map(self._leg, keys))

        # Le total d'un jour n'existe que si tous les vols ont un prix ce jour-là.
        by_day: dict[str, dict[tuple, int]] = {}
        for key in set(keys):
            for seen_day, offer in self._rows(
                "SELECT seen_day, offer FROM offers WHERE from_id=? AND to_id=? AND flight_day=?", key):
                if offer := json.loads(offer):
                    by_day.setdefault(seen_day, {})[key] = offer["price"]
        history = [
            {"date": d, "total": sum(found[k] for k in keys)}
            for d, found in sorted(by_day.items()) if len(found) == len(set(keys))
        ]
        complete = all(l["offer"] for l in result)
        return {
            "demo": False, "currency": "EUR", "legs": result, "history": history,
            "total": sum(l["offer"]["price"] for l in result) if complete else None,
        }

    def total(self, keys: list[tuple]) -> int | None:
        """Prix du voyage si chaque vol a un prix récent, sinon rien."""
        offers = [self.latest(key) for key in keys]
        now = datetime.now(timezone.utc)
        if any(not o or not o[1] or now - o[0] > RECENT for o in offers):
            return None
        return sum(o[1]["price"] for o in offers)

    def watch_once(self, pause: float = 5) -> int:
        """Relève une fois par jour les vols demandés récemment."""
        today = date.today()
        for key in self.also_watch():
            self._rows("INSERT OR REPLACE INTO watched VALUES (?,?,?,?)", (*key, today.isoformat()))
        self._rows("DELETE FROM watched WHERE flight_day < ? OR last_asked < ?",
                   (today.isoformat(), (today - timedelta(days=WATCH_DAYS)).isoformat()))
        todo = self._rows(
            "SELECT from_id, to_id, flight_day FROM watched w WHERE NOT EXISTS (SELECT 1 FROM offers o "
            "WHERE o.from_id=w.from_id AND o.to_id=w.to_id AND o.flight_day=w.flight_day AND o.seen_day=?)",
            (today.isoformat(),))
        done = 0
        for key in todo:
            try:
                self.refresh(key, for_visitor=False)
                done += 1
            except kiwi.KiwiError as e:
                log.warning("Suivi interrompu : %s", e)
                break  # Kiwi ne répond pas ou limite atteinte : on réessaiera plus tard
            time.sleep(pause)
        return done

    def watch_forever(self, then) -> None:
        """Chaque heure : relève ce qui manque aujourd'hui, puis appelle `then` (les alertes)."""
        while True:
            time.sleep(3600)
            try:
                if done := self.watch_once():
                    log.info("Suivi des prix : %s vols relevés", done)
                if sent := then():
                    log.info("Alertes : %s notifications envoyées", sent)
            except Exception:
                log.exception("Suivi des prix")
