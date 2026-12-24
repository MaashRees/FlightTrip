"""Construit api/data/airports.json : aéroports avec vols réguliers.

Source : OurAirports (domaine public), fichier airports.csv
https://davidmegginson.github.io/ourairports-data/airports.csv

    python tools/build_airports.py airports.csv
"""

import csv
import json
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "api" / "data" / "airports.json"

with open(sys.argv[1], encoding="utf-8", newline="") as f:
    airports = {
        r["iata_code"]: [
            round(float(r["latitude_deg"]), 3), round(float(r["longitude_deg"]), 3),
            int(r["type"] == "large_airport"),
        ]
        for r in csv.DictReader(f)
        if len(r["iata_code"]) == 3 and r["scheduled_service"] == "yes" and r["type"].endswith("_airport")
    }
OUT.write_text(json.dumps(airports, separators=(",", ":"), sort_keys=True), encoding="utf-8")
print(len(airports), "aéroports")
