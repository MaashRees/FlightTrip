"""Prix réels, avec un faux Kiwi : aucun appel réseau."""
import os
import tempfile
from datetime import date, datetime, timedelta, timezone

import pytest

os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())
from api import kiwi, prices as prices_module
from api.cities import Cities, fold
from api.prices import Prices

cities = Cities()
DAY = date.today() + timedelta(days=60)
city = lambda q: cities.get(cities.search(fold(q), 1)[0]["id"])
PARIS, TOKYO, LIMA = city("paris"), city("tokyo"), city("lima")
ASKED = []  # filtres reçus par le faux Kiwi, appel par appel


def flight(a, b, price, day=DAY):
    return {
        "price": price, "bookingUrl": "https://kiwi.com/u/x", "baggage": {"cabinBag": 0},
        "outbound": {
            "from": a, "to": b, "durationSeconds": 7200, "stops": 0,
            "departureTime": f"{day}T10:00:00", "arrivalTime": f"{day}T12:00:00",
            "segments": [{"carrierName": "Air X"}],
        },
    }


@pytest.fixture
def fake(monkeypatch, tmp_path):
    """`answers` associe (départ, arrivée) tels qu'envoyés à Kiwi à une liste de vols."""
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    answers, calls = {}, []
    ASKED.clear()

    def call(a, b, first, last, extra=None):
        calls.append((a, b, first, last))
        ASKED.append(extra or {})
        found = answers.get((a, b), [])
        if isinstance(found, Exception):
            raise found
        return found

    monkeypatch.setattr(kiwi, "_call", call)
    return answers, calls


def test_ville_homonyme_ecartee(fake):
    answers, calls = fake
    answers["Paris", "Victoria"] = [flight("CDG", "MEL", 500)]
    answers["CDG", "SEZ"] = [flight("CDG", "SEZ", 700)]
    answers["ORY", "SEZ"] = [flight("ORY", "SEZ", 700)]
    sey = city("seychelles")
    offer = Prices(cities.get).quote([(PARIS, sey, DAY)])["legs"][0]["offer"]
    assert offer["to_iata"] == "SEZ" and len(calls) == 2


def test_total_et_reutilisation(fake):
    answers, calls = fake
    answers["Paris", "Tokyo"] = [flight("CDG", "HND", 600), flight("ORY", "NRT", 410)]
    answers["Tokyo", "Paris"] = [flight("NRT", "CDG", 500)]
    p = Prices(cities.get)
    legs = [(PARIS, TOKYO, DAY), (TOKYO, PARIS, DAY + timedelta(days=9))]
    q = p.quote(legs)
    assert q["total"] == 910 and q["demo"] is False
    assert q["history"] == [{"date": date.today().isoformat(), "total": 910}]
    p.quote(legs)
    assert len(calls) == 2  # prix récents : pas de nouvelle recherche


def test_vol_manquant_pas_de_faux_total(fake):
    fake[0]["Paris", "Tokyo"] = [flight("CDG", "HND", 600)]
    q = Prices(cities.get).quote([(PARIS, TOKYO, DAY), (TOKYO, LIMA, DAY)])
    assert q["total"] is None and q["history"] == []
    assert [l["problem"] for l in q["legs"]] == [None, "none"]


def test_panne_kiwi_garde_le_dernier_prix(fake):
    answers, _ = fake
    answers["Paris", "Tokyo"] = [flight("CDG", "HND", 600)]
    p = Prices(cities.get)
    p.quote([(PARIS, TOKYO, DAY)])
    old = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    p._rows("UPDATE offers SET seen_at=?, seen_day=?", (old, (date.today() - timedelta(days=1)).isoformat()))
    answers["Paris", "Tokyo"] = kiwi.KiwiError("panne")
    leg = p.quote([(PARIS, TOKYO, DAY)])["legs"][0]
    assert leg["offer"]["price"] == 600 and leg["seen_at"] == old
    assert p.quote([(TOKYO, LIMA, DAY)])["legs"][0]["problem"] == "none"


def test_suivi_quotidien_construit_l_historique(fake):
    answers, calls = fake
    answers["Paris", "Tokyo"] = [flight("CDG", "HND", 600)]
    p = Prices(cities.get)
    p.quote([(PARIS, TOKYO, DAY)])
    assert p.watch_once(pause=0) == 0  # déjà relevé aujourd'hui
    yesterday = datetime.now(timezone.utc) - timedelta(days=1)
    p._rows("UPDATE offers SET seen_at=?, seen_day=?",
            (yesterday.isoformat(), (date.today() - timedelta(days=1)).isoformat()))
    answers["Paris", "Tokyo"] = [flight("CDG", "HND", 540)]
    assert p.watch_once(pause=0) == 1
    assert [h["total"] for h in p.quote([(PARIS, TOKYO, DAY)])["history"]] == [600, 540]
    assert len(calls) == 2


