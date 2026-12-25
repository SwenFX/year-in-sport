// Komponiert Musik und Soundeffekte (d-Moll, 120 BPM, 16 s) -> cache/ton.wav. Alles selbst synthetisiert, keine Samples.
// Jeder Klang wird im Kreis geschrieben (Index modulo Länge): Ausklänge am Ende laufen in den Anfang, der Loop hat keine Naht.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HALT, HEIM, T } from './web/zeiten.js';

const SR = 48000, N = 16 * SR, PI2 = 2 * Math.PI;
const bus = () => [new Float32Array(N), new Float32Array(N)];
const MUS = bus(), DRM = bus(), FX = bus(), HALL = bus();
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
let saat = 1; const rnd = () => { saat = saat + 0x6D2B79F5 | 0; let x = Math.imul(saat ^ saat >>> 15, 1 | saat); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
const noise = () => rnd() * 2 - 1;
const TON = { C: 0, 'C#': 1, D: 2, E: 4, F: 5, G: 7, A: 9, Bb: 10 };
const hz = n => { const [, k, o] = n.match(/^([A-G][#b]?)(\d)$/); return 440 * 2 ** ((TON[k] + 12 * (+o + 1) - 69) / 12); };

// fn(s) liefert [l, r] zur Sekunde s des Klangs
function klang(b, t, dauer, fn, g = 1, hall = 0) {
  const n0 = Math.round(t * SR), n = Math.round(dauer * SR);
  for (let i = 0; i < n; i++) {
    const [l, r] = fn(i / SR), k = ((n0 + i) % N + N) % N, f = Math.min(1, (n - i) / 200) * g;
    b[0][k] += l * f; b[1][k] += r * f; if (hall) { HALL[0][k] += l * f * hall; HALL[1][k] += r * f * hall; }
  }
}
function filter() {  // Zustandsvariables Filter (TPT)
  let a = 0, b = 0;
  return (x, f, q = .7, art = 'lp') => { const g = Math.tan(Math.PI * Math.min(f, 20000) / SR), k = 1 / q, h = (x - (k + g) * a - b) / (1 + g * (k + g)), v = g * h + a, l = g * v + b; a = g * h + v; b = g * v + l; return art === 'lp' ? l : art === 'bp' ? v * k : h; };
}
const blep = (p, d) => p < d ? (p /= d, p + p - p * p - 1) : p > 1 - d ? (p = (p - 1) / d, p * p + p + p + 1) : 0;
// Verstimmte Sägezähne mit Filterhüllkurve: Streicher, Blech, Pads, Bass
function saege(b, t, note, dauer, { v = 5, det = 9, f0 = 800, f1 = 3000, fd = .3, q = .8, a = .01, r = .15, g = .1, breit = .8, hall = .2, drive = 0, pan = 0, ff } = {}) {
  const f = typeof note === 'string' ? hz(note) : note, L = filter(), R = filter(), os = Array.from({ length: v }, (_, i) => { const u = v > 1 ? i / (v - 1) * 2 - 1 : 0; return { p: rnd(), d: f * 2 ** (u * det / 1200) / SR, l: Math.sqrt(.5 - u * breit / 2 * (i % 2 ? 1 : -1)), r: Math.sqrt(.5 + u * breit / 2 * (i % 2 ? 1 : -1)) }; });
  klang(b, t, dauer + r, s => {
    let l = 0, h = 0; for (const o of os) { const x = 2 * o.p - 1 - blep(o.p, o.d); o.p += o.d; if (o.p > 1) o.p--; l += x * o.l; h += x * o.r; }
    const e = Math.min(1, s / a) * (s > dauer ? Math.max(0, 1 - (s - dauer) / r) ** 2 : 1), c = ff ? ff(s) : f0 + (f1 - f0) * Math.exp(-s / fd);
    l = L(l, c, q); h = R(h, c, q); if (drive) { l = Math.tanh(l * drive) / Math.sqrt(drive); h = Math.tanh(h * drive) / Math.sqrt(drive); }
    return [l * e * (1 - Math.max(0, pan)), h * e * (1 + Math.min(0, pan))];
  }, g / Math.sqrt(v), hall);
}

// ---------- Schlagwerk ----------
const kicks = [];
function kick(t, g = 1) { kicks.push([t, g]); let p = 0; klang(DRM, t, .42, s => { p += (47 + 130 * Math.exp(-s * 32)) / SR; const x = Math.tanh(1.7 * Math.sin(PI2 * p) * Math.exp(-s * 6.5)) + (s < .004 ? noise() * .35 : 0); return [x, x]; }, .62 * g); }
function taiko(t, g = 1, f = 72, pan = 0) { let p = 0; const lp = filter(); klang(DRM, t, .9, s => { p += (f + f * .9 * Math.exp(-s * 24)) / SR; const x = Math.sin(PI2 * p) * Math.exp(-s * 5) + lp(noise(), 900, .9) * 1.3 * Math.exp(-s * 26); return [x * (1 - pan), x * (1 + pan)]; }, .42 * g, .3); }
function clap(t, g = 1) { const a = filter(), b = filter(); klang(DRM, t, .3, s => { const e = (s < .03 ? Math.exp(-(s % .01) * 260) : Math.exp(-(s - .03) * 17)); return [a(noise(), 1700, 1.1, 'bp') * e, b(noise(), 1900, 1.1, 'bp') * e]; }, .5 * g, .35); }
function hat(t, g = 1, d = 45) { const a = filter(); klang(DRM, t, .14, s => { const x = a(noise(), 8500, .8, 'hp') * Math.exp(-s * d); return [x * .8, x]; }, .13 * g); }
function wucht(t, g = 1) {  // Einschlag: Sub-Fall, Knall, langer Nachhall
  kicks.push([t, 1.2 * g]); let p = 0; const l = filter(), r = filter();
  klang(FX, t, 1.9, s => { p += (33 + 60 * Math.exp(-s * 9)) / SR; const b = Math.tanh(2 * Math.sin(PI2 * p)) * Math.exp(-s * 2.6) * .75, c = 250 + 5500 * Math.exp(-s * 13), e = Math.exp(-s * 5.5); return [b + l(noise(), c) * e * .9, b + r(noise(), c) * e * .9]; }, .5 * g, .38);
}
function braam(t, noten, d, g = 1) { for (const n of noten) saege(FX, t, n, d, { v: 7, det: 16, a: .02, r: .5, q: 1.3, drive: 2.2, g: .3 * g, hall: .35, ff: s => 160 + 1900 * Math.exp(-s * 2.6) * Math.min(1, s / .05) }); }

// ---------- Effekte ----------
function wusch(t0, t1, g = 1, dir = 1) {  // Kameraflug, Höhepunkt kurz vor der Landung
  const d = t1 - t0 + .22, a = filter(), b = filter();
  klang(FX, t0 - .06, d, s => { const u = s / d, e = u < .72 ? (u / .72) ** 2.2 : (1 - (u - .72) / .28) ** 1.6, c = 260 + 4200 * e, p = dir * (u * 2 - 1) * .75; return [a(noise(), c, 1.5, 'bp') * e * (1 - p), b(noise(), c * 1.08, 1.5, 'bp') * e * (1 + p)]; }, .42 * g, .22);
}
function anlauf(t0, t1, g = 1) {  // Riser
  const d = t1 - t0, a = filter(), b = filter(); let p = 0, q = 0;
  klang(FX, t0, d, s => { const u = s / d, e = u ** 2.4, c = 400 + 9000 * u * u, f = 146.8 * 2 ** (u * 2); p += f / SR; q += f * 1.498 / SR; const y = ((p % 1) + (q % 1) - 1) * .16 * e * (.75 + .25 * Math.sin(PI2 * s * 16)); return [a(noise(), c, 1.2, 'bp') * e + y, b(noise(), c * 1.1, 1.2, 'bp') * e + y]; }, .34 * g, .25);
}
function tick(t, f = 2600, g = 1, pan = 0) { klang(FX, t, .05, s => { const x = (Math.sin(PI2 * f * s) + .5 * Math.sin(PI2 * f * 2.76 * s)) * Math.exp(-s * 130) + (s < .0012 ? noise() * .6 : 0); return [x * (1 - pan), x * (1 + pan)]; }, .11 * g, .12); }
function klack(t, g = 1) { const a = filter(); klang(FX, t, .12, s => { const x = Math.sin(PI2 * 190 * s) * Math.exp(-s * 45) + a(noise(), 2400, 2, 'bp') * Math.exp(-s * 90) * 1.6; return [x, x]; }, .4 * g, .15); }
function glocke(t, note, g = 1, d = 1.6, pan = 0) { const f = hz(note); klang(MUS, t, d, s => { const x = Math.sin(PI2 * f * s + 1.6 * Math.exp(-s * 7) * Math.sin(PI2 * f * 3.5 * s)) * Math.exp(-s * 3.4) * Math.min(1, s / .002); return [x * (1 - pan), x * (1 + pan)]; }, .15 * g, .6); }

// ---------- Komposition: 8 Takte zu 2 s ----------
const AKK = [['D', ['D3', 'A3', 'D4', 'F4']], ['Bb', ['D3', 'Bb3', 'D4', 'F4']], ['F', ['C3', 'A3', 'C4', 'F4']], ['C', ['E3', 'G3', 'C4', 'E4']],
  ['D', ['D3', 'A3', 'D4', 'F4']], ['Bb', ['D3', 'Bb3', 'D4', 'F4']], ['F', ['C3', 'A3', 'C4', 'F4']], ['C', ['E3', 'G3', 'C4', 'G4']]];
const tief = g => g === 'Bb' || g === 'A' ? '1' : '2';  // Bass zwischen 55 und 90 Hz, damit ihn auch Handys zeigen
const HART = 8;  // ab hier volles Arrangement
AKK.forEach(([gr, ac], b) => {
  const t = b * 2, voll = t >= HART, teile = b === 7 ? [[0, 1, 'C', ac], [1, 1, 'A', ['E3', 'A3', 'C#4', 'E4']]] : [[0, 2, gr, ac]];  // A-Dur führt zurück nach d-Moll
  for (const [o, d, g, k] of teile) {
    for (const n of k) saege(MUS, t + o, n, d - .02, { v: 7, det: 14, a: voll ? .03 : .25, r: .4, g: voll ? .12 : .1, hall: .4, breit: 1, ff: s => voll ? 2600 + 900 * Math.sin((t + o + s) * Math.PI) : 500 + 220 * (t + o + s) });
    if (!voll) saege(MUS, t + o, g + tief(g), d - .05, { v: 3, det: 6, f0: 220, f1: 420, fd: .5, a: .04, g: .34, hall: 0, breit: .2 });
    else for (let i = 0; i < d * 4; i++) saege(MUS, t + o + i * .25, g + (+tief(g) + (i % 4 === 3)), .19, { v: 3, det: 7, f0: 260, f1: 1700, fd: .07, q: 1.2, a: .004, r: .04, g: .4, hall: 0, breit: .25, drive: 1.6 });
    // Streicher-Ostinato in Sechzehnteln, öffnet sich zum Drop hin
    const M = [0, 2, 1, 2, 3, 2, 1, 2];
    for (let i = 0; i < d * 8; i++) { const n = hz(k[M[i % 8]]) * 2, ak = i % 4 === 0 ? 1.35 : i % 2 ? .7 : .95, off = clamp((t + o) / 8, .15, 1); saege(MUS, t + o + i * .125, n, .07, { v: 4, det: 11, f0: 500 + 600 * off, f1: 1600 + 4600 * off, fd: .05, a: .006, r: .07, g: .15 * ak * (.55 + .45 * off), hall: .28, pan: i % 2 ? .3 : -.3 }); }
  }
});
// Hornthema über dem Drop, löst sich auf der Eins des Loops nach D auf
const horn = (t, n, d, g = 1) => { for (const [x, k] of [[n, 1], [hz(n) / 2, .7]]) saege(MUS, t, x, d, { v: 5, det: 8, f0: 900, f1: 3400, fd: .35, a: .035, r: .16, q: .9, g: .3 * k * g, hall: .4, breit: .5, drive: 1.3 }); };
for (const [t, n, d] of [[8, 'D4', .72], [8.75, 'E4', .22], [9, 'F4', .47], [9.5, 'A4', .47], [10, 'Bb4', .97], [11, 'A4', .47], [11.5, 'G4', .22], [11.75, 'Bb4', .22], [12, 'C5', .97], [13, 'A4', .47], [13.5, 'F4', .47], [14, 'G4', .47], [14.5, 'C5', .47], [15, 'C#5', .7]]) horn(t, n, d);
horn(0, 'D5', .8, .55);
[[1, 'A5'], [1.5, 'F5'], [2, 'D5'], [3, 'F5'], [3.5, 'D5'], [4, 'C5'], [5, 'A5'], [5.5, 'C6'], [6.5, 'G5'], [7, 'C6'], [7.5, 'E6']].forEach(([t, n], i) => glocke(t, n, 1, 1.6, i % 2 ? .35 : -.35));

// Trommeln: Taiko-Aufbau, Drop bei 8 s, Atempause vor den Funken, zweiter Drop bei 12 s
for (let b = 0; b < 4; b++) for (const [o, g] of [[0, .8], [.75, .5], [1, .7], [1.5, .55], [1.75, .4]]) taiko(b * 2 + o, g * (.6 + .13 * b), o === 1.5 ? 98 : 72, o % 1 ? .25 : -.15);
for (let t = 4; t < 7.5; t += .5) kick(t, .5 + .06 * (t - 4));
for (let t = 4; t < 8; t += .25) hat(t, .5 + (t - 4) * .12);
for (let t = 6.5; t < 7.9; t += t < 7.25 ? .125 : .0625) clap(t, .1 + .3 * ((t - 6.5) / 1.4) ** 2);
for (const [a, b] of [[8, 10.75], [12, 15.25]]) { for (let t = a; t < b; t += .5) { kick(t); if (t * 2 % 2 === 1) clap(t, .95); hat(t + .25, 1.3, 22); } for (let t = a; t < b; t += .125) hat(t, .55); for (let t = a; t < b; t += 2) { taiko(t + .75, .6); taiko(t + 1.375, .5, 98, .3); taiko(t + 1.75, .7, 82, -.3); } }
for (let t = 11; t < 11.95; t += t < 11.5 ? .125 : .0625) clap(t, .12 + .35 * ((t - 11) / .95) ** 2);

// ---------- Klang zum Bild ----------
const fluege = [[.2, HALT[0][0]], ...HALT.slice(1).map((h, i) => [HALT[i][1], h[0]]), [HALT.at(-1)[1], T.globus]];
fluege.forEach(([a, b], i) => wusch(a, b, i === HALT.length ? .85 : 1, i % 2 ? -1 : 1));
wucht(0, .55); [...[.6, .55, .55, .6].slice(0, HEIM), HEIM ? 1 : .6, .6].forEach((g, i) => wucht(HALT[i][0], g)); wucht(T.summe, .75); wucht(T.funken, 1); wucht(T.globus + .1, .5);
braam(T.drop, ['D1', 'D2', 'A2'], 1.1); braam(T.funken, ['F1', 'F2', 'C3'], 1.1); braam(0, ['D1', 'D2'], .8, .5);
anlauf(6, 8, 1); anlauf(10.6, 12, .8); anlauf(T.zurueck, 16, .75);
// Zeitraffer: höchstens rund 34 Klicks (dichter würde es ein Pfeifton)
const A = JSON.parse(readFileSync(new URL('./web/daten.json', import.meta.url))).aktivitaeten, H = A.filter(a => a.station === HEIM), t0 = HALT[HEIM][0] - .1, jede = Math.max(1, Math.round(H.length / 34));
H.forEach((a, i) => { if (i % jede === 0) tick(t0 + (T.summe - t0 - .4) * i / Math.max(1, H.length - 1), 2100 + 900 * rnd(), .9, (i % 5 - 2) * .2); });
['D6', 'F6', 'A6', 'D7'].forEach((n, i) => glocke(T.summe + i * .0625, n, .7, 1.4, (i - 1.5) * .3));
// Zählwerk: Rattern wird langsamer, jede Ziffer rastet hörbar ein
for (let i = 0, t = T.rollen; t < T.funken - .03; t += .028 + .0011 * i++) tick(t, i % 2 ? 1250 : 980, .9, i % 2 ? .2 : -.2);
for (const [a, b, n] of [[T.rollen, 11.85, 4], [10.9, T.funken, 3]]) for (let i = 1; i <= n; i++) { const s = a + (b - a) * .45; klack(s + (b - s) * i / n, .8); }
// Funken: Glitzern und Knistern
const GL = ['F6', 'A6', 'C7', 'F7', 'G6', 'A7']; for (let i = 0; i < 26; i++) glocke(T.funken + .02 + 1.1 * rnd() ** 1.7, GL[i % 6], .32 * (.4 + rnd()), .7, noise() * .8);
for (let i = 0; i < 60; i++) tick(T.funken + 1.1 * rnd() ** 1.5, 4200 + 4500 * rnd(), .35 * rnd(), noise() * .8);
// Länder rasten ein, dann Rückspulen zum Anfang
for (let i = 0; i < 6; i++) { tick(T.namen + .15 + i * .0625, 1900 + 220 * i, 1.1, i % 2 ? .4 : -.4); }
for (let i = 0; i < 46; i++) { const u = i / 46; tick(T.zurueck + .68 * u, 3300 - 2300 * u, .7 * Math.sin(Math.PI * (u * .8 + .1)), Math.cos(u * 9) * .6); }
{ let p = 0; const l = filter(); klang(FX, T.zurueck, .72, s => { const u = s / .72; p += (900 - 780 * u + 90 * Math.sin(PI2 * 23 * s)) / SR; const x = l(2 * (p % 1) - 1, 2600, 1) * Math.sin(Math.PI * u) ** .8; return [x * (1 - .4 * Math.cos(u * 9)), x * (1 + .4 * Math.cos(u * 9))]; }, .1, .3); }

// ---------- Mischung ----------
function hallraum(b) {  // Freeverb; zwei Umläufe, damit auch der Hall über die Naht läuft
  const aus = bus(), CO = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116], AP = [225, 556, 441, 341];
  for (let c = 0; c < 2; c++) {
    const sp = c * 23, cs = CO.map(n => ({ b: new Float32Array(Math.round((n + sp) * 1.45)), i: 0, l: 0 })), as = AP.map(n => ({ b: new Float32Array(Math.round((n + sp) * 1.09)), i: 0 }));
    let hp = 0;
    for (let k = 0; k < 2 * N; k++) {
      const x = b[c][k % N] * .7 + b[1 - c][k % N] * .3; hp += (x - hp) * .02; const e = (x - hp) * .06; let y = 0;
      for (const o of cs) { const v = o.b[o.i]; y += v; o.l = v * .72 + o.l * .28; o.b[o.i] = e + o.l * .86; if (++o.i === o.b.length) o.i = 0; }
      for (const o of as) { const v = o.b[o.i], z = -y + v; o.b[o.i] = y + v * .5; if (++o.i === o.b.length) o.i = 0; y = z; }
      if (k >= N) aus[c][k - N] = y;
    }
  }
  return aus;
}
const REV = hallraum(HALL), duck = new Float32Array(N).fill(1);
for (const [t, g] of kicks) for (let i = 0; i < .3 * SR; i++) { const k = (Math.round(t * SR) + i) % N; duck[k] = Math.min(duck[k], 1 - .55 * Math.min(1, g) * Math.max(0, 1 - i / (.3 * SR)) ** 1.5 * Math.min(1, i / 150)); }
// Vor den Drops und beim Rückspulen macht die Musik kurz Platz
const luft = t => 1 - .75 * (clamp((t - 7.75) / .06) * clamp((8 - t) / .01)) - .3 * (clamp((t - 10.6) / .2) * clamp((12 - t) / .02)) - .65 * (clamp((t - T.zurueck) / .15) * clamp((16 - t) / .01));
const MIX = bus();
for (let c = 0; c < 2; c++) for (let i = 0; i < N; i++) MIX[c][i] = MUS[c][i] * duck[i] * luft(i / SR) * .95 + DRM[c][i] * .95 + FX[c][i] * .8 + REV[c][i] * (.4 + .6 * duck[i]) * .8;

function meistern(g) {  // Hochpass, Sättigung, vorausschauender Begrenzer, alles kreisförmig
  const o = bus(), TH = .82, LA = 240, pk = new Float32Array(N);
  for (let c = 0; c < 2; c++) { const h = filter(), hs = filter(); for (let k = 0; k < 2 * N; k++) { const x = h(MIX[c][k % N], 30, .7, 'hp'), y = Math.tanh((x + .8 * hs(x, 3000, .7, 'hp')) * g * .8) / .8; if (k >= N) { o[c][k - N] = y; pk[k - N] = Math.max(pk[k - N], Math.abs(y)); } } }
  let e = 1; const gain = new Float32Array(N);
  for (let k = 0; k < 2 * N; k++) { let m = 0; for (let j = 0; j < LA; j += 4) m = Math.max(m, pk[(k + j) % N], pk[(k + j + 1) % N], pk[(k + j + 2) % N], pk[(k + j + 3) % N]); const z = Math.min(1, TH / (m || 1)); e += (z - e) * (z < e ? .03 : .0002); gain[k % N] = e; }
  for (let c = 0; c < 2; c++) for (let i = 0; i < N; i++) o[c][i] = clamp(o[c][i] * gain[i], -.88, .88);
  return o;
}
function wav(o, f) {
  const b = Buffer.alloc(44 + N * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + N * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) for (let c = 0; c < 2; c++) b.writeInt16LE(Math.round(o[c][i] * 32767), 44 + i * 4 + c * 2);
  writeFileSync(f, b);
}
const lufs = f => +spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', f, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.match(/Summary:[\s\S]*?I:\s+(-?[\d.]+) LUFS/)[1];
let g = 1; const ziel = fileURLToPath(new URL('./cache/ton.wav', import.meta.url));
for (let i = 0; i < 4; i++) { wav(meistern(g), ziel); const l = lufs(ziel); console.log(`Durchgang ${i + 1}: ${l} LUFS, Verstärkung ${g.toFixed(2)}`); if (Math.abs(l + 13) < .3) break; g *= 10 ** ((-13 - l) / 20); }
if (process.argv.includes('--spuren')) for (const [n, b] of Object.entries({ MUS, DRM, FX, REV })) { let s = 0; for (const x of b[0]) s += x * x; console.log(n, 'RMS dB', (10 * Math.log10(s / N)).toFixed(1)); }
