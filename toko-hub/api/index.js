// Fungsi Vercel: melayani semua /api/*, /auth/* dan /healthz (lihat "rewrites" di vercel.json).
// File statis (public/) disajikan langsung oleh CDN Vercel, tidak lewat fungsi ini.
import { handle } from '../lib/app.js';

export default async function handler(req, res) {
  if (!(await handle(req, res))) { res.statusCode = 404; res.end('Tidak ditemukan'); }
}
