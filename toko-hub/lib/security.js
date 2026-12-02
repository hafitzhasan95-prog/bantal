// Header keamanan untuk semua respons. Satu sumber: dipakai server lokal (lib/app.js) dan dicocokkan dengan vercel.json oleh tes (test/keamanan.mjs).
// CSP: tidak ada skrip/gaya sebaris (hanya atribut style="" yang diizinkan, karena tampilan memakainya), tidak ada sumber luar, tidak bisa dibingkai, tidak ada <base>, <object>, atau pengiriman form ke luar.
export const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'";
export const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Permitted-Cross-Domain-Policies': 'none',
  'X-Robots-Tag': 'noindex, nofollow',   // aplikasi pribadi: jangan masuk mesin pencari
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',   // hanya efektif lewat HTTPS
};
