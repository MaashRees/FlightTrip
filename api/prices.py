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

MAX_OPTIONS = 4                  # autres vols proposés pour chaque trajet
MAX_OTHERS = 12                  # vols restants, gardés pour qu'on puisse en choisir un
HOURS = {"morning": (5, 12), "afternoon": (12, 18), "evening": (18, 23)}  # heure de départ, locale

# Un vol est repéré par (ville de départ, ville d'arrivée, jour, filtres). `filters` vaut ''
# sans filtre : les prix enregistrés avant l'arrivée des filtres restent valables.
TABLES = {
    "offers": """CREATE TABLE IF NOT EXISTS offers (
  from_id INTEGER, to_id INTEGER, flight_day TEXT, filters TEXT NOT NULL DEFAULT '',
  seen_day TEXT, seen_at TEXT, offer TEXT,
  PRIMARY KEY (from_id, to_id, flight_day, filters, seen_day)
)""",
    "watched": """CREATE TABLE IF NOT EXISTS watched (
  from_id INTEGER, to_id INTEGER, flight_day TEXT, filters TEXT NOT NULL DEFAULT '', last_asked TEXT,
  PRIMARY KEY (from_id, to_id, flight_day, filters)
)""",
}
OLD_COLUMNS = {
    "offers": "from_id, to_id, flight_day, '', seen_day, seen_at, offer",
    "watched": "from_id, to_id, flight_day, '', last_asked",
}


def _setup(db: sqlite3.Connection) -> None:
    for table, create in TABLES.items():
        columns = [c[1] for c in db.execute(f"PRAGMA table_info({table})")]
        if columns and "filters" not in columns:  # base d'avant les filtres : on la recopie
            db.executescript(
                f"BEGIN; ALTER TABLE {table} RENAME TO old_{table}; {create}; "
                f"INSERT INTO {table} SELECT {OLD_COLUMNS[table]} FROM old_{table}; DROP TABLE old_{table}; COMMIT;")
        db.executescript(create + ";")


def connect() -> sqlite3.Connection:
    path = Path(os.getenv("DATA_DIR") or Path(__file__).parent.parent / "data") / "prices.db"
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(path, check_same_thread=False)
        _setup(db)
    except (OSError, sqlite3.OperationalError) as e:
        log.warning("Historique non conservé, %s inaccessible : %s", path, e)
        db = sqlite3.connect(":memory:", check_same_thread=False)
        _setup(db)
    return db


SORTS = ("price", "quality", "duration")  # le moins cher, le meilleur compromis, le plus rapide
HOUR_VALUE = 15  # meilleur compromis : une heure de voyage en moins vaut 15 € par voyageur


def signature(adults: int = 1, cabin: str = "M", max_stops: int | None = None, hours: str = "any",
              max_hours: int | None = None, cabin_bag: bool = False, checked_bag: bool = False,
              children: int = 0, infants: int = 0, sort: str = "price") -> str:
    """Filtres d'un voyage en texte court et stable, '' sans filtre. Ex. : 'a2.e1.s0.hmorning.b.oquality'."""
    parts = []
    if adults != 1:
        parts.append(f"a{adults}")
    if children:
        parts.append(f"e{children}")  # enfants de 2 à 11 ans
    if infants:
        parts.append(f"n{infants}")  # bébés de moins de 2 ans
    if cabin != "M":
        parts.append(f"c{cabin}")
    if max_stops is not None:
        parts.append(f"s{max_stops}")
    if hours != "any":
        parts.append(f"h{hours}")
    if max_hours:
        parts.append(f"d{max_hours}")
    if cabin_bag:
        parts.append("b")
    if checked_bag:
        parts.append("k")
    if sort != "price":
        parts.append(f"o{sort}")
    return ".".join(parts)


def sort_of(filters: str) -> str:
    return next((p[1:] for p in filters.split(".") if p.startswith("o")), "price")


def travelers(filters: str) -> int:
    """Voyageurs qui paient un siège : adultes et enfants (un bébé voyage sur les genoux)."""
    counts = {p[0]: int(p[1:]) for p in filters.split(".") if p[:1] in ("a", "e") and p[1:].isdigit()}
    return counts.get("a", 1) + counts.get("e", 0)


