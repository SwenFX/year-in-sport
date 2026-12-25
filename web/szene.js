// Year in Sport: renderFrame(t) zeichnet den Zustand zur Sekunde t, ohne Echtzeit und ohne Zufall.
import * as maplibregl from '/nm/maplibre-gl/dist/maplibre-gl.mjs';
import { HALT, HEIM, T } from '/zeiten.js';

const D = await (await fetch('/daten.json')).json();
const A = D.aktivitaeten, SUM = D.summe, HL = A.find(a => a.highlight);
const mehrz = (n, w) => `${n} ${n === 1 ? w.replace(/IES$/, 'Y').replace(/S$/, '') : w}`;
const OR = '#FF6A2B', GR = '#7A7A7A', COL = { out: '#FF6A2B', in: '#2FA866', STRENGTH: '#2F7FE0', WORKOUT: '#B8B8B8' };
const art = a => a.sport ? (a.indoor ? 'in' : 'out') : a.typ;
const CX = 540, CY = 688, R = 330;

// ---------- Mathe ----------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, u) => a + (b - a) * u;
const lin = (t, a, b) => clamp((t - a) / (b - a));
const ss = (t, a, b) => { const u = lin(t, a, b); return u * u * (3 - 2 * u); };
const io = u => u < .5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
const glocke = x => Math.exp(-x * x);
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, u) => { const p = hex(a), q = hex(b); return `rgb(${p.map((v, i) => Math.round(lerp(v, q[i], u))).join(',')})`; };
const rgba = (h, a) => `rgba(${hex(h).join(',')},${a})`;
const mx = lo => (lo + 180) / 360, my = la => (1 - Math.asinh(Math.tan(la * Math.PI / 180)) / Math.PI) / 2;
const ila = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
const rng = s => () => { s = s + 0x6D2B79F5 | 0; let x = Math.imul(s ^ s >>> 15, 1 | s); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
const fmt = (n, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const hm = s => { const m = Math.floor(s / 60); return `${Math.floor(m / 60)}H ${String(m % 60).padStart(2, '0')}M`; };

// Globus: Zoom, bei dem der sichtbare Rand den Radius r (px) hat (Kamera 36.87°, Abstand 990 px)
const globeZoom = (r, lat) => { const c = 990, k = r * r / c, q = k + Math.sqrt(k * k + r * r); return Math.log2(q * 2 * Math.PI * Math.cos(lat * Math.PI / 180) / 512); };
const globeRadius = (z, lat) => { const q = 512 * 2 ** z / (2 * Math.PI) / Math.cos(lat * Math.PI / 180); return 990 * q / Math.sqrt((990 + q) ** 2 - q * q); };

// ---------- Kamera ----------
function fit(acts, px, trim = 0) {
  const P = acts.flatMap(a => a.teile.flat()), xs = P.map(p => mx(p[0])).sort((a, b) => a - b), ys = P.map(p => my(p[1])).sort((a, b) => a - b);
  const i = Math.floor(P.length * trim), j = P.length - 1 - i;
  if (!P.length) throw Error('Keine Strecken für diese Ansicht');
  return { x: (xs[i] + xs[j]) / 2, y: (ys[i] + ys[j]) / 2, z: Math.min(14, Math.log2(px / 512 / Math.max(xs[j] - xs[i], ys[j] - ys[i]))), p: 0, b: 0 };
}
const P = (lo, la, z, p = 0, b = 0) => ({ x: mx(lo), y: my(la), z, p, b });
const st = i => A.filter(a => a.station === i);
const drift = (q, dz, p, b0, b1) => [{ ...q, z: q.z - dz / 2, p, b: b0 }, { ...q, z: q.z + dz / 2, p, b: b1 }];
// Globusansichten rund um die Heimat; bei Fernreisen bleibt am Ende der ganze Globus im Bild
const [HO, HA] = D.heimat, br = (la, z) => { la = clamp(la, -55, 55); return [la, globeZoom(z, la)]; }, weit = D.stationen.some(s => Math.hypot(s.mitte[0] - HO, s.mitte[1] - HA) > 22);
const blick = (dLo, dLa, r, la = br(HA + dLa, r)) => P(HO + dLo, ...la);
const G0 = blick(-36.5, -19, 285), G0b = blick(-28.5, -17, 290), G1 = blick(-4.5, -11, 300), G2 = weit ? blick(-2, -8, 318) : blick(1, -3.75, 560);
const nahe = st(HEIM).filter(a => a.nah);
const REISEKAMERA = [[.18, 42, -14, 4], [.18, 40, 12, -4], [.18, 25, -8, 4], [.14, 30, 8, -2]];
const holds = HALT.map((h, i) => [...h, ...i < HEIM ? drift(fit(st(i), 430), ...REISEKAMERA[i])
  : i === HEIM ? drift(fit(nahe, 520, .03), -.3, 18, -8, 5) : drift(fit([HL], 400), .2, 45, -18, 10)]);
const segs = [[0, .2, G0, G0b]];
for (const h of holds) { const v = segs.at(-1); segs.push([v[1], h[0], v[3], h[2], 1], h); }
segs.push([13, T.globus, holds[HEIM + 1][3], G1, 1], [T.globus, T.zurueck, G1, G2, 2], [T.zurueck, T.ende, G2, G0, 1]);  // endet exakt im Startbild

// Van Wijk & Nuij: weicher Flug mit optimalem Herauszoomen
function flug(a, b, u) {
  const rho = 1.25, w0 = 660 / 512 / 2 ** a.z, w1 = 660 / 512 / 2 ** b.z, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
  let k, w;
  if (d < 1e-9) { k = u; w = w0 * (w1 / w0) ** u; } else {
    const r2 = rho * rho, b0 = (w1 * w1 - w0 * w0 + r2 * r2 * d * d) / (2 * w0 * r2 * d), b1 = (w1 * w1 - w0 * w0 - r2 * r2 * d * d) / (2 * w1 * r2 * d);
    const r0 = -Math.asinh(b0), r1 = -Math.asinh(b1), S = (r1 - r0) / rho, s = u * S;
    k = w0 / (r2 * d) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0)); w = w0 * Math.cosh(r0) / Math.cosh(rho * s + r0);
  }
  return { x: a.x + dx * k, y: a.y + dy * k, z: Math.log2(660 / 512 / w), p: lerp(a.p, b.p, u), b: lerp(a.b, b.b, u) };
}
function pose(t) {
  const s = segs.find(s => t < s[1]) || segs.at(-1), u = lin(t, s[0], s[1]);
  if (s[4] === 1) return flug(s[2], s[3], io(u));
  const e = s[4] === 2 ? 1 - (1 - u) ** 2.5 : u, r = {};
  for (const k in s[2]) r[k] = lerp(s[2][k], s[3][k], e);
  return r;
}