def test_limite_quotidienne(fake, monkeypatch):
    monkeypatch.setattr(prices_module, "MAX_PER_DAY", 0)
    leg = Prices(cities.get).quote([(PARIS, TOKYO, DAY)])["legs"][0]
    assert leg["problem"] == "error" and fake[1] == []


def test_historique_garde_apres_redemarrage(fake):
    fake[0]["Paris", "Tokyo"] = [flight("CDG", "HND", 600)]
    Prices(cities.get).quote([(PARIS, TOKYO, DAY)])
    assert Prices(cities.get).quote([(PARIS, TOKYO, DAY)])["total"] == 600 and len(fake[1]) == 1


def test_filtres_envoyes_a_kiwi_et_prix_a_part(fake):
    answers, calls = fake
    answers["Paris", "Tokyo"] = [flight("CDG", "HND", 600)]
    p = Prices(cities.get)
    filters = prices_module.signature(adults=2, max_stops=0, hours="morning", cabin_bag=True)
    assert filters == "a2.s0.hmorning.b"
    assert prices_module.kiwi_args(filters) == {
        "adults": 2, "max_sector_stopovers": 0, "dtime_from": 5, "dtime_to": 12, "adults_hand_bags": [1, 1]}
    assert p.quote([(PARIS, TOKYO, DAY)], filters)["filters"] == filters
    assert ASKED[-1]["adults"] == 2
    answers["Paris", "Tokyo"] = [flight("CDG", "HND", 450)]
    q = p.quote([(PARIS, TOKYO, DAY)])  # sans filtre : une autre recherche, un autre prix
    assert q["total"] == 450 and ASKED[-1] == {} and len(calls) == 2
    assert p.quote([(PARIS, TOKYO, DAY)], filters)["total"] == 600 and len(calls) == 2


def test_enfants_bebes_et_tri_envoyes_a_kiwi():
    filters = prices_module.signature(adults=2, children=1, infants=1, cabin_bag=True, sort="quality")
    assert filters == "a2.e1.n1.b.oquality"
    assert prices_module.kiwi_args(filters) == {
        "adults": 2, "children": 1, "infants": 1, "sort": "quality",
        "adults_hand_bags": [1, 1], "children_hand_bags": [1]}
    assert prices_module.travelers(filters) == 3 and prices_module.travelers("") == 1
    assert prices_module.signature(sort="price") == ""  # le tri par défaut ne change rien


def _three():
    cheap_slow = flight("CDG", "HND", 400)
    cheap_slow["outbound"].update(durationSeconds=11 * 3600, stops=1, departureTime=f"{DAY}T06:00:00")
    middle = flight("CDG", "HND", 440)
    middle["outbound"].update(durationSeconds=3 * 3600, departureTime=f"{DAY}T09:00:00")
    fast = flight("CDG", "HND", 600)
    fast["outbound"].update(durationSeconds=2 * 3600, departureTime=f"{DAY}T12:00:00")
    return [fast, cheap_slow, middle]


def test_tri_meilleur_compromis_et_plus_rapide(fake):
    answers, _ = fake
    answers["Paris", "Tokyo"] = _three()
    p = Prices(cities.get)
    assert p.quote([(PARIS, TOKYO, DAY)])["total"] == 400  # le moins cher, même avec 11 h de voyage
    best = p.quote([(PARIS, TOKYO, DAY)], "oquality")["legs"][0]["offer"]
    assert best["price"] == 440  # 40 € de plus pour 8 h de moins
    assert 400 in [o["price"] for o in best["options"]]  # le moins cher reste proposé
    assert ASKED[-1]["sort"] == "quality"
    assert p.quote([(PARIS, TOKYO, DAY)], "oduration")["total"] == 600


