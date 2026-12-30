"""Comptes : essai de 7 jours, connexion Auth0 simulée, appareils, synchronisation, liens, alertes.

Aucun appel à Auth0, à Kiwi ni aux services de notification.
"""
import os
import tempfile
from datetime import date, timedelta
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("PRICE_SOURCE", "demo")
os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())

from api import account_routes, accounts as accounts_module, auth0 as auth0_api, main
from api.accounts import Accounts, safe_next
from api.limits import Limiter

H = {"X-FlightTrip": "1"}
AUTH0 = {"DOMAIN_AUTH0": "flighttrip.eu.auth0.com", "ID_CLIENT_AUTH0": "client",
         "SECRET_KEY_AUTH0": "secret", "AUTH0_CALLBACK_URL": "http://testserver/auth/callback"}
GUIDE = {"id": "g1", "name": "Islande", "steps": []}


@pytest.fixture
def acc(monkeypatch, tmp_path):
    """Comptes activés, base neuve, horloge réglable."""
    for k, v in AUTH0.items():
        monkeypatch.setenv(k, v)
    accounts = Accounts(tmp_path / "accounts.db")
    accounts.on_delete, accounts.on_merge = main.alerts.forget_user, main.alerts.move_user
    accounts.on_trips_deleted = main.alerts.forget_trips
    monkeypatch.setattr(account_routes, "accounts", accounts)
    monkeypatch.setattr(main, "accounts", accounts)
    monkeypatch.setattr(main.alerts, "is_active", accounts.is_active)
    monkeypatch.setattr(account_routes, "trial_limit", Limiter(100, 3600))
    main.requests_limit.clear()
    now = [1_800_000_000.0]
    monkeypatch.setattr(accounts_module.time, "time", lambda: now[0])
    accounts.now = now
    return accounts


def device() -> TestClient:
    return TestClient(main.app)


def trial(client: TestClient) -> dict:
    r = client.post("/api/trial", headers=H)
    assert r.status_code == 200, r.text
    return r.json()


def sync(client, since=0, changes=()):
    return client.post("/api/sync", headers=H, json={"since": since, "changes": list(changes)})


def change(data, at, kind="guide", id="g1"):
    return {"kind": kind, "id": id, "updated_at": at, "data": data}


# Activation et essai

def test_comptes_desactives_sans_auth0(monkeypatch):
    for k in AUTH0:
        monkeypatch.delenv(k, raising=False)
    c = device()
    assert c.get("/api/me").json() == {"enabled": False, "user": None}
    assert c.post("/api/trial", headers=H).status_code == 404
    assert c.get("/auth/login", follow_redirects=False).status_code == 404


def test_essai_de_sept_jours(acc):
    c = device()
    assert c.post("/api/trial").status_code == 403  # sans l'en-tête du site
    user = trial(c)["user"]
    assert user["kind"] == "trial" and user["active"] and user["email"] is None
    assert user["trial_ends_at"] - acc.now[0] == 7 * 86400 and user["deleted_at"] - user["trial_ends_at"] == 30 * 86400
    cookie = c.cookies.get(account_routes.COOKIE)
    assert cookie and acc._rows("SELECT COUNT(*) FROM sessions WHERE token=?", (cookie,))[0][0] == 0  # empreinte seulement
    assert trial(c)["user"]["trial_ends_at"] == user["trial_ends_at"]  # pas de second essai sur le même appareil


def test_fin_d_essai_pause_puis_effacement(acc):
    c = device()
    trial(c)
    assert sync(c, changes=[change(GUIDE, 1)]).status_code == 200
    acc.now[0] += 7 * 86400 + 1
    me = c.get("/api/me").json()["user"]
    assert me["active"] is False
    r = sync(c)
    assert r.status_code == 403 and r.json()["code"] == "paused"
    acc.now[0] += 29 * 86400
    assert acc.cleanup() == 0 and acc._rows("SELECT COUNT(*) FROM items")[0][0] == 1  # encore là
    acc.now[0] += 2 * 86400
    assert acc.cleanup() == 1
    assert acc._rows("SELECT COUNT(*) FROM items")[0][0] == 0 and c.get("/api/me").json()["user"] is None