// ---------- Zeitlicher Fortschritt je Aktivität ----------
for (let s = 0; s <= HEIM; s++) {
  const L = st(s), [h0, h1] = holds[s], a = h0 - .1, b = s === HEIM ? T.summe : h1 - .3, n = L.length, dur = s === HEIM ? .4 : (b - a) * .72;
  L.forEach((x, i) => { x.t0 = a + (b - a - dur) * (n > 1 ? i / (n - 1) : 0); x.t1 = x.t0 + dur; });
}
// Im Loop-Ende läuft das Jahr rückwärts von Dezember bis Januar auf 0
const prog = (a, t) => t < T.zurueck ? lin(t, a.t0, a.t1) : clamp((1.05 * (1 - io(lin(t, T.zurueck, 15.93))) - a.tag / D.tage) / .05);
const weg = t => 1 - ss(t, T.zurueck - .05, T.zurueck + .3);
for (const a of A) {  // kumulierte Länge für das Wachsen der Linie
  let l = 0; a.cum = a.teile.map(s => s.map((p, i) => i ? l += Math.hypot((p[0] - s[i - 1][0]) * Math.cos(p[1] * Math.PI / 180), p[1] - s[i - 1][1]) : l)); a.len = l;
}
function stand(t) {
  const z = { dist: 0, sec: 0, hm: 0, n: 0, tage: new Set(), out: [0, 0], in: [0, 0], STRENGTH: [0, 0], WORKOUT: [0, 0], letzte: null };
  for (const a of A) {
    const p = prog(a, t); if (p <= 0) continue;
    z.dist += p * a.dist; z.sec += p * a.sec; z.hm += p * a.hm; z.n++; z.tage.add(a.tag);
    const k = z[art(a)]; k[0]++; k[1] += p * (a.sport ? a.dist : a.sec);
    if (!z.letzte || a.t0 >= z.letzte.t0) z.letzte = a;
  }
  return z;
}

// ---------- Karte ----------
const O = location.origin, VIS = D.laender.map(l => l.code);
const src = { ne: { type: 'geojson', data: O + '/laender.json', tolerance: .2 }, ofm: { type: 'vector', tiles: [O + '/tiles/ofm/{z}/{x}/{y}'], maxzoom: 14 },
  dem: { type: 'raster-dem', tiles: [O + '/tiles/dem/{z}/{x}/{y}'], tileSize: 256, maxzoom: 12, encoding: 'terrarium' } };
