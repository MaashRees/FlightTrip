# FlightTrip

FlightTrip aide à préparer un voyage à plusieurs étapes (tour du monde, année sabbatique) : choix des villes, ordre le plus court, survol du trajet sur un globe et suivi du prix des vols. C'est une application web installable (PWA), la suite visuelle de [Sabbatical-Pathfinder](https://github.com/MaashRees/Sabbatical-Pathfinder).

> **Les prix sont fictifs pour l'instant.** Ils sont calculés par `api/demo_prices.py` et signalés comme tels dans l'application.

## Ce qui marche

- Recherche parmi 31 000 villes, en français et sans se soucier des accents
- Étapes à réordonner au doigt ou au clavier, nuits par étape, retour au départ
- Raccourcissement du trajet : calcul exact jusqu'à 12 villes, approché jusqu'à 20
- Globe 3D avec survol animé et photo de chaque ville
- Installation sur l'écran d'accueil et consultation hors ligne des voyages enregistrés
- Mode clair et mode sombre

Les voyages sont enregistrés dans le navigateur : ils ne passent pas d'un appareil à l'autre.

## Déploiement sur Coolify

1. **New > Git repository**, puis choisir ce dépôt et sa branche.
2. **Build strategy** : `Dockerfile`. **Port** : `8000`.
3. **Domains** : `https://votre-domaine`. Le HTTPS est indispensable pour installer l'application.
4. **Deploy**.

Aucune variable d'environnement n'est obligatoire, et il n'y a pas de base de données. Le contrôle de santé est déjà dans le `Dockerfile` (`/api/health`).

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `8000` | Port d'écoute du conteneur. À garder identique au port déclaré dans Coolify |

## Développement

```bash
# API, sur http://localhost:8000
python -m venv .venv && . .venv/bin/activate
pip install -r api/requirements-dev.txt
uvicorn api.main:app --reload

# Application, sur http://localhost:5173
cd web && npm install && npm run dev

# Tests
python -m pytest
```

```
api/     FastAPI : villes, ordre des étapes, prix, et envoi de l'application compilée
web/     React, TypeScript, Vite, MapLibre
tools/   Reconstruction de la base des villes
tests/   Tests de l'API
```

## Sources

Villes : [GeoNames](https://www.geonames.org/) (CC BY 4.0). Choix des photos : Wikidata (CC0). Photos : Wikimedia Commons, auteur et licence affichés sous chaque image. Pays et côtes : Natural Earth. Police : B612 (OFL).
