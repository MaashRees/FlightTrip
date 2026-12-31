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
- Partage par fichier, ou par lien avec l'essai ou un compte (carnet chiffré dans le navigateur, clé dans le lien ; le lien se met à jour tout seul après chaque changement)
- Textes toujours lisibles sans réseau ; photos à télécharger d'un bouton ; carte lisible dans les zones déjà vues

Un voyage en avion se transforme en carnet depuis sa page : les vols retenus vont dans les notes des étapes, le budget et la liste « À préparer ».

**Ne pas mettre de carnet personnel dans ce dépôt** : il est public. Le fichier partagé contient dates, notes et budget.

## Voyages en avion

- Recherche parmi 31 000 villes, en français et sans se soucier des accents
- Étapes à réordonner au doigt ou au clavier, nuits par étape, retour au départ
- Raccourcissement du trajet : calcul exact jusqu'à 12 villes, approché jusqu'à 20
- Globe 3D avec survol animé et photo de chaque ville
- Prix réels en euros, avec horaires, compagnies, numéros de vol, escales (lieu et durée), bagages compris et lien vers chaque vol sur Kiwi.com
- Autres vols par trajet (4 mis en avant : direct, plus rapide, plus tôt, plus tard), chacun pouvant être choisi à la place du moins cher dans le total
- Vol proposé au choix : le moins cher, le plus rapide ou le meilleur compromis prix et durée
- Filtres par voyage : adultes, enfants, bébés, classe, escales, heure de départ, durée de vol, bagage cabine ou en soute (envoyés à Kiwi.com ; prix du groupe, bagages compris)
- Relevé quotidien des vols consultés depuis moins de 30 jours, pour tracer l'évolution du prix
- Alerte par notification quand le total d'un voyage baisse d'au moins 5 %, même application fermée
- Installation sur l'écran d'accueil et consultation hors ligne des voyages enregistrés
- Mode clair et mode sombre

Les voyages et les carnets sont enregistrés dans le navigateur. Avec l'essai ou un compte, ils sont aussi copiés sur le serveur pour la synchronisation.

## Comptes

Tout marche sans compte. Quand Auth0 est configuré, l'application propose en plus :

- **Essai gratuit de 7 jours**, d'un clic et sans e-mail : synchronisation entre appareils (ajout d'un appareil par un lien à usage unique valable 10 minutes), partage des carnets par lien, alertes de prix, plus de recherches de prix par jour.
- **Compte définitif**, par Auth0 (Google ou e-mail) : les mêmes choses, sans limite de durée. Ce qui a été fait pendant l'essai passe dans le compte.
- **Fin de l'essai sans compte** : rien n'est perdu sur l'appareil ; synchronisation, liens et alertes en pause ; copies du serveur effacées 30 jours plus tard.

Le visiteur sans compte garde tout le reste. Avec les comptes activés, une nouvelle alerte demande l'essai ou un compte ; les alertes déjà actives continuent.

Le serveur garde dans `accounts.db` (sur `/data`) les comptes, les sessions (empreintes seulement), la copie des voyages et des carnets synchronisés, et les carnets partagés **chiffrés**. Le dernier modifié l'emporte quand un voyage change sur deux appareils.

### Configurer Auth0

1. Dans Auth0, une application **Regular Web Application** (celle de Sabbatical-Pathfinder convient).
2. **Allowed Callback URLs** : `https://votre-domaine/auth/callback`
3. **Allowed Logout URLs** : `https://votre-domaine/compte`
4. Dans Coolify, les quatre variables ci-dessous, puis redéployer. Sans l'une d'elles, les comptes restent désactivés.

| Variable | Exemple | Rôle |
|---|---|---|
| `DOMAIN_AUTH0` | `xxx.eu.auth0.com` | Domaine du tenant Auth0 |
| `ID_CLIENT_AUTH0` | | Client ID de l'application |
| `SECRET_KEY_AUTH0` | | Client Secret, à garder secret (jamais dans Git) |
| `AUTH0_CALLBACK_URL` | `https://votre-domaine/auth/callback` | Doit être identique à l'adresse déclarée dans Auth0 |

La connexion passe par le serveur (flux « code » avec PKCE) : le secret ne quitte pas le serveur et le navigateur ne reçoit qu'un cookie de session `HttpOnly`. Supprimer un compte dans l'application efface tout ce que FlightTrip garde ; l'identité reste dans Auth0, à effacer là-bas si besoin.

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
| `KIWI_PER_VISITOR_DAY` | `30` | Nouveaux vols qu'un visiteur sans compte peut faire chercher par jour (par adresse IP). Les prix déjà connus ne comptent pas |
| `KIWI_PER_MEMBER_DAY` | `200` | Pareil, pour un essai en cours ou un compte |
| `TRIALS_PER_VISITOR_DAY` | `5` | Essais qu'on peut commencer par jour depuis une même adresse IP |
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
