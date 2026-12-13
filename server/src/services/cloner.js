import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { chromium } from 'playwright';
import { RobotsChecker } from '../utils/robots.js';
import { safeFetch, validatePublicUrl } from '../utils/ssrf.js';
import { addJobWarning, buildFileTree, updateJob } from './jobManager.js';

const MAX_ASSET_BYTES = 15 * 1024 * 1024; // 15 MB per asset
const PAGE_TIMEOUT_MS = 18000;
const NETWORK_IDLE_WAIT_MS = 6000;
const PAGE_CONCURRENCY = 5;
const ASSET_CONCURRENCY = 10;

const MIME_TO_EXT = {
  'text/css': '.css',
  'application/javascript': '.js',
  'text/javascript': '.js',
  'application/x-javascript': '.js',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
  'image/avif': '.avif',
  'font/woff2': '.woff2',
  'font/woff': '.woff',
  'font/ttf': '.ttf',
  'font/otf': '.otf',
  'application/font-woff': '.woff',
  'application/font-woff2': '.woff2',
  'application/vnd.ms-fontobject': '.eot',
  'application/json': '.json',
};

const FONT_EXTS = new Set(['.woff2', '.woff', '.ttf', '.otf', '.eot']);
const IMAGE_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.avif',
  '.bmp',
]);

function shortHash(input) {
  return crypto.createHash('sha1').update(input).digest('hex').slice(0, 8);
}

function normalizePageUrl(rawUrl, baseUrl) {
  try {
    const u = new URL(rawUrl, baseUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    if (!u.pathname) u.pathname = '/';
    return u.toString();
  } catch {
    return null;
  }
}

function getRelativePath(fromLocalPath, toLocalPath) {
  const fromDir = path.posix.dirname(fromLocalPath);
  const rel = path.posix.relative(fromDir, toLocalPath);
  return rel || path.posix.basename(toLocalPath);
}

function sanitizeFilename(name, fallback = 'file') {
  const cleaned = name
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return (cleaned || fallback).slice(0, 60);
}

function makePageLocalPath(pageUrl, isRoot, usedPaths) {
  if (isRoot) return 'index.html';
  const parsed = new URL(pageUrl);
  let slug = parsed.pathname
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.html?$/i, '')
    .replace(/\//g, '-');
  if (!slug) slug = 'page';
  slug = sanitizeFilename(slug, 'page');
  if (parsed.search) {
    slug = `${slug}-${shortHash(parsed.search)}`;
  }

  let candidate = `pages/${slug}.html`;
  if (usedPaths.has(candidate)) {
    candidate = `pages/${slug}-${shortHash(pageUrl)}.html`;
  }
  usedPaths.add(candidate);
  return candidate;
}

function resolveAssetFolderAndExt(assetUrl, contentType, hintType) {
  const parsed = new URL(assetUrl);
  let ext = path.posix.extname(parsed.pathname).toLowerCase();
  if (ext && ext.length > 8) ext = '';

  const cleanMime = (contentType || '').split(';')[0].trim().toLowerCase();
  if (!ext && MIME_TO_EXT[cleanMime]) {
    ext = MIME_TO_EXT[cleanMime];
  }

  if (hintType === 'css' || ext === '.css' || cleanMime === 'text/css') {
    return { folder: 'css', ext: ext || '.css' };
  }
  if (
    hintType === 'js' ||
    ext === '.js' ||
    ext === '.mjs' ||
    cleanMime.includes('javascript')
  ) {
    return { folder: 'js', ext: ext || '.js' };
  }
  if (
    hintType === 'font' ||
    FONT_EXTS.has(ext) ||
    cleanMime.startsWith('font/')
  ) {
    return { folder: 'fonts', ext: ext || '.woff2' };
  }
  if (
    hintType === 'image' ||
    IMAGE_EXTS.has(ext) ||
    cleanMime.startsWith('image/')
  ) {
    return { folder: 'images', ext: ext || '.png' };
  }

  return { folder: 'images', ext: ext || '.bin' };
}

function isSkippableRef(ref) {
  if (!ref) return true;
  const trimmed = ref.trim();
  return (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:')
  );
}

/**
 * Fetches sitemap.xml (and nested sitemaps up to 1 level) to discover deep URLs fast.
 */
async function discoverSitemapUrls(origin, maxUrls) {
  const discovered = [];
  const seen = new Set();

  async function parseSitemap(sitemapUrl, depth = 0) {
    if (discovered.length >= maxUrls || depth > 1) return;
    try {
      const res = await safeFetch(sitemapUrl, { timeoutMs: 6000 });
      if (!res.ok) return;
      const xml = await res.text();
      const $ = cheerio.load(xml, { xmlMode: true });

      const subSitemaps = [];
      $('sitemap > loc').each((_, el) => {
        const loc = $(el).text().trim();
        if (loc) subSitemaps.push(loc);
      });

      $('url > loc').each((_, el) => {
        if (discovered.length >= maxUrls) return false;
        const loc = $(el).text().trim();
        if (loc && !seen.has(loc)) {
          seen.add(loc);
          discovered.push(loc);
        }
      });

      for (const sub of subSitemaps.slice(0, 10)) {
        if (discovered.length >= maxUrls) break;
        await parseSitemap(sub, depth + 1);
      }
    } catch {
      // Sitemap optional; ignore errors
    }
  }

  await parseSitemap(`${origin}/sitemap.xml`, 0);
  return discovered;
}

/**
 * Simple concurrency limiter for asset downloads.
 */
async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await fn(items[current], current);
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}