# Synchronisation

def test_deux_appareils_par_code(acc):
    a, b = device(), device()
    trial(a)
    sync(a, changes=[change(GUIDE, 1000)])
    code = a.post("/api/devices/code", headers=H).json()["code"]
    assert b.post("/api/devices/join", headers=H, json={"code": code}).json()["user"]["kind"] == "trial"
    assert device().post("/api/devices/join", headers=H, json={"code": code}).status_code == 404  # une seule fois
    pulled = sync(b).json()
    assert pulled["changes"] == [change(GUIDE, 1000)] and pulled["rev"] == 1


def test_la_version_la_plus_recente_l_emporte(acc):
    a = device()
    trial(a)
    sync(a, changes=[change({**GUIDE, "name": "v2"}, 2000)])
    r = sync(a, since=1, changes=[change({**GUIDE, "name": "v1"}, 1000)])  # plus ancienne : ignorée
    assert r.json() == {"rev": 1, "more": False, "full": False, "changes": [], "rejected": [], "stored": []}
    sync(a, since=1, changes=[change(None, 3000)])  # suppression
    assert sync(a).json()["changes"] == [change(None, 3000)]


def test_horloge_en_avance_bornee(acc):
    a = device()
    trial(a)
    r = sync(a, changes=[change(GUIDE, 10**13)]).json()
    stored = acc._rows("SELECT updated_at FROM items")[0][0]
    assert stored <= acc.now[0] * 1000 + 60_000
    # L'appareil apprend l'heure retenue, pour accepter ensuite les versions des autres appareils
    assert r["stored"] == [{"kind": "guide", "id": "g1", "updated_at": stored}]


def test_synchronisation_par_pages(acc, monkeypatch):
    monkeypatch.setattr(accounts_module, "PAGE", 2)
    a = device()
    trial(a)
    sync(a, changes=[change({"id": f"t{i}"}, 1, "trip", f"t{i}") for i in range(5)])
    since, seen = 0, []
    while True:
        r = sync(a, since).json()
        seen += [c["id"] for c in r["changes"]]
        since = r["rev"]
        if not r["more"]:
            break
    assert seen == [f"t{i}" for i in range(5)]


def test_limites_de_synchronisation(acc, monkeypatch):
    a = device()
    trial(a)
    monkeypatch.setattr(accounts_module, "MAX_ITEM_BYTES", 100)
    # Un carnet trop gros est refusé seul : le reste passe, et la synchronisation continue
    r = sync(a, changes=[change({"name": "x" * 200}, 1), change({"id": "t1"}, 1, "trip", "t1")])
    assert r.status_code == 200
    assert r.json()["rejected"] == [{"kind": "guide", "id": "g1", "code": "too_big"}]
    assert [c["id"] for c in r.json()["changes"]] == ["t1"]
    assert sync(a, changes=[change({}, 1, "autre")]).status_code == 422
    assert sync(a, changes=[change({}, 1, id="../x")]).status_code == 422
    assert device().post("/api/sync", headers=H, json={"since": 0}).status_code == 401


# Liens de partage

DATA = "v1.aXZpdml2aXZpdml2.Y2hpZmZyZQ"


def test_lien_de_partage(acc):
    a = device()
    trial(a)
    share = a.post("/api/shares", headers=H, json={"data": DATA}).json()
    visitor = device()
    assert visitor.get(f"/api/shares/{share['id']}").json()["data"] == DATA  # lisible sans compte
    a.put(f"/api/shares/{share['id']}", headers=H, json={"data": DATA + "x"})
    assert visitor.get(f"/api/shares/{share['id']}").json()["data"] == DATA + "x"
    assert visitor.put(f"/api/shares/{share['id']}", headers=H, json={"data": "v1.a.b"}).status_code == 401
    assert a.post("/api/shares", headers=H, json={"data": "<script>"}).status_code == 422
    acc.now[0] += 8 * 86400
    r = visitor.get(f"/api/shares/{share['id']}")
    assert r.status_code == 404 and r.json()["code"] == "paused"
    assert a.delete(f"/api/shares/{share['id']}", headers=H).status_code == 200  # possible pendant la pause
    assert acc._rows("SELECT COUNT(*) FROM shares")[0][0] == 0