const cls = (...c) => ['match', ['get', 'class'], c, true, false], zi = (...a) => ['interpolate', ['exponential', 1.4], ['zoom'], ...a];
const road = (id, c, color, w, min) => ({ id, type: 'line', source: 'ofm', 'source-layer': 'transportation', minzoom: min, filter: cls(...c), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': w } });
const map = new maplibregl.Map({
  container: 'map', interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: 1, maxPitch: 60, center: [0, 30], zoom: 1,
  canvasContextAttributes: { antialias: true, preserveDrawingBuffer: true },
  style: { version: 8, projection: { type: 'globe' }, sources: src, layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#0A0C14' } },
    { id: 'land', type: 'fill', source: 'ne', paint: { 'fill-color': '#1E212B' } },
    { id: 'wood', type: 'fill', source: 'ofm', 'source-layer': 'landcover', minzoom: 7, filter: cls('wood'), paint: { 'fill-color': '#161c1a', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0, 8.5, .8] } },
    { id: 'urban', type: 'fill', source: 'ofm', 'source-layer': 'landuse', minzoom: 7, filter: cls('residential'), paint: { 'fill-color': '#23262d', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0, 8.5, .8] } },
    { id: 'hill', type: 'hillshade', source: 'dem', minzoom: 5, paint: { 'hillshade-shadow-color': '#020303', 'hillshade-highlight-color': '#8b9484', 'hillshade-accent-color': '#0c0f0c', 'hillshade-exaggeration': .3 } },
    { id: 'water', type: 'fill', source: 'ofm', 'source-layer': 'water', minzoom: 5, paint: { 'fill-color': '#0D1D33', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0, 7, 1] } },
    { id: 'river', type: 'line', source: 'ofm', 'source-layer': 'waterway', minzoom: 8, filter: cls('river', 'canal'), paint: { 'line-color': '#12294a', 'line-width': 1.2 } },
    road('r3', ['tertiary', 'secondary'], '#3b3f48', zi(9, .4, 12, 1.4), 9),
    road('r2', ['primary', 'trunk'], '#5a5f6a', zi(8, .5, 12, 2.2), 8),
    road('r1', ['motorway'], '#757b87', zi(6, .5, 12, 3), 7),
    ...VIS.map(c => ({ id: 'f' + c, type: 'fill', source: 'ne', filter: ['==', ['get', 'a'], c], paint: { 'fill-color': '#3A302D', 'fill-opacity': 0 } })),
    { id: 'grenze', type: 'line', source: 'ne', paint: { 'line-color': '#3A3F4D', 'line-width': .8 } },
    ...VIS.map(c => ({ id: 'l' + c, type: 'line', source: 'ne', filter: ['==', ['get', 'a'], c], layout: { 'line-join': 'round' }, paint: { 'line-color': '#F3DCCB', 'line-width': 1.6, 'line-opacity': 0 } })),
  ] },
});
window.fehler = [];
map.on('error', e => window.fehler.push(String(e.error?.message || e.error || e)));

// Relief-Anteil und Länderglühen über die Zeit
function karte(t, c) {
  let r = 0; holds.forEach((h, i) => { r = Math.max(r, (i < HEIM ? D.stationen[i].relief : i === HEIM ? .15 : 1) * ss(t, h[0] - .35, h[0] - .05) * (1 - ss(t, h[1] + .05, h[1] + .35))); });
  const nah = ss(c.z, 6, 7.6), pp = map.setPaintProperty.bind(map);
  pp('bg', 'background-color', mix('#0A0C14', '#0F1115', nah)); if (r > .01) pp('bg', 'background-color', mix(nah < 1 ? '#0A0C14' : '#0F1115', '#2B322A', r * nah));
  pp('land', 'fill-opacity', 1 - nah); pp('grenze', 'line-opacity', .9 - .6 * nah);
  pp('hill', 'hillshade-exaggeration', lerp(.12, .85, r) * ss(c.z, 5.5, 7.5));
  pp('wood', 'fill-color', mix('#14191a', '#2A3328', r)); pp('urban', 'fill-color', mix('#22252c', '#383b38', r));
  for (const k of VIS) {
    let g = 0; D.stationen.forEach((s, i) => { if (s.laender.includes(k)) g = Math.max(g, ss(t, holds[i][0] - .6, holds[i][0] - .3) * (1 - ss(t, holds[i][1] + .15, holds[i][1] + .4))); });
    const ende = ss(t, 13.2, 13.8) * weg(t);
    if (D.hlLaender.includes(k)) g = Math.max(g, ss(t, 10.4, 10.7) * weg(t));
    g = Math.max(g, ende);
    pp('f' + k, 'fill-opacity', g * (1 - nah)); pp('l' + k, 'line-opacity', g * (1 - ss(c.z, 6.4, 7.6)));
  }
}

// ---------- HUD ----------
const cv = document.getElementById('hud'), X = cv.getContext('2d');
const off = new OffscreenCanvas(1080, 1920), Y = off.getContext('2d');
const font = (c, px, w = 400) => { c.font = `${w} ${px}px "JetBrains Mono"`; };
function txt(s, x, y, px, w, col, al = 'left', a = 1, c = X) { if (a <= 0) return 0; c.save(); c.globalAlpha *= a; font(c, px, w); c.fillStyle = col; c.textAlign = al; c.textBaseline = 'middle'; c.fillText(s, x, y); const b = c.measureText(s).width; c.restore(); return b; }

