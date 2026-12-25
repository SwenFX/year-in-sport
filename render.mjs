// Aufruf: node render.mjs bilder 0.2,2,5   -> frames/still_*.png
//         node render.mjs video            -> frames/f_*.png und year-in-sport.mp4
import http from 'node:http';
import { readFile, writeFile, mkdir, rename, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = import.meta.dirname, FPS = 30, N = 480, WORKER = 4;
const TYP = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const laden = new Map();
let ofm;
async function kachel(art, zxy) {  // Kacheln einmal laden, danach von der Platte
  const f = path.join(ROOT, 'cache/tiles', art, zxy.replaceAll('/', '_'));
  try { return await readFile(f); } catch { /* noch nicht im Cache */ }
  if (!laden.has(f)) laden.set(f, (async () => {
    ofm ??= fetch('https://tiles.openfreemap.org/planet').then(r => r.json()).then(j => j.tiles[0]);
    const [z, x, y] = zxy.split('/');
    const url = art === 'dem' ? `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zxy}.png` : (await ofm).replace('{z}', z).replace('{x}', x).replace('{y}', y);
    for (let i = 0; ; i++) {
      const r = await fetch(url).catch(e => ({ ok: false, status: String(e) }));
      if (r.ok || r.status === 204) { const b = Buffer.from(await r.arrayBuffer()); await writeFile(f + '.tmp', b); await rename(f + '.tmp', f); return b; }
      if (i === 4) throw Error(`${url}: ${r.status}`);
      await new Promise(k => setTimeout(k, 500 * 2 ** i));
    }
  })().finally(() => laden.delete(f)));
  return laden.get(f);
}
const server = http.createServer(async (q, a) => {
  try {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), m = p.match(/^\/tiles\/(ofm|dem)\/(\d+\/\d+\/\d+)$/);
    if (m) { const b = await kachel(m[1], m[2]); a.writeHead(b.length ? 200 : 204, { 'Cache-Control': 'max-age=9999' }); return a.end(b); }
    const basis = p.startsWith('/nm/') ? path.join(ROOT, 'node_modules') : p === '/avatar.jpg' ? ROOT : path.join(ROOT, 'web');
    const f = path.join(basis, p === '/' ? 'index.html' : p.replace(/^\/nm\//, ''));
    if (!f.startsWith(basis)) throw Error('Pfad');
    const b = await readFile(f); a.writeHead(200, { 'Content-Type': TYP[path.extname(f)] || 'application/octet-stream' }); a.end(b);
  } catch (e) { if (!['/favicon.ico', '/avatar.jpg'].includes(q.url)) console.error(q.url, e.message); a.writeHead(404); a.end(); }
});
await mkdir(path.join(ROOT, 'cache/tiles/ofm'), { recursive: true }); await mkdir(path.join(ROOT, 'cache/tiles/dem'), { recursive: true }); await mkdir(path.join(ROOT, 'frames'), { recursive: true });
await new Promise(r => server.listen(0, '127.0.0.1', r));

const args = [...process.platform === 'win32' ? ['--use-angle=d3d11'] : process.platform === 'darwin' ? ['--use-angle=metal'] : [], '--ignore-gpu-blocklist', '--enable-gpu', '--force-color-profile=srgb', '--disable-lcd-text'];

async function arbeiter(jobs) {
  const b = await chromium.launch({ channel: 'chrome', args }).catch(() => chromium.launch({ args }));
  const s = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  s.on('pageerror', e => { console.error('Seite:', e.stack); process.exit(1); }); s.on('console', m => m.type() === 'error' && !m.text().includes('404') && console.error('Konsole:', m.text()));
  await s.goto(`http://127.0.0.1:${server.address().port}/`); await s.waitForFunction(() => window.bereit, null, { timeout: 60000 });
  let z;
  for (const [t, f] of jobs) {
    z = await s.evaluate(t => window.renderFrame(t), t);
    if (z.fehler.length) throw Error(`t=${t}: ${z.fehler.join('; ')}`);
    await s.screenshot({ path: path.join(ROOT, 'frames', f) });
  }
  await b.close(); return z;
}
const start = Date.now(), [modus, liste] = process.argv.slice(2);
if (modus === 'bilder') {
  const L = liste.split(',').map(t => [+t, `still_${t}.png`]), n = Math.min(WORKER, L.length);
  await Promise.all(Array.from({ length: n }, (_, i) => arbeiter(L.filter((_, j) => j % n === i))));
} else if (modus === 'video') {
  for (const f of readdirSync(path.join(ROOT, 'frames'))) if (f.startsWith('f_')) await rm(path.join(ROOT, 'frames', f));
  const L = Array.from({ length: N }, (_, i) => [i / FPS, `f_${String(i).padStart(4, '0')}.png`]), n = N / WORKER;
  const e = await Promise.all(Array.from({ length: WORKER }, (_, i) => arbeiter(L.slice(i * n, (i + 1) * n))));
  console.log('Endstand im letzten Bild:', e.at(-1));
  execFileSync('node', ['musik.mjs'], { cwd: ROOT, stdio: 'inherit' });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', FPS, '-i', 'frames/f_%04d.png', '-i', 'cache/ton.wav', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', '16',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '256k', '-t', 16, 'year-in-sport.mp4'].map(String), { cwd: ROOT, stdio: 'inherit' });
} else { console.error('Modus: bilder <Zeiten> | video'); process.exitCode = 1; }
console.log(((Date.now() - start) / 1000).toFixed(0) + ' s'); server.close();
