import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { feature, mesh } from 'topojson-client';
import type { Feature, MultiLineString } from 'geojson';
import world from 'world-atlas/countries-50m.json';
import { arc, bearing, distanceKm, frame, zoomForRadius } from '../lib/geo';
import { setScene, useScene } from '../lib/scene';
import type { City } from '../lib/types';
import { Icon } from './Icon';
import { Picture } from './Picture';

setWorkerUrl(workerUrl);

const topo = world as any;
const land = unwrapped(feature(topo, topo.objects.land));
const borders = mesh(topo, topo.objects.countries, (a: any, b: any) => a !== b);
const coast = seaOnly(mesh(topo, topo.objects.countries, (a: any, b: any) => a === b));

/** Prolonge au-delà de 180° les terres coupées par l'antiméridien (Russie, Fidji). */
function unwrapped(data: any) {
  for (const f of data.features) {
    for (const polygon of f.geometry.coordinates) {
      for (const ring of polygon) {
        for (let i = 1; i < ring.length; i++) {
          const d = ring[i][0] - ring[i - 1][0];
          if (Math.abs(d) > 180) ring[i] = [ring[i][0] - Math.sign(d) * 360, ring[i][1]];
        }
      }
    }
  }
  return data;
}

/** Retire les traits artificiels le long de l'antiméridien et du pôle Sud. */
function seaOnly(m: MultiLineString): MultiLineString {
  const cut = (p: number[]) => Math.abs(p[0]) > 179.99 || p[1] < -89.9;
  const lines: number[][][] = [];
  for (const line of m.coordinates) {
    let run: number[][] = [];
    line.forEach((p, i) => {
      if (i && ((cut(p) && cut(line[i - 1])) || Math.abs(p[0] - line[i - 1][0]) > 180)) { if (run.length > 1) lines.push(run); run = []; }
      run.push(p);
    });
    if (run.length > 1) lines.push(run);
  }
  return { type: 'MultiLineString', coordinates: lines };
}