await Promise.all([400, 700, 800].map(w => document.fonts.load(`${w} 40px "JetBrains Mono"`, 'AÄČ0©')));
const foto = await (async () => {  // orange Duotone mit Scanlines
  const S = 148, r = await fetch('/avatar.jpg');
  if (!r.ok) { const c = new OffscreenCanvas(S, S), x = c.getContext('2d'); x.fillStyle = '#2A1208'; x.fillRect(0, 0, S, S); txt(D.name[0], S / 2, S / 2 + 4, 84, 800, OR, 'center', 1, x); return c; }  // ohne Foto: Anfangsbuchstabe
  const im = await createImageBitmap(await r.blob()), q = Math.min(im.width, im.height), c = new OffscreenCanvas(S, S), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high'; x.drawImage(im, (im.width - q) / 2, (im.height - q) / 3, q, q, 0, 0, S, S);
  const d = x.getImageData(0, 0, S, S);
  for (let i = 0; i < d.data.length; i += 4) {
    let l = (d.data[i] * .3 + d.data[i + 1] * .59 + d.data[i + 2] * .11) / 255; l = clamp((l - .12) * 1.25);
    if ((i / 4 / S | 0) % 3 === 0) l *= .72;
    d.data[i] = lerp(18, 255, l ** .9); d.data[i + 1] = lerp(6, 128, l ** 1.25); d.data[i + 2] = lerp(4, 52, l ** 1.6);
  }
  x.putImageData(d, 0, 0); return c;
})();

const xy = p => { const q = map.project(p); return [q.x + CX - R, q.y + CY - R]; };
function gc(a, b, n = 60) {  // Großkreis
  const v = ([lo, la]) => { lo *= Math.PI / 180; la *= Math.PI / 180; return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]; }, p = v(a), q = v(b);
  const w = Math.acos(clamp(p[0] * q[0] + p[1] * q[1] + p[2] * q[2], -1, 1));
  return Array.from({ length: n + 1 }, (_, i) => { const u = i / n, s = Math.sin((1 - u) * w) / Math.sin(w), e = Math.sin(u * w) / Math.sin(w), r = p.map((c, j) => c * s + q[j] * e); return [Math.atan2(r[1], r[0]) * 180 / Math.PI, Math.asin(r[2]) * 180 / Math.PI]; });
}
function punkt(c, x, y, r, col = '#fff', glow = 4) {
  const g = c.createRadialGradient(x, y, 0, x, y, r * glow); g.addColorStop(0, col === '#fff' ? 'rgba(255,255,255,.55)' : rgba(col, .6)); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r * glow, 0, 7); c.fill(); c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
}
function linie(a, p) {  // Pfad bis Fortschritt p, liefert Spitze
  const ziel = p * a.len, w = new Path2D(); let tip = null;
  for (let s = 0; s < a.teile.length; s++) {
    const T = a.teile[s], C = a.cum[s]; if (C[0] > ziel) break;
    for (let i = 0; i < T.length; i++) {
      if (C[i] <= ziel) { tip = xy(T[i]); i ? w.lineTo(...tip) : w.moveTo(...tip); }
      else { const u = (ziel - C[i - 1]) / (C[i] - C[i - 1]); tip = xy([lerp(T[i - 1][0], T[i][0], u), lerp(T[i - 1][1], T[i][1], u)]); w.lineTo(...tip); break; }
    }
  }
  return [w, tip];
}
const ORTE = [...D.stationen.map(s => s.orte), []];  // [Name, Länge, Breite]
const sicht = (i, t) => ss(t, holds[i][0] - .25, holds[i][0]) * (1 - ss(t, holds[i][1], holds[i][1] + .25));

