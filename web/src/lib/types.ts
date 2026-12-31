export type Photo = { file: string; small: string; large: string; original: string; page: string };
export type City = {
  id: number; name: string; cc: string; lat: number; lng: number; photo: Photo | null;
};
export type Stop = { city: City; nights: number };
/** Un avion d'un vol avec escales. Heures locales, sans fuseau. */
export type Segment = {
  from: string | null; to: string | null; departure: string | null; arrival: string | null;
  airline: string | null; flight: string | null;
};
export type Offer = {
  price: number; duration_min: number; stops: number; airlines: string[]; cabin_bag: boolean; url: string | null;
  from_iata: string | null; to_iata: string | null; departure: string | null; arrival: string | null;
  /** Absents des prix enregistrés avant leur arrivée. */
  segments?: Segment[]; bags?: { personal: number; cabin: number; checked: number };
  /** Autres vols proposés pour le même trajet, par heure de départ. */
  options?: Offer[];
  /** Les vols restants trouvés ce jour-là, pour qu'on puisse en choisir un. */
  others?: Offer[];
};
/** Filtres de recherche des vols, les mêmes pour tout le voyage. */
export type Filters = {
  adults: number;
  /** Enfants de 2 à 11 ans, bébés de moins de 2 ans (sur les genoux d'un adulte). */
  children?: number; infants?: number;
  /** Vol proposé pour chaque trajet : le moins cher, le meilleur compromis prix et durée, le plus rapide. */
  sort?: 'price' | 'quality' | 'duration';
  /** Économique, premium, affaires, première. */
  cabin: 'M' | 'W' | 'C' | 'F';
  maxStops: number | null;
  hours: 'any' | 'morning' | 'afternoon' | 'evening';
  maxHours: number | null;
  cabinBag: boolean; checkedBag: boolean;
};
export type QuoteLeg = {
  from: number; to: number; date: string; seen_at: string | null; offer: Offer | null;
  /** `none` : aucun vol trouvé. `error` : la recherche a échoué. `later` : vol pas encore en vente. */
  problem: 'none' | 'error' | 'later' | null;
};
export type Quote = {
  demo: boolean; currency: string; total: number | null; legs: QuoteLeg[];
  history: { date: string; total: number }[];
  /** Filtres tels que le serveur les note ('' sans filtre), et tels qu'ils ont été demandés. */
  filters?: string; asked?: string;
};
export type Trip = {
  id: string; name: string; start: string; roundTrip: boolean; stops: Stop[]; quote?: Quote; filters?: Filters;
  /** Vol choisi à la place du moins cher, par trajet ('départ-arrivée-jour' → repère du vol). */
  choices?: Record<string, string>;
  /** Auteur et licence, par nom de fichier. */
  credits?: Record<string, string>;
  /** Dernière modification, en millisecondes : sert à la synchronisation. */
  updatedAt?: number;
};
/** Un vol entre deux étapes. `to` vaut 0 pour le retour au départ. */
export type Leg = { from: Stop; to: Stop; date: string };

/** Un lieu d'un carnet. Sans coordonnées, il n'apparaît pas sur la carte. */
export type Place = {
  id: string; name: string; lat: number | null; lng: number | null;
  note?: string; photo?: Photo | null; link?: string; option?: boolean; done?: boolean;
};
/** Une étape dure un ou plusieurs jours. */
export type Step = { id: string; title: string; days: number; note?: string; night?: string; places: Place[] };
export type Item = { id: string; text: string; done: boolean };
export type Cost = { id: string; label: string; amount: number };
/** Carnet de route : un voyage jour par jour, avec ou sans vols, avec ou sans dates. */
export type Guide = {
  id: string; name: string; start: string | null; people: number;
  steps: Step[]; items: Item[]; costs: Cost[]; credits?: Record<string, string>; updatedAt?: number;
};
/** Un repère sur la carte. `href` : page ouverte au toucher. */
export type Pin = { id: number | string; name: string; lat: number; lng: number; photo?: Photo | null; href?: string };