def test_lien_reserve_a_l_essai_et_aux_comptes(acc):
    assert device().post("/api/shares", headers=H, json={"data": DATA}).status_code == 401


# Connexion Auth0

def login(client, monkeypatch, sub="auth0|1", email="moi@example.org", next_path="/compte"):
    monkeypatch.setattr(auth0_api, "identify", lambda conf, code, verifier: {"sub": sub, "email": email})
    r = client.get("/auth/login", params={"next": next_path}, follow_redirects=False)
    assert r.status_code == 302
    url = urlsplit(r.headers["location"])
    q = parse_qs(url.query)
    assert url.netloc == AUTH0["DOMAIN_AUTH0"] and q["code_challenge_method"] == ["S256"]
    assert q["redirect_uri"] == [AUTH0["AUTH0_CALLBACK_URL"]] and "secret" not in r.headers["location"]
    return client.get("/auth/callback", params={"code": "c", "state": q["state"][0]}, follow_redirects=False)


def test_l_essai_devient_un_compte(acc, monkeypatch):
    a = device()
    trial(a)
    sync(a, changes=[change(GUIDE, 1)])
    r = login(a, monkeypatch, next_path="/carnet/g1")
    assert r.status_code == 302 and r.headers["location"] == "/carnet/g1"
    me = a.get("/api/me").json()["user"]
    assert {k: me[k] for k in ("kind", "email", "active")} == {"kind": "account", "email": "moi@example.org", "active": True}
    acc.now[0] += 100 * 86400  # bien après la fin de l'essai, avant la fin de la session (180 jours)
    assert sync(a).json()["changes"] == [change(GUIDE, 1)]  # plus de limite de durée


def test_essai_ajoute_a_un_compte_existant(acc, monkeypatch):
    a, b = device(), device()
    login(a, monkeypatch)
    sync(a, changes=[change(GUIDE, 1)])
    trial(b)
    sync(b, changes=[change({"id": "t1"}, 5, "trip", "t1")])
    login(b, monkeypatch)
    assert sorted(c["id"] for c in sync(b).json()["changes"]) == ["g1", "t1"]
    assert acc._rows("SELECT COUNT(*) FROM users")[0][0] == 1  # l'essai a été fondu dans le compte


def test_retour_d_auth0_refuse_sans_le_bon_state(acc, monkeypatch):
    monkeypatch.setattr(auth0_api, "identify", lambda *a: {"sub": "auth0|pirate", "email": None})
    a = device()
    r = a.get("/auth/callback", params={"code": "c", "state": "invente"}, follow_redirects=False)
    assert r.headers["location"] == "/compte?connexion=echec" and a.get("/api/me").json()["user"] is None


@pytest.mark.parametrize("path, ok", [
    ("/carnet/1", "/carnet/1"), ("//pirate.fr", "/compte"), ("https://pirate.fr", "/compte"),
    ("/\\pirate.fr", "/compte"), (None, "/compte"),
])
def test_retour_seulement_vers_ce_site(path, ok):
    assert safe_next(path) == ok


def test_deconnexion_et_effacement(acc, monkeypatch):
    a = device()
    login(a, monkeypatch)
    sync(a, changes=[change(GUIDE, 1)])
    url = a.post("/auth/logout", headers=H).json()["url"]
    assert url.startswith(f"https://{AUTH0['DOMAIN_AUTH0']}/v2/logout?") and a.get("/api/me").json()["user"] is None
    login(a, monkeypatch)
    assert a.delete("/api/me", headers=H).json()["user"] is None
    assert acc._rows("SELECT COUNT(*) FROM items")[0][0] == 0 and acc._rows("SELECT COUNT(*) FROM users")[0][0] == 0


