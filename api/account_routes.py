"""Adresses des comptes : essai, connexion Auth0, appareils, synchronisation, liens de partage.

Tout est désactivé tant que les quatre réglages Auth0 ne sont pas fournis : le site
marche alors comme avant, sans compte.
"""

import logging
import os
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, Field

from . import auth0 as auth0_api
from .accounts import SESSION, AccountError, Accounts, auth0
from .limits import Limiter, client_ip

log = logging.getLogger("uvicorn.error")

COOKIE = "ft_session"
LOGIN_COOKIE = "ft_login"
ID = r"^[\w-]{1,64}$"

accounts = Accounts()
router = APIRouter()
trial_limit = Limiter(int(os.getenv("TRIALS_PER_VISITOR_DAY") or 5), 24 * 3600)
join_limit = Limiter(20, 3600)
login_limit = Limiter(30, 600)  # chaque départ vers Auth0 écrit une ligne en base


def enabled() -> bool:
    return auth0() is not None


def viewer(request: Request) -> dict | None:
    """Compte de la personne qui demande, s'il y en a un."""
    return accounts.session_user(request.cookies.get(COOKIE)) if enabled() else None


def member(request: Request) -> dict | None:
    """Compte actif (définitif, ou essai en cours), sinon rien."""
    user = viewer(request)
    return user if accounts.active(user) else None


def same_site(request: Request) -> None:
    """Un autre site ne peut pas ajouter cet en-tête sans l'accord du nôtre : pas de demande à l'insu de l'utilisateur."""
    if request.headers.get("x-flighttrip") != "1":
        raise HTTPException(403, "Demande refusée.")


def need_member(request: Request) -> dict:
    if not enabled():
        raise AccountError("Les comptes ne sont pas activés sur ce serveur.", 404, "disabled")
    user = viewer(request)
    if not user:
        raise AccountError("Commence l'essai gratuit ou connecte-toi pour continuer.", 401, "signed_out")
    if not accounts.active(user):
        raise AccountError("Ton essai est terminé : crée ton compte pour continuer.", 403, "paused")
    return user


def set_session(response, request: Request, secret: str) -> None:
    response.set_cookie(COOKIE, secret, max_age=SESSION, httponly=True, samesite="lax",
                        secure=request.url.scheme == "https", path="/")


def me_body(user: dict | None) -> dict:
    return {"enabled": enabled(), **accounts.public(user)}


# Compte

@router.get("/api/me")
def me(request: Request):
    return me_body(viewer(request))


@router.post("/api/trial", dependencies=[Depends(same_site)])
def start_trial(request: Request):
    if not enabled():
        raise AccountError("Les comptes ne sont pas activés sur ce serveur.", 404, "disabled")
    if user := viewer(request):
        return me_body(user)  # déjà un essai ou un compte sur cet appareil
    if not trial_limit.take(client_ip(request)):
        raise AccountError("Trop d'essais commencés depuis cette connexion aujourd'hui.", 429, "too_many")
    user, secret = accounts.start_trial()
    response = JSONResponse(me_body(user))
    set_session(response, request, secret)
    return response


@router.delete("/api/me", dependencies=[Depends(same_site)])
def delete_me(request: Request):
    """Efface le compte et tout ce que le serveur en garde. L'appareil garde ses voyages."""
    if user := viewer(request):
        accounts.delete_user(user["id"])
        accounts.on_delete(user["id"])
    response = JSONResponse(me_body(None))
    response.delete_cookie(COOKIE, path="/")
    return response


# Connexion par Auth0

@router.get("/auth/login")
def login(request: Request, next: str | None = Query(None, max_length=200)):
    conf = auth0()
    if not conf:
        raise HTTPException(404, "Les comptes ne sont pas activés sur ce serveur.")
    if not login_limit.take(client_ip(request)):
        return RedirectResponse("/compte?connexion=trop", 302)
    state, verifier = accounts.begin_login(next)
    response = RedirectResponse(auth0_api.authorize_url(conf, state, verifier), 302)
    # Le retour d'Auth0 n'est accepté que dans le navigateur qui est parti : sinon on pourrait
    # connecter quelqu'un, à son insu, au compte d'un autre.
    response.set_cookie(LOGIN_COOKIE, state, max_age=600, httponly=True, samesite="lax",
                        secure=request.url.scheme == "https", path="/auth")
    return response


