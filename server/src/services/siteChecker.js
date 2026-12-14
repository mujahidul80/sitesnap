import * as cheerio from 'cheerio';
import { chromium } from 'playwright';
import { safeFetch, validatePublicUrl } from '../utils/ssrf.js';

const CHECK_TIMEOUT_MS = 22000;
const MAX_LINKS_TO_PROBE = 15;

function getGradeBangla(score) {
  if (score >= 85) return { label: 'চমৎকার (Excellent)', color: 'emerald' };
  if (score >= 65) return { label: 'মোটামুটি ভালো (Good)', color: 'sky' };
  if (score >= 45) return { label: 'উন্নতি প্রয়োজন (Needs Work)', color: 'amber' };
  return { label: 'গুরুতর সমস্যা (Critical)', color: 'rose' };
}

function buildMarkdownReport(report) {
  const lines = [
    `# ওয়েবসাইট সমস্যা ও অডিট রিপোর্ট (SiteSnap)`,
    ``,
    `- **টার্গেট URL:** ${report.finalUrl}`,
    `- **সময়:** ${new Date(report.checkedAt).toLocaleString('bn-BD')}`,
    `- **হেলথ স্কোর:** ${report.score}/100 (${report.grade.label})`,
    `- **মোট সমস্যা:** গুরুতর ${report.counts.critical}টি | সতর্কতা ${report.counts.warning}টি | তথ্য ${report.counts.info}টি`,
    ``,
    `## সারসংক্ষেপ`,
    report.summary,
    ``,
    `## পারফরম্যান্স ও প্রযুক্তিগত তথ্য`,
    `- **পেজ লোড সময়:** ${report.metrics.loadTimeMs} ms`,
    `- **মোট রিকোয়েস্ট:** ${report.metrics.totalRequests}`,
    `- **ব্যর্থ রিকোয়েস্ট (4xx/5xx):** ${report.metrics.failedRequests}`,
    `- **কনসোল / JS এরর:** ${report.metrics.consoleErrors}`,
    `- **ভাঙা লিংক (Broken Links):** ${report.metrics.brokenLinks}`,
    ``,
  ];

  for (const cat of report.categories) {
    lines.push(`## ${cat.title}`);
    if (cat.issues.length === 0) {
      lines.push(`- ✅ কোনো সমস্যা পাওয়া যায়নি।`);
    } else {
      for (const issue of cat.issues) {
        const badge =
          issue.severity === 'critical'
            ? '🔴 [গুরুতর]'
            : issue.severity === 'warning'
              ? '🟡 [সতর্কতা]'
              : '🔵 [তথ্য]';
        lines.push(`- ${badge} **${issue.title}**`);
        lines.push(`  - বিবরণ: ${issue.description}`);
        if (issue.fix) {
          lines.push(`  - সমাধান: ${issue.fix}`);
        }
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

export async function analyzeWebsite(rawUrl) {
  const parsedUrl = await validatePublicUrl(rawUrl);
  const targetUrl = parsedUrl.toString();

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 SiteSnapChecker/1.0',
      viewport: { width: 1440, height: 900 },
    });

    const validatedHosts = new Map();
    await context.route('**/*', async (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith('http://') || reqUrl.startsWith('https://')) {
        try {
          const host = new URL(reqUrl).hostname.toLowerCase();
          if (!validatedHosts.has(host)) {
            await validatePublicUrl(reqUrl);
            validatedHosts.set(host, true);
          }
          if (!validatedHosts.get(host)) {
            return route.abort('blockedbyclient');
          }
        } catch {
          return route.abort('blockedbyclient');
        }
      }
      return route.continue();
    });

    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const failedAssets = [];
    const mixedContentUrls = [];
    let totalRequests = 0;

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text().slice(0, 180));
      }
    });

    page.on('pageerror', (err) => {
      pageErrors.push(err.message.slice(0, 180));
    });

    page.on('request', (req) => {
      totalRequests += 1;
      const u = req.url();
      if (targetUrl.startsWith('https://') && u.startsWith('http://')) {
        mixedContentUrls.push(u);
      }
    });

    page.on('requestfailed', (req) => {
      const reason = req.failure()?.errorText || 'Failed';
      if (reason !== 'net::ERR_BLOCKED_BY_CLIENT') {
        failedAssets.push({ url: req.url(), status: reason });
      }
    });

    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedAssets.push({ url: res.url(), status: `HTTP ${res.status()}` });
      }
    });

    const startTime = Date.now();
    const mainResponse = await page.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: CHECK_TIMEOUT_MS,
    });
    await page
      .waitForLoadState('networkidle', { timeout: 6000 })
      .catch(() => {});
    const loadTimeMs = Date.now() - startTime;

    const finalUrl = page.url();
    const finalParsed = new URL(finalUrl);
    const headers = mainResponse ? mainResponse.headers() : {};
    const mainStatus = mainResponse ? mainResponse.status() : 0;

    const html = await page.content();

    // Check mobile horizontal overflow at 375px width
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(200);
    const mobileOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 2;
    });

    await browser.close();
    browser = null;

    const $ = cheerio.load(html);

    // Collect issues by category
    const securityIssues = [];
    const performanceIssues = [];
    const seoIssues = [];
    const accessibilityIssues = [];
    const functionalIssues = [];

    // 1. Security Checks
    if (finalParsed.protocol !== 'https:') {
      securityIssues.push({
        severity: 'critical',
        title: 'সাইটে HTTPS (SSL) ব্যবহার করা হয়নি',
        description: `সাইটটি অনিরাপদ HTTP প্রোটোকলে (${finalUrl}) চলছে।`,
        fix: 'সার্ভারে SSL/TLS সার্টিফিকেট ইনস্টল করুন এবং সব HTTP ট্রাফিক HTTPS-এ রিডাইরেক্ট করুন।',
      });
    }

    if (mixedContentUrls.length > 0) {
      securityIssues.push({
        severity: 'warning',
        title: `Mixed Content সমস্যা (${mixedContentUrls.length}টি রিসোর্স)`,
        description: `HTTPS পেজের ভেতর অনিরাপদ HTTP রিসোর্স লোড হচ্ছে (যেমন: ${mixedContentUrls[0]})।`,
        fix: 'সব ইমেজ, স্ক্রিপ্ট ও স্টাইলশিটের লিংক https:// দিয়ে আপডেট করুন।',
      });
    }

    const missingHeaders = [];
    if (!headers['strict-transport-security'] && finalParsed.protocol === 'https:') {
      missingHeaders.push('Strict-Transport-Security (HSTS)');
    }
    if (!headers['content-security-policy']) {
      missingHeaders.push('Content-Security-Policy (CSP)');
    }
    if (!headers['x-frame-options']) {
      missingHeaders.push('X-Frame-Options');
    }
    if (!headers['x-content-type-options']) {
      missingHeaders.push('X-Content-Type-Options');
    }

    if (missingHeaders.length > 0) {
      securityIssues.push({
        severity: missingHeaders.length >= 3 ? 'warning' : 'info',
        title: `গুরুত্বপূর্ণ সিকিউরিটি হেডার অনুপস্থিত (${missingHeaders.length}টি)`,
        description: `অনুপস্থিত হেডারসমূহ: ${missingHeaders.join(', ')}।`,
        fix: 'ওয়েব সার্ভার বা Nginx/Cloudflare/Express কনফিগারেশনে এই সিকিউরিটি HTTP হেডারগুলো যোগ করুন।',
      });
    }

    // 2. Performance Checks
    if (loadTimeMs > 5000) {
      performanceIssues.push({
        severity: 'critical',
        title: `ওয়েবসাইট লোড হতে অনেক বেশি সময় নিচ্ছে (${(loadTimeMs / 1000).toFixed(1)} সেকেন্ড)`,
        description: 'পেজ লোড হতে ৫ সেকেন্ডের বেশি সময় লাগলে ভিজিটররা সাইট ছেড়ে চলে যেতে পারে।',
        fix: 'ছবিগুলো WebP ফরম্যাটে কম্প্রেস করুন, অপ্রয়োজনীয় JS কমান এবং ব্রাউজার ক্যাশিং ও CDN ব্যবহার করুন।',
      });
    } else if (loadTimeMs > 2500) {
      performanceIssues.push({
        severity: 'warning',
        title: `পেজ লোড স্পিড মাঝারি (${(loadTimeMs / 1000).toFixed(1)} সেকেন্ড)`,
        description: 'দ্রুত ইউজার এক্সপেরিয়েন্সের জন্য ২.৫ সেকেন্ডের নিচে লোড টাইম রাখা ভালো।',
        fix: 'রেন্ডার-ব্লকিং CSS/JS ডিফার (defer) করুন এবং বড় ইমেজ অপ্টিমাইজ করুন।',
      });
    }

    if (totalRequests > 80) {
      performanceIssues.push({
        severity: 'warning',
        title: `অতিরিক্ত HTTP রিকোয়েস্ট (${totalRequests}টি)`,
        description: 'একটি পেজে খুব বেশি রিকোয়েস্ট থাকলে পেজ রেন্ডার ধীর হয়ে যায়।',
        fix: 'CSS ও JS ফাইল বান্ডেল/মিনিফাই করুন এবং ইমেজে lazy-loading (loading="lazy") ব্যবহার করুন।',
      });
    }

    // 3. Functional / Console / Broken Assets & Links
    if (mainStatus >= 400) {
      functionalIssues.push({
        severity: 'critical',
        title: `মেইন পেজ HTTP ${mainStatus} এরর রিটার্ন করেছে`,
        description: `সার্ভার থেকে সঠিক 200 OK রেসপন্স পাওয়া যায়নি।`,
        fix: 'সার্ভারের রাউটিং ও এরর লগ পরীক্ষা করুন।',
      });
    }

    const allJsErrors = [...pageErrors, ...consoleErrors];
    if (allJsErrors.length > 0) {
      functionalIssues.push({
        severity: pageErrors.length > 0 ? 'critical' : 'warning',
        title: `ব্রাউজার কনসোল ও JavaScript এরর (${allJsErrors.length}টি)`,
        description: `উদাহরণ: "${allJsErrors[0]}"`,
        fix: 'ব্রাউজারের DevTools Console চেক করে JavaScript বাগগুলো ফিক্স করুন।',
      });
    }

    if (failedAssets.length > 0) {
      functionalIssues.push({
        severity: 'critical',
        title: `লোড হতে ব্যর্থ ফাইল/রিসোর্স (${failedAssets.length}টি)`,
        description: `যেমন: ${failedAssets[0].url} (${failedAssets[0].status})`,
        fix: 'ব্যর্থ হওয়া ইমেজ, CSS বা JS ফাইলের পাথ ঠিক আছে কিনা তা যাচাই করুন।',
      });
    }

    // Probe sample <a href> links for broken links (4xx/5xx)
    const linksToProbe = [];
    const seenLinks = new Set();
    $('a[href]').each((_, el) => {
      if (linksToProbe.length >= MAX_LINKS_TO_PROBE) return false;
      const href = ($(el).attr('href') || '').trim();
      if (
        !href ||
        href.startsWith('#') ||
        href.startsWith('mailto:') ||
        href.startsWith('tel:') ||
        href.startsWith('javascript:')
      ) {
        return;
      }
      try {
        const abs = new URL(href, finalUrl).toString();
        if (!seenLinks.has(abs)) {
          seenLinks.add(abs);
          linksToProbe.push(abs);
        }
      } catch {
        // ignore invalid URL
      }
    });

    const brokenLinks = [];
    await Promise.all(
      linksToProbe.map(async (linkUrl) => {
        try {
          const res = await safeFetch(linkUrl, { method: 'HEAD', timeoutMs: 6000 });
          if (res.status >= 400 && res.status !== 405 && res.status !== 403) {
            brokenLinks.push({ url: linkUrl, status: res.status });
          }
        } catch {
          // ignore timeout on external links
        }
      })
    );

    if (brokenLinks.length > 0) {
      functionalIssues.push({
        severity: 'critical',
        title: `ভাঙা লিংক / Broken Links পাওয়া গেছে (${brokenLinks.length}টি)`,
        description: `যেমন: ${brokenLinks[0].url} (HTTP ${brokenLinks[0].status})`,
        fix: 'ভাঙা লিংকগুলো আপডেট করুন অথবা সরিয়ে ফেলুন।',
      });
    }

    // 4. SEO & Meta Checks
    const titleText = $('title').first().text().trim();
    if (!titleText) {
      seoIssues.push({
        severity: 'critical',
        title: 'পেজের <title> ট্যাগ অনুপস্থিত',
        description: 'সার্চ ইঞ্জিন ও ব্রাউজার ট্যাবের জন্য পেজ টাইটেল অত্যন্ত জরুরি।',
        fix: '<head> এর ভেতর একটি অর্থবহ <title>...</title> ট্যাগ যোগ করুন।',
      });
    } else if (titleText.length < 10 || titleText.length > 70) {
      seoIssues.push({
        severity: 'info',
        title: `পেজ টাইটেলের দৈর্ঘ্য আদর্শ নয় (${titleText.length} অক্ষর)`,
        description: 'SEO-এর জন্য টাইটেল সাধারণত ১০ থেকে ৭০ অক্ষরের মধ্যে হওয়া ভালো।',
        fix: 'টাইটেলটি সংক্ষিপ্ত ও তথ্যবহুল করুন।',
      });
    }

    const metaDesc = $('meta[name="description"]').attr('content')?.trim() || '';
    if (!metaDesc) {
      seoIssues.push({
        severity: 'warning',
        title: 'Meta Description অনুপস্থিত',
        description: 'Google সার্চ রেজাল্টে আপনার সাইটের বিবরণ দেখাতে এটি সাহায্য করে।',
        fix: '<head> এর ভেতর <meta name="description" content="..."> যোগ করুন।',
      });
    }

    const h1Count = $('h1').length;
    if (h1Count === 0) {
      seoIssues.push({
        severity: 'warning',
        title: 'পেজে কোনো <h1> হেডিং নেই',
        description: 'প্রতিটি পেজে অন্তত একটি প্রধান <h1> হেডিং থাকা SEO-এর জন্য ভালো।',
        fix: 'পেজের মূল শিরোনামে <h1> ট্যাগ ব্যবহার করুন।',
      });
    } else if (h1Count > 1) {
      seoIssues.push({
        severity: 'info',
        title: `একাধিক <h1> ট্যাগ ব্যবহার করা হয়েছে (${h1Count}টি)`,
        description: 'সাধারণত প্রতি পেজে একটি <h1> থাকা সবচেয়ে ভালো অভ্যাস।',
        fix: 'অতিরিক্ত শিরোনামগুলোর জন্য <h2> বা <h3> ব্যবহার করুন।',
      });
    }

    if (!$('link[rel="canonical"]').attr('href')) {
      seoIssues.push({
        severity: 'info',
        title: 'Canonical URL ট্যাগ (<link rel="canonical">) নেই',
        description: 'ডুপ্লিকেট কনটেন্ট সমস্যা এড়াতে ক্যানোনিকাল ট্যাগ সহায়ক।',
        fix: '<link rel="canonical" href="..." /> যোগ করুন।',
      });
    }

    // Check robots.txt & sitemap.xml
    const [robotsOk, sitemapOk] = await Promise.all([
      safeFetch(`${finalParsed.origin}/robots.txt`, { timeoutMs: 4000 })
        .then((r) => r.ok)
        .catch(() => false),
      safeFetch(`${finalParsed.origin}/sitemap.xml`, { timeoutMs: 4000 })
        .then((r) => r.ok)
        .catch(() => false),
    ]);

    if (!robotsOk) {
      seoIssues.push({
        severity: 'info',
        title: 'robots.txt ফাইল পাওয়া যায়নি',
        description: `${finalParsed.origin}/robots.txt পাওয়া যায়নি।`,
        fix: 'সার্চ ইঞ্জিন ক্রলার নির্দেশনার জন্য সাইটের রুটে একটি robots.txt রাখুন।',
      });
    }
    if (!sitemapOk) {
      seoIssues.push({
        severity: 'info',
        title: 'sitemap.xml ফাইল পাওয়া যায়নি',
        description: `${finalParsed.origin}/sitemap.xml পাওয়া যায়নি।`,
        fix: 'সার্চ ইঞ্জিনে সব পেজ দ্রুত ইনডেক্স করতে sitemap.xml তৈরি করুন।',
      });
    }

    // 5. Accessibility & Mobile Responsiveness
    if (!$('meta[name="viewport"]').attr('content')) {
      accessibilityIssues.push({
        severity: 'critical',
        title: 'Mobile Viewport মেটা ট্যাগ অনুপস্থিত',
        description: '<meta name="viewport"> না থাকায় মোবাইল ডিভাইসে সাইটটি ঠিকভাবে স্কেল হবে না।',
        fix: '<meta name="viewport" content="width=device-width, initial-scale=1.0"> যোগ করুন।',
      });
    }

    if (mobileOverflow) {
      accessibilityIssues.push({
        severity: 'warning',
        title: 'মোবাইল স্ক্রিনে (375px) Horizontal Overflow পাওয়া গেছে',
        description: 'ছোট স্ক্রিনে পেজটি ডানে-বামে স্ক্রল হয়ে যাচ্ছে, যা মোবাইল ইউজারদের জন্য বিরক্তিকর।',
        fix: 'CSS-এ ফিক্সড width-এর বদলে max-width: 100% বা রেসপন্সিভ গ্রিড/ফ্লেক্স ব্যবহার করুন।',
      });
    }

    if (!$('html').attr('lang')) {
      accessibilityIssues.push({
        severity: 'info',
        title: '<html> ট্যাগে lang অ্যাট্রিবিউট নেই',
        description: 'স্ক্রিন রিডার ও সার্চ ইঞ্জিন পেজের ভাষা বুঝতে পারে না।',
        fix: '<html lang="en"> বা <html lang="bn"> ব্যবহার করুন।',
      });
    }

    let missingAltCount = 0;
    $('img').each((_, el) => {
      const alt = $(el).attr('alt');
      if (alt === undefined || alt.trim() === '') {
        missingAltCount += 1;
      }
    });

    if (missingAltCount > 0) {
      accessibilityIssues.push({
        severity: 'warning',
        title: `${missingAltCount}টি ইমেজে alt টেক্সট নেই`,
        description: 'ইমেজে alt না থাকলে Accessibility (স্ক্রিন রিডার) ও Image SEO ক্ষতিগ্রস্ত হয়।',
        fix: 'প্রতিটি <img> ট্যাগে অর্থবহ alt="বর্ণনা" যোগ করুন।',
      });
    }

    const categories = [
      { id: 'security', title: '🔒 সিকিউরিটি (Security)', issues: securityIssues },
      { id: 'functional', title: '⚙️ ফাংশনাল ও এরর (Errors & Links)', issues: functionalIssues },
      { id: 'performance', title: '⚡ পারফরম্যান্স (Performance)', issues: performanceIssues },
      { id: 'seo', title: '🔍 এসইও (SEO & Meta)', issues: seoIssues },
      { id: 'accessibility', title: '📱 মোবাইল ও অ্যাক্সেসিবিলিটি', issues: accessibilityIssues },
    ];

    const allIssues = categories.flatMap((c) => c.issues);
    const counts = {
      critical: allIssues.filter((i) => i.severity === 'critical').length,
      warning: allIssues.filter((i) => i.severity === 'warning').length,
      info: allIssues.filter((i) => i.severity === 'info').length,
    };

    // Score calculation (100 base, capped 0..100)
    const rawScore =
      100 - counts.critical * 15 - counts.warning * 7 - counts.info * 2;
    const score = Math.max(0, Math.min(100, rawScore));
    const grade = getGradeBangla(score);

    const summary =
      counts.critical === 0 && counts.warning === 0
        ? 'অভিনন্দন! আপনার ওয়েবসাইটটি প্রযুক্তিগতভাবে বেশ ভালো অবস্থায় আছে। কোনো বড় বা মাঝারি সমস্যা পাওয়া যায়নি।'
        : `এই ওয়েবসাইটে মোট ${counts.critical}টি গুরুতর সমস্যা, ${counts.warning}টি সতর্কতা এবং ${counts.info}টি সাধারণ পরামর্শ পাওয়া গেছে। নিচের তালিকা অনুযায়ী সমস্যাগুলো সমাধান করলে সাইটের স্পিড, সিকিউরিটি ও SEO অনেক উন্নত হবে।`;

    const report = {
      url: targetUrl,
      finalUrl,
      checkedAt: new Date().toISOString(),
      score,
      grade,
      summary,
      counts,
      metrics: {
        loadTimeMs,
        totalRequests,
        failedRequests: failedAssets.length,
        consoleErrors: allJsErrors.length,
        brokenLinks: brokenLinks.length,
      },
      categories,
    };

    report.markdownReport = buildMarkdownReport(report);
    return report;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Renders a styled Bangla audit report into a clean A4 PDF buffer via Playwright.
 */
