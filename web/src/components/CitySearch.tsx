import { useEffect, useId, useRef, useState } from 'react';
import { searchCities } from '../lib/api';
import { country } from '../lib/format';
import type { City } from '../lib/types';
import { Icon } from './Icon';
import { Picture } from './Picture';

export function CitySearch({ label, taken, onPick }: { label: string; taken: number[]; onPick: (c: City) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<City[] | null>(null);
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);

  useEffect(() => {
    setError('');
    if (q.trim().length < 2) { setFound(null); return; }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      searchCities(q, ctl.signal)
        .then((c) => { setFound(c); setActive(0); })
        .catch((e) => { if (e.name !== 'AbortError') { setFound(null); setError(e.message); } });
    }, 140);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);

  const pick = (c?: City) => {
    if (!c || taken.includes(c.id)) return;
    onPick(c);
    setQ('');
    setFound(null);
    input.current?.focus();
  };

  return (
    <div className="search">
      <label htmlFor={id}>{label}</label>
      <div className="search-box">
        <Icon name="search" />
        <input
          id={id} ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tokyo, Lomé, Bali…"
          autoComplete="off" autoCorrect="off" enterKeyHint="done" role="combobox" aria-expanded={!!found?.length}
          aria-controls={`${id}-list`} aria-autocomplete="list"
          aria-activedescendant={found?.length ? `${id}-${active}` : undefined}
          onKeyDown={(e) => {
            if (!found) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(found.length - 1, active + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, active - 1)); }
            if (e.key === 'Enter') { e.preventDefault(); pick(found[active]); }
            if (e.key === 'Escape') setQ('');
          }}
        />
        {q && <button type="button" className="ghost" aria-label="Effacer la recherche" onClick={() => { setQ(''); input.current?.focus(); }}><Icon name="close" /></button>}
      </div>
      {found && found.length > 0 && (
        <ul id={`${id}-list`} role="listbox" className="results">
          {found.map((c, i) => (
            <li
              key={c.id} id={`${id}-${i}`} role="option" aria-selected={i === active} aria-disabled={taken.includes(c.id)}
              onPointerEnter={() => setActive(i)} onClick={() => pick(c)}
            >
              <Picture photo={c.photo} alt="" />
              <span><strong>{c.name}</strong><small>{taken.includes(c.id) ? 'Déjà dans le voyage' : country(c.cc)}</small></span>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="note">
        {error || (found?.length === 0 ? `Aucune ville trouvée pour « ${q.trim()} ». Essaie la grande ville la plus proche.` : '')}
      </p>
    </div>
  );
}
