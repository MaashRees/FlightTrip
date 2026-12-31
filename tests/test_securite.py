"""Protections contre les abus : limites par visiteur, quota Kiwi, alertes, en-têtes.

Aucun appel réseau : Kiwi et le service de notification sont remplacés.
"""
import json
import os
import tempfile
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("PRICE_SOURCE", "demo")
os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())

from api import alerts as alerts_module
from api import kiwi, main, prices as prices_module
from api.alerts import Alerts
from api.cities import Cities, fold
from api.limits import Limiter, client_ip
from api.prices import Prices

cities = Cities()
city = lambda q: cities.get(cities.search(fold(q), 1)[0]["id"])
PARIS, TOKYO, LIMA, ROME = city("paris"), city("tokyo"), city("lima"), city("rome")
DAY = date.today() + timedelta(days=60)
client = TestClient(main.app)


@pytest.fixture
def calls(monkeypatch):
    """Faux Kiwi qui ne trouve aucun vol : chaque vol coûte donc deux appels (noms, puis codes)."""
    made = []
    monkeypatch.setattr(kiwi, "_call", lambda a, b, first, last, extra=None: made.append((a, b)) or [])
    return made


@pytest.fixture
def real_prices(monkeypatch, tmp_path, calls):
    """L'API en mode prix réels, avec une base vide et des limites neuves."""
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setattr(main, "DEMO", False)
    monkeypatch.setattr(main, "prices", Prices(cities.get))
    monkeypatch.setattr(main, "kiwi_limit", Limiter(3, 3600))
    main.requests_limit.clear()
    return calls


def legs(*pairs, day=DAY):
    return {"legs": [{"from_id": a["id"], "to_id": b["id"], "date": day.isoformat()} for a, b in pairs]}


# Limites par visiteur

def test_limite_glissante_sans_compte_partiel():
    limit = Limiter(3, 60)
    assert limit.take("a", 2) and not limit.take("a", 2)  # refusé en entier, rien de compté
    assert limit.take("a", 1) and not limit.take("a")
    assert limit.take("b", 3)  # chaque visiteur a sa propre limite
    assert limit.take("a", 0)


