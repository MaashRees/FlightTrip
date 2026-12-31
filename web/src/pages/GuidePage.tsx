import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Icon } from '../components/Icon';
import { Picture } from '../components/Picture';
import { photoCredits } from '../lib/api';
import { dayMonth, fullDate, money, plural, price } from '../lib/format';
import { datesOf, daysOf, emptyStep, newId, onMap, placesOf, shareGuide } from '../lib/guide';
import { setScene, useScene, useShowOnMap } from '../lib/scene';
import { isMember, useAccount } from '../lib/account';
import { publish, unpublish, urlOf, useLink } from '../lib/share';
import { deleteGuide, patchGuide, useGuides } from '../lib/store';
import type { Guide, Pin } from '../lib/types';

type Tab = 'etapes' | 'preparer' | 'budget';
const TABS: [Tab, string][] = [['etapes', 'Étapes'], ['preparer', 'À préparer'], ['budget', 'Budget']];
let lastTab: { id: string; tab: Tab } | null = null; // retrouvé au retour d'une étape

export function GuidePage({ id }: { id: string }) {
  const guide = useGuides().find((g) => g.id === id);
  if (!guide) return <main className="panel"><h1>Carnet introuvable</h1><p className="lead">Il a été supprimé, ou créé sur un autre appareil.</p><Link href="/" className="button">Voir mes voyages</Link></main>;
  return <Overview key={id} guide={guide} />;
}

