// Menjalankan fungsi Vercel (api/index.js) di server HTTP biasa, dengan env menyerupai Vercel (VERCEL=1 dst.).
// Dipakai tes untuk memeriksa perilaku "di Vercel" tanpa harus men-deploy.
import http from 'node:http';
import handler from '../api/index.js';
http.createServer((req, res) => handler(req, res)).listen(Number(process.env.PORT), '127.0.0.1');
