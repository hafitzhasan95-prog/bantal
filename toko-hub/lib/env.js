import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Pembaca .env sederhana (hanya untuk menjalankan di komputer sendiri; di Vercel pakai Environment Variables)
try {
  const raw = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
} catch { /* .env belum ada, tidak masalah */ }

const onVercel = !!process.env.VERCEL;
// Alamat publik bawaan di Vercel: domain produksi (untuk produksi) atau alamat deployment itu sendiri (untuk pratinjau).
// Untuk login toko (OAuth) isi BASE_URL dengan alamat yang didaftarkan di TikTok/Shopee.
const vercelHost = process.env.VERCEL_ENV === 'production' ? (process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL) : process.env.VERCEL_URL;

export const cfg = {
  onVercel,
  production: onVercel || process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 3000),
  password: process.env.APP_PASSWORD || '',
  secret: process.env.APP_SECRET || '',
  databaseUrl: process.env.DATABASE_URL || process.env.POSTGRES_URL || '',
  baseUrl: (process.env.BASE_URL || (onVercel && vercelHost ? `https://${vercelHost}` : `http://localhost:${process.env.PORT || 3000}`)).replace(/\/$/, ''),
  syncMinutes: Number(process.env.SYNC_MINUTES ?? 60),   // hanya dipakai saat dijalankan di komputer sendiri; di Vercel jadwalnya ada di vercel.json
  trustProxyHops: Number(process.env.TRUST_PROXY_HOPS ?? (onVercel ? 1 : 0)),   // jumlah proxy tepercaya di depan aplikasi (Vercel = 1)
  allowedIps: (process.env.ALLOWED_IPS || '').split(',').map(x => x.trim()).filter(Boolean),
  tiktok: {
    appKey: process.env.TIKTOK_APP_KEY || '',
    appSecret: process.env.TIKTOK_APP_SECRET || '',
    serviceId: process.env.TIKTOK_SERVICE_ID || '',
  },
  shopee: {
    partnerId: process.env.SHOPEE_PARTNER_ID || '',
    partnerKey: process.env.SHOPEE_PARTNER_KEY || '',
    host: (process.env.SHOPEE_HOST || 'https://partner.shopeemobile.com').replace(/\/$/, ''),
  },
};

// Kesalahan konfigurasi: pesannya aman ditampilkan (hanya menyebut NAMA variabel, tidak pernah isinya)
export class ConfigError extends Error {}
