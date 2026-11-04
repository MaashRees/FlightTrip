# ✈️ FlightTrip — Sabbatical Pathfinder

**Système d'aide à la décision pour planifier et surveiller des voyages au long cours** (type tour du monde).

FlightTrip optimise l'ordre des étapes d'un itinéraire, recherche les meilleurs tarifs sur Kiwi.com et surveille l'évolution des prix 24h/24 pour alerter en cas de baisse.

> 📦 Le code de la version MVP (projet IPSSI 2026) est dans le dépôt [MVP-Sabbatical-Pathfinder](https://github.com/IPSSI-MIA-27-3-26-27/MVP-Sabbatical-Pathfinder). Ce dépôt-ci présente le projet et accueillera sa suite.

## Pourquoi ce projet

Google Flights ou Kiwi sont des plateformes transactionnelles : elles attendent un ordre de villes et affichent des prix à l'instant T. FlightTrip fait l'inverse : il part des destinations voulues, **calcule l'ordre optimal**, puis **suit les prix dans la durée** pour choisir le bon moment de réserver.

## Fonctionnalités

- **Optimisation d'itinéraire** : ordre des destinations calculé à partir de la distance de Haversine pour minimiser les kilomètres parcourus.
- **Recherche de tarifs** : scraping hybride (Selenium pour la navigation, BeautifulSoup pour l'extraction) des prix, codes IATA et escales sur Kiwi.com.
- **Détection des fausses économies** : analyse du ratio prix/trajet pour écarter les vols très bon marché mais aux escales interminables.
- **Veille automatique** : un planificateur relance les recherches toutes les 3 heures sur les voyages actifs et alerte en cas de baisse par rapport à l'historique réel.
- **Tableau de bord** : création et suivi des voyages, courbes d'historique des prix et état de santé du système.

## Architecture

```
Dashboard Streamlit (création des voyages, graphiques Plotly, logs)
          │
          ▼
PostgreSQL ◄────────── Service de veille (APScheduler, toutes les 3 h)
  voyages, snapshots de prix,         │
  logs de monitoring                  ▼
                              Scraper Kiwi.com (Selenium + BeautifulSoup)
```

Le service de veille reconstruit dynamiquement ses requêtes à partir du dernier snapshot enregistré en base : aucune donnée de voyage n'est écrite en dur, ce qui permet de surveiller plusieurs projets en parallèle.

## Stack

Python 3.12 · Streamlit · Plotly · SQLAlchemy · PostgreSQL · Pydantic · Selenium · BeautifulSoup · Geopy · APScheduler

## Pistes d'évolution

- Prise en compte du temps de trajet dans le score des offres.
- Alertes poussées (e-mail ou messagerie) en plus des logs.
- Passage du scraping à une API de tarifs lorsque c'est possible.

## Licence

Voir [LICENSE](LICENSE).