def test_horaires_escales_et_autres_vols(fake):
    answers, _ = fake
    direct = flight("CDG", "HND", 900)
    slow = flight("ORY", "NRT", 500)
    slow["outbound"].update(stops=1, durationSeconds=60000, departureTime=f"{DAY}T06:00:00",
                            arrivalTime=f"{DAY + timedelta(days=1)}T08:40:00")
    slow["outbound"]["segments"] = [
        {"from": "ORY", "to": "IST", "carrierName": "Turkish", "flightNumber": "TK1", "departureTime": f"{DAY}T06:00:00",
         "arrivalTime": f"{DAY}T10:00:00"},
        {"from": "IST", "to": "NRT", "carrierName": "Turkish", "flightNumber": "TK2",
         "departureTime": f"{DAY}T13:00:00", "arrivalTime": f"{DAY + timedelta(days=1)}T08:40:00"},
    ]
    late = flight("CDG", "HND", 700)
    late["outbound"].update(departureTime=f"{DAY}T22:00:00", arrivalTime=f"{DAY + timedelta(days=1)}T18:00:00")
    twin = dict(slow, price=520)  # mêmes horaires que le moins cher : pas proposé
    answers["Paris", "Tokyo"] = [direct, slow, late, twin]
    offer = Prices(cities.get).quote([(PARIS, TOKYO, DAY)])["legs"][0]["offer"]
    assert offer["price"] == 500 and [s["to"] for s in offer["segments"]] == ["IST", "NRT"]
    assert offer["arrival"].startswith(str(DAY + timedelta(days=1)))
    assert [o["price"] for o in offer["options"]] == [900, 700]  # par heure de départ : 10 h, 22 h
    assert all("options" not in o for o in offer["options"]) and offer["others"] == []


def test_vols_restants_gardes_pour_le_choix(fake, monkeypatch):
    monkeypatch.setattr(prices_module, "MAX_OPTIONS", 1)
    found = []
    for hour, price in ((10, 400), (7, 450), (15, 480), (19, 500)):
        f = flight("CDG", "HND", price)
        f["outbound"].update(departureTime=f"{DAY}T{hour:02}:00:00", arrivalTime=f"{DAY}T{hour + 2:02}:00:00")
        found.append(f)
    fake[0]["Paris", "Tokyo"] = found
    offer = Prices(cities.get).quote([(PARIS, TOKYO, DAY)])["legs"][0]["offer"]
    assert offer["price"] == 400 and [o["price"] for o in offer["options"]] == [450]
    assert [o["departure"][11:13] for o in offer["others"]] == ["15", "19"]


def test_base_d_avant_les_filtres_reprise(fake, tmp_path):
    import sqlite3
    db = sqlite3.connect(tmp_path / "prices.db")
    db.executescript(
        "CREATE TABLE offers (from_id INTEGER, to_id INTEGER, flight_day TEXT, seen_day TEXT, seen_at TEXT, offer TEXT,"
        " PRIMARY KEY (from_id, to_id, flight_day, seen_day));"
        "CREATE TABLE watched (from_id INTEGER, to_id INTEGER, flight_day TEXT, last_asked TEXT,"
        " PRIMARY KEY (from_id, to_id, flight_day));")
    now = datetime.now(timezone.utc)
    db.execute("INSERT INTO offers VALUES (?,?,?,?,?,?)",
               (PARIS["id"], TOKYO["id"], DAY.isoformat(), now.date().isoformat(), now.isoformat(), '{"price": 610}'))
    db.commit()
    db.close()
    q = Prices(cities.get).quote([(PARIS, TOKYO, DAY)])
    assert q["total"] == 610 and fake[1] == []  # prix d'avant gardé, pas de nouvelle recherche


def test_total_et_courbe_suivent_le_vol_choisi(fake):
    answers, _ = fake
    cheap = flight("CDG", "HND", 400)
    late = flight("CDG", "HND", 650)
    late["outbound"].update(departureTime=f"{DAY}T20:00:00", arrivalTime=f"{DAY}T22:00:00")
    answers["Paris", "Tokyo"] = [cheap, late]
    p = Prices(cities.get)
    offer = p.quote([(PARIS, TOKYO, DAY)])["legs"][0]["offer"]
    choice = prices_module.flight_id(offer["options"][0])
    q = p.quote([(PARIS, TOKYO, DAY)], "", [choice])
    assert q["total"] == 650 and q["history"][-1]["total"] == 650
    assert p.quote([(PARIS, TOKYO, DAY)], "", ["vol-disparu"])["total"] == 400  # plus proposé : le vol proposé
    assert p.total([(PARIS["id"], TOKYO["id"], DAY.isoformat(), "", choice)]) == 650
    assert p.total([(PARIS["id"], TOKYO["id"], DAY.isoformat(), "", "vol-disparu")]) is None  # l'alerte attend
