"""API FlightTrip. Sert aussi l'application web compilée : un seul conteneur."""

import logging
import os
import threading
import time
from contextlib import asynccontextmanager
from datetime import date, timedelta
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from . import account_routes, demo_prices
from .accounts import AccountError
from .alerts import AlertError, Alerts
from .cities import Cities, fold
from .geo import haversine_km, length, shortest_order
from .limits import Limiter, client_ip
from .prices import Prices, signature

STATIC_DIR = Path(os.getenv("STATIC_DIR", Path(__file__).parent.parent / "web" / "dist"))
MAX_STOPS = 20
DEMO = os.getenv("PRICE_SOURCE") == "demo"
MAX_DAYS_AHEAD = 3 * 366  # un tour du monde dure rarement plus ; au-delà d'un an, aucun prix n'est cherché
# Adresse publique du site, donnée aux services de notification. Sinon : celle de la demande.
PUBLIC_URL = os.getenv("PUBLIC_URL", "").rstrip("/")

MAX_BODY = 256_000                                       # octets par demande
BIG_BODIES = {"/api/sync": 8_000_000, "/api/shares": 1_500_000}  # synchronisation et carnets partagés

# Limites par visiteur (adresse IP) ou par compte, réglables sans toucher au code
requests_limit = Limiter(int(os.getenv("API_PER_MINUTE") or 240), 60)
kiwi_limit = Limiter(int(os.getenv("KIWI_PER_VISITOR_DAY") or 30), 24 * 3600)
kiwi_member_limit = Limiter(int(os.getenv("KIWI_PER_MEMBER_DAY") or 200), 24 * 3600)
alerts_limit = Limiter(int(os.getenv("ALERTS_PER_VISITOR_HOUR") or 20), 3600)
log = logging.getLogger("uvicorn.error")

CSP = "; ".join([
    "default-src 'self'",
    "img-src 'self' data: blob: https://upload.wikimedia.org",
    "connect-src 'self' https://upload.wikimedia.org https://commons.wikimedia.org "
    "https://fr.wikipedia.org https://tiles.openfreemap.org",
    "style-src 'self' 'unsafe-inline'",  # MapLibre positionne ses marqueurs ainsi
    "worker-src 'self' blob:",
    "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self'",
])
PERMISSIONS = "camera=(), microphone=(), geolocation=(), payment=(), usb=()"

cities = Cities()
prices = Prices(cities.get)
alerts = Alerts(prices)
accounts = account_routes.accounts
alerts.is_active = accounts.is_active
accounts.on_delete = alerts.forget_user
accounts.on_merge = alerts.move_user
accounts.on_trips_deleted = alerts.forget_trips


def tidy_forever() -> None:
    """Chaque heure : efface les essais terminés depuis 30 jours et ce qui a expiré."""
    while True:
        try:
            if gone := accounts.cleanup():
                log.info("Comptes : %s essais effacés", gone)
        except Exception:
            log.exception("Ménage des comptes")
        time.sleep(3600)


@asynccontextmanager
async def lifespan(_: FastAPI):
    if not DEMO:
        threading.Thread(target=prices.watch_forever, args=(alerts.check,), daemon=True).start()
    threading.Thread(target=tidy_forever, daemon=True).start()
    yield


# Documentation de l'API : seulement si API_DOCS=1, pour ne pas décrire l'API à tout le monde
DOCS = os.getenv("API_DOCS") == "1"
app = FastAPI(
    title="FlightTrip", lifespan=lifespan,
    docs_url="/api/docs" if DOCS else None, openapi_url="/api/openapi.json" if DOCS else None, redoc_url=None,
)
app.add_middleware(GZipMiddleware, minimum_size=1000)


def too_many(message: str, code: str = "too_many") -> AccountError:
    return AccountError(message, 429, code)


@app.exception_handler(AccountError)
async def account_error(_: Request, e: AccountError):
    return JSONResponse({"detail": str(e), "code": e.code}, e.status)


def body_too_big(request: Request) -> JSONResponse | None:
    """Refuse un envoi trop gros avant de le lire."""
    if request.method not in ("POST", "PUT", "PATCH"):
        return None
    limit = next((n for p, n in BIG_BODIES.items() if request.url.path.startswith(p)), MAX_BODY)
    length = request.headers.get("content-length")
    if length is None:
        return JSONResponse({"detail": "Taille de l'envoi inconnue."}, 411) if request.headers.get("transfer-encoding") else None
    if not length.isdigit() or int(length) > limit:
        return JSONResponse({"detail": "Envoi trop gros."}, 413)
    return None