# Alertes et recherches de prix

SUB = {"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": {"p256dh": "x", "auth": "y"}}


def alert_body():
    day = (date.today() + timedelta(days=60)).isoformat()
    return {"legs": [{"from_id": 2988507, "to_id": 1850147, "date": day}], "subscription": SUB,
            "trip_id": "t1", "name": "Japon"}


def test_alertes_reservees_aux_comptes(acc, monkeypatch):
    monkeypatch.setattr(main, "DEMO", False)
    monkeypatch.setattr(main, "alerts_limit", Limiter(100, 3600))
    owners = []
    monkeypatch.setattr(main.alerts, "turn_on", lambda *a: owners.append(a[-1]) or {"on": True})
    r = device().post("/api/alerts/on", json=alert_body())
    assert r.status_code == 403 and r.json()["code"] == "account_needed"
    a = device()
    trial(a)
    assert a.post("/api/alerts/on", json=alert_body()).status_code == 200
    assert owners == [acc._rows("SELECT id FROM users")[0][0]]  # l'alerte appartient à l'essai


def test_alertes_d_un_essai_en_pause(acc):
    trial(device())
    uid = acc._rows("SELECT id FROM users")[0][0]
    assert acc.is_active(uid) and acc.is_active(None)  # une alerte d'avant les comptes reste active
    acc.now[0] += 8 * 86400
    assert not acc.is_active(uid)


def test_plus_de_recherches_avec_un_compte(acc, monkeypatch, tmp_path):
    from api import kiwi
    from api.prices import Prices
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setattr(kiwi, "_call", lambda *a: [])
    monkeypatch.setattr(main, "DEMO", False)
    monkeypatch.setattr(main, "prices", Prices(main.cities.get))
    monkeypatch.setattr(main, "kiwi_limit", Limiter(0, 3600))
    monkeypatch.setattr(main, "kiwi_member_limit", Limiter(5, 3600))
    day = (date.today() + timedelta(days=60)).isoformat()
    body = {"legs": [{"from_id": 2988507, "to_id": 1850147, "date": day}]}
    r = device().post("/api/quotes", json=body)
    assert r.status_code == 429 and r.json()["code"] == "visitor_quota" and "essai" in r.json()["detail"]
    a = device()
    trial(a)
    assert a.post("/api/quotes", json=body).status_code == 200


def test_envoi_trop_gros_refuse(acc):
    r = device().post("/api/quotes", content=b"x" * 300_000, headers={"Content-Type": "application/json"})
    assert r.status_code == 413


def test_compte_plein_refuse_sans_bloquer(acc, monkeypatch):
    a = device()
    trial(a)
    monkeypatch.setattr(accounts_module, "MAX_ITEMS", 2)
    r = sync(a, changes=[change({"id": f"t{i}"}, 1, "trip", f"t{i}") for i in range(3)]).json()
    assert r["rejected"] == [{"kind": "trip", "id": "t2", "code": "too_many"}]
    r = sync(a, since=r["rev"], changes=[change(None, 5, "trip", "t0"), change({"id": "t2"}, 2, "trip", "t2")]).json()
    assert r["rejected"] == []  # une place s'est libérée
    monkeypatch.setattr(accounts_module, "MAX_USER_BYTES", 30)
    r = sync(a, since=r["rev"], changes=[change({"id": "t1", "notes": "x" * 40}, 9, "trip", "t1")]).json()
    assert r["rejected"] == [{"kind": "trip", "id": "t1", "code": "full"}]