def rank(flights: list[dict], filters: str) -> list[dict]:
    """Vols dans l'ordre voulu : le premier est celui proposé, compté dans le total et suivi."""
    sort = sort_of(filters)
    hours = lambda f: f["outbound"]["durationSeconds"] / 3600
    if sort == "duration":
        return sorted(flights, key=lambda f: (f["outbound"]["durationSeconds"], f["price"]))
    if sort == "quality":
        people = travelers(filters)
        return sorted(flights, key=lambda f: (f["price"] / people + HOUR_VALUE * hours(f), f["price"]))
    return sorted(flights, key=lambda f: f["price"])


def kiwi_args(filters: str) -> dict:
    """Ce que Kiwi doit recevoir pour ces filtres. Les prix sont alors ceux du groupe, bagages compris."""
    args, adults, children, parts = {}, 1, 0, [p for p in filters.split(".") if p]
    for part in parts:
        kind, value = part[0], part[1:]
        if kind == "a":
            adults = args["adults"] = int(value)
        elif kind == "e":
            children = args["children"] = int(value)
        elif kind == "n":
            args["infants"] = int(value)
        elif kind == "o":
            args["sort"] = value
        elif kind == "c":
            args["cabinClass"] = value
        elif kind == "s":
            args["max_sector_stopovers"] = int(value)
        elif kind == "h":
            args["dtime_from"], args["dtime_to"] = HOURS[value]
        elif kind == "d":
            args["max_fly_duration"] = int(value)
    if "b" in parts:
        args["adults_hand_bags"] = [1] * adults
        if children:
            args["children_hand_bags"] = [1] * children
    if "k" in parts:
        args["adults_hold_bags"] = [1] * adults
        if children:
            args["children_hold_bags"] = [1] * children
    return args


def summarize(flight: dict) -> dict:
    """Ce que l'application affiche d'un vol Kiwi."""
    out = flight["outbound"]
    url = flight.get("bookingUrl") or ""
    bags = flight.get("baggage") or {}
    return {
        "price": round(flight["price"]),
        "duration_min": round(out["durationSeconds"] / 60),
        "stops": out["stops"],
        "from_iata": out["from"], "to_iata": out["to"],
        "departure": out["departureTime"], "arrival": out["arrivalTime"],
        "airlines": list(dict.fromkeys(s["carrierName"] for s in out["segments"])),
        "segments": [
            {"from": s.get("from"), "to": s.get("to"), "departure": s.get("departureTime"),
             "arrival": s.get("arrivalTime"), "airline": s.get("carrierName"), "flight": s.get("flightNumber")}
            for s in out["segments"]
        ],
        "bags": {"personal": bags.get("personalItem", 0), "cabin": bags.get("cabinBag", 0),
                 "checked": bags.get("checkedBag", 0)},
        "cabin_bag": bool(bags.get("cabinBag")),
        "url": url if url.startswith("https://") else None,
    }


def alternatives(flights: list[dict]) -> tuple[list[dict], list[dict]]:
    """Autres vols, en plus du premier (celui proposé) : ceux à mettre en avant (moins cher,
    direct, plus rapide, plus tôt, plus tard, puis les suivants dans l'ordre voulu) et tous
    les autres. Triés par heure de départ."""
    first, rest = flights[0], flights[1:]
    departure = lambda f: f["outbound"]["departureTime"]
    candidates = [
        min((f for f in rest if f["price"] < first["price"]), key=lambda f: f["price"], default=None),
        min((f for f in rest if f["outbound"]["stops"] == 0), key=lambda f: f["price"], default=None),
        min(rest, key=lambda f: f["outbound"]["durationSeconds"], default=None),
        min(rest, key=departure, default=None),
        max(rest, key=departure, default=None),
        *rest,  # déjà dans l'ordre voulu
    ]
    picked, seen = [], {(departure(first), first["outbound"]["arrivalTime"])}
    for f in candidates:
        if f is None or (departure(f), f["outbound"]["arrivalTime"]) in seen:
            continue
        seen.add((departure(f), f["outbound"]["arrivalTime"]))
        picked.append(f)
        if len(picked) == MAX_OPTIONS:
            break
    others = []
    for f in rest:
        if (departure(f), f["outbound"]["arrivalTime"]) not in seen and len(others) < MAX_OTHERS:
            seen.add((departure(f), f["outbound"]["arrivalTime"]))
            others.append(f)
    by_time = lambda found: sorted((summarize(f) for f in found), key=lambda o: o["departure"] or "")
    return by_time(picked), by_time(others)


def flight_id(o: dict) -> str:
    """Repère d'un vol, le même que dans l'application (flightId) : horaires et numéros de vol."""
    numbers = "+".join(s.get("flight") or "" for s in o.get("segments") or [])
    return "|".join([o.get("departure") or "", o.get("arrival") or "", numbers or "+".join(o.get("airlines") or [])])