function Overview({ guide }: { guide: Guide }) {
  const [, go] = useLocation();
  const { flying } = useScene();
  const [tab, setTab] = useState<Tab>(lastTab?.id === guide.id ? lastTab.tab : 'etapes');
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [lost, setLost] = useState(false);
  const me = useAccount();
  const change = (fn: (g: Guide) => Partial<Guide>) => setLost(!patchGuide(guide.id, (g) => ({ ...g, ...fn(g) })));
  const all = placesOf(guide), dates = datesOf(guide), days = daysOf(guide);
  const seen = all.filter((p) => p.done).length;
  const end = dates.at(-1)!.to;

  const pins = guide.steps.flatMap((s): Pin[] => {
    const p = s.places.find(onMap);
    return p ? [{ id: s.id, name: s.title, lat: p.lat, lng: p.lng, href: `/carnet/${guide.id}/${s.id}` }] : [];
  });
  const track = all.filter(onMap);
  useShowOnMap(pins, track);

  const missing = all.flatMap((p) => (p.photo && !guide.credits?.[p.photo.file] ? [p.photo.file] : []));
  useEffect(() => {
    if (!missing.length) return;
    photoCredits(missing.slice(0, 50)).then((credits) => {
      if (Object.keys(credits).length) patchGuide(guide.id, (g) => ({ ...g, credits: { ...g.credits, ...credits } }), false);
    });
  }, [guide.id, missing.length]);

  const move = (i: number, by: number) => change((g) => {
    const steps = [...g.steps];
    [steps[i], steps[i + by]] = [steps[i + by], steps[i]];
    return { steps };
  });
  const addStep = () => {
    const step = emptyStep();
    change((g) => ({ steps: [...g.steps, step] }));
    go(`/carnet/${guide.id}/${step.id}`);
  };

  return (
    <main className="panel">
      <Link href="/" className="back"><Icon name="back" />Mes voyages</Link>
      <h1>{guide.name}</h1>
      <p className="lead">
        {guide.start ? `Du ${dayMonth(guide.start)} au ${fullDate(end!)}, ${plural(days, 'jour')}` : `${plural(days, 'jour')}, sans date pour l’instant`}
        {all.length > 0 && `, ${plural(all.length, 'lieu').replace('lieus', 'lieux')}${seen ? ` dont ${plural(seen, 'vu')}` : ''}`}
      </p>
      {lost && <p className="warning" role="alert">Ce navigateur n’a plus de place : tes derniers changements seront perdus à la fermeture. Partage le carnet pour en garder une copie.</p>}
      {track.length > 0 && (
        <button className="button" disabled={flying} onClick={() => { setScene({ flying: true }); scrollTo(0, 0); }}><Icon name="play" />Survoler le parcours</button>
      )}
      {editing && (
        <div className="fields edit">
          <label>Nom du carnet<input value={guide.name} maxLength={80} onChange={(e) => change(() => ({ name: e.target.value }))} onBlur={(e) => { if (!e.target.value.trim()) change(() => ({ name: 'Mon carnet' })); }} /></label>
          <label>Premier jour<input type="date" value={guide.start ?? ''} onChange={(e) => change(() => ({ start: e.target.value || null }))} /></label>
        </div>
      )}

      <div className="tabs" role="group" aria-label="Parties du carnet">
        {TABS.map(([t, label]) => <button key={t} aria-pressed={tab === t} onClick={() => { setTab(t); lastTab = { id: guide.id, tab: t }; }}>{label}</button>)}
      </div>

      {tab === 'etapes' && (
        <>
          <ol className="steps">
            {guide.steps.map((s, i) => {
              const { label, from, to, now } = dates[i];
              const photo = s.places.find((p) => p.photo)?.photo ?? null;
              const done = s.places.length > 0 && s.places.every((p) => p.done || p.option);
              return (
                <li key={s.id} className={now ? 'now' : undefined}>
                  <Link href={`/carnet/${guide.id}/${s.id}`}>
                    <Picture photo={photo} alt="" />
                    <span>
                      <small className="when">{label}{from && `, ${dayMonth(from)}${to !== from ? ` au ${dayMonth(to!)}` : ''}`}{now && <b> Aujourd’hui</b>}</small>
                      <strong>{s.title}</strong>
                      <small>{s.places.map((p) => p.name).join(', ') || 'Aucun lieu pour l’instant'}</small>
                    </span>
                    {!editing && <Icon name={done ? 'check' : 'next'} />}
                  </Link>
                  {editing && (
                    <div className="moves">
                      <button className="ghost" disabled={i === 0} aria-label={`Avancer ${s.title}`} onClick={() => move(i, -1)}><Icon name="up" /></button>
                      <button className="ghost" disabled={i === guide.steps.length - 1} aria-label={`Reculer ${s.title}`} onClick={() => move(i, 1)}><Icon name="down" /></button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          <button className="secondary" onClick={addStep}><Icon name="plus" />Ajouter une étape</button>
        </>
      )}
      {tab === 'preparer' && <Checklist guide={guide} change={change} />}
      {tab === 'budget' && <Budget guide={guide} change={change} days={days} />}

      <Offline guide={guide} />
      {sharing && <SharePanel guide={guide} member={isMember(me)} paused={!!me?.user && !isMember(me)} />}
      <div className="actions">
        <button className="secondary" onClick={() => setEditing(!editing)}><Icon name={editing ? 'check' : 'edit'} />{editing ? 'Terminer' : 'Modifier'}</button>
        <button className="secondary" aria-expanded={me?.enabled ? sharing : undefined}
          onClick={() => (me?.enabled ? setSharing(!sharing) : shareGuide(guide))}><Icon name="share" />Partager</button>
        {confirming
          ? <><button className="danger" onClick={() => { unpublish(guide.id).catch(() => {}); deleteGuide(guide.id); go('/'); }}>Supprimer définitivement</button><button className="secondary" onClick={() => setConfirming(false)}>Garder</button></>
          : <button className="secondary" onClick={() => setConfirming(true)}><Icon name="trash" />Supprimer</button>}
      </div>
    </main>
  );
}

type Part = { guide: Guide; change: (fn: (g: Guide) => Partial<Guide>) => void };

function Checklist({ guide, change }: Part) {
  const [text, setText] = useState('');
  const left = guide.items.filter((i) => !i.done).length;
  return (
    <div className="part">
      <p className="note" role="status">{guide.items.length ? (left ? `Reste ${plural(left, 'chose')} à faire ou à prendre.` : 'Tout est prêt.') : 'Réservations, papiers, affaires à prendre : note tout ici.'}</p>
      <ul className="rows">
        {guide.items.map((i) => (
          <li key={i.id}>
            <label className="check"><input type="checkbox" checked={i.done} onChange={(e) => change((g) => ({ items: g.items.map((x) => (x.id === i.id ? { ...x, done: e.target.checked } : x)) }))} /><span>{i.text}</span></label>
            <button className="ghost" aria-label={`Retirer ${i.text}`} onClick={() => change((g) => ({ items: g.items.filter((x) => x.id !== i.id) }))}><Icon name="close" /></button>
          </li>
        ))}
      </ul>
      <form className="line" onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        change((g) => ({ items: [...g.items, { id: newId(), text: text.trim(), done: false }] }));
        setText('');
      }}>
        <input aria-label="Nouvelle chose à préparer" value={text} maxLength={200} placeholder="Passeport à renouveler" onChange={(e) => setText(e.target.value)} />
        <button className="secondary">Ajouter</button>
      </form>
    </div>
  );
}

function Budget({ guide, change, days }: Part & { days: number }) {
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const total = guide.costs.reduce((n, c) => n + c.amount, 0);
  const value = Number(amount.replace(/\s/g, '').replace(',', '.'));
  return (
    <div className="part">
      {guide.costs.length > 0 && (
        <p className="total">{money(total)}<small>
          {guide.people > 1 && `${price(total / guide.people)} par personne, `}{price(total / days / guide.people)} par jour{guide.people > 1 && ' et par personne'}
        </small></p>
      )}
      <div className="summary">
        <span>Voyageurs</span>
        <div className="stepper" role="group" aria-label="Nombre de voyageurs">
          <button className="ghost" aria-label="Un voyageur de moins" disabled={guide.people <= 1} onClick={() => change((g) => ({ people: g.people - 1 }))}><Icon name="minus" /></button>
          <span aria-live="polite">{guide.people}</span>
          <button className="ghost" aria-label="Un voyageur de plus" disabled={guide.people >= 50} onClick={() => change((g) => ({ people: g.people + 1 }))}><Icon name="plus" /></button>
        </div>
      </div>
      <ul className="rows">
        {guide.costs.map((c) => (
          <li key={c.id}><span>{c.label}</span><b>{money(c.amount)}</b>
            <button className="ghost" aria-label={`Retirer ${c.label}`} onClick={() => change((g) => ({ costs: g.costs.filter((x) => x.id !== c.id) }))}><Icon name="close" /></button>
          </li>
        ))}
      </ul>
      <form className="line" onSubmit={(e) => {
        e.preventDefault();
        if (!label.trim() || !amount.trim() || !Number.isFinite(value) || value < 0) return;
        change((g) => ({ costs: [...g.costs, { id: newId(), label: label.trim(), amount: Math.round(value * 100) / 100 }] }));
        setLabel(''); setAmount('');
      }}>
        <input aria-label="Dépense" value={label} maxLength={80} placeholder="Location du van" onChange={(e) => setLabel(e.target.value)} />
        <input aria-label="Montant total en euros" className="amount" inputMode="decimal" value={amount} maxLength={10} placeholder="€" onChange={(e) => setAmount(e.target.value)} />
        <button className="secondary">Ajouter</button>
      </form>
      <p className="note">Entre des montants pour tout le groupe, en euros.</p>
    </div>
  );
}

/** Met les photos du carnet dans le cache de l'application, pour les zones sans réseau. */
function Offline({ guide }: { guide: Guide }) {
  const [percent, setPercent] = useState<number | null>(null);
  const [missing, setMissing] = useState<number | null>(null);
  const urls = [...new Set(placesOf(guide).flatMap((p) => (p.photo ? [p.photo.large, p.photo.small] : [])))];
  if (!urls.length || !('serviceWorker' in navigator)) return null;
  const save = async () => {
    setPercent(0); setMissing(null);
    await navigator.serviceWorker.ready;
    const todo = [...urls];
    let tried = 0;
    const next = async (): Promise<void> => {
      const u = todo.pop();
      if (!u) return;
      // Le service worker range la photo au passage ; un échec se voit au contrôle final
      await fetch(u, { mode: 'cors' }).then((r) => r.blob()).catch(() => {});
      setPercent(Math.round((++tried / urls.length) * 100));
      return next();
    };
    await Promise.all([next(), next(), next()]);
    await new Promise((r) => setTimeout(r, 500));
    const kept = await caches.open('photos').then((c) => Promise.all(urls.map((u) => c.match(u)))).catch(() => []);
    setMissing(urls.length - kept.filter(Boolean).length);
    setPercent(null);
  };
  return (
    <div className="part">
      <button className="secondary" onClick={save} disabled={percent !== null}><Icon name={missing === 0 ? 'check' : 'save'} />
        {percent !== null ? `Téléchargement, ${percent} %` : missing === 0 ? 'Photos enregistrées' : missing ? 'Réessayer les photos manquantes' : 'Garder les photos hors connexion'}
      </button>
      {!!missing && <p className="warning" role="alert">{missing === urls.length ? 'Aucune photo n’a pu être enregistrée.' : 'Une partie des photos n’a pas pu être enregistrée.'} Vérifie ta connexion, puis réessaie dans une minute.</p>}
      <p className="note">Le texte du carnet marche toujours sans réseau. Pour la carte, survole le parcours une fois avant de partir : les zones vues restent sur l’appareil.</p>
    </div>
  );
}

/** Partage par lien (essai ou compte) ou par fichier (toujours). */
function SharePanel({ guide, member, paused }: { guide: Guide; member: boolean; paused: boolean }) {
  const link = useLink(guide.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const outdated = !!link && (guide.updatedAt ?? 0) > link.updatedAt;
  const run = (fn: () => Promise<void>) => async () => {
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const send = async () => {
    if (!link) return;
    const url = urlOf(link);
    if (navigator.share) {
      try { return await navigator.share({ title: guide.name, url }); } catch { /* annulé */ }
    }
    await navigator.clipboard?.writeText(url);
    setCopied(true);
  };
  return (
    <section className="share-box" aria-labelledby="partage">
      <h2 id="partage">Partager ce carnet</h2>
      {error && <p className="warning" role="alert">{error}</p>}
      {member ? (link ? (
        <>
          <input className="link-field" readOnly value={urlOf(link)} aria-label="Lien du carnet" onFocus={(e) => e.target.select()} />
          <div className="actions">
            <button className="secondary" onClick={send}><Icon name="share" />{copied ? 'Lien copié' : 'Envoyer ou copier'}</button>
            <button className="secondary" disabled={busy} onClick={run(async () => { await publish(guide); })}><Icon name="sync" />{outdated ? 'Mettre à jour maintenant' : 'Mettre à jour'}</button>
            <button className="secondary" disabled={busy} onClick={run(async () => { await unpublish(guide.id); })}><Icon name="trash" />Retirer le lien</button>
          </div>
          <p className="note">
            {outdated ? (navigator.onLine ? 'Mise à jour du lien dans quelques secondes… ' : 'Le lien sera mis à jour au retour du réseau. ') : 'Le lien se met à jour tout seul après chaque changement, depuis cet appareil. '}
            Toute personne qui a le lien peut lire le carnet (dates, notes, budget) et en garder une copie. Le lien expire le {fullDate(new Date(link.expiresAt).toISOString().slice(0, 10))}, 90 jours après sa dernière mise à jour.
          </p>
        </>
      ) : (
        <>
          <p className="note">Un lien à envoyer par message. Le carnet est chiffré sur ton appareil : la clé est dans le lien, le serveur ne peut pas le lire.</p>
          <button className="button" disabled={busy} onClick={run(async () => { await publish(guide); })}><Icon name="share" />{busy ? 'Un instant…' : 'Créer un lien'}</button>
        </>
      )) : (
        <p className="note">
          {paused ? 'Ton essai est terminé : crée ton compte pour partager par lien.' : 'Le partage par lien demande l’essai gratuit de 7 jours ou un compte.'}{' '}
          <Link href="/compte">{paused ? 'Créer mon compte' : 'Commencer l’essai'}</Link>
        </p>
      )}
      <button className="secondary" onClick={() => shareGuide(guide)}><Icon name="save" />Partager par fichier</button>
    </section>
  );
}