function routen(t, c) {
  Y.clearRect(0, 0, 1080, 1920); Y.save(); Y.lineCap = Y.lineJoin = 'round';
  // Sterne und Globusrand
  const fern = 1 - ss(c.z, 2.6, 3.6);
  if (fern > 0) {
    const lat = ila(c.y), gr = globeRadius(c.z, lat), q = rng(7);
    for (let i = 0; i < 130; i++) { const a = q() * 6.283, d = Math.sqrt(q()) * 330, h = q(); if (d > gr + 6) { Y.fillStyle = `rgba(255,255,255,${.15 + .5 * h})`; Y.fillRect(CX + d * Math.cos(a), CY + d * Math.sin(a), 1 + h, 1 + h); } }
    for (const [w, a] of [[26, .05], [14, .09], [6, .2], [2, .75]]) { Y.strokeStyle = `rgba(150,176,214,${a * fern})`; Y.lineWidth = w; Y.beginPath(); Y.arc(CX, CY, gr, 0, 7); Y.stroke(); }
  }
  // Routen
  Y.globalCompositeOperation = 'lighter';
  const hl = ss(t, 10.4, 10.7) * (1 - ss(t, 13.1, 13.4)), nah = ss(c.z, 5.5, 7.2), spitzen = [];
  for (const a of A) {
    const i = a.station, p = prog(a, t); if (p <= 0 || !a.teile.length) continue;
    const v = nah * (1 - ss(t, holds[i][1] + .1, holds[i][1] + .45)) * (1 - hl); if (v < .01) continue;
    const [w, tip] = linie(a, p), H = i === HEIM;
    for (const [lw, al] of H ? [[10, .028], [4.5, .045], [1.9, .2]] : [[18, .07], [9, .16], [3.4, .95]]) { Y.lineWidth = lw; Y.strokeStyle = rgba(OR, al * v * (p < 1 && H ? 1.5 : 1)); Y.stroke(w); }
    if (tip && p < 1) spitzen.push([tip, H ? 3.6 : 5]);
  }
  for (const [q, r] of spitzen) punkt(Y, ...q, r);
  if (hl > 0) {
    const p = io(lin(t, T.rollen, T.funken)), [w, tip] = linie(HL, p), puls = 1 + .35 * glocke((t - T.funken - .05) / .16);
    for (const [lw, al] of [[46, .06], [28, .12], [15, .32]]) { Y.lineWidth = lw * puls; Y.strokeStyle = rgba(OR, al * hl); Y.stroke(w); }
    Y.globalCompositeOperation = 'source-over'; Y.lineWidth = 7.5; Y.strokeStyle = rgba(OR, hl); Y.stroke(w); Y.lineWidth = 2.4; Y.strokeStyle = rgba('#FFD9C4', .85 * hl); Y.stroke(w);
    if (tip && p > 0 && p < 1) punkt(Y, ...tip, 8);
  }
  Y.globalCompositeOperation = 'source-over';
  // Ortsnamen
  ORTE.forEach((L, i) => { const a = sicht(i, t) * .75; if (a > .01) for (const [n, lo, la] of L) { const [x, y] = xy([lo, la]); Y.globalAlpha = a; Y.fillStyle = '#9aa0ab'; Y.fillRect(x - 2, y - 2, 4, 4); Y.strokeStyle = '#0B0D10'; Y.lineWidth = 5; font(Y, 15); Y.textAlign = 'left'; Y.textBaseline = 'middle'; Y.strokeText(n, x + 8, y); txt(n, x + 8, y, 15, 400, '#C4C9D2', 'left', 1, Y); Y.globalAlpha = 1; } });
  // Landeimpuls
  for (const h of holds) { const u = lin(t, h[0] - .12, h[0] + .5); if (u > 0 && u < 1) { Y.strokeStyle = rgba(OR, .55 * (1 - u) ** 2); Y.lineWidth = 2.5; Y.beginPath(); Y.arc(CX, CY, 20 + 300 * (1 - (1 - u) ** 3), 0, 7); Y.stroke(); } }
  // Flüge zwischen den Stationen: weiße Linie mit Punkt
  const mitte = [...D.stationen.map(s => s.mitte), D.hlMitte];
  for (let i = 0; i < holds.length - 1; i++) {
    const t0 = holds[i][1], t1 = holds[i + 1][0], a = ss(t, t0 + .02, t0 + .14) * (1 - ss(t, t1 - .08, t1 + .12)); if (a <= 0) continue;
    const L = gc(mitte[i], mitte[i + 1]).map(xy), n = io(lin(t, t0 + .06, t1 - .06)) * 60, k = Math.floor(n);
    const tip = k >= 60 ? L[60] : [lerp(L[k][0], L[k + 1][0], n - k), lerp(L[k][1], L[k + 1][1], n - k)];
    for (const [lw, al] of [[9, .16], [2.6, 1]]) { Y.strokeStyle = `rgba(255,255,255,${al * a})`; Y.lineWidth = lw; Y.beginPath(); L.slice(0, k + 1).forEach((q, j) => j ? Y.lineTo(...q) : Y.moveTo(...q)); Y.lineTo(...tip); Y.stroke(); }
    Y.globalAlpha = a; punkt(Y, ...tip, 6.5); Y.globalAlpha = 1;
  }
  // Schlussbild: Orte, Bögen, Länder
  const e = ss(t, 13.4, 13.9) * weg(t);
  if (e > 0) {
    const H = xy(D.heimat), up = lin(t, T.globus, 14.6);
    Y.globalAlpha = e; D.stationen.forEach((s, i) => { const u = i === HEIM ? 1 : lin(up, .7, 1); punkt(Y, ...xy(s.mitte), i === HEIM ? 6 : 3 + 2.5 * u, OR, 5 + 1.2 * Math.sin(t * 7 + i)); }); Y.globalAlpha = 1;
    for (let i = 0; i < HEIM; i++) {
      const Z = xy(D.stationen[i].mitte), d = Math.hypot(Z[0] - H[0], Z[1] - H[1]), n = 40, m = io(clamp(up * 1.25 - i * .08)) * n; if (m <= 0) continue;
      const q = u => [lerp(H[0], Z[0], u), lerp(H[1], Z[1], u) - Math.sin(Math.PI * u) * Math.max(26, d * .42)];
      for (const [lw, al] of [[7, .14], [2.2, .95]]) { Y.lineWidth = lw; Y.strokeStyle = `rgba(255,255,255,${al * e})`; Y.beginPath(); for (let j = 0; j <= m; j++) Y.lineTo(...q(j / n)); Y.lineTo(...q(m / n)); Y.stroke(); }
      if (m < n) punkt(Y, ...q(m / n), 4.5);
    }
  }
  // gleiche weiche Kante wie die Karte
  Y.globalCompositeOperation = 'destination-in';
  const g = Y.createRadialGradient(CX, CY, 0, CX, CY, R); g.addColorStop(.86, '#000'); g.addColorStop(1, 'transparent'); Y.fillStyle = g; Y.fillRect(0, 0, 1080, 1920);
  Y.restore(); X.drawImage(off, 0, 0);
}