def chosen_price(offer: dict, choice: str | None) -> int | None:
    """Prix du vol choisi, ou du vol proposé sans choix ; rien si le vol choisi n'est plus proposé."""
    if not choice:
        return offer["price"]
    for o in [offer, *(offer.get("options") or []), *(offer.get("others") or [])]:
        if flight_id(o) == choice:
            return o["price"]
    return None


def price_of(offer: dict, choice: str | None) -> int:
    """Prix du vol choisi s'il est encore proposé, sinon celui du vol proposé."""
    found = chosen_price(offer, choice)
    return offer["price"] if found is None else found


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
            "SELECT seen_at, offer FROM offers WHERE from_id=? AND to_id=? AND flight_day=? AND filters=? "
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
                flights = kiwi.search(place(a), place(b), day, day, wider, lambda: self._spend(for_visitor),
                                      kiwi_args(key[3]))
                offer = None
                flights = rank(flights, key[3])
                if flights:
                    options, others = alternatives(flights)
                    offer = {**summarize(flights[0]), "options": options, "others": others}
                self._rows(
                    "INSERT OR REPLACE INTO offers (from_id, to_id, flight_day, filters, seen_day, seen_at, offer) "
                    "VALUES (?,?,?,?,?,?,?)",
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

    def quote(self, legs: list[tuple[dict, dict, date]], filters: str = "", choices: list | None = None) -> dict:
        """Prix des vols. `choices` : repère du vol choisi pour chaque trajet (ou None) ; le total
        et la courbe suivent alors ces vols tant qu'ils sont proposés."""
        today = date.today()
        keys = [(a["id"], b["id"], day.isoformat(), filters) for a, b, day in legs]
        choice = dict(zip(keys, choices or []))
        for key in keys:
            if on_sale(key):
                self._rows("INSERT OR REPLACE INTO watched VALUES (?,?,?,?,?)", (*key, today.isoformat()))
        result = list(self.pool.map(self._leg, keys))

        # Le total d'un jour n'existe que si tous les vols ont un prix ce jour-là.
        by_day: dict[str, dict[tuple, int]] = {}
        for key in set(keys):
            for seen_day, offer in self._rows(
                "SELECT seen_day, offer FROM offers WHERE from_id=? AND to_id=? AND flight_day=? AND filters=?", key):
                if offer := json.loads(offer):
                    by_day.setdefault(seen_day, {})[key] = price_of(offer, choice.get(key))
        history = [
            {"date": d, "total": sum(found[k] for k in keys)}
            for d, found in sorted(by_day.items()) if len(found) == len(set(keys))
        ]
        complete = all(l["offer"] for l in result)
        return {
            "demo": False, "currency": "EUR", "legs": result, "history": history, "filters": filters,
            "total": sum(price_of(l["offer"], choice.get(k)) for k, l in zip(keys, result)) if complete else None,
        }

    def total(self, legs: list[tuple]) -> int | None:
        """Prix du voyage si chaque vol a un prix récent, sinon rien. Un trajet est (départ,
        arrivée, jour, filtres) suivi, s'il y en a un, du repère du vol choisi. Si un vol choisi
        n'est plus proposé ce jour-là, rien non plus : l'alerte ne compare pas un autre vol."""
        offers = [self.latest(tuple(leg[:4])) for leg in legs]
        now = datetime.now(timezone.utc)
        if any(not o or not o[1] or now - o[0] > RECENT for o in offers):
            return None
        found = [chosen_price(o[1], leg[4] if len(leg) > 4 else None) for o, leg in zip(offers, legs)]
        return None if None in found else sum(found)

    def watch_once(self, pause: float = 5) -> int:
        """Relève une fois par jour les vols demandés récemment."""
        today = date.today()
        for key in self.also_watch():
            self._rows("INSERT OR REPLACE INTO watched VALUES (?,?,?,?,?)", (*key, today.isoformat()))
        self._rows("DELETE FROM watched WHERE flight_day < ? OR last_asked < ?",
                   (today.isoformat(), (today - timedelta(days=WATCH_DAYS)).isoformat()))
        todo = self._rows(
            "SELECT from_id, to_id, flight_day, filters FROM watched w WHERE NOT EXISTS (SELECT 1 FROM offers o "
            "WHERE o.from_id=w.from_id AND o.to_id=w.to_id AND o.flight_day=w.flight_day AND o.filters=w.filters "
            "AND o.seen_day=?)",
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
