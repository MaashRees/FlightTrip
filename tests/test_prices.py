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

    def call(a, b, first, last):
        calls.append((a, b, first, last))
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
