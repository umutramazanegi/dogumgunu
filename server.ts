import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { initDb, DB_FILE } from './server/db';
import { registerRoutes } from './server/routes';
import { startScheduler } from './server/scheduler';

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
