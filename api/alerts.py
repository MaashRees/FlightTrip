"""Alertes de baisse de prix, envoyées en notification (Web Push).

L'abonnement fourni par le navigateur sert d'identifiant : pas de compte. On garde
avec lui le nom du voyage et ses vols, supprimés dès le départ passé ou l'alerte coupée.
"""

import base64
import json
import logging
import sqlite3
from datetime import date
from urllib.parse import urlsplit

import requests
from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid
from pywebpush import WebPushException, webpush

from .prices import Prices

log = logging.getLogger("uvicorn.error")

DROP = 0.05            # baisse minimale pour déranger quelqu'un
MAX_PER_DEVICE = 20
MAX_TOTAL = 2000

# Le serveur écrit à l'adresse reçue du navigateur : seuls les vrais services de
# notification sont acceptés, sinon on pourrait lui faire appeler n'importe quoi.
PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com")
PUSH_DOMAINS = (".push.apple.com", ".notify.windows.com", ".push.services.mozilla.com")

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS alerts (
  endpoint TEXT, trip_id TEXT, name TEXT, legs TEXT, reference INTEGER,
  subscription TEXT, origin TEXT, PRIMARY KEY (endpoint, trip_id)
);
"""


class AlertError(Exception):
    """Message affichable à l'utilisateur."""


def allowed(endpoint: str) -> bool:
    try:
        url = urlsplit(endpoint)
        host, port = url.hostname or "", url.port
    except ValueError:
        return False
    return url.scheme == "https" and port in (None, 443) and "@" not in url.netloc and (
        host in PUSH_HOSTS or host.endswith(PUSH_DOMAINS))


def full(leg: list) -> tuple:
    """(départ, arrivée, jour, filtres, vol choisi). Les alertes plus anciennes n'ont ni
    filtres ni vol choisi."""
    leg = tuple(leg)
    return leg + ("", "")[len(leg) - 3:] if len(leg) < 5 else leg


def euros(n: int) -> str:
    return f"{n:,}".replace(",", "\u202f") + "\u00a0€"


def threshold(reference: int | None) -> int | None:
    return int(reference * (1 - DROP)) if reference else None