// Ländernamen: westliche links, östliche rechts, je Seite von Nord nach Süd (höchstens 8)
const LAB = (() => { const L = [...D.laender].slice(0, 8).sort((a, b) => a.mitte[0] - b.mitte[0]), h = L.length >> 1;
  return [L.slice(0, h), L.slice(h)].flatMap((S, r) => S.sort((a, b) => b.mitte[1] - a.mitte[1]).map((l, i) => [l.name, ...l.mitte, r ? 755 : 325, S.length > 1 ? 500 + 340 * i / (S.length - 1) : 620, r ? 'r' : 'l'])); })();
function laendernamen(t) {
  LAB.forEach(([n, lo, la, x, y, s], i) => {
    const u = ss(t, T.namen + i * .0625, T.namen + .3 + i * .0625) * weg(t); if (!u) return; const [px, py] = xy([lo, la]), r = s === 'r';
    font(X, 18, 700); const b = X.measureText(n).width, ex = r ? x - 6 : x + 6;
    X.strokeStyle = `rgba(243,220,203,${.7 * u})`; X.lineWidth = 1.3; X.beginPath(); X.moveTo(px, py); X.lineTo(lerp(px, ex, u), lerp(py, y, u)); X.stroke(); X.fillStyle = `rgba(243,220,203,${u})`; X.fillRect(px - 2, py - 2, 4, 4);
    X.fillStyle = `rgba(5,6,10,${.55 * u})`; X.fillRect(r ? x - 2 : x - b - 2, y - 13, b + 4, 26);
    txt(n, x, y, 18, 700, '#fff', r ? 'left' : 'right', u);
  });
}