def test_limite_oublie_les_vieilles_demandes(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr("api.limits.time.monotonic", lambda: now[0])
    limit = Limiter(1, 60)
    assert limit.take("a") and not limit.take("a")
    now[0] += 61
    assert limit.take("a") and not limit.used.get("b")


class FakeRequest:
    def __init__(self, headers, host="10.0.0.2"):
        self.headers, self.client = headers, type("C", (), {"host": host})()


def test_adresse_du_visiteur_ajoutee_par_le_proxy():
    # Le début de l'en-tête est écrit par le navigateur : seule la fin, ajoutée par Traefik, compte.
    assert client_ip(FakeRequest({"x-forwarded-for": "1.2.3.4, 203.0.113.9"})) == "203.0.113.9"
    assert client_ip(FakeRequest({})) == "10.0.0.2"
    # En IPv6, tout le bloc /64 compte pour un seul visiteur
    one = client_ip(FakeRequest({"x-forwarded-for": "2001:db8:1:2::1"}))
    assert one == client_ip(FakeRequest({"x-forwarded-for": "2001:db8:1:2:ffff:abcd:1:2"})) == "2001:db8:1:2::/64"
    assert one != client_ip(FakeRequest({"x-forwarded-for": "2001:db8:1:3::1"}))
    assert client_ip(FakeRequest({"x-forwarded-for": "::ffff:203.0.113.9"})) == "203.0.113.9"


def test_trop_de_demandes_d_un_coup(monkeypatch):
    monkeypatch.setattr(main, "requests_limit", Limiter(2, 60))
    assert client.get("/api/cities", params={"q": "paris"}).status_code == 200
    assert client.get("/api/cities", params={"q": "paris"}).status_code == 200
    r = client.get("/api/cities", params={"q": "paris"})
    assert r.status_code == 429 and r.headers["retry-after"] == "60" and "minute" in r.json()["detail"]
    assert client.get("/api/health").status_code == 200  # le contrôle de santé de Coolify passe toujours


# Recherches Kiwi

def test_seuls_les_vols_sans_prix_recent_sont_comptes(real_prices):
    assert client.post("/api/quotes", json=legs((PARIS, TOKYO), (TOKYO, LIMA))).status_code == 200
    assert client.post("/api/quotes", json=legs((PARIS, TOKYO), (TOKYO, LIMA))).status_code == 200  # déjà connus
    calls = len(real_prices)
    r = client.post("/api/quotes", json=legs((LIMA, ROME), (ROME, PARIS)))  # 2 vols de plus : 4 > 3
    assert r.status_code == 429 and "jour" in r.json()["detail"] and len(real_prices) == calls


def test_date_trop_lointaine_refusee(real_prices):
    far = date.today() + timedelta(days=main.MAX_DAYS_AHEAD + 1)
    assert client.post("/api/quotes", json=legs((PARIS, TOKYO), day=far)).status_code == 422
    assert real_prices == []


def test_vol_pas_encore_en_vente_ni_cherche_ni_suivi(real_prices):
    later = date.today() + timedelta(days=400)  # un tour du monde d'un an : le retour est loin
    r = client.post("/api/quotes", json=legs((PARIS, TOKYO), (TOKYO, PARIS), day=later))
    assert r.status_code == 200 and [l["problem"] for l in r.json()["legs"]] == ["later", "later"]
    assert real_prices == [] and main.prices._rows("SELECT COUNT(*) FROM watched")[0][0] == 0


def test_vol_passe_sans_recherche(calls, monkeypatch, tmp_path):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    past = date.today() - timedelta(days=3)
    leg = Prices(cities.get).quote([(PARIS, TOKYO, past)])["legs"][0]
    assert leg["problem"] == "none" and calls == []


def test_chaque_appel_a_kiwi_est_compte(calls, monkeypatch, tmp_path):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    p = Prices(cities.get)
    p.quote([(PARIS, TOKYO, DAY)])
    assert len(calls) == 2 and p.count[1] == 2  # le second essai, par les codes, compte aussi


def test_part_du_quota_gardee_pour_le_releve(calls, monkeypatch, tmp_path):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setattr(prices_module, "MAX_PER_DAY", 4)  # visiteurs : 3 appels au plus
    p = Prices(cities.get)
    key = (PARIS["id"], TOKYO["id"], DAY.isoformat(), "")
    p.count = (date.today(), 2)
    with pytest.raises(kiwi.KiwiError):
        p.refresh(key)  # un visiteur : le second appel dépasserait sa part
    p.count = (date.today(), 2)
    p.refresh(key, for_visitor=False)  # le relevé quotidien peut aller jusqu'au bout
    assert p.count[1] == 4


def test_table_des_recherches_en_cours_videe(calls, monkeypatch, tmp_path):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    p = Prices(cities.get)
    p.quote([(PARIS, TOKYO, DAY), (TOKYO, LIMA, DAY)])
    assert p.busy == {}


# Alertes

SUB = {"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": {"p256dh": "x", "auth": "y"}}
LEGS = [(1, 2, DAY.isoformat())]


@pytest.fixture
def push(monkeypatch, tmp_path):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    sent = []
    monkeypatch.setattr(alerts_module, "webpush", lambda sub, data, **k: sent.append(json.loads(data)))
    return Alerts(Prices(cities.get)), sent


def test_pas_d_alerte_sans_notification_d_essai(push):
    alerts, sent = push
    alerts.turn_on(SUB, "t1", "Japon", LEGS, "https://x.fr", confirm=False)
    assert len(sent) == 1  # l'essai a quand même eu lieu


def test_mise_a_jour_silencieuse_d_une_alerte_verifiee(push):
    alerts, sent = push
    alerts.turn_on(SUB, "t1", "Japon", LEGS, "https://x.fr", confirm=True)
    alerts.turn_on(SUB, "t1", "Japon 2", LEGS, "https://x.fr", confirm=False)
    assert len(sent) == 1 and alerts.status(SUB["endpoint"], "t1")["name"] == "Japon 2"
    other = {**SUB, "keys": {"p256dh": "autre", "auth": "y"}}
    alerts.turn_on(other, "t1", "Japon 3", LEGS, "https://x.fr", confirm=False)
    assert len(sent) == 2  # autres clés : nouvel essai


def test_trop_d_alertes_activees(monkeypatch):
    monkeypatch.setattr(main, "DEMO", False)
    monkeypatch.setattr(main, "alerts_limit", Limiter(0, 3600))
    body = {**legs((PARIS, TOKYO)), "subscription": SUB, "trip_id": "t1", "name": "Japon"}
    r = client.post("/api/alerts/on", json=body)
    assert r.status_code == 429


# En-têtes et documentation

def test_en_tetes_de_securite():
    h = client.get("/api/health").headers
    assert h["x-frame-options"] == "DENY" and "camera=()" in h["permissions-policy"]
    assert "form-action 'self'" in h["content-security-policy"]
    assert "strict-transport-security" not in h  # pas de HSTS sur une adresse en http
    secure = TestClient(main.app, base_url="https://testserver").get("/api/health").headers
    assert secure["strict-transport-security"] == "max-age=31536000"


def test_documentation_de_l_api_masquee():
    assert client.get("/api/docs").status_code == 404
    assert client.get("/api/openapi.json").status_code == 404
