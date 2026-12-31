import os
import tempfile
from datetime import date
from itertools import permutations
from random import Random

import pytest
from fastapi.testclient import TestClient

os.environ["PRICE_SOURCE"] = "demo"
os.environ["DATA_DIR"] = tempfile.mkdtemp()

from api.geo import _exact, _heuristic, haversine_km, length
from api.main import app, cities

client = TestClient(app)


def find(q: str) -> dict:
    return client.get("/api/cities", params={"q": q}).json()[0]


@pytest.mark.parametrize("q,name", [
    ("paris", "Paris"), ("lome", "Lomé"), ("le caire", "Le Caire"), ("Londres", "Londres"),
    ("tokyo", "Tokyo"), ("bali", "Bali (Denpasar)"), ("new york", "New York"),
    ("sao paulo", "São Paulo"), ("zanzibar", "Zanzibar"), ("marrakech", "Marrakech"),
])
def test_recherche_en_francais(q, name):
    assert find(q)["name"] == name


def test_recherche_trop_courte():
    assert client.get("/api/cities", params={"q": "p"}).json() == []


@pytest.mark.parametrize("round_trip", [True, False])
def test_ordre_optimal_verifie_par_force_brute(round_trip):
    rng = Random(3)
    stops = rng.sample(list(cities.by_id.values())[:500], 7)
    dist = [[haversine_km(a, b) for b in stops] for a in stops]
    best = min(length([0, *p], dist, round_trip) for p in permutations(range(1, 7)))
    assert length(_exact(dist, round_trip), dist, round_trip) == pytest.approx(best)


def test_methode_rapide_proche_de_l_optimum():
    rng = Random(5)
    for _ in range(10):
        stops = rng.sample(list(cities.by_id.values())[:500], 9)
        dist = [[haversine_km(a, b) for b in stops] for a in stops]
        order = _heuristic(dist, True)
        assert sorted(order) == list(range(9)) and order[0] == 0
        assert length(order, dist, True) <= length(_exact(dist, True), dist, True) * 1.1


def test_optimisation_garde_le_depart():
    ids = [find(q)["id"] for q in ("paris", "tokyo", "madrid", "bangkok", "le caire")]
    r = client.post("/api/routes/optimize", json={"city_ids": ids}).json()
    assert r["city_ids"][0] == ids[0] and sorted(r["city_ids"]) == sorted(ids)
    assert r["km_after"] < r["km_before"]


def test_vingt_etapes_et_refus_au_dela():
    ids = list(cities.by_id)[:21]
    assert client.post("/api/routes/optimize", json={"city_ids": ids[:20]}).status_code == 200
    assert client.post("/api/routes/optimize", json={"city_ids": ids}).status_code == 422


def test_prix_signales_fictifs_et_coherents():
    a, b = find("paris")["id"], find("tokyo")["id"]
    body = {"legs": [{"from_id": a, "to_id": b, "date": "2027-03-01"},
                     {"from_id": b, "to_id": a, "date": "2027-03-20"}]}
    r = client.post("/api/quotes", json=body).json()
    assert r["demo"] is True
    assert r["total"] == sum(l["offer"]["price"] for l in r["legs"]) == r["history"][-1]["total"]
    assert r["history"][-1]["date"] == date.today().isoformat()
    assert client.post("/api/quotes", json=body).json() == r



def test_filtres_de_vol():
    a, b = find("paris")["id"], find("tokyo")["id"]
    legs = [{"from_id": a, "to_id": b, "date": "2027-03-01"}]
    alone = client.post("/api/quotes", json={"legs": legs}).json()
    two = client.post("/api/quotes", json={"legs": legs, "filters": {"adults": 2, "max_stops": 0}}).json()
    assert two["total"] == 2 * alone["total"]  # prix du groupe
    offer = two["legs"][0]["offer"]
    assert offer["departure"] < offer["arrival"] and len(offer["options"]) == 3
    family = client.post("/api/quotes", json={"legs": legs, "filters": {"adults": 2, "children": 1, "sort": "quality"}}).json()
    assert family["total"] == 3 * alone["total"] and family["filters"] == "a2.e1.oquality"
    for wrong in ({"adults": 0}, {"adults": 10}, {"cabin": "X"}, {"hours": "nuit"}, {"max_stops": 3},
                  {"adults": 5, "children": 5}, {"infants": 2}, {"sort": "avis"}, {"children": -1}):
        assert client.post("/api/quotes", json={"legs": legs, "filters": wrong}).status_code == 422


def test_ville_et_adresse_inconnues():
    assert client.post("/api/routes/optimize", json={"city_ids": [1, 2]}).status_code == 404
    assert client.get("/api/nimporte").status_code == 404


def test_pas_de_sortie_du_dossier_web():
    assert "fastapi" not in client.get("/%2e%2e/%2e%2e/api/requirements.txt").text


def test_quartiers_absents_et_photo_sans_mosaique():
    names = [c["name"] for c in client.get("/api/cities", params={"q": "paris"}).json()]
    assert not any(n.startswith("Paris 1") for n in names)
    assert "Montage" not in find("istanbul")["photo"]["file"]
