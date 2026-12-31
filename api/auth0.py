"""Connexion par Auth0 (flux « code » avec PKCE, côté serveur).

Le secret Auth0 ne quitte jamais le serveur. Le navigateur ne reçoit qu'un cookie de session.
"""

import base64
import hashlib
import json
import urllib.error
import urllib.request
from urllib.parse import urlencode


class Auth0Error(Exception):
    """Auth0 n'a pas répondu comme prévu."""


def challenge(verifier: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


def authorize_url(conf: dict, state: str, verifier: str) -> str:
    return f"https://{conf['domain']}/authorize?" + urlencode({
        "response_type": "code", "client_id": conf["client_id"], "redirect_uri": conf["callback"],
        "scope": "openid email", "state": state,
        "code_challenge": challenge(verifier), "code_challenge_method": "S256",
    })


def logout_url(conf: dict, return_to: str) -> str:
    return f"https://{conf['domain']}/v2/logout?" + urlencode({"client_id": conf["client_id"], "returnTo": return_to})


def _fetch_json(url: str, body: dict | None = None, bearer: str | None = None) -> dict:
    headers = {"Accept": "application/json", "User-Agent": "FlightTrip/0.1"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    if bearer:
        headers["Authorization"] = f"Bearer {bearer}"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=15) as r:
            return json.loads(r.read().decode())
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
        raise Auth0Error(f"{type(e).__name__}: {e}") from e


def identify(conf: dict, code: str, verifier: str) -> dict:
    """Échange le code contre l'identité : {"sub", "email"}. L'e-mail n'est gardé que s'il est vérifié."""
    tokens = _fetch_json(f"https://{conf['domain']}/oauth/token", {
        "grant_type": "authorization_code", "client_id": conf["client_id"], "client_secret": conf["secret"],
        "code": code, "code_verifier": verifier, "redirect_uri": conf["callback"],
    })
    access = tokens.get("access_token")
    if not isinstance(access, str):
        raise Auth0Error("pas de jeton d'accès")
    info = _fetch_json(f"https://{conf['domain']}/userinfo", bearer=access)
    sub = info.get("sub")
    if not isinstance(sub, str) or not sub or len(sub) > 200:
        raise Auth0Error("identité absente")
    email = info.get("email") if info.get("email_verified") is True else None
    return {"sub": sub, "email": email if isinstance(email, str) else None}