def test_connexion_malgre_un_carnet_trop_gros(acc, monkeypatch):
    a, b = device(), device()
    login(a, monkeypatch)
    trial(b)
    sync(b, changes=[change({**GUIDE, "notes": "x" * 300}, 1), change({"id": "t1"}, 1, "trip", "t1")])
    monkeypatch.setattr(accounts_module, "MAX_ITEM_BYTES", 100)
    r = login(b, monkeypatch)
    assert r.headers["location"] == "/compte"  # pas de page d'erreur
    assert [c["id"] for c in sync(b).json()["changes"]] == ["t1"]


def test_suppression_retenue_au_dela_d_une_session(acc):
    a, b = device(), device()
    trial(a)
    code = a.post("/api/devices/code", headers=H).json()["code"]
    b.post("/api/devices/join", headers=H, json={"code": code})
    acc._rows("UPDATE users SET kind='account', trial_ends_at=NULL")
    first = sync(b, changes=[change(GUIDE, 1000)]).json()["rev"]
    sync(a, changes=[change(None, acc.now[0] * 1000)])  # supprimé sur l'autre appareil
    acc.now[0] += 200 * 86400
    acc.cleanup()
    assert acc._rows("SELECT COUNT(*) FROM items")[0][0] == 1  # gardée plus longtemps qu'une session
    acc.now[0] += 250 * 86400
    acc.cleanup()
    assert acc._rows("SELECT COUNT(*) FROM items")[0][0] == 0
    # L'appareil resté éteint reçoit tout, et sait ainsi que le carnet n'existe plus
    b.cookies.set(account_routes.COOKIE, acc.open_session(acc._rows("SELECT id FROM users")[0][0]))  # reconnecté
    r = sync(b, since=first).json()
    assert r["full"] is True and r["changes"] == []


def test_connexion_limitee(acc, monkeypatch):
    monkeypatch.setattr(account_routes, "login_limit", Limiter(2, 600))
    a = device()
    for _ in range(2):
        assert "auth0.com" in a.get("/auth/login", follow_redirects=False).headers["location"]
    assert a.get("/auth/login", follow_redirects=False).headers["location"] == "/compte?connexion=trop"


def test_une_alerte_active_suit_son_voyage_sans_compte(acc, monkeypatch):
    monkeypatch.setattr(main, "DEMO", False)
    monkeypatch.setattr(main, "alerts_limit", Limiter(100, 3600))
    calls = []
    monkeypatch.setattr(main.alerts, "turn_on", lambda *a: calls.append(a) or {"on": True})
    body = alert_body()
    main.alerts.rows("INSERT OR REPLACE INTO alerts (endpoint, trip_id, user_id) VALUES (?, ?, NULL)",
                     (SUB["endpoint"], "t1"))
    try:
        visitor = device()
        assert visitor.post("/api/alerts/on", json={**body, "confirm": False}).status_code == 200
        assert calls[-1][-1] is None  # l'alerte garde son propriétaire
        r = visitor.post("/api/alerts/on", json={**body, "trip_id": "t2", "confirm": False})
        assert r.status_code == 403  # une nouvelle alerte demande toujours un compte
        assert visitor.post("/api/alerts/on", json={**body, "confirm": True}).status_code == 403
    finally:
        main.alerts.turn_off(SUB["endpoint"], "t1")


def test_voyage_supprime_ailleurs_coupe_ses_alertes(acc):
    a = device()
    trial(a)
    uid = acc._rows("SELECT id FROM users")[0][0]
    for endpoint in ("https://fcm.googleapis.com/fcm/send/tel", "https://fcm.googleapis.com/fcm/send/pc"):
        main.alerts.rows("INSERT OR REPLACE INTO alerts (endpoint, trip_id, user_id) VALUES (?, 't1', ?)", (endpoint, uid))
    sync(a, changes=[change({"id": "t1"}, 1, "trip", "t1")])
    assert main.alerts.rows("SELECT COUNT(*) FROM alerts WHERE user_id=?", (uid,))[0][0] == 2
    sync(a, changes=[change(None, 2, "trip", "t1")])
    assert main.alerts.rows("SELECT COUNT(*) FROM alerts WHERE user_id=?", (uid,))[0][0] == 0
