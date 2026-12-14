import express from 'express';
import { analyzeWebsite, generateReportPdf } from '../services/siteChecker.js';
import { validatePublicUrl } from '../utils/ssrf.js';

const router = express.Router();

router.post('/', async (req, res) => {
  const { url } = req.body || {};
  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'সঠিক ওয়েবসাইট URL দিন।' });
  }

  let normalized = url.trim();
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  try {
    await validatePublicUrl(normalized);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  try {
    const report = await analyzeWebsite(normalized);
    return res.json(report);
  } catch (err) {
    return res.status(500).json({
      error: `সাইট চেক করতে সমস্যা হয়েছে: ${err.message}`,
    });
  }
});

router.post('/pdf', async (req, res) => {
  const report = req.body;
  if (!report || typeof report.score !== 'number') {
    return res.status(400).json({ error: 'Invalid report payload for PDF export.' });
  }

  let hostSlug = 'site';
  try {
    hostSlug = new URL(report.finalUrl || report.url).hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
  } catch {
    // fallback
  }

  try {
    const pdfBuffer = await generateReportPdf(report);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="sitesnap-report-${hostSlug}.pdf"`
    );
    return res.send(pdfBuffer);
  } catch (err) {
    return res.status(500).json({
      error: `PDF তৈরি করতে সমস্যা হয়েছে: ${err.message}`,
    });
  }
});

export default router;
