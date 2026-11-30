// Pembantu tes: database Postgres sementara per tes + menjalankan server lokal sebagai proses terpisah.
// Butuh server Postgres. Alamatnya: TEST_DATABASE_URL (bawaan postgres://postgres:postgres@127.0.0.1:5432/postgres).
import pg from 'pg';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
const ADMIN = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';

export async function createTestDb() {
  const name = 'tokohub_t_' + crypto.randomBytes(5).toString('hex');
  const admin = new pg.Client({ connectionString: ADMIN });
  try { await admin.connect(); } catch (e) { console.error(`Tidak bisa terhubung ke Postgres untuk tes (${ADMIN.replace(/:[^:@/]*@/, ':***@')}): ${e.message}\nJalankan Postgres atau isi TEST_DATABASE_URL.`); process.exit(2); }
  await admin.query(`CREATE DATABASE ${name}`); await admin.end();
  const u = new URL(ADMIN); u.pathname = '/' + name;
  return {
    url: u.toString(), name,
    async dump() {   // seluruh isi database sebagai teks (untuk memastikan rahasia tidak tersimpan mentah)
      const c = new pg.Client({ connectionString: u.toString() }); await c.connect();
      const tabs = (await c.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rows.map(r => r.tablename);
      let out = ''; for (const t of tabs) out += (await c.query(`SELECT t::text AS r FROM ${t} t`)).rows.map(r => r.r).join('\n');
      await c.end(); return out;
    },
    async query(sql, params) { const c = new pg.Client({ connectionString: u.toString() }); await c.connect(); try { return await c.query(sql, params); } finally { await c.end(); } },
    async drop() {
      const a = new pg.Client({ connectionString: ADMIN }); await a.connect();
      await a.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await a.end();
    },
  };
}

export const secret = () => crypto.randomBytes(32).toString('hex');
let nextPort = 4200 + Math.floor(Math.random() * 500);
export const freePort = () => nextPort++;

// Menjalankan `node server.js` dengan env tertentu; menunggu sampai /healthz menjawab.
export async function startServer(env = {}) {
  const port = env.PORT || freePort();
  const proc = spawn('node', ['--no-warnings', 'server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(port), BASE_URL: `http://127.0.0.1:${port}`, SYNC_MINUTES: '0', TIKTOK_APP_KEY: '', TIKTOK_APP_SECRET: '', TIKTOK_SERVICE_ID: '', ...env } });
  let log = ''; proc.stdout.on('data', d => log += d); proc.stderr.on('data', d => log += d);
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base + '/healthz')).ok) return { base, port, proc, get log() { return log; }, stop: () => new Promise(r => { proc.once('exit', r); proc.kill(); setTimeout(r, 1500); }) }; } catch {}
    if (proc.exitCode != null) throw new Error('Server berhenti saat dinyalakan:\n' + log);
    await new Promise(r => setTimeout(r, 100));
  }
  proc.kill(); throw new Error('Server tidak menyala:\n' + log);
}

export const J = o => JSON.stringify(o);
export function client(base) {
  let cookie = '';
  const get = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { 'content-type': 'application/json', cookie, ...(o.headers || {}) } }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
  return { get, setCookie: c => { cookie = c; }, get cookie() { return cookie; } };
}
export function runner() {
  let n = 0;
  return {
    ok: (name, fn) => Promise.resolve().then(fn).then(() => console.log('  ✓', name), e => { console.log('  ✗', name, '\n   ', e.message); n++; }),
    done: () => { console.log(n ? `\n${n} tes gagal` : '\nSemua tes lulus'); return n; },
  };
}
