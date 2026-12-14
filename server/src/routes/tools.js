import path from 'node:path';
import archiver from 'archiver';
import express from 'express';
import { profileTechStack } from '../services/techProfiler.js';
import {
  capturePage,
  extractBrandAndTech,
  extractCleanMarkdown,
  extractMediaAndSvgs,
  extractSeoAndSocial,
  scanSitemapAndLinks,
} from '../services/webTools.js';
import { safeFetch, validatePublicUrl } from '../utils/ssrf.js';

const router = express.Router();

function normalizeInputUrl(raw) {
  if (!raw || typeof raw !== 'string') {
    throw new Error('Please provide a valid website URL.');
  }
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

router.post('/capture', async (req, res) => {
  try {
    const url = normalizeInputUrl(req.body?.url);
    await validatePublicUrl(url);
    const { format = 'png', viewport = 'desktop', fullPage = true } = req.body || {};
    const result = await capturePage(url, { format, viewport, fullPage });

    let host = 'site';
    try {
      host = new URL(result.finalUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
    } catch {
      // fallback
    }

    res.setHeader('Content-Type', result.mime);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="sitesnap-${host}-${viewport}.${result.ext}"`
    );
    return res.send(result.buffer);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

router.post('/brand', async (req, res) => {
  try {
    const url = normalizeInputUrl(req.body?.url);
    await validatePublicUrl(url);
    const data = await extractBrandAndTech(url);
    return res.json(data);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

router.post('/media', async (req, res) => {
  try {
    const url = normalizeInputUrl(req.body?.url);
    await validatePublicUrl(url);
    const data = await extractMediaAndSvgs(url);
    return res.json(data);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

router.post('/media/zip', async (req, res) => {
  try {
    const { images = [], svgs = [], siteUrl = 'site' } = req.body || {};
    let host = 'media';
    try {
      host = new URL(siteUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
    } catch {
      // fallback
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="sitesnap-media-${host}.zip"`
    );

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', (err) => {
      console.error('[Media ZIP] error:', err);
      if (!res.headersSent) res.status(500).end();
    });
    archive.pipe(res);

    for (const svg of svgs.slice(0, 60)) {
      if (svg?.code) {
        archive.append(svg.code, { name: `svgs/${svg.id || 'icon.svg'}` });
      }
    }

    let imgIdx = 1;
    for (const imgUrl of images.slice(0, 50)) {
      try {
        const resp = await safeFetch(imgUrl, { timeoutMs: 7000 });
        if (!resp.ok) continue;
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.byteLength > 10 * 1024 * 1024) continue;
        const ext = path.posix.extname(new URL(imgUrl).pathname).slice(0, 6) || '.png';
        archive.append(buf, { name: `images/image-${imgIdx++}${ext}` });
      } catch {
        // skip failed image
      }
    }

    await archive.finalize();
  } catch (err) {
    if (!res.headersSent) {
      res.status(400).json({ error: err.message });
    }
  }
});

router.post('/seo', async (req, res) => {
  try {
    const url = normalizeInputUrl(req.body?.url);
    await validatePublicUrl(url);
    const data = await extractSeoAndSocial(url);
    return res.json(data);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

router.post('/sitemap', async (req, res) => {
  try {
    const url = normalizeInputUrl(req.body?.url);
    await validatePublicUrl(url);
    const data = await scanSitemapAndLinks(url, req.body?.maxPages || 40);
    return res.json(data);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

router.post('/markdown', async (req, res) => {
  try {
    const url = normalizeInputUrl(req.body?.url);
    await validatePublicUrl(url);
    const data = await extractCleanMarkdown(url);
    return res.json(data);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

router.post('/tech', async (req, res) => {
  try {
    const url = normalizeInputUrl(req.body?.url);
    await validatePublicUrl(url);
    const data = await profileTechStack(url);
    return res.json(data);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

export default router;