export async function generateReportPdf(report) {
  const scoreColor =
    report.score >= 85
      ? '#10b981'
      : report.score >= 65
        ? '#0ea5e9'
        : report.score >= 45
          ? '#f59e0b'
          : '#f43f5e';

  const categoriesHtml = (report.categories || [])
    .map((cat) => {
      const issuesHtml =
        !cat.issues || cat.issues.length === 0
          ? `<div class="ok-box">✅ এই বিভাগে কোনো সমস্যা পাওয়া যায়নি।</div>`
          : cat.issues
              .map((issue) => {
                const sevClass =
                  issue.severity === 'critical'
                    ? 'sev-critical'
                    : issue.severity === 'warning'
                      ? 'sev-warning'
                      : 'sev-info';
                const sevLabel =
                  issue.severity === 'critical'
                    ? 'গুরুতর'
                    : issue.severity === 'warning'
                      ? 'সতর্কতা'
                      : 'তথ্য';
                return `
                  <div class="issue ${sevClass}">
                    <div class="issue-head">
                      <span class="issue-title">${escapeHtml(issue.title)}</span>
                      <span class="badge">${sevLabel}</span>
                    </div>
                    <p class="issue-desc">${escapeHtml(issue.description)}</p>
                    ${
                      issue.fix
                        ? `<p class="issue-fix"><strong>সমাধান:</strong> ${escapeHtml(issue.fix)}</p>`
                        : ''
                    }
                  </div>`;
              })
              .join('');

      return `
        <div class="category">
          <h3>${escapeHtml(cat.title)} <span>(${cat.issues?.length || 0}টি)</span></h3>
          ${issuesHtml}
        </div>`;
    })
    .join('');

  const html = `<!doctype html>
<html lang="bn">
<head>
<meta charset="utf-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;600;700&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; }
  body {
    font-family: 'Noto Sans Bengali', 'Segoe UI', Arial, sans-serif;
    margin: 0;
    padding: 28px 32px;
    color: #0f172a;
    background: #ffffff;
    font-size: 12px;
    line-height: 1.55;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 2px solid #e2e8f0;
    padding-bottom: 14px;
    margin-bottom: 18px;
  }
  .brand { font-size: 20px; font-weight: 700; color: #4f46e5; }
  .subtitle { font-size: 11px; color: #64748b; margin-top: 2px; }
  .meta { text-align: right; font-size: 11px; color: #475569; }
  .score-card {
    display: flex;
    gap: 18px;
    align-items: center;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 16px;
    margin-bottom: 16px;
  }
  .score-circle {
    width: 78px;
    height: 78px;
    border-radius: 14px;
    background: ${scoreColor};
    color: #ffffff;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .score-num { font-size: 26px; font-weight: 700; line-height: 1; }
  .score-max { font-size: 10px; opacity: 0.9; margin-top: 3px; }
  .grade { font-size: 16px; font-weight: 700; color: #0f172a; margin-bottom: 4px; }
  .summary { margin: 0; color: #334155; font-size: 12px; }
  .metrics {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 10px;
    margin-bottom: 20px;
  }
  .metric {
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    padding: 8px 10px;
    text-align: center;
  }
  .metric-label { font-size: 10px; color: #64748b; }
  .metric-val { font-size: 14px; font-weight: 700; color: #0f172a; margin-top: 2px; }
  .category { margin-bottom: 16px; page-break-inside: avoid; }
  .category h3 {
    font-size: 13.5px;
    font-weight: 700;
    color: #1e293b;
    border-bottom: 1px solid #e2e8f0;
    padding-bottom: 5px;
    margin: 0 0 10px 0;
  }
  .category h3 span { font-weight: 400; color: #64748b; font-size: 11px; }
  .ok-box {
    background: #ecfdf5;
    border: 1px solid #a7f3d0;
    color: #065f46;
    border-radius: 8px;
    padding: 8px 12px;
    font-size: 11.5px;
  }
  .issue {
    border-radius: 8px;
    padding: 9px 12px;
    margin-bottom: 8px;
    border: 1px solid #e2e8f0;
    page-break-inside: avoid;
  }
  .sev-critical { background: #fff1f2; border-color: #fecdd3; }
  .sev-warning { background: #fffbeb; border-color: #fde68a; }
  .sev-info { background: #f0f9ff; border-color: #bae6fd; }
  .issue-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
  .issue-title { font-weight: 700; font-size: 12px; color: #0f172a; }
  .badge {
    font-size: 10px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 999px;
    background: #ffffff;
    border: 1px solid #cbd5e1;
    white-space: nowrap;
  }
  .issue-desc { margin: 4px 0 0 0; color: #334155; font-size: 11.5px; }
  .issue-fix { margin: 4px 0 0 0; color: #065f46; font-size: 11.5px; }
  .footer {
    margin-top: 22px;
    padding-top: 10px;
    border-top: 1px solid #e2e8f0;
    text-align: center;
    font-size: 10.5px;
    color: #64748b;
  }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">⚡ SiteSnap — ওয়েবসাইট অডিট রিপোর্ট</div>
      <div class="subtitle">টার্গেট URL: ${escapeHtml(report.finalUrl)}</div>
    </div>
    <div class="meta">
      <div>তারিখ: ${escapeHtml(new Date(report.checkedAt || Date.now()).toLocaleString('bn-BD'))}</div>
      <div>গুরুতর: ${report.counts?.critical || 0} | সতর্কতা: ${report.counts?.warning || 0} | তথ্য: ${report.counts?.info || 0}</div>
    </div>
  </div>

  <div class="score-card">
    <div class="score-circle">
      <div class="score-num">${report.score}</div>
      <div class="score-max">/ 100</div>
    </div>
    <div>
      <div class="grade">${escapeHtml(report.grade?.label)}</div>
      <p class="summary">${escapeHtml(report.summary)}</p>
    </div>
  </div>

  <div class="metrics">
    <div class="metric">
      <div class="metric-label">লোড সময়</div>
      <div class="metric-val">${((report.metrics?.loadTimeMs || 0) / 1000).toFixed(2)}s</div>
    </div>
    <div class="metric">
      <div class="metric-label">মোট রিকোয়েস্ট</div>
      <div class="metric-val">${report.metrics?.totalRequests || 0}</div>
    </div>
    <div class="metric">
      <div class="metric-label">ব্যর্থ ফাইল</div>
      <div class="metric-val">${report.metrics?.failedRequests || 0}</div>
    </div>
    <div class="metric">
      <div class="metric-label">JS/কনসোল এরর</div>
      <div class="metric-val">${report.metrics?.consoleErrors || 0}</div>
    </div>
    <div class="metric">
      <div class="metric-label">ভাঙা লিংক</div>
      <div class="metric-val">${report.metrics?.brokenLinks || 0}</div>
    </div>
  </div>

  ${categoriesHtml}

  <div class="footer">
    Generated by SiteSnap • Developer: Mujahidul Islam (github.com/mujahidul80)
  </div>
</body>
</html>`;

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle' }).catch(() => {});
    const pdfBuffer = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' },
    });
    return pdfBuffer;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}
