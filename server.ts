import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createAutomatedBackupSnapshot, registerApiRoutes } from './server/routes.ts';

async function startServer(): Promise<void> {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

  // Basic security headers safe for iframe preview and standalone PWA
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  registerApiRoutes(app);

  if (!isProd) {
    // Serve a WebSocket-free /@vite/client module when HMR is disabled in preview
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`
        const sheetsMap = new Map();
        export function updateStyle(id, content) {
          let style = sheetsMap.get(id);
          if (!style) {
            style = document.createElement('style');
            style.setAttribute('type', 'text/css');
            style.setAttribute('data-vite-dev-id', id);
            style.textContent = content;
            document.head.appendChild(style);
            sheetsMap.set(id, style);
          } else {
            style.textContent = content;
          }
        }
        export function removeStyle(id) {
          const style = sheetsMap.get(id);
          if (style) {
            style.remove();
            sheetsMap.delete(id);
          }
        }
        export function createHotContext() {
          return {
            accept() {},
            acceptExports() {},
            dispose() {},
            prune() {},
            invalidate() {},
            on() {},
            off() {},
            send() {},
            data: {}
          };
        }
        export function injectQuery(url) { return url; }
        export class ErrorOverlay {}
      `);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Schedule automated daily database backup snapshot (every 24 hours)
  setInterval(() => {
    try {
      createAutomatedBackupSnapshot('daily');
    } catch {
      // non-fatal
    }
  }, 24 * 60 * 60 * 1000);

  // Create initial backup if none exists yet
  const backupsDir = path.resolve(process.cwd(), 'backups');
  if (fs.existsSync(backupsDir) && fs.readdirSync(backupsDir).filter((f) => f.endsWith('.json')).length === 0) {
    createAutomatedBackupSnapshot('initial');
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`ScholarGate Attendance Server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