export async function runCloneJob(job) {
  const { jobId, url: startUrl, depth: maxDepth, maxPages, sameDomainOnly, outputDir } = job;
  const robots = new RobotsChecker();
  const validatedHosts = new Map();

  // Asset caches: assetUrl -> localPath (e.g. "css/main-1a2b3c4d.css")
  const assetMap = new Map();
  const pendingAssets = new Map();
  let assetCount = 0;

  async function isHostSafe(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const key = parsed.hostname.toLowerCase();
      if (validatedHosts.has(key)) {
        return validatedHosts.get(key);
      }
      await validatePublicUrl(rawUrl);
      validatedHosts.set(key, true);
      return true;
    } catch {
      try {
        const key = new URL(rawUrl).hostname.toLowerCase();
        validatedHosts.set(key, false);
      } catch {
        // ignore
      }
      return false;
    }
  }

  async function writeLocalFile(localPath, content) {
    const fullPath = path.join(outputDir, localPath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content);
  }

  async function downloadAsset(rawUrl, hintType = 'auto', cssDepth = 0) {
    let canonical;
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      canonical = u.toString();
    } catch {
      return null;
    }

    if (assetMap.has(canonical)) {
      return assetMap.get(canonical);
    }
    if (pendingAssets.has(canonical)) {
      return pendingAssets.get(canonical);
    }

    const promise = (async () => {
      try {
        const res = await safeFetch(canonical, { timeoutMs: 12000 });
        if (!res.ok) return null;

        const contentLength = Number(res.headers.get('content-length') || 0);
        if (contentLength > MAX_ASSET_BYTES) return null;

        const contentType = res.headers.get('content-type') || '';
        const { folder, ext } = resolveAssetFolderAndExt(
          canonical,
          contentType,
          hintType
        );

        const parsedUrl = new URL(canonical);
        const rawBase = path.posix.basename(parsedUrl.pathname, path.posix.extname(parsedUrl.pathname));
        const safeBase = sanitizeFilename(rawBase || 'asset', 'asset');
        const localPath = `${folder}/${safeBase}-${shortHash(canonical)}${ext}`;

        const arrayBuf = await res.arrayBuffer();
        if (arrayBuf.byteLength > MAX_ASSET_BYTES) return null;

        let dataToWrite = Buffer.from(arrayBuf);
        if (folder === 'css' && cssDepth < 4) {
          const cssText = dataToWrite.toString('utf8');
          const rewrittenCss = await processCssText(
            cssText,
            canonical,
            localPath,
            cssDepth + 1
          );
          dataToWrite = Buffer.from(rewrittenCss, 'utf8');
        }

        await writeLocalFile(localPath, dataToWrite);
        assetMap.set(canonical, localPath);
        assetCount += 1;
        updateJob(jobId, { assetsDownloaded: assetCount });
        return localPath;
      } catch {
        return null;
      } finally {
        pendingAssets.delete(canonical);
      }
    })();

    pendingAssets.set(canonical, promise);
    return promise;
  }

  async function processCssText(cssText, baseUrl, ownerLocalPath, cssDepth = 0) {
    const importRegex = /@import\s+(?:url\(\s*(['"]?)([^)'"]+)\1\s*\)|(['"])([^'"]+)\3)([^;]*);/gi;
    const importMatches = [...cssText.matchAll(importRegex)];
    const importReplacements = new Map();

    await mapWithConcurrency(importMatches, ASSET_CONCURRENCY, async (m) => {
      const ref = (m[2] || m[4] || '').trim();
      if (isSkippableRef(ref)) return;
      try {
        const absUrl = new URL(ref, baseUrl).toString();
        const localPath = await downloadAsset(absUrl, 'css', cssDepth);
        if (localPath) {
          const rel = getRelativePath(ownerLocalPath, localPath);
          const media = m[5] || '';
          importReplacements.set(m[0], `@import url("${rel}")${media};`);
        }
      } catch {
        // ignore invalid URL
      }
    });

    let updated = cssText;
    for (const [orig, repl] of importReplacements.entries()) {
      updated = updated.split(orig).join(repl);
    }

    const urlRegex = /url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi;
    const urlMatches = [...updated.matchAll(urlRegex)];
    const urlReplacements = new Map();

    await mapWithConcurrency(urlMatches, ASSET_CONCURRENCY, async (m) => {
      const ref = (m[2] || '').trim();
      if (isSkippableRef(ref)) return;
      try {
        const absUrl = new URL(ref, baseUrl).toString();
        const ext = path.posix.extname(new URL(absUrl).pathname).toLowerCase();
        const hint = FONT_EXTS.has(ext) ? 'font' : 'image';
        const localPath = await downloadAsset(absUrl, hint, cssDepth);
        if (localPath) {
          const rel = getRelativePath(ownerLocalPath, localPath);
          urlReplacements.set(m[0], `url("${rel}")`);
        }
      } catch {
        // ignore invalid URL
      }
    });

    for (const [orig, repl] of urlReplacements.entries()) {
      updated = updated.split(orig).join(repl);
    }

    return updated;
  }

  let browser;
  try {
    updateJob(jobId, {
      status: 'running',
      step: 'Validating target URL and checking robots.txt...',
    });

    const parsedStart = await validatePublicUrl(startUrl);
    const normalizedStart = normalizePageUrl(parsedStart.toString());
    const startHost = parsedStart.hostname.toLowerCase();

    const rootRobots = await robots.isAllowed(normalizedStart);
    if (!rootRobots.allowed) {
      throw new Error(
        `${rootRobots.reason} Respecting robots.txt — cloning aborted.`
      );
    }

    await fs.mkdir(outputDir, { recursive: true });
    for (const dir of ['pages', 'css', 'js', 'images', 'fonts']) {
      await fs.mkdir(path.join(outputDir, dir), { recursive: true });
    }

    updateJob(jobId, { step: 'Launching headless browser...' });
    browser = await chromium.launch({ headless: true });

    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 SiteSnap/1.0',
      viewport: { width: 1440, height: 900 },
    });

    // Block SSRF targets and heavy media streams inside Playwright
    await context.route('**/*', async (route) => {
      const req = route.request();
      const reqUrl = req.url();
      if (req.resourceType() === 'media') {
        return route.abort();
      }
      if (reqUrl.startsWith('http://') || reqUrl.startsWith('https://')) {
        const safe = await isHostSafe(reqUrl);
        if (!safe) {
          return route.abort('blockedbyclient');
        }
      }
      return route.continue();
    });

    const queue = [{ url: normalizedStart, depth: 1 }];
    const enqueued = new Set([normalizedStart]);
    const usedPagePaths = new Set(['index.html']);
    const crawledPages = []; // lightweight metadata: { url, finalUrl, localPath, title }
    const pageUrlToLocalPath = new Map();
    let activeWorkers = 0;
    let fatalRootError = null;

    function maybeEnqueueLink(rawHref, baseUrl, nextDepth) {
      if (enqueued.size >= maxPages * 3) return; // cap queue growth on huge sites
      if (isSkippableRef(rawHref)) return;
      const nextUrl = normalizePageUrl(rawHref, baseUrl);
      if (!nextUrl || enqueued.has(nextUrl)) return;

      const nextHost = new URL(nextUrl).hostname.toLowerCase();
      if (sameDomainOnly && nextHost !== startHost) return;

      const ext = path.posix.extname(new URL(nextUrl).pathname).toLowerCase();
      if (
        ext &&
        !['.html', '.htm', '.php', '.asp', '.aspx', '.jsp', ''].includes(ext)
      ) {
        return;
      }

      enqueued.add(nextUrl);
      queue.push({ url: nextUrl, depth: nextDepth });
    }

    // Seed from sitemap.xml on deeper crawls so large sites are discovered fast
    if (maxDepth >= 3 && maxPages > 10) {
      updateJob(jobId, { step: 'Checking sitemap.xml for additional pages...' });
      const sitemapUrls = await discoverSitemapUrls(parsedStart.origin, maxPages);
      for (const sUrl of sitemapUrls) {
        maybeEnqueueLink(sUrl, parsedStart.origin, 2);
      }
    }

    async function processPageItem(item, isRootPage) {
      if (crawledPages.length >= maxPages) return;

      if (!isRootPage) {
        const check = await robots.isAllowed(item.url);
        if (!check.allowed) {
          addJobWarning(jobId, check.reason);
          return;
        }
      }

      const page = await context.newPage();
      let renderedHtml = '';
      let finalUrl = item.url;
      let pageTitle = '';

      try {
        await page.goto(item.url, {
          waitUntil: 'domcontentloaded',
          timeout: PAGE_TIMEOUT_MS,
        });
        await page
          .waitForLoadState('networkidle', { timeout: NETWORK_IDLE_WAIT_MS })
          .catch(() => {});

        finalUrl = page.url();
        if (!(await isHostSafe(finalUrl))) {
          throw new Error(`Redirected to blocked internal address: ${finalUrl}`);
        }

        await page.waitForTimeout(150);
        renderedHtml = await page.content();
        pageTitle =
          (await page.title()) || new URL(finalUrl).pathname || 'Untitled';
      } catch (pageErr) {
        await page.close().catch(() => {});
        if (isRootPage) {
          fatalRootError = new Error(
            `Failed to load ${item.url}: ${pageErr.message}`
          );
          return;
        }
        addJobWarning(jobId, `Skipped "${item.url}": ${pageErr.message}`);
        return;
      }

      await page.close().catch(() => {});

      if (crawledPages.length >= maxPages) return;

      // Reserve slot & localPath synchronously
      const localPath = makePageLocalPath(item.url, isRootPage, usedPagePaths);
      const pageMeta = {
        url: item.url,
        finalUrl,
        localPath,
        title: pageTitle,
      };
      crawledPages.push(pageMeta);
      pageUrlToLocalPath.set(item.url, localPath);
      const normFinal = normalizePageUrl(finalUrl);
      if (normFinal) {
        pageUrlToLocalPath.set(normFinal, localPath);
      }

      updateJob(jobId, {
        step: `Crawling (${crawledPages.length}/${maxPages}): ${item.url}`,
        currentPage: crawledPages.length,
        totalPages: Math.min(maxPages, crawledPages.length + queue.length),
      });

      const $ = cheerio.load(renderedHtml);
      $('base').remove();

      if (item.depth < maxDepth) {
        $('a[href]').each((_, el) => {
          maybeEnqueueLink($(el).attr('href'), finalUrl, item.depth + 1);
        });
      }

      const assetTasks = [];

      $('link[rel="stylesheet"][href]').each((_, el) => {
        const href = $(el).attr('href');
        if (isSkippableRef(href)) return;
        assetTasks.push(async () => {
          const abs = new URL(href, finalUrl).toString();
          const assetLocal = await downloadAsset(abs, 'css');
          if (assetLocal) {
            $(el).attr('href', getRelativePath(localPath, assetLocal));
            $(el).removeAttr('integrity').removeAttr('crossorigin');
          }
        });
      });

      $('link[rel*="icon"][href]').each((_, el) => {
        const href = $(el).attr('href');
        if (isSkippableRef(href)) return;
        assetTasks.push(async () => {
          const abs = new URL(href, finalUrl).toString();
          const assetLocal = await downloadAsset(abs, 'image');
          if (assetLocal) {
            $(el).attr('href', getRelativePath(localPath, assetLocal));
          }
        });
      });

      $('link[rel="preload"][href]').each((_, el) => {
        const href = $(el).attr('href');
        const asAttr = ($(el).attr('as') || '').toLowerCase();
        if (isSkippableRef(href)) return;
        const hint =
          asAttr === 'style'
            ? 'css'
            : asAttr === 'script'
              ? 'js'
              : asAttr === 'font'
                ? 'font'
                : 'image';
        assetTasks.push(async () => {
          const abs = new URL(href, finalUrl).toString();
          const assetLocal = await downloadAsset(abs, hint);
          if (assetLocal) {
            $(el).attr('href', getRelativePath(localPath, assetLocal));
            $(el).removeAttr('integrity').removeAttr('crossorigin');
          }
        });
      });

      $('script[src]').each((_, el) => {
        const src = $(el).attr('src');
        if (isSkippableRef(src)) return;
        assetTasks.push(async () => {
          const abs = new URL(src, finalUrl).toString();
          const assetLocal = await downloadAsset(abs, 'js');
          if (assetLocal) {
            $(el).attr('src', getRelativePath(localPath, assetLocal));
            $(el).removeAttr('integrity').removeAttr('crossorigin');
          }
        });
      });

      $('img[src], source[src]').each((_, el) => {
        const src = $(el).attr('src');
        if (isSkippableRef(src)) return;
        assetTasks.push(async () => {
          const abs = new URL(src, finalUrl).toString();
          const assetLocal = await downloadAsset(abs, 'image');
          if (assetLocal) {
            $(el).attr('src', getRelativePath(localPath, assetLocal));
          }
        });
      });

      $('img[srcset], source[srcset]').each((_, el) => {
        const srcset = $(el).attr('srcset');
        if (!srcset) return;
        assetTasks.push(async () => {
          const parts = srcset.split(',').map((p) => p.trim()).filter(Boolean);
          const rewrittenParts = await Promise.all(
            parts.map(async (part) => {
              const [urlPart, ...descriptors] = part.split(/\s+/);
              if (isSkippableRef(urlPart)) return part;
              try {
                const abs = new URL(urlPart, finalUrl).toString();
                const assetLocal = await downloadAsset(abs, 'image');
                if (assetLocal) {
                  return [getRelativePath(localPath, assetLocal), ...descriptors].join(' ');
                }
              } catch {
                // keep original
              }
              return part;
            })
          );
          $(el).attr('srcset', rewrittenParts.join(', '));
        });
      });

      $('video[poster]').each((_, el) => {
        const poster = $(el).attr('poster');
        if (isSkippableRef(poster)) return;
        assetTasks.push(async () => {
          const abs = new URL(poster, finalUrl).toString();
          const assetLocal = await downloadAsset(abs, 'image');
          if (assetLocal) {
            $(el).attr('poster', getRelativePath(localPath, assetLocal));
          }
        });
      });

      $('style').each((_, el) => {
        const cssContent = $(el).html();
        if (!cssContent || !cssContent.trim()) return;
        assetTasks.push(async () => {
          const rewritten = await processCssText(cssContent, finalUrl, localPath, 0);
          $(el).html(rewritten);
        });
      });

      $('[style]').each((_, el) => {
        const styleVal = $(el).attr('style');
        if (!styleVal || !styleVal.includes('url(')) return;
        assetTasks.push(async () => {
          const rewritten = await processCssText(styleVal, finalUrl, localPath, 0);
          $(el).attr('style', rewritten);
        });
      });

      await mapWithConcurrency(assetTasks, ASSET_CONCURRENCY, (task) => task());

      // Write HTML to disk immediately so Cheerio DOM can be garbage-collected
      await writeLocalFile(localPath, $.html());

      updateJob(jobId, {
        pages: crawledPages.map((p) => ({
          url: p.url,
          localPath: p.localPath,
          title: p.title,
        })),
      });
    }

    // 1. Process root page first so we discover initial links & fail fast if unreachable
    const rootItem = queue.shift();
    await processPageItem(rootItem, true);
    if (fatalRootError) {
      throw fatalRootError;
    }

    // 2. Process remaining pages concurrently with PAGE_CONCURRENCY workers
    async function crawlWorker() {
      while (queue.length > 0 && crawledPages.length < maxPages) {
        const nextItem = queue.shift();
        if (!nextItem) break;
        activeWorkers += 1;
        try {
          await processPageItem(nextItem, false);
        } finally {
          activeWorkers -= 1;
        }
      }
    }

    // Keep spawning workers while queue refills from discovered links
    while (queue.length > 0 && crawledPages.length < maxPages) {
      const batchWorkers = Array.from(
        { length: Math.min(PAGE_CONCURRENCY, queue.length) },
        () => crawlWorker()
      );
      await Promise.all(batchWorkers);
    }

    // Close browser early to free RAM before link-rewriting & file tree build
    await browser.close().catch(() => {});
    browser = null;

    // 3. Final pass: rewrite <a href> links across all saved HTML files (streaming one by one)
    updateJob(jobId, {
      step: `Rewriting internal links across ${crawledPages.length} page(s)...`,
    });

    await mapWithConcurrency(crawledPages, 8, async (p) => {
      const fullPath = path.join(outputDir, p.localPath);
      const html = await fs.readFile(fullPath, 'utf8');
      const $ = cheerio.load(html);
      let changed = false;

      $('a[href]').each((_, el) => {
        const href = $(el).attr('href');
        if (isSkippableRef(href)) return;
        const targetNorm = normalizePageUrl(href, p.finalUrl);
        if (targetNorm && pageUrlToLocalPath.has(targetNorm)) {
          const targetLocal = pageUrlToLocalPath.get(targetNorm);
          $(el).attr('href', getRelativePath(p.localPath, targetLocal));
          changed = true;
        }
      });

      if (changed) {
        await fs.writeFile(fullPath, $.html(), 'utf8');
      }
    });

    const fileTree = await buildFileTree(outputDir);
    updateJob(jobId, {
      status: 'completed',
      step: `Completed: ${crawledPages.length} page(s) and ${assetCount} asset(s) cloned.`,
      totalPages: crawledPages.length,
      fileTree,
    });
  } catch (err) {
    updateJob(jobId, {
      status: 'error',
      step: 'Clone failed',
      error: err.message || 'An unexpected error occurred while cloning.',
    });
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}
