"""Comptes : essai de 7 jours, compte définitif par Auth0, synchronisation et liens de partage.

Tout est dans `accounts.db`, à côté de l'historique des prix. Le serveur garde :
- pour chaque compte : l'identifiant Auth0 et l'e-mail (compte définitif seulement) ;
- les voyages et carnets synchronisés, tels que l'appareil les envoie ;
- les carnets partagés par lien, chiffrés par le navigateur : la clé reste dans le lien,
  après le #, et n'arrive jamais au serveur.

Un essai sans confirmation est mis en pause au bout de 7 jours, puis effacé 30 jours plus tard.
"""

import hashlib
import json
import logging
import os
import secrets
import sqlite3
import threading
import time
from pathlib import Path

log = logging.getLogger("uvicorn.error")

DAY = 24 * 3600
TRIAL = 7 * DAY
GRACE = 30 * DAY             # après la fin de l'essai, avant effacement
SESSION = 180 * DAY
LOGIN = 10 * 60              # pour revenir d'Auth0
DEVICE_CODE = 10 * 60        # pour ajouter un appareil
SHARE = 90 * DAY             # un lien expire 90 jours après sa dernière mise à jour
# Trace d'une suppression : gardée bien plus longtemps qu'une session (180 jours), pour qu'un appareil
# resté longtemps éteint apprenne la suppression au lieu de renvoyer l'élément.
TOMBSTONE = 400 * DAY

MAX_ITEMS = 500              # voyages et carnets par compte
MAX_ITEM_BYTES = 400_000
MAX_USER_BYTES = 20_000_000
MAX_SHARE_BYTES = 1_400_000  # carnet chiffré, écrit en base64
MAX_SHARES = 100
PAGE = 200                   # éléments renvoyés par synchronisation, au plus