@app.middleware("http")
async def headers(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/") and path != "/api/health" and not requests_limit.take(client_ip(request)):
        response = JSONResponse({"detail": "Trop de demandes d'un coup. Réessaie dans une minute."}, 429,
                                headers={"Retry-After": "60"})
    elif refused := body_too_big(request):
        response = refused
    else:
        response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = PERMISSIONS
    response.headers["X-Frame-Options"] = "DENY"
    if request.url.scheme == "https":  # le proxy de Coolify transmet le schéma (--proxy-headers)
        response.headers["Strict-Transport-Security"] = "max-age=31536000"
    if path != "/api/docs":
        response.headers["Content-Security-Policy"] = CSP
    if path.startswith("/assets/") and response.status_code == 200:
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    elif path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    else:
        response.headers["Cache-Control"] = "no-cache"
    return response


class RouteIn(BaseModel):
    city_ids: list[int] = Field(min_length=2, max_length=MAX_STOPS)
    round_trip: bool = True


class LegIn(BaseModel):
    from_id: int
    to_id: int
    date: date
    choice: str | None = Field(None, max_length=300)  # vol choisi à la place de celui proposé

    @field_validator("date")
    @classmethod
    def not_too_far(cls, day: date) -> date:
        if day > date.today() + timedelta(days=MAX_DAYS_AHEAD):
            raise ValueError(f"date à plus de {MAX_DAYS_AHEAD} jours")
        return day


class FiltersIn(BaseModel):
    """Filtres de recherche d'un voyage, les mêmes pour tous ses vols."""
    adults: int = Field(1, ge=1, le=9)
    children: int = Field(0, ge=0, le=8)  # 2 à 11 ans
    infants: int = Field(0, ge=0, le=4)  # moins de 2 ans, sur les genoux d'un adulte
    sort: Literal["price", "quality", "duration"] = "price"
    cabin: Literal["M", "W", "C", "F"] = "M"  # économique, premium, affaires, première
    max_stops: int | None = Field(None, ge=0, le=2)
    hours: Literal["any", "morning", "afternoon", "evening"] = "any"  # heure de départ
    max_hours: int | None = Field(None, ge=1, le=48)  # durée de vol maximale
    cabin_bag: bool = False
    checked_bag: bool = False

    @model_validator(mode="after")
    def seats(self):
        if self.adults + self.children > 9:
            raise ValueError("9 voyageurs au plus, enfants compris")
        if self.infants > self.adults:
            raise ValueError("un bébé par adulte au plus")
        return self


class QuoteIn(BaseModel):
    legs: list[LegIn] = Field(min_length=1, max_length=MAX_STOPS)
    filters: FiltersIn = FiltersIn()


class PushKeys(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)


class Subscription(BaseModel):
    endpoint: str = Field(max_length=1000)
    keys: PushKeys


class AlertRef(BaseModel):
    endpoint: str = Field(max_length=1000)
    trip_id: str = Field(pattern=r"^[\w-]{1,64}$")


class AlertIn(QuoteIn):
    subscription: Subscription
    trip_id: str = Field(pattern=r"^[\w-]{1,64}$")
    name: str = Field(min_length=1, max_length=80)
    confirm: bool = True


def city(city_id: int) -> dict:
    found = cities.get(city_id)
    if not found:
        raise HTTPException(404, f"Ville inconnue : {city_id}")
    return found


@app.get("/api/health")
def health():
    return {"status": "ok", "cities": len(cities.by_id)}


@app.get("/api/cities")
def search(q: str = Query(max_length=80), limit: int = Query(6, ge=1, le=20)):
    text = fold(q)
    return cities.search(text, limit) if len(text) >= 2 else []


@app.post("/api/routes/optimize")
def optimize(body: RouteIn):
    """Garde la première ville comme départ et raccourcit le reste du trajet."""
    if len(set(body.city_ids)) != len(body.city_ids):
        raise HTTPException(422, "Une ville est présente deux fois")
    stops = [city(i) for i in body.city_ids]
    dist = [[haversine_km(a, b) for b in stops] for a in stops]
    before = length(list(range(len(stops))), dist, body.round_trip)
    order = shortest_order(stops, body.round_trip)
    after = length(order, dist, body.round_trip)
    return {
        "city_ids": [stops[i]["id"] for i in order],
        "km_before": round(before), "km_after": round(after),
    }


@app.post("/api/quotes")
def quotes(body: QuoteIn, request: Request):
    legs = [(city(l.from_id), city(l.to_id), l.date) for l in body.legs]
    filters = signature(**body.filters.model_dump())
    if DEMO:
        f = body.filters
        return {**demo_prices.quote(legs, date.today(), f.adults + f.children + f.infants / 10), "filters": filters}
    # Seuls les vols sans prix récent coûtent une recherche chez Kiwi : ce sont eux qu'on compte.
    stale = prices.stale([(a["id"], b["id"], d.isoformat(), filters) for a, b, d in legs])
    if user := account_routes.member(request):
        if not kiwi_member_limit.take(f"user:{user['id']}", stale):
            raise too_many("Tu as utilisé tes recherches de prix du jour. Les prix déjà trouvés restent visibles ; réessaie demain.")
    elif not kiwi_limit.take(client_ip(request), stale):
        if account_routes.enabled():
            raise too_many("Tu as utilisé tes recherches de prix du jour. Avec l'essai gratuit de 7 jours, tu en as bien plus.",
                           "visitor_quota")
        raise too_many("Tu as utilisé tes recherches de prix du jour. Les prix déjà trouvés restent visibles ; réessaie demain.")
    return prices.quote(legs, filters, [l.choice for l in body.legs])


@app.get("/api/alerts/key")
def alert_key():
    return {"key": None if DEMO else alerts.public_key}


@app.post("/api/alerts/status")
def alert_status(body: AlertRef):
    return alerts.status(body.endpoint, body.trip_id)


@app.post("/api/alerts/on")
def alert_on(body: AlertIn, request: Request):
    if DEMO:
        raise HTTPException(409, "Pas d'alerte sur des prix fictifs.")
    owner = None
    if account_routes.enabled():  # avec les comptes, une nouvelle alerte demande l'essai ou un compte
        user = account_routes.member(request)
        exists, previous = alerts.owner(body.subscription.endpoint, body.trip_id)
        if user:
            owner = user["id"]
        elif exists and not body.confirm:
            owner = previous  # une alerte déjà active suit toujours son voyage (dates ou nom changés)
        else:
            raise AccountError("Les alertes demandent un compte : commence l'essai gratuit de 7 jours.", 403, "account_needed")
    if not alerts_limit.take(client_ip(request)):
        raise too_many("Trop d'alertes activées en peu de temps. Réessaie dans une heure.")
    filters = signature(**body.filters.model_dump())
    keys = [(city(l.from_id)["id"], city(l.to_id)["id"], l.date.isoformat(), filters, l.choice or "") for l in body.legs]
    if min(k[2] for k in keys) < date.today().isoformat():
        raise HTTPException(409, "La date de départ est passée.")
    # Les services de notification exigent une adresse de contact : celle du site.
    origin = PUBLIC_URL or f"https://{request.url.hostname}"
    try:
        return alerts.turn_on(body.subscription.model_dump(), body.trip_id, body.name, keys, origin, body.confirm, owner)
    except AlertError as e:
        raise HTTPException(409, str(e)) from e


@app.post("/api/alerts/off")
def alert_off(body: AlertRef):
    alerts.turn_off(body.endpoint, body.trip_id)
    return {"on": False}


app.include_router(account_routes.router)


@app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "DELETE"], include_in_schema=False)
def unknown_api(rest: str):
    raise HTTPException(404, "Adresse inconnue")


@app.get("/{path:path}", include_in_schema=False)
def web(path: str):
    """Fichiers de l'application ; toute autre adresse renvoie la page principale."""
    root = STATIC_DIR.resolve()
    target = (root / path).resolve()
    if path and target.is_relative_to(root) and target.is_file():
        return FileResponse(target)
    if path.startswith("assets/"):
        raise HTTPException(404)
    index = root / "index.html"
    if not index.is_file():
        raise HTTPException(503, "Application web non compilée (npm run build dans web/)")
    return FileResponse(index)
