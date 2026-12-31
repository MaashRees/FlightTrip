"""Alertes de baisse de prix : ni Kiwi ni service de notification ne sont appelés."""
import json
import os
import tempfile
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())
from pywebpush import WebPushException

from api import alerts as module
from api.alerts import AlertError, Alerts, allowed
from api.cities import Cities
from api.prices import Prices, flight_id

cities = Cities()
DAY = (date.today() + timedelta(days=60)).isoformat()
LEGS = [(1, 2, DAY, ""), (2, 1, DAY, "")]
SUB = {"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": {"p256dh": "x", "auth": "y"}}


@pytest.fixture
def setup(monkeypatch, tmp_path):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    sent = []
    monkeypatch.setattr(module, "webpush", lambda sub, data, **k: sent.append(json.loads(data)))
    prices = Prices(cities.get)
    return prices, Alerts(prices), sent


def put(prices, total, age=timedelta(0)):
    seen = datetime.now(timezone.utc) - age
    for leg in LEGS:
        prices._rows("INSERT OR REPLACE INTO offers VALUES (?,?,?,?,?,?,?)",
                     (*leg, seen.date().isoformat(), seen.isoformat(), json.dumps({"price": total // 2})))


def turn_on(alerts, **k):
    return alerts.turn_on(k.pop("sub", SUB), k.pop("trip", "t1"), "Japon", k.pop("legs", LEGS), "https://x.fr", True)


@pytest.mark.parametrize("url, ok", [
    ("https://fcm.googleapis.com/fcm/send/a", True),
    ("https://web.push.apple.com/a", True),
    ("https://wns2-par02p.notify.windows.com/w/?token=a", True),
    ("https://updates.push.services.mozilla.com/wpush/v2/a", True),
    ("http://fcm.googleapis.com/a", False),
    ("https://fcm.googleapis.com:8443/a", False),
    ("https://fcm.googleapis.com@127.0.0.1/a", False),
    ("https://fcm.googleapis.com.pirate.fr/a", False),
    ("https://169.254.169.254/latest", False),
    ("https://[::1", False),
])
def test_seuls_les_services_de_notification(url, ok):
    assert allowed(url) is ok


def test_alerte_une_seule_fois_par_baisse(setup):
    prices, alerts, sent = setup
    put(prices, 1000)
    assert turn_on(alerts)["below"] == 950
    assert len(sent) == 1  # confirmation
    put(prices, 960)
    assert alerts.check() == 0  # moins de 5 %
    put(prices, 900)
    assert alerts.check() == 1 and "900" in sent[-1]["title"] and sent[-1]["url"] == "/voyage/t1"
    assert alerts.check() == 0  # déjà signalé
    put(prices, 840)
    assert alerts.check() == 1


def test_prix_ancien_ou_incomplet_sans_alerte(setup):
    prices, alerts, sent = setup
    put(prices, 1000, timedelta(days=5))
    assert turn_on(alerts)["below"] is None
    assert alerts.check() == 0 and alerts.status(SUB["endpoint"], "t1")["below"] is None
    put(prices, 800)
    assert alerts.check() == 0  # premier prix connu : sert de référence
    assert alerts.status(SUB["endpoint"], "t1")["below"] == 760 and len(sent) == 1


def test_envoi_rate_puis_reussi(setup, monkeypatch):
    prices, alerts, sent = setup
    put(prices, 1000)
    turn_on(alerts)
    put(prices, 800)
    good = module.webpush

    def down(*a, **k):
        raise WebPushException("panne", response=SimpleNamespace(status_code=503))

    monkeypatch.setattr(module, "webpush", down)
    assert alerts.check() == 0
    monkeypatch.setattr(module, "webpush", good)
    assert alerts.check() == 1


def test_appareil_disparu_supprime(setup, monkeypatch):
    prices, alerts, _ = setup
    put(prices, 1000)
    turn_on(alerts)
    put(prices, 800)

    def gone(*a, **k):
        raise WebPushException("fini", response=SimpleNamespace(status_code=410))

    monkeypatch.setattr(module, "webpush", gone)
    alerts.check()
    assert alerts.status(SUB["endpoint"], "t1") == {"on": False}
    with pytest.raises(AlertError):
        turn_on(alerts)  # essai refusé : rien n'est enregistré
    assert alerts.status(SUB["endpoint"], "t1") == {"on": False}


def test_vols_suivis_tant_que_l_alerte_est_active(setup):
    prices, alerts, _ = setup
    turn_on(alerts)
    assert prices.also_watch() == set(LEGS)
    alerts.turn_off(SUB["endpoint"], "t1")
    assert prices.also_watch() == set()


def test_depart_passe_supprime(setup):
    _, alerts, sent = setup
    turn_on(alerts, legs=[(1, 2, (date.today() - timedelta(days=1)).isoformat(), "")])
    alerts.check()
    assert alerts.status(SUB["endpoint"], "t1") == {"on": False} and len(sent) == 1


def test_alerte_d_avant_les_filtres_suit_toujours_son_voyage(setup):
    prices, alerts, sent = setup
    put(prices, 1000)
    turn_on(alerts)
    old_legs = json.dumps([list(leg[:3]) for leg in LEGS])  # enregistrée avant l'arrivée des filtres
    prices._rows("UPDATE alerts SET legs=?", (old_legs,))
    status = alerts.status(SUB["endpoint"], "t1")
    assert status["legs"] == f"1-2-{DAY},2-1-{DAY}" and status["filters"] == ""
    assert prices.also_watch() == set(LEGS)
    put(prices, 900)
    assert alerts.check() == 1 and "900" in sent[-1]["title"]


def test_cle_conservee_au_redemarrage(setup):
    _, alerts, _ = setup
    assert Alerts(Prices(cities.get)).public_key == alerts.public_key and len(alerts.public_key) == 87


def test_adresse_interdite_et_limite(setup, monkeypatch):
    _, alerts, sent = setup
    with pytest.raises(AlertError):
        turn_on(alerts, sub={**SUB, "endpoint": "https://127.0.0.1/a"})
    monkeypatch.setattr(module, "MAX_PER_DEVICE", 1)
    turn_on(alerts)
    turn_on(alerts)  # réactiver le même voyage reste possible
    with pytest.raises(AlertError):
        turn_on(alerts, trip="t2")
    assert len(sent) == 2


def test_vrai_chiffrement_accepte_par_la_bibliotheque(monkeypatch, tmp_path):
    """Sans remplacer webpush : seule la requête finale est interceptée."""
    import base64

    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    import pywebpush

    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()
    device = ec.generate_private_key(ec.SECP256R1())
    point = device.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    auth, posted = os.urandom(16), []

    def post(self, url, **k):
        posted.append((url, k))
        return SimpleNamespace(status_code=201, text="", reason="Created", headers={})

    monkeypatch.setattr(pywebpush.requests.Session, "post", post)
    monkeypatch.setattr(pywebpush.requests, "post", lambda url, **k: post(None, url, **k))
    turn_on(Alerts(Prices(cities.get)), sub={**SUB, "keys": {"p256dh": b64(point), "auth": b64(auth)}})
    url, k = posted[0]
    headers = {n.lower(): v for n, v in k["headers"].items()}
    assert url == SUB["endpoint"] and headers["authorization"].startswith("vapid ") and headers["ttl"] == "86400"
    import http_ece
    assert json.loads(http_ece.decrypt(k["data"], private_key=device, auth_secret=auth))["title"] == "Alerte activée : Japon"


def test_alerte_suit_le_vol_choisi(setup):
    prices, alerts, sent = setup
    late = {"departure": f"{DAY}T20:00:00", "arrival": f"{DAY}T22:00:00", "segments": [{"flight": "AF2"}], "airlines": []}
    choice = flight_id(late)

    def offers(main1, chosen1, main2):
        seen = datetime.now(timezone.utc)
        for leg, offer in ((LEGS[0], {"price": main1, "options": [dict(late, price=chosen1)]}), (LEGS[1], {"price": main2})):
            prices._rows("INSERT OR REPLACE INTO offers VALUES (?,?,?,?,?,?,?)",
                         (*leg, seen.date().isoformat(), seen.isoformat(), json.dumps(offer)))

    offers(400, 700, 400)
    legs = [(*LEGS[0], choice), LEGS[1]]  # vol choisi au premier trajet seulement
    status = turn_on(alerts, legs=legs)
    assert status["below"] == 1045 and status["choices"] == f"{choice}|"  # 700 + 400, moins 5 %
    assert prices.also_watch() == set(LEGS)
    offers(100, 700, 400)  # seul le vol non choisi baisse
    assert alerts.check() == 0

    def without_choice(main1):
        seen = datetime.now(timezone.utc)
        prices._rows("INSERT OR REPLACE INTO offers VALUES (?,?,?,?,?,?,?)",
                     (*LEGS[0], seen.date().isoformat(), seen.isoformat(), json.dumps({"price": main1})))

    without_choice(100)  # le vol choisi n'est plus proposé : pas de fausse baisse à 500 €
    assert prices.total(legs) is None and alerts.check() == 0
    assert alerts.status(SUB["endpoint"], "t1")["below"] == 1045  # référence inchangée
    offers(100, 500, 400)  # le vol choisi revient, en baisse : 900 €
    assert alerts.check() == 1 and "900" in sent[-1]["title"]