KINDS = ("trip", "guide")

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, sub TEXT UNIQUE, email TEXT,
  created_at INTEGER NOT NULL, trial_ends_at INTEGER, rev INTEGER NOT NULL DEFAULT 0,
  floor_rev INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS logins (
  state TEXT PRIMARY KEY, verifier TEXT NOT NULL, next TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS device_codes (
  code TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS items (
  user_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT,
  updated_at INTEGER NOT NULL, rev INTEGER NOT NULL, PRIMARY KEY (user_id, kind, id)
);
CREATE INDEX IF NOT EXISTS items_rev ON items (user_id, rev);
CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, data TEXT NOT NULL,
  updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
"""


class AccountError(Exception):
    """Refus affichable. `status` : code HTTP, `code` : raison lisible par l'application."""

    def __init__(self, message: str, status: int = 409, code: str = "refused"):
        super().__init__(message)
        self.status, self.code = status, code


def digest(secret: str) -> str:
    """Les jetons ne sont gardés que sous forme d'empreinte : une copie de la base ne suffit pas à s'en servir."""
    return hashlib.sha256(secret.encode()).hexdigest()


def token() -> str:
    return secrets.token_urlsafe(32)


def auth0() -> dict | None:
    """Réglages Auth0, repris de l'ancien projet. Sans eux, les comptes sont désactivés."""
    conf = {
        "domain": os.getenv("DOMAIN_AUTH0", "").strip().removeprefix("https://").rstrip("/"),
        "client_id": os.getenv("ID_CLIENT_AUTH0", "").strip(),
        "secret": os.getenv("SECRET_KEY_AUTH0", "").strip(),
        "callback": os.getenv("AUTH0_CALLBACK_URL", "").strip(),
    }
    return conf if all(conf.values()) else None


def safe_next(path: str | None) -> str:
    """Page où revenir après la connexion : seulement une adresse de ce site."""
    if not path or not path.startswith("/") or path.startswith("//") or "\\" in path or len(path) > 200:
        return "/compte"
    return path


class Accounts:
    def __init__(self, path: Path | None = None):
        path = path or Path(os.getenv("DATA_DIR") or Path(__file__).parent.parent / "data") / "accounts.db"
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            self.db = sqlite3.connect(path, check_same_thread=False)
            self.db.executescript(SCHEMA)
        except (OSError, sqlite3.OperationalError) as e:
            log.warning("Comptes non conservés, %s inaccessible : %s", path, e)
            self.db = sqlite3.connect(":memory:", check_same_thread=False)
            self.db.executescript(SCHEMA)
        if "floor_rev" not in [c[1] for c in self.db.execute("PRAGMA table_info(users)")]:  # base plus ancienne
            self.db.execute("ALTER TABLE users ADD COLUMN floor_rev INTEGER NOT NULL DEFAULT 0")
        self.lock = threading.RLock()
        # Branchés sur les alertes par l'API : un compte effacé ou fusionné emporte ses alertes.
        self.on_delete = lambda user_id: None
        self.on_merge = lambda source, target: None
        self.on_trips_deleted = lambda user_id, trip_ids: None  # leurs alertes s'arrêtent

    def _rows(self, sql: str, args: tuple = ()) -> list[tuple]:
        with self.lock, self.db:
            return self.db.execute(sql, args).fetchall()

    # Comptes et sessions

    def user(self, user_id: str) -> dict | None:
        rows = self._rows("SELECT id, kind, email, created_at, trial_ends_at FROM users WHERE id=?", (user_id,))
        if not rows:
            return None
        uid, kind, email, created, ends = rows[0]
        return {"id": uid, "kind": kind, "email": email, "created_at": created, "trial_ends_at": ends}

    @staticmethod
    def active(user: dict | None, now: float | None = None) -> bool:
        """Compte définitif, ou essai pas encore terminé."""
        if not user:
            return False
        return user["kind"] == "account" or (now or time.time()) < user["trial_ends_at"]

    def public(self, user: dict | None) -> dict:
        """Ce que l'application voit de son compte."""
        if not user:
            return {"user": None}
        out = {"id": user["id"], "kind": user["kind"], "email": user["email"], "active": self.active(user)}
        if user["kind"] == "trial":
            out["trial_ends_at"] = user["trial_ends_at"]
            out["deleted_at"] = user["trial_ends_at"] + GRACE
        return {"user": out}

    def start_trial(self) -> tuple[dict, str]:
        now = int(time.time())
        uid = secrets.token_hex(16)
        self._rows("INSERT INTO users (id, kind, created_at, trial_ends_at) VALUES (?, 'trial', ?, ?)",
                   (uid, now, now + TRIAL))
        return self.user(uid), self.open_session(uid)

    def open_session(self, user_id: str) -> str:
        secret = token()
        self._rows("INSERT INTO sessions VALUES (?,?,?)", (digest(secret), user_id, int(time.time()) + SESSION))
        return secret

    def session_user(self, secret: str | None) -> dict | None:
        if not secret or len(secret) > 100:
            return None
        rows = self._rows("SELECT user_id FROM sessions WHERE token=? AND expires_at>?", (digest(secret), int(time.time())))
        return self.user(rows[0][0]) if rows else None

    def close_session(self, secret: str | None) -> None:
        if secret:
            self._rows("DELETE FROM sessions WHERE token=?", (digest(secret),))

    def delete_user(self, user_id: str) -> None:
        with self.lock, self.db:
            for table, column in (("sessions", "user_id"), ("device_codes", "user_id"), ("items", "user_id"),
                                  ("shares", "user_id"), ("users", "id")):
                self.db.execute(f"DELETE FROM {table} WHERE {column}=?", (user_id,))

    # Connexion par Auth0

    def begin_login(self, next_path: str | None) -> tuple[str, str]:
        """Renvoie (state, verifier) ; seule l'empreinte du state est gardée."""
        state, verifier = token(), token()
        now = int(time.time())
        self._rows("DELETE FROM logins WHERE expires_at<?", (now,))
        self._rows("INSERT INTO logins VALUES (?,?,?,?)", (digest(state), verifier, safe_next(next_path), now + LOGIN))
        return state, verifier

    def end_login(self, state: str) -> tuple[str, str] | None:
        """(verifier, next) si le state est connu et récent. Un state ne sert qu'une fois."""
        key = digest(state)
        with self.lock, self.db:
            rows = self.db.execute("SELECT verifier, next FROM logins WHERE state=? AND expires_at>?",
                                   (key, int(time.time()))).fetchall()
            self.db.execute("DELETE FROM logins WHERE state=?", (key,))
        return rows[0] if rows else None

    def sign_in(self, sub: str, email: str | None, current: dict | None) -> dict:
        """Compte Auth0 `sub`. Un essai en cours sur l'appareil devient ce compte, ou s'y ajoute."""
        email = (email or "")[:200] or None
        merged, deleted = None, []
        with self.lock, self.db:
            found = self.db.execute("SELECT id FROM users WHERE sub=?", (sub,)).fetchall()
            if found:
                uid = found[0][0]
                self.db.execute("UPDATE users SET email=? WHERE id=?", (email, uid))
                if current and current["kind"] == "trial" and current["id"] != uid:
                    deleted = self._merge(current["id"], uid)
                    merged = current["id"]
            elif current and current["kind"] == "trial":
                uid = current["id"]
                self.db.execute("UPDATE users SET kind='account', sub=?, email=?, trial_ends_at=NULL WHERE id=?",
                                (sub, email, uid))
            else:
                uid = secrets.token_hex(16)
                self.db.execute("INSERT INTO users (id, kind, sub, email, created_at) VALUES (?, 'account', ?, ?, ?)",
                                (uid, sub, email, int(time.time())))
        if merged:
            self.on_merge(merged, uid)
        if deleted:
            self.on_trips_deleted(uid, deleted)
        return self.user(uid)

    def _merge(self, source: str, target: str) -> list[str]:
        """Ajoute l'essai `source` au compte `target` (le plus récent l'emporte), puis l'efface.

        Un élément que le compte ne peut pas prendre (trop gros, compte plein) reste sur l'appareil.
        Renvoie les voyages supprimés par la fusion.
        """
        rows = self.db.execute("SELECT kind, id, data, updated_at FROM items WHERE user_id=?", (source,)).fetchall()
        done = self._apply(target, [{"kind": k, "id": i, "data": d, "updated_at": u, "raw": True} for k, i, d, u in rows])
        self.db.execute("UPDATE shares SET user_id=? WHERE user_id=?", (target, source))
        for table, column in (("sessions", "user_id"), ("device_codes", "user_id"), ("items", "user_id"), ("users", "id")):
            self.db.execute(f"DELETE FROM {table} WHERE {column}=?", (source,))
        return done["deleted_trips"]

    # Ajout d'un appareil par un code à usage unique

    def device_code(self, user_id: str) -> tuple[str, int]:
        code, expires = token(), int(time.time()) + DEVICE_CODE
        self._rows("DELETE FROM device_codes WHERE expires_at<?", (int(time.time()),))
        self._rows("INSERT INTO device_codes VALUES (?,?,?)", (digest(code), user_id, expires))
        return code, expires

    def join(self, code: str) -> tuple[dict, str]:
        key = digest(code)
        with self.lock, self.db:
            rows = self.db.execute("SELECT user_id FROM device_codes WHERE code=? AND expires_at>?",
                                   (key, int(time.time()))).fetchall()
            self.db.execute("DELETE FROM device_codes WHERE code=?", (key,))
        user = self.user(rows[0][0]) if rows else None
        if not user:
            raise AccountError("Ce code n'est plus valable. Demandes-en un nouveau sur ton autre appareil.", 404, "expired")
        return user, self.open_session(user["id"])

    # Synchronisation

    def sync(self, user_id: str, since: int, changes: list[dict]) -> dict:
        """Applique les changements de l'appareil, puis renvoie ceux qu'il n'a pas encore vus.

        Pour chaque voyage ou carnet, la version modifiée le plus récemment l'emporte.
        `rev` numérote les écritures du compte : l'appareil redonne le dernier vu.

        Un élément refusé (trop gros, compte plein) n'empêche pas les autres de passer : il est
        rendu dans `rejected`, et l'appareil le garde. `stored` donne l'heure retenue quand le
        serveur l'a corrigée (horloge en avance). `full` : l'appareil a manqué des suppressions
        déjà oubliées par le serveur ; tout lui est renvoyé, pour qu'il retire ce qui n'existe plus.
        """
        with self.lock, self.db:
            done = self._apply(user_id, changes)
            rev, floor = self.db.execute("SELECT rev, floor_rev FROM users WHERE id=?", (user_id,)).fetchone()
            full = 0 < since < floor
            if full:
                since = 0
            rows = self.db.execute(
                "SELECT kind, id, data, updated_at, rev FROM items WHERE user_id=? AND rev>? ORDER BY rev LIMIT ?",
                (user_id, since, PAGE + 1)).fetchall()
        if done["deleted_trips"]:
            self.on_trips_deleted(user_id, done["deleted_trips"])
        more = len(rows) > PAGE
        rows = rows[:PAGE]
        return {
            "rev": rows[-1][4] if more else rev, "more": more, "full": full,
            "changes": [{"kind": k, "id": i, "data": json.loads(d) if d else None, "updated_at": u} for k, i, d, u, _ in rows],
            "rejected": done["rejected"], "stored": done["stored"],
        }

    def _apply(self, user_id: str, changes: list[dict]) -> dict:
        """À appeler sous verrou, dans une transaction. Ne lève pas d'erreur pour un élément refusé."""
        now_ms = int(time.time() * 1000)
        count, size = self.db.execute(
            "SELECT COUNT(data), COALESCE(SUM(LENGTH(CAST(data AS BLOB))), 0) FROM items WHERE user_id=?",
            (user_id,)).fetchone()
        done = {"rejected": [], "stored": [], "deleted_trips": []}
        for c in changes:
            kind, item_id = c["kind"], c["id"]
            data = c["data"] if c.get("raw") else (json.dumps(c["data"], ensure_ascii=False, separators=(",", ":"))
                                                  if c["data"] is not None else None)
            new_bytes = len(data.encode()) if data is not None else 0
            sent = int(c["updated_at"])
            at = min(sent, now_ms + 60_000)  # une horloge en avance ne doit pas tout écraser
            old = self.db.execute(
                "SELECT updated_at, data IS NOT NULL, COALESCE(LENGTH(CAST(data AS BLOB)), 0) FROM items "
                "WHERE user_id=? AND kind=? AND id=?", (user_id, kind, item_id)).fetchone()
            if old and old[0] >= at:
                continue
            was_live, old_bytes = (bool(old[1]), old[2]) if old else (False, 0)
            refused = None
            if new_bytes > MAX_ITEM_BYTES:
                refused = "too_big"
            elif data is not None and not was_live and count >= MAX_ITEMS:
                refused = "too_many"
            elif data is not None and size - old_bytes + new_bytes > MAX_USER_BYTES:
                refused = "full"
            if refused:
                done["rejected"].append({"kind": kind, "id": item_id, "code": refused})
                continue
            rev = self.db.execute("UPDATE users SET rev=rev+1 WHERE id=? RETURNING rev", (user_id,)).fetchone()[0]
            self.db.execute("INSERT OR REPLACE INTO items VALUES (?,?,?,?,?,?)", (user_id, kind, item_id, data, at, rev))
            count += (data is not None) - was_live
            size += new_bytes - old_bytes
            if at != sent:
                done["stored"].append({"kind": kind, "id": item_id, "updated_at": at})
            if kind == "trip" and data is None:
                done["deleted_trips"].append(item_id)
        return done

    # Liens de partage

    def create_share(self, user_id: str, data: str) -> dict:
        self._check_share(data)
        if self._rows("SELECT COUNT(*) FROM shares WHERE user_id=?", (user_id,))[0][0] >= MAX_SHARES:
            raise AccountError(f"{MAX_SHARES} liens au plus. Retire ceux qui ne servent plus.", 409, "too_many")
        share_id, now = secrets.token_urlsafe(12), int(time.time())
        self._rows("INSERT INTO shares VALUES (?,?,?,?,?)", (share_id, user_id, data, now, now + SHARE))
        return {"id": share_id, "expires_at": now + SHARE}

    def update_share(self, user_id: str, share_id: str, data: str) -> dict:
        self._check_share(data)
        now = int(time.time())
        with self.lock, self.db:
            done = self.db.execute("UPDATE shares SET data=?, updated_at=?, expires_at=? WHERE id=? AND user_id=?",
                                   (data, now, now + SHARE, share_id, user_id)).rowcount
        if not done:
            raise AccountError("Ce lien n'existe plus.", 404, "missing")
        return {"id": share_id, "expires_at": now + SHARE}

    def delete_share(self, user_id: str, share_id: str) -> None:
        self._rows("DELETE FROM shares WHERE id=? AND user_id=?", (share_id, user_id))

    def read_share(self, share_id: str) -> dict:
        rows = self._rows("SELECT user_id, data, updated_at, expires_at FROM shares WHERE id=? AND expires_at>?",
                          (share_id, int(time.time())))
        if not rows:
            raise AccountError("Ce lien n'existe pas, ou a été retiré.", 404, "missing")
        owner, data, updated, expires = rows[0]
        if not self.active(self.user(owner)):
            raise AccountError("Ce lien est en pause : l'essai de son auteur est terminé.", 404, "paused")
        return {"data": data, "updated_at": updated, "expires_at": expires}

    @staticmethod
    def _check_share(data: str) -> None:
        if len(data) > MAX_SHARE_BYTES:
            raise AccountError("Ce carnet est trop gros pour être partagé par lien. Partage-le par fichier.", 413, "too_big")

    # Ménage

    def cleanup(self) -> int:
        """Efface les essais terminés depuis plus de 30 jours, et ce qui a expiré. Renvoie le nombre d'essais effacés."""
        now = int(time.time())
        old = [r[0] for r in self._rows("SELECT id FROM users WHERE kind='trial' AND trial_ends_at<?", (now - GRACE,))]
        for uid in old:
            self.delete_user(uid)
            self.on_delete(uid)
        for table in ("sessions", "logins", "device_codes", "shares"):
            self._rows(f"DELETE FROM {table} WHERE expires_at<?", (now,))
        limit = (now - TOMBSTONE) * 1000
        with self.lock, self.db:
            # Un appareil qui n'a pas vu ces suppressions recevra tout (voir `full` dans sync).
            self.db.execute(
                "UPDATE users SET floor_rev=MAX(floor_rev, (SELECT MAX(rev) FROM items WHERE user_id=users.id "
                "AND data IS NULL AND updated_at<?)) WHERE id IN (SELECT user_id FROM items WHERE data IS NULL "
                "AND updated_at<?)", (limit, limit))
            self.db.execute("DELETE FROM items WHERE data IS NULL AND updated_at<?", (limit,))
        return len(old)

    def is_active(self, user_id: str | None) -> bool:
        return user_id is None or self.active(self.user(user_id))