// Jahresring
const TAGE = D.tage, tag = Array.from({ length: TAGE }, () => []); A.forEach(a => tag[a.tag].push(a));
const maxTag = Math.max(...tag.map(L => L.reduce((s, a) => s + a.dist, 0)));
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], ML = [31, TAGE - 337, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function ring(t, z) {
  const hl = ss(t, 10.4, 10.7) * (1 - ss(t, 13.1, 13.5)), ende = ss(t, 13.3, 13.9);
  X.strokeStyle = 'rgba(255,255,255,.13)'; X.lineWidth = 1; for (const r of [338, 346]) { X.beginPath(); X.arc(CX, CY, r, 0, 7); X.stroke(); }
  for (let d = 0; d < TAGE; d++) {
    const w = d / TAGE * 2 * Math.PI - Math.PI / 2, co = Math.cos(w), si = Math.sin(w), L = tag[d], km = L.reduce((s, a) => s + a.dist * prog(a, t), 0), da = L.filter(a => prog(a, t) > 0);
    let len = 4, col = 'rgba(255,255,255,.12)', lw = 1.6, gl = 0;
    if (da.length) {
      const a = da.reduce((x, y) => y.dist > x.dist ? y : x), h = holds[a.station], akt = Math.max(1 - ss(t, h[1], h[1] + .4), ende), alt = a.station === HEIM && t < T.summe ? ss(t, a.t1 + .5, a.t1 + 1.1) : 0;
      len = 7 + 25 * Math.sqrt(km / maxTag); lw = 3.1;
      let alpha = lerp(.85, 1, akt); const nur = L.includes(HL); if (!nur) alpha *= 1 - .86 * hl;
      col = nur && hl ? OR : mix('#D8DADF', COL[art(a)], akt * (1 - alt)); X.globalAlpha = alpha; gl = akt * (1 - alt) * alpha;
      const sw = glocke(((t - T.globus - .1) / .75 - d / TAGE) / .05); if (sw > .02) { col = mix(COL[art(a)], '#FFFFFF', sw * .85); len += 9 * sw; gl = 1 + sw; }  // Aufleuchten im Schlussbild
      if (nur && hl) { len = lerp(len, 36, hl); lw = lerp(3.1, 5, hl); gl = 2; }
    }
    const q = r => [CX + r * co, CY + r * si];
    if (gl > .05) { const g = X.globalAlpha; X.globalAlpha = Math.min(1, .16 * gl) * g; X.strokeStyle = col; X.lineWidth = 9; X.beginPath(); X.moveTo(...q(350)); X.lineTo(...q(350 + len)); X.stroke(); X.globalAlpha = g; }
    X.strokeStyle = col; X.lineWidth = lw; X.beginPath(); X.moveTo(...q(350)); X.lineTo(...q(350 + len)); X.stroke(); X.globalAlpha = 1;
  }
  let d = 0;
  ML.forEach((n, i) => {
    const m = (d + n / 2) / TAGE * 2 * Math.PI, w = d / TAGE * 2 * Math.PI - Math.PI / 2; d += n;
    X.strokeStyle = 'rgba(255,255,255,.4)'; X.lineWidth = 1.5; X.beginPath(); X.moveTo(CX + 388 * Math.cos(w), CY + 388 * Math.sin(w)); X.lineTo(CX + 404 * Math.cos(w), CY + 404 * Math.sin(w)); X.stroke();
    X.save(); X.translate(CX, CY); X.rotate(m); X.translate(0, -402); if (Math.cos(m) < -.05) X.rotate(Math.PI); txt(MON[i], 0, 0, 17, 400, '#8A8D95', 'center'); X.restore();
  });
}

const RECHTS = [[-1, .45, [mehrz(VIS.length, 'COUNTRIES'), '1 YEAR', '']],
  ...holds.slice(0, HEIM + 1).map((h, i) => { const L = st(i).filter(a => a.teile.length); return [h[0] - .3, h[1] + .15, [D.stationen[i].name, mehrz(L.length, 'ROUTES'), `${fmt(L.reduce((s, a) => s + a.dist, 0) / 1000, 1)} KM`]]; }),
  [10.75, 13.2, [HL.titel, `${fmt(HL.dist / 1000, 1)} KM`, `${fmt(HL.hm)} M UP`]], [13.6, 99, [mehrz(VIS.length, 'COUNTRIES'), '1 YEAR', '']]];
function kopf(t) {
  X.save(); X.beginPath(); X.arc(128, 173, 66, 0, 7); X.clip(); X.drawImage(foto, 62, 107, 132, 132); X.restore();
  X.strokeStyle = OR; X.lineWidth = 3; for (let i = 0; i < 4; i++) { const w = t * Math.PI / 8 + i * Math.PI / 2; X.beginPath(); X.arc(128, 173, 74, w, w + 1.25); X.stroke(); }
  txt(D.name, 221, 158, 32, 700, '#fff'); txt(D.ort, 221, 193, 24, 400, GR);
  for (const [a, b, [o, r, k]] of RECHTS) { const v = ss(t, a, a + .2) * (1 - ss(t, b - .2, b)); if (v > 0) { txt(o, 1016, 141, 28, 700, OR, 'right', v); txt(r, 1016, 179, 24, 700, '#fff', 'right', v); txt(k, 1016, 211, 21, 400, GR, 'right', v); } }
}

const km1 = m => Math.round(m / 100) / 10;  // OUTDOOR = Summe - INDOOR, damit die Tabelle auch gerundet aufgeht
function fuss(t, z) {
  const a = Math.max(1 - ss(t, 10.4, 10.65), ss(t, 13.1, 13.4)), l = z.letzte;
  const mikro = t > T.namen ? `> REPEAT IN ${D.jahr + 1}` : t > 13 ? `> ${HL.datum} HIGHLIGHT OF THE YEAR` : l ? `> ${l.datum} ${l.typ} ${l.dist ? fmt(l.dist / 1000, 1) + ' KM' : Math.round(l.sec / 60) + ' MIN'}` : '';
  txt(mikro, 64, 1121, 20, 400, OR, 'left', a * (1 - ss(t, 15.6, 15.9)));
  txt('© OPENSTREETMAP · OPENMAPTILES · OPENFREEMAP · NATURAL EARTH · MAPZEN TERRAIN', 1016, 1121, 11, 400, '#5C5F68', 'right');
  if (a <= 0) return;
  X.save(); X.globalAlpha = a;
  txt(`YEAR IN SPORT ${D.jahr}`, 62, 1166, 58, 700, OR);
  const s = fmt(z.dist / 1000, 1), puls = glocke((t - T.summe - .05) / .14);
  if (puls > .02) { X.shadowColor = OR; X.shadowBlur = 50 * puls; }
  const b = txt(s, 57, 1268, 144, 800, '#fff'); X.shadowBlur = 0; txt('KM', 57 + b + 16, 1291, 68, 700, OR);
  // Balken: volle Breite = Jahressumme
  X.fillStyle = '#1C1E26'; X.fillRect(64, 1349, 856, 9); const w0 = 856 * z.out[1] / SUM.dist, w1 = 856 * z.in[1] / SUM.dist;
  X.fillStyle = OR; X.fillRect(64, 1349, w0, 9); X.fillStyle = COL.in; X.fillRect(64 + w0, 1349, w1, 9);
  if (w0 + w1 > 1 && (t < 10.1 || t > T.zurueck)) punkt(X, 64 + w0 + w1, 1353.5, 4);
  const st0 = [10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 10000].find(x => SUM.dist / 1000 / x < 6.5) || 20000;
  for (let k = st0; k < SUM.dist / 1000 * .97; k += st0) { const x = 64 + 856 * k * 1000 / SUM.dist, an = z.dist / 1000 >= k; X.fillStyle = an ? '#fff' : '#555862'; X.fillRect(x - 1, 1345, 2, 17); txt(fmt(k), x, 1376, 16, 400, an ? '#C9CCD3' : '#555862', 'center'); }
  // Tabelle
  const yy = [1412, 1450, 1486, 1524], li = [['out', 'OUTDOOR'], ['in', 'INDOOR'], ['STRENGTH', 'STRENGTH'], ['WORKOUT', 'CROSS']];
  const re = [['ACTIVITIES', fmt(z.n)], ['MOVING TIME', hm(z.sec)], ['ELEVATION', fmt(Math.round(z.hm)) + ' M'], ['ACTIVE DAYS', fmt(z.tage.size)]];
  yy.forEach((y, i) => {
    const [k, n] = li[i], v = z[k]; X.fillStyle = COL[k]; X.fillRect(64, y - 10, 5, 20);
    txt(n, 82, y, 21, 400, '#9A9DA6'); txt(v[0] + 'x', 300, y, 21, 400, GR, 'right'); txt(k === 'out' ? fmt(km1(z.dist) - km1(z.in[1]), 1) + ' KM' : k === 'in' ? fmt(km1(v[1]), 1) + ' KM' : hm(v[1]), 474, y, 21, 700, '#fff', 'right');
    txt(re[i][0], 512, y, 21, 400, '#9A9DA6'); txt(re[i][1], 920, y, 21, 700, '#fff', 'right');
    X.fillStyle = 'rgba(255,255,255,.1)'; X.fillRect(64, y + 18, 410, 1); X.fillRect(512, y + 18, 408, 1);
  });
  X.restore();
}

// Zählwerk: Ziffern rollen von links nach rechts ein
function zaehlwerk(s, x, y, px, t, t0, t1) {
  font(X, px, 800); const w = X.measureText('0').width, h = px * 1.02, n = [...s].filter(c => /\d/.test(c)).length; let i = 0;
  for (const ch of s) {
    if (/\d/.test(ch)) {
      const u = lin(t, t0, lerp(t0 + (t1 - t0) * .45, t1, (i + 1) / n)), e = 1 - (1 - u) ** 3, pos = +ch + 10 - (1 - e) * (14 + 5 * i), k = Math.floor(pos), f = pos - k, col = mix('#6E5347', '#FFFFFF', ss(u, .8, 1));
      X.save(); X.beginPath(); X.rect(x, y - h * .46, w, h * .92); X.clip();
      txt(String(((k % 10) + 10) % 10), x, y - f * h, px, 800, col); txt(String((((k + 1) % 10) + 10) % 10), x, y + (1 - f) * h, px, 800, col); X.restore(); i++; x += w;
    } else if (/[HM]/.test(ch)) { x += txt(ch, x + 6, y + px * .17, px * .45, 700, OR) + 22; }
    else x += txt(ch, x, y, px, 800, '#fff');
  }
  return x;
}
const FUNKEN = (() => { const q = rng(42); return Array.from({ length: 110 }, () => ({ x: 70 + q() * 620, y: 1230 + q() * 170, vx: (q() - .4) * 620, vy: -120 - q() * 520, r: 1.6 + q() * 2.8, l: .7 + q() * .75, w: q() < .4, d: q() * .06 })); })();
function highlight(t) {
  const a = ss(t, 10.65, 10.85) * (1 - ss(t, 12.95, 13.15)); if (a <= 0) return;
  X.save(); X.globalAlpha = a;
  txt(HL.titel, 62, 1166, Math.min(58, 1560 / HL.titel.length), 700, OR);
  const x = zaehlwerk(fmt(HL.dist / 1000, 1), 57, 1268, 144, t, T.rollen, 11.85); txt('KM', x + 14, 1291, 68, 700, OR);
  zaehlwerk(hm(HL.sec).replace(' ', ''), 57, 1414, 144, t, 10.9, T.funken);
  txt('DISTANCE', 920, 1290, 21, 400, GR, 'right'); txt('MOVING TIME', 920, 1440, 21, 400, GR, 'right');
  txt(`${fmt(HL.hm)} M ELEVATION`, 64, 1518, 26, 700, '#fff', 'left', ss(t, 11.75, 12));
  X.restore();
  for (const f of FUNKEN) {
    const s = t - T.funken - f.d; if (s <= 0 || s > f.l) continue; const p = s => [f.x + f.vx * s * (1 - .25 * s), f.y + f.vy * s + 720 * s * s], [px, py] = p(s), [qx, qy] = p(Math.max(0, s - .035)), v = (1 - s / f.l) ** .7;
    X.globalAlpha = v; X.strokeStyle = X.fillStyle = f.w ? '#fff' : OR; X.lineWidth = f.r * 1.3; X.lineCap = 'round'; X.beginPath(); X.moveTo(qx, qy); X.lineTo(px, py); X.stroke(); punkt(X, px, py, f.r * .6, f.w ? '#fff' : OR, 5);
  }
  X.globalAlpha = 1;
}

if (!map.loaded()) await new Promise(r => map.once('load', r));

window.renderFrame = async t => {
  const c = pose(t);
  map.jumpTo({ center: [c.x * 360 - 180, ila(c.y)], zoom: c.z, pitch: c.p, bearing: c.b }); karte(t, c);
  await new Promise((ok, nein) => { const k = setTimeout(() => nein(Error('Kacheln laden zu lange bei t=' + t)), 60000); map.once('idle', () => { clearTimeout(k); ok(); }); map.triggerRepaint(); });
  const z = stand(t);
  X.clearRect(0, 0, 1080, 1920); X.lineCap = 'butt';
  routen(t, c); ring(t, z); if (t > T.namen) laendernamen(t); kopf(t); fuss(t, z); highlight(t);
  return { dist: fmt(z.dist / 1000, 1), n: z.n, zeit: hm(z.sec), hm: Math.round(z.hm), tage: z.tage.size, fehler: window.fehler.splice(0) };
};
window.bereit = true;
