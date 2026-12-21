import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { initDb, DB_FILE, getSiteSetting } from './server/db';
import { registerRoutes } from './server/routes';
import { startScheduler } from './server/scheduler';

function maintenancePage(message: string): string {
  const safe = (message || 'Sitemiz kısa süreli bakım çalışmasında. En kısa sürede tekrar hizmetinizdeyiz.')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Bakımdayız · Polimersoft Doğum Günü</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fff7ed;color:#1f2937;font-family:system-ui,-apple-system,Segoe UI,sans-serif;padding:24px}main{max-width:480px;text-align:center}.badge{display:inline-flex;align-items:center;gap:8px;border:1px solid #fed7aa;border-radius:999px;padding:6px 14px;font-size:12px;font-weight:700;color:#b45309;background:#fff}.dot{width:7px;height:7px;border-radius:50%;background:#f59e0b}h1{margin:18px 0 10px;font-size:28px;line-height:1.2}p{margin:0;color:#6b7280;line-height:1.6}.info{margin-top:24px;font-size:13px;color:#9ca3af}</style></head>
<body><main><div class="badge"><span class="dot"></span>Bakım modu</div><h1>Kısa bir bakım çalışması yapıyoruz</h1><p>${safe}</p><p class="info">Polimersoft &middot; Gaziosmanpaşa, İstanbul &middot; +90 543 507 33 42 &middot; info@polimersoft.com</p></main></body></html>`;
}

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.use(express.json({ limit: '6mb' }));

// Baseline security headers.
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

initDb();

// Bakım modu: süper admin paneli ve API'ler açık kalır, ziyaretçiler bakım ekranı görür.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const p = req.path || '/';
  if (
    p.startsWith('/api') ||
    p === '/super-admin' || p.startsWith('/super-admin/') ||
    p === '/login' || p.startsWith('/login/') ||
    p === '/panel' || p.startsWith('/panel/') ||
    p.startsWith('/media/') || p.startsWith('/uploads/') || p.startsWith('/assets/') ||
    p.startsWith('/@') || p.startsWith('/src/') || p.startsWith('/node_modules/') ||
    /\.[a-z0-9]+$/i.test(p)
  ) return next();
  if (getSiteSetting('maintenance_mode', '0') !== '1') return next();
  res.status(503);
  res.setHeader('Retry-After', '3600');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(maintenancePage(getSiteSetting('maintenance_message', '')));
});

registerRoutes(app);
startScheduler();

async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use((req, res, next) => {
      if (/\.map$/i.test(req.path)) return res.status(404).end();
      next();
    });
    app.use(express.static(distPath, { maxAge: '1h', index: false }));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Polimersoft Doğum Günü SaaS listening on :${PORT}`);
    console.log(`SQLite: ${DB_FILE}`);
  });
}

start().catch((error) => {
  console.error('Fatal startup error:', error);
  process.exit(1);
});
