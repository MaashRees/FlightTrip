# FlightTrip

FlightTrip aide à préparer un voyage à plusieurs étapes (tour du monde, année sabbatique) : choix des villes, ordre le plus court, survol du trajet sur un globe et suivi du prix des vols. C'est une application web installable (PWA), la suite visuelle de [Sabbatical-Pathfinder](https://github.com/MaashRees/Sabbatical-Pathfinder).

Les prix viennent de l'[accès officiel de Kiwi.com](https://www.kiwi.com/en/pages/mcp/) (`https://mcp.kiwi.com`), public et sans clé. Il est prévu pour les assistants et Kiwi ne publie pas de conditions pour d'autres usages : garder de petits volumes, et demander leur accord (affiliates@kiwi.com) avant une ouverture au grand public.

## Ce qui marche

- Recherche parmi 31 000 villes, en français et sans se soucier des accents
- Étapes à réordonner au doigt ou au clavier, nuits par étape, retour au départ
- Raccourcissement du trajet : calcul exact jusqu'à 12 villes, approché jusqu'à 20
- Globe 3D avec survol animé et photo de chaque ville
- Prix réels en euros, avec compagnies, escales et lien vers chaque vol sur Kiwi.com
- Relevé quotidien des vols consultés depuis moins de 30 jours, pour tracer l'évolution du prix
- Installation sur l'écran d'accueil et consultation hors ligne des voyages enregistrés
- Mode clair et mode sombre

Les voyages sont enregistrés dans le navigateur : ils ne passent pas d'un appareil à l'autre.

## Déploiement sur Coolify

1. **New > Git repository**, puis choisir ce dépôt et sa branche.
2. **Build strategy** : `Dockerfile`. **Port** : `8000`.
3. **Domains** : `https://votre-domaine`. Le HTTPS est indispensable pour installer l'application.
4. **Persistent Storage** : ajouter un volume monté sur `/data`. Sans lui, l'historique des prix est perdu à chaque déploiement.
5. **Deploy**.

Aucune variable d'environnement n'est obligatoire. Le contrôle de santé est déjà dans le `Dockerfile` (`/api/health`).

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `8000` | Port d'écoute, à garder identique au port déclaré dans Coolify |
| `DATA_DIR` | `/data` | Dossier de l'historique des prix (SQLite) |
| `KIWI_MAX_PER_DAY` | `400` | Nombre maximal de recherches envoyées à Kiwi.com par jour |
| `PRICE_SOURCE` | vide | `demo` remplace Kiwi.com par des prix fictifs, signalés dans l'application |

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

Villes : [GeoNames](https://www.geonames.org/) (CC BY 4.0). Choix des photos : Wikidata (CC0). Photos : Wikimedia Commons, auteur et licence affichés sous chaque image. Aéroports : OurAirports. Pays et côtes : Natural Earth. Police : B612 (OFL).
