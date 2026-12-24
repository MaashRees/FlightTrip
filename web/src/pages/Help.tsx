import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { Icon } from '../components/Icon';
import { useShowOnGlobe } from '../lib/scene';

/** Mode d'emploi et questions fréquentes. Tout est lisible sans réseau. */
const GUIDE: [string, ReactNode][] = [
  ['Préparer un voyage en avion', <>
    <p>Touche « Nouveau voyage en avion », choisis ta ville de départ puis ajoute tes étapes. Pour chaque étape, indique le nombre de nuits.</p>
    <p>Change l’ordre au doigt, ou touche « Raccourcir le trajet » : FlightTrip garde ton départ et cherche l’ordre le plus court.</p>
    <p>Choisis la date de départ et donne un nom au voyage. Les prix de chaque vol apparaissent en quelques secondes, avec un lien vers le vol sur Kiwi.com.</p>
  </>],
  ['Suivre le prix des vols', <>
    <p>Les vols que tu as consultés depuis moins de 30 jours sont relevés une fois par jour. La courbe du prix apparaît dès le lendemain.</p>
    <p>Pour être prévenu quand le total baisse d’au moins 5 %, touche « M’alerter si le prix baisse » sur la page du voyage, puis autorise les notifications. Tu reçois tout de suite une notification d’essai.</p>
    <p>Les vols à plus d’un an ne sont pas encore en vente : leur prix apparaîtra plus tard.</p>
  </>],
  ['Tenir un carnet de route', <>
    <p>Un carnet prépare un voyage jour par jour, avec ou sans vols, avec ou sans dates. Pars du modèle « Tour de l’Islande », d’un carnet vide, ou d’un voyage en avion (bouton « Créer le carnet de route »).</p>
    <p>Dans chaque étape : lieux à voir, notes, où dormir. « Ajouter un lieu » cherche dans Wikipédia, et propose ce qui est connu à 10, 30 ou 80 km.</p>
    <p>Les onglets « À préparer » et « Budget » gardent ta liste d’affaires et tes dépenses, au total, par personne et par jour.</p>
  </>],
  ['Partager un carnet', <>
    <p>Sur la page du carnet, touche « Partager ». Sur téléphone, le menu de partage s’ouvre (messagerie, e-mail…). Sur ordinateur, un fichier <code>.json</code> est téléchargé.</p>
    <p>Pour l’ouvrir : « Nouveau carnet de route », puis « Ouvrir un carnet ». C’est aussi le moyen de passer un carnet d’un appareil à l’autre.</p>
    <p>Le fichier contient tout le carnet : dates, notes, budget. Ne l’envoie qu’aux personnes de confiance.</p>
  </>],
  ['Partir sans réseau', <>
    <p>Les textes de tes voyages et de tes carnets restent lisibles sans réseau.</p>
    <p>Pour les photos d’un carnet, touche « Garder les photos hors connexion » avant de partir. Pour la carte, survole le parcours une fois : les zones vues restent sur l’appareil.</p>
  </>],
  ['Installer l’application', <>
    <p><b>Android, ordinateur :</b> touche « Installer FlightTrip sur cet appareil » en bas de l’accueil, ou « Installer » dans le menu du navigateur.</p>
    <p><b>iPhone, iPad :</b> dans Safari, touche Partager puis « Sur l’écran d’accueil ». Les alertes ne marchent sur iPhone qu’une fois l’application installée (iOS 16.4 ou plus).</p>
  </>],
];

const FAQ: [string, ReactNode][] = [
  ['Faut-il un compte ?', <p>Non. Tout marche sans compte : tes voyages et tes carnets sont enregistrés dans ce navigateur, sur cet appareil.</p>],
  ['Où sont mes données ?', <>
    <p>Sur ton appareil, dans le navigateur. Le serveur ne garde que les vols consultés (ville, ville, date), sans savoir qui les a demandés.</p>
    <p>Si tu actives une alerte, le serveur garde en plus le nom du voyage, ses vols et l’adresse de notification de ton appareil. Tout est effacé quand tu coupes l’alerte ou que le départ est passé.</p>
  </>],
  ['Comment retrouver mes carnets sur un autre appareil ?', <p>Partage le carnet vers toi-même (e-mail, messagerie), puis ouvre le fichier sur l’autre appareil avec « Ouvrir un carnet ».</p>],
  ['J’ai vidé les données de mon navigateur : mes voyages sont-ils perdus ?', <p>Oui, s’ils n’étaient que sur cet appareil. Pour garder une copie d’un carnet, partage-le de temps en temps vers toi-même.</p>],
  ['Pourquoi le prix n’est pas le même sur Kiwi.com ?', <p>Les prix bougent souvent, et FlightTrip réutilise un prix pendant 6 heures. Le prix qui compte est celui affiché par Kiwi.com au moment de réserver.</p>],
  ['Pourquoi « Aucun vol trouvé » ?', <p>Kiwi.com n’a pas de vol ce jour-là, ni à 3 jours près. Essaie une autre date, ou une grande ville voisine.</p>],
  ['Pourquoi « Trop de demandes » ?', <p>Pour que les prix restent disponibles pour tout le monde, chaque visiteur peut chercher un nombre limité de nouveaux vols par heure. Les prix déjà trouvés restent visibles. Réessaie un peu plus tard.</p>],
  ['Comment couper une alerte ?', <p>Sur la page du voyage, touche « Couper l’alerte ». Supprimer le voyage coupe aussi son alerte.</p>],
  ['Je ne reçois pas les notifications', <p>Vérifie que les notifications sont autorisées pour FlightTrip dans les réglages de ton appareil. Sur iPhone, l’application doit être installée sur l’écran d’accueil.</p>],
  ['D’où viennent les photos et les lieux ?', <p>Les photos viennent de Wikimedia Commons : l’auteur et la licence sont affichés sous chaque image. Les lieux viennent de Wikipédia, les villes de GeoNames.</p>],
];

const Section = ({ id, title, items }: { id: string; title: string; items: [string, ReactNode][] }) => (
  <section aria-labelledby={id} className="help">
    <h2 id={id}>{title}</h2>
    {items.map(([q, a]) => (
      <details key={q}>
        <summary>{q}</summary>
        <div>{a}</div>
      </details>
    ))}
  </section>
);

export function Help() {
  useShowOnGlobe([], false);
  return (
    <main className="panel">
      <Link href="/" className="back"><Icon name="back" />Mes voyages</Link>
      <h1>Aide</h1>
      <p className="lead">Comment utiliser FlightTrip, et les réponses aux questions les plus fréquentes.</p>
      <Section id="mode-emploi" title="Mode d’emploi" items={GUIDE} />
      <Section id="questions" title="Questions fréquentes" items={FAQ} />
    </main>
  );
}
