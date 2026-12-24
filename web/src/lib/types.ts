export type Photo = { file: string; small: string; large: string; original: string; page: string };
export type City = {
  id: number; name: string; cc: string; lat: number; lng: number; photo: Photo | null;
};
export type Stop = { city: City; nights: number };
export type Offer = {
  price: number; duration_min: number; stops: number; airlines: string[]; cabin_bag: boolean; url: string | null;
  from_iata: string | null; to_iata: string | null; departure: string | null; arrival: string | null;
};
export type QuoteLeg = {
  from: number; to: number; date: string; seen_at: string | null; offer: Offer | null;
  /** `none` : aucun vol trouvé. `error` : la recherche a échoué. */
  problem: 'none' | 'error' | null;
};
export type Quote = {
  demo: boolean; currency: string; total: number | null; legs: QuoteLeg[];
  history: { date: string; total: number }[];
};
export type Trip = {
  id: string; name: string; start: string; roundTrip: boolean; stops: Stop[]; quote?: Quote;
  /** Auteur et licence, par nom de fichier. */
  credits?: Record<string, string>;
};
/** Un vol entre deux étapes. `to` vaut 0 pour le retour au départ. */
export type Leg = { from: Stop; to: Stop; date: string };
