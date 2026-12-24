"""Construit api/data/cities.json (villes, noms français, photos).

Sources : GeoNames (CC BY 4.0) et Wikidata (CC0) pour les noms de fichiers
Wikimedia Commons. À relancer seulement pour rafraîchir les données :

    python tools/build_cities.py <dossier contenant cities15000.zip et alternateNamesV2.zip>
"""

import csv
import io
import json
import re
import sys
import time
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "api" / "data" / "cities.json"
SPARQL = "https://query.wikidata.org/sparql"
AGENT = "FlightTrip-data-build/1.0"
BATCH = 800

# Destinations que l'on cherche sous le nom de l'île ou de la région.
RENAMED = {
    1645528: "Bali (Denpasar)",
    148730: "Zanzibar",
    5856195: "Honolulu (Hawaï)",
    4033936: "Papeete (Tahiti)",
    935264: "Saint-Denis (La Réunion)",
    1282027: "Malé (Maldives)",
    241131: "Victoria (Seychelles)",
    934154: "Port-Louis (Île Maurice)",
}


def rows(zip_path: Path, member: str):
    csv.field_size_limit(sys.maxsize)
    with zipfile.ZipFile(zip_path) as z, z.open(member) as f:
        yield from csv.reader(
            io.TextIOWrapper(f, encoding="utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE
        )


def is_district(c: dict, known: set) -> bool:
    """« Paris 15 Vaugirard » est un quartier de Paris, pas une étape."""
    m = re.match(r"(.+?) \d+\b", c["name"])
    return bool(m) and (c["cc"], m[1]) in known


def usable(url: str | None) -> str | None:
    if not url:
        return None
    name = urllib.parse.unquote(url.rsplit("/", 1)[-1])
    if not re.search(r"\.(jpe?g|png|webp)$", name, re.I):
        return None
    if re.search(r"\b(map|carte|flag|coat|logo|locator|location)\b", name, re.I):
        return None
    return name


def photos(ids: list[int]) -> dict[int, dict]:
    found: dict[int, dict] = {}
    for start in range(0, len(ids), BATCH):
        values = " ".join(f'"{i}"' for i in ids[start : start + BATCH])
        query = (
            "SELECT ?g (SAMPLE(?b_) AS ?b) (SAMPLE(?p_) AS ?p) WHERE { VALUES ?g { %s } "
            "?i wdt:P1566 ?g . OPTIONAL { ?i wdt:P948 ?b_ } OPTIONAL { ?i wdt:P18 ?p_ } } GROUP BY ?g"
            % values
        )
        req = urllib.request.Request(
            SPARQL,
            data=urllib.parse.urlencode({"query": query}).encode(),
            headers={"User-Agent": AGENT, "Accept": "application/sparql-results+json"},
        )
        for attempt in range(4):
            try:
                with urllib.request.urlopen(req, timeout=90) as r:
                    data = json.load(r)
                break
            except Exception as e:  # réseau ou limite de débit : on attend
                print("nouvel essai :", e, flush=True)
                time.sleep(20 * (attempt + 1))
        else:
            raise SystemExit("Wikidata ne répond pas")
        for b in data["results"]["bindings"]:
            found[int(b["g"]["value"])] = {
                "photo": usable(b.get("p", {}).get("value")),
                "banner": usable(b.get("b", {}).get("value")),
            }
        print(f"photos {min(start + BATCH, len(ids))}/{len(ids)}", flush=True)
        time.sleep(1.5)
    return found


def main(src: Path) -> None:
    cities: dict[int, dict] = {}
    for r in rows(src / "cities15000.zip", "cities15000.txt"):
        if r[7] in {"PPLX", "PPLH", "PPLQ", "PPLW"}:  # quartiers, lieux disparus
            continue
        cities[int(r[0])] = {
            "name": r[1],
            "ascii": r[2],
            "lat": round(float(r[4]), 4),
            "lng": round(float(r[5]), 4),
            "cc": r[8],
            "pop": int(r[14] or 0),
            "names": {},
        }
    # id, geonameid, langue, nom, préféré, court, familier, historique
    for r in rows(src / "alternateNamesV2.zip", "alternateNamesV2.txt"):
        city = cities.get(int(r[1]))
        if not city or r[2] not in {"fr", "en"}:
            continue
        colloquial, historic = r[6] == "1", r[7] == "1"
        if historic:
            continue
        score = (r[4] == "1") * 2 - colloquial * 3 - (r[5] == "1")
        city["names"].setdefault(r[2], []).append((score, r[3]))

    images = photos(list(cities))
    out = []
    for gid, c in cities.items():
        fr = sorted(c["names"].get("fr", []), key=lambda n: -n[0])
        name = RENAMED.get(gid) or (fr[0][1] if fr else c["name"])
        alias = {c["name"], c["ascii"], *(n for l in c["names"].values() for _, n in l)}
        if gid in RENAMED:
            alias |= {part.strip(" )") for part in name.split("(")}
        alias.discard(name)
        entry = {
            "id": gid, "name": name, "cc": c["cc"], "lat": c["lat"], "lng": c["lng"],
            "pop": c["pop"], "alias": sorted(alias),
        }
        entry.update({k: v for k, v in images.get(gid, {}).items() if v})
        out.append(entry)
    known = {(c["cc"], c["name"]) for c in out}
    out = [c for c in out if not is_district(c, known)]
    out.sort(key=lambda c: -c["pop"])
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(out), "villes,", sum("photo" in c or "banner" in c for c in out), "avec photo")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