class Alerts:
    def __init__(self, prices: Prices):
        self.prices = prices
        self.rows = prices._rows
        with prices.lock:
            prices.db.executescript(SCHEMA)
            columns = [c[1] for c in prices.db.execute("PRAGMA table_info(alerts)")]
            if "user_id" not in columns:  # base créée avant les comptes
                prices.db.execute("ALTER TABLE alerts ADD COLUMN user_id TEXT")
        # Compte propriétaire actif ? Une alerte sans compte (d'avant les comptes) reste active.
        self.is_active = lambda user_id: True
        self.vapid = self._load_key()
        point = self.vapid.public_key.public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
        self.public_key = base64.urlsafe_b64encode(point).rstrip(b"=").decode()
        prices.also_watch = self.watched_keys

    def _load_key(self) -> Vapid:
        """Clé du serveur, créée une fois : la changer couperait toutes les alertes."""
        saved = self.rows("SELECT value FROM settings WHERE name='vapid'")
        if saved:
            return Vapid.from_pem(saved[0][0].encode())
        key = Vapid()
        key.generate_keys()
        try:
            self.rows("INSERT INTO settings VALUES ('vapid', ?)", (key.private_pem().decode(),))
        except sqlite3.IntegrityError:  # un autre processus vient de la créer
            return self._load_key()
        return key

    def _send(self, endpoint: str, subscription: str, origin: str, message: dict) -> None:
        """Lève WebPushException ou RequestException si l'envoi échoue."""
        try:
            webpush(
                json.loads(subscription), json.dumps(message, ensure_ascii=False),
                vapid_private_key=self.vapid, vapid_claims={"sub": origin},
                ttl=24 * 3600, timeout=15, headers={"Urgency": "normal"},
            )
        except WebPushException as e:
            if e.response is not None and e.response.status_code in (404, 410):
                self.rows("DELETE FROM alerts WHERE endpoint=?", (endpoint,))  # application désinstallée
            raise

    def turn_on(self, subscription: dict, trip_id: str, name: str, legs: list[tuple], origin: str, confirm: bool,
                user_id: str | None = None) -> dict:
        endpoint = subscription["endpoint"]
        legs = [full(leg) for leg in legs]
        if not allowed(endpoint):
            raise AlertError("Ce navigateur utilise un service de notification non pris en charge.")
        others = self.rows("SELECT COUNT(*) FROM alerts WHERE endpoint=? AND trip_id<>?", (endpoint, trip_id))[0][0]
        if others >= MAX_PER_DEVICE:
            raise AlertError(f"{MAX_PER_DEVICE} alertes au maximum par appareil.")
        if self.rows("SELECT COUNT(*) FROM alerts")[0][0] >= MAX_TOTAL:
            raise AlertError("Le serveur a atteint son nombre maximal d'alertes.")
        reference = self.prices.total(legs)
        text = json.dumps(subscription)
        # Sans essai, n'importe qui pourrait enregistrer des alertes vers des adresses inventées.
        # On ne s'en passe que pour mettre à jour une alerte déjà vérifiée (voyage modifié).
        if not confirm and not self.rows(
                "SELECT 1 FROM alerts WHERE endpoint=? AND trip_id=? AND subscription=?", (endpoint, trip_id, text)):
            confirm = True
        if confirm:  # vérifie toute la chaîne avant de promettre une alerte
            limit = threshold(reference)
            body = f"Tu seras prévenu si le total passe à {euros(limit)} ou moins." if limit else \
                "Tu seras prévenu quand le prix baissera."
            try:
                self._send(endpoint, text, origin, {
                    "title": f"Alerte activée : {name}", "body": body, "url": f"/voyage/{trip_id}", "tag": trip_id})
            except (WebPushException, requests.RequestException, ValueError) as e:
                log.warning("Notification refusée : %s", type(e).__name__)
                raise AlertError("La notification d'essai n'est pas passée. Réessaie dans un instant.") from e
        self.rows(
            "INSERT OR REPLACE INTO alerts (endpoint, trip_id, name, legs, reference, subscription, origin, user_id) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (endpoint, trip_id, name, json.dumps(legs), reference, text, origin, user_id))
        return self.status(endpoint, trip_id)

    def turn_off(self, endpoint: str, trip_id: str) -> None:
        self.rows("DELETE FROM alerts WHERE endpoint=? AND trip_id=?", (endpoint, trip_id))

    def status(self, endpoint: str, trip_id: str) -> dict:
        found = self.rows("SELECT name, legs, reference FROM alerts WHERE endpoint=? AND trip_id=?", (endpoint, trip_id))
        if not found:
            return {"on": False}
        name, legs, reference = found[0]
        legs = [full(leg) for leg in json.loads(legs)]
        return {
            "on": True, "name": name, "below": threshold(reference),
            "legs": ",".join("-".join(map(str, leg[:3])) for leg in legs), "filters": legs[0][3],
            "choices": "|".join(leg[4] for leg in legs) if any(leg[4] for leg in legs) else "",
        }

    def owner(self, endpoint: str, trip_id: str) -> tuple[bool, str | None]:
        """(existe, compte propriétaire) de l'alerte de ce voyage sur cet appareil."""
        found = self.rows("SELECT user_id FROM alerts WHERE endpoint=? AND trip_id=?", (endpoint, trip_id))
        return (True, found[0][0]) if found else (False, None)

    def forget_trips(self, user_id: str, trip_ids: list[str]) -> None:
        """Voyages supprimés sur un des appareils du compte : leurs alertes s'arrêtent partout."""
        for trip_id in trip_ids:
            self.rows("DELETE FROM alerts WHERE user_id=? AND trip_id=?", (user_id, trip_id))

    def forget_user(self, user_id: str) -> None:
        self.rows("DELETE FROM alerts WHERE user_id=?", (user_id,))

    def move_user(self, source: str, target: str) -> None:
        self.rows("UPDATE alerts SET user_id=? WHERE user_id=?", (target, source))

    def _all(self) -> list[tuple]:
        """Alertes dont le compte est actif : celles d'un essai terminé sont en pause."""
        alerts = self.rows("SELECT endpoint, trip_id, name, legs, reference, subscription, origin, user_id FROM alerts")
        return [(e, t, n, [full(leg) for leg in json.loads(l)], r, s, o)
                for e, t, n, l, r, s, o, u in alerts if self.is_active(u)]

    def watched_keys(self) -> set[tuple]:
        return {leg[:4] for alert in self._all() for leg in alert[3]}

    def check(self) -> int:
        """Compare chaque voyage au dernier prix signalé. Renvoie le nombre d'envois."""
        sent = 0
        for endpoint, trip_id, name, legs, reference, subscription, origin in self._all():
            if min(leg[2] for leg in legs) < date.today().isoformat():
                self.turn_off(endpoint, trip_id)
                continue
            total = self.prices.total(legs)
            if total is None:
                continue
            if reference is not None:
                if total > threshold(reference):
                    continue
                try:
                    self._send(endpoint, subscription, origin, {
                        "title": f"{name} : {euros(total)}",
                        "body": f"{euros(reference - total)} de moins que le dernier prix signalé. Touche pour voir les vols.",
                        "url": f"/voyage/{trip_id}", "tag": trip_id,
                    })
                except (WebPushException, requests.RequestException, ValueError) as e:
                    log.warning("Notification non envoyée : %s", type(e).__name__)
                    continue  # le prix de référence ne change pas : nouvel essai dans une heure
                sent += 1
            self.rows("UPDATE alerts SET reference=? WHERE endpoint=? AND trip_id=?", (total, endpoint, trip_id))
        return sent
