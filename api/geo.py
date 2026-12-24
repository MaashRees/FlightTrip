"""Distances et ordre des étapes."""

from math import asin, cos, radians, sin, sqrt

EXACT_LIMIT = 11  # au-delà, le calcul exact devient trop long


def haversine_km(a: dict, b: dict) -> float:
    lat1, lat2 = radians(a["lat"]), radians(b["lat"])
    dlat, dlng = lat2 - lat1, radians(b["lng"] - a["lng"])
    h = sin(dlat / 2) ** 2 + cos(lat1) * cos(lat2) * sin(dlng / 2) ** 2
    return 2 * 6371.0088 * asin(min(1.0, sqrt(h)))


def length(order: list[int], dist: list[list[float]], round_trip: bool) -> float:
    total = sum(dist[a][b] for a, b in zip(order, order[1:]))
    return total + dist[order[-1]][order[0]] if round_trip else total


def _exact(dist: list[list[float]], round_trip: bool) -> list[int]:
    """Held-Karp : l'ordre le plus court, garanti, en partant de l'indice 0."""
    n = len(dist) - 1
    best = {(1 << j, j): (dist[0][j + 1], -1) for j in range(n)}
    for mask in range(1, 1 << n):
        for j in range(n):
            if not mask >> j & 1 or mask == 1 << j:
                continue
            prev = mask ^ (1 << j)
            best[mask, j] = min(
                (best[prev, k][0] + dist[k + 1][j + 1], k) for k in range(n) if prev >> k & 1
            )
    mask = (1 << n) - 1
    j = min(range(n), key=lambda k: best[mask, k][0] + (dist[k + 1][0] if round_trip else 0))
    order = []
    while j != -1:
        order.append(j + 1)
        mask, j = mask ^ (1 << j), best[mask, j][1]
    return [0, *reversed(order)]


def _heuristic(dist: list[list[float]], round_trip: bool) -> list[int]:
    """Plus proche voisin, puis inversions et déplacements tant que ça raccourcit."""
    order, left = [0], set(range(1, len(dist)))
    while left:
        nearest = min(left, key=lambda c: dist[order[-1]][c])
        order.append(nearest)
        left.remove(nearest)
    current, improved = length(order, dist, round_trip), True
    while improved:
        improved = False
        for i in range(1, len(order)):
            for j in range(1, len(order)):
                moved = order[:i] + order[i + 1 :]
                moved.insert(j, order[i])
                candidates = [moved]
                if i < j:
                    candidates.append(order[:i] + order[i : j + 1][::-1] + order[j + 1 :])
                for c in candidates:
                    total = length(c, dist, round_trip)
                    if total < current - 1e-6:
                        order, current, improved = c, total, True
    return order


def shortest_order(cities: list[dict], round_trip: bool) -> list[int]:
    if len(cities) < 3:
        return list(range(len(cities)))
    dist = [[haversine_km(a, b) for b in cities] for a in cities]
    solve = _exact if len(cities) - 1 <= EXACT_LIMIT else _heuristic
    return solve(dist, round_trip)
