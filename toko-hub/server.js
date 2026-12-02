// Server lokal (untuk mengembangkan/mencoba di komputer sendiri atau CI). Di Vercel yang dipakai adalah api/index.js, bukan file ini.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { cfg, ROOT } from './lib/env.js';
import { handle, SETUP_CODE } from './lib/app.js';
import { db, ensureSchema } from './lib/db.js';
import { syncAll } from './lib/sync.js';

const PUB = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

export const server = http.createServer(async (req, res) => {
  try {
    if (await handle(req, res)) return;
    const url = new URL(req.url, 'http://x');
    let file = path.normalize(path.join(PUB, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!file.startsWith(PUB + path.sep) && file !== PUB) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUB, 'index.html');
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (e) { console.error(e); if (!res.headersSent) { res.writeHead(500); res.end('Terjadi kesalahan'); } }
});

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'server.js')) {
  try { await ensureSchema(); } catch (e) { console.error('\nTidak bisa memakai database:', e.message, '\n'); process.exit(1); }
  const host = process.env.HOST || '127.0.0.1';
  server.listen(cfg.port, host, async () => {
    console.log(`\nToko Hub berjalan. Buka di browser: ${cfg.baseUrl}`);
    if ((await db.get('SELECT COUNT(*) AS c FROM users')).c === 0) console.log(`\nPENGATURAN AWAL: buka alamat di atas lalu buat akun Pemilik.\nKode pengaturan awal: ${cfg.password ? '(isi APP_PASSWORD Anda; tidak ditampilkan di log)' : SETUP_CODE}\n(Kode ini hanya dipakai sekali. Jangan dibagikan.)`);
    if (cfg.allowedIps.length) console.log('Pembatas IP aktif: ' + cfg.allowedIps.join(', '));
  });
  // Di Vercel sinkron terjadwal dijalankan oleh jadwal di vercel.json (api/cron-sync.js); interval ini hanya untuk komputer sendiri
  if (cfg.syncMinutes > 0) setInterval(() => syncAll().catch(e => console.error('sync:', e.message)), cfg.syncMinutes * 60000).unref();
}
