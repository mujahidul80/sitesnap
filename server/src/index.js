import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import checkRoutes from './routes/check.js';
import cloneRoutes from './routes/clone.js';
import toolsRoutes from './routes/tools.js';
import {
  CLONES_ROOT,
  cleanupExpiredClones,
  ensureClonesRoot,
} from './services/jobManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = path.resolve(__dirname, '../../client/dist');

const PORT = Number(process.env.PORT) || 3001;
const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Rate limit clone initiation requests
const cloneLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many clone requests from this IP. Please wait a few minutes and try again.',
  },
  skip: (req) => req.method !== 'POST',
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'site-cloner-server' });
});

app.use('/api/clone', cloneLimiter, cloneRoutes);
app.use('/api/check', cloneLimiter, checkRoutes);
app.use('/api/tools', cloneLimiter, toolsRoutes);

// Serve cloned sites for sandboxed live preview
app.use(
  '/preview',
  express.static(CLONES_ROOT, {
    index: 'index.html',
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
    },
  })
);

// Serve built React frontend in production when client/dist exists
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/preview/')) {
      return next();
    }
    return res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
}

async function start() {
  await ensureClonesRoot();
  await cleanupExpiredClones();

  // Periodically delete temp clone directories older than 1 hour
  setInterval(() => {
    cleanupExpiredClones();
  }, 5 * 60 * 1000);

  app.listen(PORT, () => {
    console.log(`Site Cloner server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
