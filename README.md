# FlightTrip

FlightTrip aide à préparer un voyage à plusieurs étapes (tour du monde, année sabbatique) : choix des villes, ordre le plus court, survol du trajet sur un globe et suivi du prix des vols. C'est une application web installable (PWA), la suite visuelle de [Sabbatical-Pathfinder](https://github.com/MaashRees/Sabbatical-Pathfinder).

Les prix viennent de l'[accès officiel de Kiwi.com](https://www.kiwi.com/en/pages/mcp/) (`https://mcp.kiwi.com`), public et sans clé. Il est prévu pour les assistants et Kiwi ne publie pas de conditions pour d'autres usages : garder de petits volumes, et demander leur accord (affiliates@kiwi.com) avant une ouverture au grand public.

## Aide

Le mode d'emploi et les questions fréquentes sont dans l'application, à l'adresse `/aide` (lien en bas de l'accueil) : voyages en avion, suivi des prix et alertes, carnets de route, partage d'un carnet, usage sans réseau, installation.

## Carnets de route

Un carnet prépare un voyage jour par jour, avec ou sans vols, avec ou sans dates. Une étape dure un jour ou plusieurs mois.

- Modèle « Tour de l'Islande » : 11 jours, 42 lieux avec photos
- Carte routière détaillée, survol du parcours, itinéraire réel ouvert dans Google Maps
- Recherche de lieux, et exploration de ce qui est connu à 10, 30 ou 80 km d'une étape
- Notes, nuits, lieux vus, liste de préparation, budget total, par personne et par jour
- Partage par fichier : c'est aussi le moyen de passer un carnet d'un appareil à l'autre
- Textes toujours lisibles sans réseau ; photos à télécharger d'un bouton ; carte lisible dans les zones déjà vues

Un voyage en avion se transforme en carnet depuis sa page.

**Ne pas mettre de carnet personnel dans ce dépôt** : il est public. Le fichier partagé contient dates, notes et budget.

## Voyages en avion

- Recherche parmi 31 000 villes, en français et sans se soucier des accents
- Étapes à réordonner au doigt ou au clavier, nuits par étape, retour au départ
- Raccourcissement du trajet : calcul exact jusqu'à 12 villes, approché jusqu'à 20
- Globe 3D avec survol animé et photo de chaque ville
- Prix réels en euros, avec compagnies, escales et lien vers chaque vol sur Kiwi.com
- Relevé quotidien des vols consultés depuis moins de 30 jours, pour tracer l'évolution du prix
- Alerte par notification quand le total d'un voyage baisse d'au moins 5 %, même application fermée
- Installation sur l'écran d'accueil et consultation hors ligne des voyages enregistrés
- Mode clair et mode sombre

Les voyages et les carnets sont enregistrés dans le navigateur, pas sur le serveur.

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
| `KIWI_MAX_PER_DAY` | `400` | Nombre maximal d'appels à Kiwi.com par jour. Les visiteurs n'en utilisent que les trois quarts : le reste est gardé pour le relevé quotidien et les alertes |
| `KIWI_PER_VISITOR_HOUR` | `40` | Nouveaux vols qu'un visiteur peut faire chercher par heure. Les prix déjà connus ne comptent pas |
| `ALERTS_PER_VISITOR_HOUR` | `20` | Alertes qu'un visiteur peut activer par heure |
| `API_PER_MINUTE` | `240` | Demandes à l'API par visiteur et par minute, toutes adresses confondues |
| `PUBLIC_URL` | vide | Adresse publique du site (`https://flighttrip.example`), donnée aux services de notification. Sinon : l'adresse demandée |
| `API_DOCS` | vide | `1` publie la documentation de l'API sur `/api/docs` |
| `PRICE_SOURCE` | vide | `demo` remplace Kiwi.com par des prix fictifs, signalés dans l'application |

Un visiteur est reconnu à son adresse IP, lue à la fin de l'en-tête `X-Forwarded-For` ajouté par le proxy de Coolify. Les limites sont gardées en mémoire et repartent de zéro à chaque redémarrage.

### Notifications

Rien à configurer : la clé du serveur est créée au premier démarrage et gardée dans `/data`. Sans volume persistant, toutes les alertes sont perdues à chaque déploiement. Le site doit être en HTTPS. Sur iPhone, il faut d'abord installer l'application sur l'écran d'accueil (iOS 16.4 ou plus).

Le serveur garde, pour chaque alerte, l'adresse de notification de l'appareil, le nom du voyage et ses vols. Tout est effacé quand l'alerte est coupée ou que le départ est passé.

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
tools/   Reconstruction de la base des villes et du modèle Islande
tests/   Tests de l'API
```

## Sources

Villes : [GeoNames](https://www.geonames.org/) (CC BY 4.0). Choix des photos : Wikidata (CC0). Photos : Wikimedia Commons, auteur et licence affichés sous chaque image. Aéroports : OurAirports. Pays et côtes : Natural Earth. Lieux des carnets : [Wikipédia](https://fr.wikipedia.org/) (CC BY-SA 4.0), interrogée directement par le navigateur. Carte des carnets : [OpenFreeMap](https://openfreemap.org/), © OpenMapTiles, données © OpenStreetMap (ODbL). Police : B612 (OFL).