const none = { type: 'FeatureCollection' as const, features: [] };
const line = (coordinates: number[][]): Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } });
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function style(): StyleSpecification {
  const color = css('--route');
  return {
    version: 8,
    projection: { type: 'globe' },
    sources: {
      land: { type: 'geojson', data: land }, borders: { type: 'geojson', data: borders as any },
      coast: { type: 'geojson', data: coast }, route: { type: 'geojson', data: none }, flown: { type: 'geojson', data: none },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': css('--sea') } },
      { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': css('--land'), 'fill-antialias': false } },
      { id: 'borders', type: 'line', source: 'borders', paint: { 'line-color': css('--border'), 'line-width': 0.7 } },
      { id: 'coast', type: 'line', source: 'coast', paint: { 'line-color': css('--coast'), 'line-width': 0.9 } },
      { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round' }, paint: { 'line-color': color, 'line-width': 2.5, 'line-dasharray': [0.1, 2.2] } },
      { id: 'flown', type: 'line', source: 'flown', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': 3 } },
    ],
  };
}

const PLANE = 'M0-46c5 0 8 7 8 16v18l38 24v10L8 11v20l12 9v8L0 43l-20 5v-8l12-9V11l-38 11V12L-8-12v-18c0-9 3-16 8-16z';
function planeElement() {
  const el = document.createElement('div');
  el.className = 'plane';
  el.innerHTML = `<svg viewBox="-54 -54 108 108" width="44" height="44" aria-hidden="true"><path d="${PLANE}"/></svg>`;
  return el;
}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((ok) => {
  const t = setTimeout(ok, ms);
  signal.addEventListener('abort', () => { clearTimeout(t); ok(); });
});

export default function Globe() {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [arrival, setArrival] = useState<City | null>(null);
  const { cities, roundTrip, flying } = useScene();
  const path = roundTrip && cities.length > 1 ? [...cities, cities[0]] : cities;
  const flyingRef = useRef(flying);
  flyingRef.current = flying;
  const key = path.map((c) => c.id).join();

  useEffect(() => {
    let m: MapLibreMap;
    try {
      m = new MapLibreMap({
        container: box.current!, style: style(), center: [12, 24], zoom: 1, minZoom: -1, maxZoom: 7,
        attributionControl: false, dragRotate: false, pitchWithRotate: false, fadeDuration: 0,
      });
    } catch {
      setFailed(true); // WebGL indisponible : le reste de l'application fonctionne
      return;
    }
    m.touchZoomRotate.disableRotation();
    m.once('load', () => { map.current = m; setReady(true); });
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const recolor = () => {
      const s = style();
      for (const l of s.layers) for (const [k, v] of Object.entries(l.paint ?? {})) if (k.endsWith('color')) m.setPaintProperty(l.id, k as any, v);
    };
    dark.addEventListener('change', recolor);
    return () => { dark.removeEventListener('change', recolor); map.current = null; m.remove(); };
  }, []);

  const overview = (animate = true) => {
    const m = map.current;
    if (!m) return;
    const { clientWidth: w, clientHeight: h } = m.getContainer();
    const view = cities.length ? frame(cities, w, h) : { center: [12, 24] as [number, number], zoom: zoomForRadius(Math.min(w, h) * 0.44, 24) };
    if (animate && !calm()) m.easeTo({ ...view, duration: 1100 });
    else m.jumpTo(view);
  };

  // Tracé, repères et cadrage
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    (m.getSource('route') as GeoJSONSource).setData({
      type: 'FeatureCollection', features: path.slice(1).map((c, i) => line(arc(path[i], c))),
    });
    (m.getSource('flown') as GeoJSONSource).setData(none);
    const markers = cities.map((c, i) => {
      const el = document.createElement('div');
      el.className = 'pin';
      const dot = document.createElement('b');
      dot.textContent = String(i + 1);
      const label = document.createElement('span');
      label.textContent = c.name.replace(/ \(.*/, '');
      el.append(dot, label);
      return new Marker({ element: el, anchor: 'center', opacityWhenCovered: '0' }).setLngLat([c.lng, c.lat]).addTo(m);
    });
    overview();
    const resize = () => { if (!flyingRef.current) overview(false); };
    m.on('resize', resize);
    return () => { m.off('resize', resize); markers.forEach((k) => k.remove()); };
  }, [key, ready]);

  // Sans voyage affiché, le globe tourne lentement
  useEffect(() => {
    const m = map.current;
    if (!m || cities.length || calm()) return;
    let id = 0, last = performance.now(), touched = false;
    const stop = () => { touched = true; };
    m.on('mousedown', stop); m.on('touchstart', stop); m.on('wheel', stop);
    const spin = (now: number) => {
      const dt = Math.min(50, now - last); last = now;
      if (touched) return;
      if (!m.isMoving()) { const c = m.getCenter(); m.jumpTo({ center: [c.lng - dt * 0.004, c.lat] }); }
      id = requestAnimationFrame(spin);
    };
    id = requestAnimationFrame(spin);
    return () => { cancelAnimationFrame(id); m.off('mousedown', stop); m.off('touchstart', stop); m.off('wheel', stop); };
  }, [key, ready]);

  // Survol du voyage, ville après ville
  useEffect(() => {
    const m = map.current;
    if (!m || !flying || path.length < 2) return;
    const ctl = new AbortController();
    const { signal } = ctl;
    const plane = new Marker({ element: planeElement(), rotationAlignment: 'map', pitchAlignment: 'map' });
    const flown = m.getSource('flown') as GeoJSONSource;
    const done: Feature[] = [];
    m.resize(); // la zone du globe vient de s'agrandir
    const size = Math.min(m.getContainer().clientWidth, m.getContainer().clientHeight);

    (async () => {
      m.stop();
      if (!calm()) {
        m.easeTo({ center: [path[0].lng, path[0].lat], zoom: zoomForRadius(size * 0.8, path[0].lat), duration: 900 });
        await wait(950, signal);
      }
      for (let i = 1; i < path.length && !signal.aborted; i++) {
        const [a, b] = [path[i - 1], path[i]];
        const pts = arc(a, b);
        const distance = distanceKm(a, b);
        if (calm()) {
          m.jumpTo({ center: [b.lng, b.lat] });
        } else {
          const ms = 1500 + Math.min(2600, distance / 3.6);
          // Plus le vol est long, plus la caméra prend de la hauteur au milieu
          const rise = Math.min(0.42, distance / 20000);
          await new Promise<void>((ok) => {
            const t0 = performance.now();
            const step = (now: number) => {
              if (signal.aborted) return ok();
              const t = Math.min(1, (now - t0) / ms);
              const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
              const f = e * (pts.length - 1), n = Math.min(pts.length - 2, Math.floor(f)), r = f - n;
              const here: [number, number] = [pts[n][0] + (pts[n + 1][0] - pts[n][0]) * r, pts[n][1] + (pts[n + 1][1] - pts[n][1]) * r];
              plane.setLngLat(here).setRotation(bearing(pts[n], pts[n + 1]));
              if (!plane.getElement().isConnected) plane.addTo(m);
              flown.setData({ type: 'FeatureCollection', features: [...done, line([...pts.slice(0, n + 1), here])] });
              m.jumpTo({ center: here, zoom: zoomForRadius(size * (0.8 - rise * Math.sin(Math.PI * e)), here[1]) });
              t < 1 ? requestAnimationFrame(step) : ok();
            };
            requestAnimationFrame(step);
          });
        }
        if (signal.aborted) break;
        done.push(line(pts));
        flown.setData({ type: 'FeatureCollection', features: done });
        setArrival(b);
        await wait(1700, signal);
        setArrival(null);
        await wait(200, signal);
      }
      if (!signal.aborted) setScene({ flying: false });
    })();

    return () => {
      ctl.abort();
      plane.remove();
      setArrival(null);
      if (map.current) { flown.setData(none); overview(); }
    };
  }, [flying, key, ready]);

  return (
    <div className="globe">
      <div ref={box} className="globe-map" role="img" aria-label={cities.length ? `Trajet : ${path.map((c) => c.name).join(', ')}` : 'Globe terrestre'} />
      {failed && <p className="globe-off">Le globe a besoin de WebGL, indisponible sur ce navigateur.</p>}
      {flying && <button className="secondary stop-flight" onClick={() => setScene({ flying: false })}><Icon name="stop" />Arrêter</button>}
      {arrival && (
        <div className="postcard" key={arrival.id} role="status">
          {arrival.photo && <Picture photo={arrival.photo} alt="" large />}
          <strong>{arrival.name}</strong>
        </div>
      )}
    </div>
  );
}
