"""API FlightTrip. Sert aussi l'application web compilée : un seul conteneur."""

import os
import threading
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from . import demo_prices
from .alerts import AlertError, Alerts
from .cities import Cities, fold
from .geo import haversine_km, length, shortest_order
from .prices import Prices

STATIC_DIR = Path(os.getenv("STATIC_DIR", Path(__file__).parent.parent / "web" / "dist"))
MAX_STOPS = 20
DEMO = os.getenv("PRICE_SOURCE") == "demo"

CSP = "; ".join([
    "default-src 'self'",
    "img-src 'self' data: blob: https://upload.wikimedia.org",
    "connect-src 'self' https://upload.wikimedia.org https://commons.wikimedia.org "
    "https://fr.wikipedia.org https://tiles.openfreemap.org",
    "style-src 'self' 'unsafe-inline'",  # MapLibre positionne ses marqueurs ainsi
    "worker-src 'self' blob:",
    "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'",
])

cities = Cities()
prices = Prices(cities.get)
alerts = Alerts(prices)


@asynccontextmanager
async def lifespan(_: FastAPI):
    if not DEMO:
        threading.Thread(target=prices.watch_forever, args=(alerts.check,), daemon=True).start()
    yield


app = FastAPI(title="FlightTrip", lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json")
app.add_middleware(GZipMiddleware, minimum_size=1000)


@app.middleware("http")
async def headers(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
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


class QuoteIn(BaseModel):
    legs: list[LegIn] = Field(min_length=1, max_length=MAX_STOPS)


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
def quotes(body: QuoteIn):
    legs = [(city(l.from_id), city(l.to_id), l.date) for l in body.legs]
    return demo_prices.quote(legs, date.today()) if DEMO else prices.quote(legs)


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
    keys = [(city(l.from_id)["id"], city(l.to_id)["id"], l.date.isoformat()) for l in body.legs]
    if min(k[2] for k in keys) < date.today().isoformat():
        raise HTTPException(409, "La date de départ est passée.")
    # Les services de notification exigent une adresse de contact : celle du site.
    origin = f"https://{request.url.hostname}"
    try:
        return alerts.turn_on(body.subscription.model_dump(), body.trip_id, body.name, keys, origin, body.confirm)
    except AlertError as e:
        raise HTTPException(409, str(e)) from e


@app.post("/api/alerts/off")
def alert_off(body: AlertRef):
    alerts.turn_off(body.endpoint, body.trip_id)
    return {"on": False}


@app.api_route("/api/{rest:path}", methods=["GET", "POST"], include_in_schema=False)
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