@router.get("/auth/callback")
def callback(request: Request, code: str | None = Query(None, max_length=500),
             state: str | None = Query(None, max_length=100)):
    conf = auth0()
    if not conf:
        raise HTTPException(404, "Les comptes ne sont pas activés sur ce serveur.")
    failed = RedirectResponse("/compte?connexion=echec", 302)
    failed.delete_cookie(LOGIN_COOKIE, path="/auth")
    if not code or not state or request.cookies.get(LOGIN_COOKIE) != state:
        return failed
    found = accounts.end_login(state)
    if not found:
        return failed
    verifier, next_path = found
    try:
        who = auth0_api.identify(conf, code, verifier)
    except auth0_api.Auth0Error as e:
        log.warning("Connexion Auth0 refusée : %s", e)
        return failed
    old = request.cookies.get(COOKIE)
    current = accounts.session_user(old)
    try:
        user = accounts.sign_in(who["sub"], who["email"], current)
    except AccountError as e:
        log.warning("Connexion impossible : %s", e)
        return failed
    accounts.close_session(old)
    response = RedirectResponse(next_path, 302)
    set_session(response, request, accounts.open_session(user["id"]))
    response.delete_cookie(LOGIN_COOKIE, path="/auth")
    return response


@router.post("/auth/logout", dependencies=[Depends(same_site)])
def logout(request: Request):
    accounts.close_session(request.cookies.get(COOKIE))
    conf = auth0()
    origin = os.getenv("PUBLIC_URL", "").rstrip("/") or f"{request.url.scheme}://{request.url.netloc}"
    response = JSONResponse({"url": auth0_api.logout_url(conf, f"{origin}/compte") if conf else "/compte"})
    response.delete_cookie(COOKIE, path="/")
    return response


# Ajout d'un appareil

class JoinIn(BaseModel):
    code: str = Field(min_length=20, max_length=100)


@router.post("/api/devices/code", dependencies=[Depends(same_site)])
def device_code(user: dict = Depends(need_member)):
    code, expires = accounts.device_code(user["id"])
    return {"code": code, "expires_at": expires}


@router.post("/api/devices/join", dependencies=[Depends(same_site)])
def join(body: JoinIn, request: Request):
    if not enabled():
        raise AccountError("Les comptes ne sont pas activés sur ce serveur.", 404, "disabled")
    if not join_limit.take(client_ip(request)):
        raise AccountError("Trop d'essais. Réessaie dans une heure.", 429, "too_many")
    user, secret = accounts.join(body.code)
    accounts.close_session(request.cookies.get(COOKIE))
    response = JSONResponse(me_body(user))
    set_session(response, request, secret)
    return response


# Synchronisation

class Change(BaseModel):
    kind: Literal["trip", "guide"]
    id: str = Field(pattern=ID)
    updated_at: int = Field(ge=0, le=10**14)
    data: dict | None  # None : supprimé


class SyncIn(BaseModel):
    since: int = Field(0, ge=0)
    changes: list[Change] = Field(default_factory=list, max_length=50)


@router.post("/api/sync", dependencies=[Depends(same_site)])
def sync(body: SyncIn, user: dict = Depends(need_member)):
    return accounts.sync(user["id"], body.since, [c.model_dump() for c in body.changes])


# Liens de partage : le carnet arrive déjà chiffré, la clé reste dans le navigateur

class ShareIn(BaseModel):
    data: str = Field(min_length=10, max_length=1_400_000, pattern=r"^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$")


SHARE_ID = Path(pattern=r"^[\w-]{8,40}$")


@router.post("/api/shares", dependencies=[Depends(same_site)])
def create_share(body: ShareIn, user: dict = Depends(need_member)):
    return accounts.create_share(user["id"], body.data)


@router.put("/api/shares/{share_id}", dependencies=[Depends(same_site)])
def update_share(body: ShareIn, share_id: str = SHARE_ID, user: dict = Depends(need_member)):
    return accounts.update_share(user["id"], share_id, body.data)


@router.delete("/api/shares/{share_id}", dependencies=[Depends(same_site)])
def delete_share(request: Request, share_id: str = SHARE_ID):
    if user := viewer(request):  # retirer un lien reste possible pendant la pause
        accounts.delete_share(user["id"], share_id)
    return {"ok": True}


@router.get("/api/shares/{share_id}")
def read_share(share_id: str = SHARE_ID):
    return accounts.read_share(share_id)
