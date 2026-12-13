import fs from 'node:fs/promises';
import path from 'node:path';
import archiver from 'archiver';
import express from 'express';
import { runCloneJob } from '../services/cloner.js';
import {
  createJob,
  getJob,
  serializeJob,
  subscribeJob,
  unsubscribeJob,
} from '../services/jobManager.js';
import { validatePublicUrl } from '../utils/ssrf.js';

const router = express.Router();

const TEXT_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.json',
  '.svg',
  '.txt',
  '.xml',
]);

router.post('/', async (req, res) => {
  const { url, depth = 1, maxPages = 10, sameDomainOnly = true } = req.body || {};

  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'Please provide a valid website URL.' });
  }

  let normalizedInput = url.trim();
  if (!/^https?:\/\//i.test(normalizedInput)) {
    normalizedInput = `https://${normalizedInput}`;
  }

  try {
    await validatePublicUrl(normalizedInput);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const parsedDepth = Math.min(10, Math.max(1, Number(depth) || 1));
  const parsedMaxPages = Math.min(1000, Math.max(1, Number(maxPages) || 10));

  const job = createJob({
    url: normalizedInput,
    depth: parsedDepth,
    maxPages: parsedMaxPages,
    sameDomainOnly: Boolean(sameDomainOnly),
  });

  // Start cloning asynchronously
  runCloneJob(job).catch((err) => {
    console.error(`[Job ${job.jobId}] Fatal error:`, err);
  });

  return res.status(202).json({ jobId: job.jobId });
});

router.get('/:jobId/events', (req, res) => {
  const { jobId } = req.params;
  const job = getJob(jobId);
  if (!job) {
    return res.status(404).json({ error: 'Clone job not found or expired.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  subscribeJob(jobId, res);

  req.on('close', () => {
    unsubscribeJob(jobId, res);
  });
});

router.get('/:jobId/status', (req, res) => {
  const job = getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Clone job not found or expired.' });
  }
  return res.json(serializeJob(job));
});

router.get('/:jobId/file', async (req, res) => {
  const job = getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Clone job not found or expired.' });
  }

  const relPath = String(req.query.path || '');
  if (!relPath) {
    return res.status(400).json({ error: 'Missing file path parameter.' });
  }

  const resolvedRoot = path.resolve(job.outputDir);
  const resolvedTarget = path.resolve(resolvedRoot, relPath);

  if (!resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    return res.status(403).json({ error: 'Invalid file path.' });
  }

  try {
    const stat = await fs.stat(resolvedTarget);
    if (!stat.isFile()) {
      return res.status(400).json({ error: 'Requested path is not a file.' });
    }

    const ext = path.extname(resolvedTarget).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext)) {
      return res.json({
        path: relPath,
        binary: true,
        size: stat.size,
        content: `// Binary file (${ext || 'unknown'}, ${stat.size} bytes)\n// Preview or download the ZIP archive to inspect this asset.`,
      });
    }

    const content = await fs.readFile(resolvedTarget, 'utf8');
    return res.json({
      path: relPath,
      binary: false,
      size: stat.size,
      content,
    });
  } catch {
    return res.status(404).json({ error: 'File not found in cloned output.' });
  }
});

router.get('/:jobId/zip', (req, res) => {
  const job = getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Clone job not found or expired.' });
  }
  if (job.status !== 'completed') {
    return res.status(409).json({ error: 'Clone is not yet completed.' });
  }

  let hostSlug = 'site';
  try {
    hostSlug = new URL(job.url).hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
  } catch {
    // fallback
  }

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="site-clone-${hostSlug}.zip"`
  );

  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.on('error', (err) => {
    console.error('[ZIP] Archive error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to generate ZIP archive.' });
    }
  });

  archive.pipe(res);
  archive.directory(job.outputDir, false);
  archive.finalize();
});

export default router;
