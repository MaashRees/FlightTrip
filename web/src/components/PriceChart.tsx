import { useEffect, useRef, useState } from 'react';
import { dayMonth, fullDate, price } from '../lib/format';

const H = 170, TOP = 26, BOTTOM = 24, LEFT = 4;

/** Prix total du voyage, jour par jour. Une seule série : pas de légende. */
export function PriceChart({ data }: { data: { date: string; total: number }[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(340);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);

  const values = data.map((d) => d.total);
  const lo = Math.min(...values), hi = Math.max(...values);
  const step = [10, 20, 50, 100, 200, 500, 1000, 2000].find((s) => (hi - lo) / s <= 3) ?? 5000;
  const y0 = Math.floor((lo - step * 0.3) / step) * step, y1 = Math.ceil((hi + step * 0.1) / step) * step;
  const ticks: number[] = [];
  for (let v = y0; v <= y1; v += step) ticks.push(v);
  const RIGHT = 58;
  // Abscisse selon la date : un jour sans relevé laisse un écart visible
  const time = data.map((d) => Date.parse(d.date));
  const span = time[time.length - 1] - time[0];
  const x = (i: number) => LEFT + ((time[i] - time[0]) / span) * (w - LEFT - RIGHT);
  const y = (v: number) => TOP + (1 - (v - y0) / (y1 - y0)) * (H - TOP - BOTTOM);
  const path = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d.total).toFixed(1)}`).join('');
  const low = values.lastIndexOf(lo), last = data.length - 1;
  const move = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    const px = clientX - r.left;
    setAt(data.reduce((best, _, i) => (Math.abs(x(i) - px) < Math.abs(x(best) - px) ? i : best), 0));
  };

  return (
    <>
      <div
        ref={box} className="chart" tabIndex={0} role="group"
        aria-label={`Prix total, ${data.length} relevés. Le dernier ${price(values[last])}, au plus bas ${price(lo)} le ${fullDate(data[low].date)}. Flèches pour parcourir.`}
        onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
          if (d) { e.preventDefault(); setAt(Math.max(0, Math.min(last, (at ?? last) + d))); }
        }}
      >
        <svg width={w} height={H} aria-hidden="true">
          {ticks.map((t) => (
            <g key={t}><line x1={0} x2={w - RIGHT + 6} y1={y(t)} y2={y(t)} className="grid" /><text x={w} y={y(t) + 4} textAnchor="end">{price(t)}</text></g>
          ))}
          <path d={`${path}L${x(last)} ${y(y0)}L${x(0)} ${y(y0)}Z`} className="area" />
          <path d={path} className="line" />
          <text x={LEFT} y={H - 4}>{dayMonth(data[0].date)}</text>
          <text x={x(last)} y={H - 4} textAnchor="end">{dayMonth(data[last].date)}</text>
          {at === null && low !== last && (
            <g><circle cx={x(low)} cy={y(lo)} r="4.5" className="dot" />
              <text x={Math.max(48, Math.min(w - RIGHT - 48, x(low)))} y={y(lo) + 18} textAnchor="middle" className="strong">{price(lo)}</text></g>
          )}
          <circle cx={x(last)} cy={y(values[last])} r="4.5" className="dot" />
          {at !== null && <g><line x1={x(at)} x2={x(at)} y1={TOP - 6} y2={H - BOTTOM} className="cross" /><circle cx={x(at)} cy={y(values[at])} r="4.5" className="dot" /></g>}
        </svg>
        {at !== null && (
          <div className="tip" style={{ left: Math.max(56, Math.min(w - 56, x(at))) }}><strong>{price(values[at])}</strong> {dayMonth(data[at].date)}</div>
        )}
      </div>
      <details className="table">
        <summary>Voir les prix en tableau</summary>
        <div><table><thead><tr><th>Date</th><th>Prix total</th></tr></thead>
          <tbody>{[...data].reverse().map((d) => <tr key={d.date}><td>{fullDate(d.date)}</td><td>{price(d.total)}</td></tr>)}</tbody></table></div>
      </details>
    </>
  );
}
