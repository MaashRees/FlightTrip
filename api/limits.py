"""Limites par visiteur, gardées en mémoire : un redémarrage les remet à zéro, c'est voulu.

Un visiteur est reconnu à son adresse IP. Derrière Coolify, c'est le proxy (Traefik)
qui ajoute la vraie adresse à la fin de X-Forwarded-For : le début de cet en-tête,
écrit par le navigateur, ne compte pas.
"""

import threading
import time
from collections import deque

from fastapi import Request

MAX_VISITORS = 50_000  # au-delà, les visiteurs les plus anciens sont oubliés


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[-1].strip()
    return request.client.host if request.client else "?"


class Limiter:
    """Au plus `limit` unités par visiteur sur une fenêtre glissante de `window` secondes."""

    def __init__(self, limit: int, window: float):
        self.limit, self.window = limit, window
        self.used: dict[str, deque[tuple[float, int]]] = {}
        self.lock = threading.Lock()

    def _left(self, key: str, now: float) -> int:
        events = self.used.get(key)
        if events is None:
            return self.limit
        while events and events[0][0] <= now - self.window:
            events.popleft()
        if not events:
            del self.used[key]
            return self.limit
        return self.limit - sum(n for _, n in events)

    def take(self, key: str, n: int = 1) -> bool:
        """Compte `n` unités si elles tiennent dans la limite. Renvoie faux sinon, sans rien compter."""
        if n <= 0:
            return True
        now = time.monotonic()
        with self.lock:
            if self._left(key, now) < n:
                return False
            if key not in self.used and len(self.used) >= MAX_VISITORS:
                self.used.pop(next(iter(self.used)))
            self.used.setdefault(key, deque()).append((now, n))
            return True

    def clear(self) -> None:
        with self.lock:
            self.used.clear()
