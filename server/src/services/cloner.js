import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { chromium } from 'playwright';
import { RobotsChecker } from '../utils/robots.js';
import { safeFetch, validatePublicUrl } from '../utils/ssrf.js';
import { addJobWarning, buildFileTree, updateJob } from './jobManager.js';

const MAX_ASSET_BYTES = 15 * 1024 * 1024; // 15 MB per asset
const PAGE_TIMEOUT_MS = 25000;
const ASSET_CONCURRENCY = 6;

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
    // Normalize trailing slash on non-root paths? Keep as-is except empty pathname -> /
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

  /**
   * Downloads an asset (if not already downloaded), recursively processes CSS
   * @import and url() references, and returns its localPath or null on failure.
   */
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
        const res = await safeFetch(canonical, { timeoutMs: 15000 });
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

  /**
   * Finds @import and url(...) in CSS text, downloads referenced assets,
   * and rewrites paths relative to ownerLocalPath.
   */
  async function processCssText(cssText, baseUrl, ownerLocalPath, cssDepth = 0) {
    // 1. Handle @import "..." or @import url(...)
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

    // 2. Handle url(...)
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

    // 1. Validate root URL (SSRF check)
    const parsedStart = await validatePublicUrl(startUrl);
    const normalizedStart = normalizePageUrl(parsedStart.toString());

    // 2. Check robots.txt for root URL
    const rootRobots = await robots.isAllowed(normalizedStart);
    if (!rootRobots.allowed) {
      throw new Error(
        `${rootRobots.reason} Respecting robots.txt — cloning aborted.`
      );
    }

    // Prepare output directories
    await fs.mkdir(outputDir, { recursive: true });
    for (const dir of ['pages', 'css', 'js', 'images', 'fonts']) {
      await fs.mkdir(path.join(outputDir, dir), { recursive: true });
    }

    updateJob(jobId, { step: 'Launching headless browser...' });
    browser = await chromium.launch({ headless: true });

    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 SiteCloner/1.0',
      viewport: { width: 1440, height: 900 },
    });

    // Block SSRF targets inside Playwright requests
    await context.route('**/*', async (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith('http://') || reqUrl.startsWith('https://')) {
        const safe = await isHostSafe(reqUrl);
        if (!safe) {
          return route.abort('blockedbyclient');
        }
      }
      return route.continue();
    });

    const queue = [{ url: normalizedStart, depth: 1 }];
    const visited = new Set();
    const enqueued = new Set([normalizedStart]);
    const usedPagePaths = new Set(['index.html']);
    const crawledPages = []; // { url, localPath, title, html }
    const pageUrlToLocalPath = new Map();

    while (queue.length > 0 && crawledPages.length < maxPages) {
      const item = queue.shift();
      if (visited.has(item.url)) continue;
      visited.add(item.url);

      // Check robots.txt for sub-pages
      if (crawledPages.length > 0) {
        const check = await robots.isAllowed(item.url);
        if (!check.allowed) {
          addJobWarning(jobId, check.reason);
          continue;
        }
      }

      const pageNum = crawledPages.length + 1;
      updateJob(jobId, {
        step: `Fetching page ${pageNum}/${maxPages}: ${item.url}`,
        currentPage: pageNum,
        totalPages: Math.min(maxPages, crawledPages.length + queue.length + 1),
      });

      const page = await context.newPage();
      let renderedHtml = '';
      let finalUrl = item.url;
      let pageTitle = '';

      try {
        try {
          await page.goto(item.url, {
            waitUntil: 'networkidle',
            timeout: PAGE_TIMEOUT_MS,
          });
        } catch (navErr) {
          // If networkidle timed out, check if DOM loaded anyway
          const hasBody = await page
            .evaluate(() => Boolean(document.body && document.body.innerHTML.trim()))
            .catch(() => false);
          if (!hasBody) {
            throw navErr;
          }
          addJobWarning(
            jobId,
            `Page "${item.url}" did not reach full network idle; captured after initial render.`
          );
        }

        finalUrl = page.url();
        if (!(await isHostSafe(finalUrl))) {
          throw new Error(`Redirected to blocked internal address: ${finalUrl}`);
        }

        // Small settle wait for late-hydrating SPAs
        await page.waitForTimeout(400);
        renderedHtml = await page.content();
        pageTitle = (await page.title()) || new URL(finalUrl).pathname || 'Untitled';
      } catch (pageErr) {
        if (crawledPages.length === 0) {
          throw new Error(`Failed to load ${item.url}: ${pageErr.message}`);
        }
        addJobWarning(jobId, `Skipped "${item.url}": ${pageErr.message}`);
        await page.close().catch(() => {});
        continue;
      }

      await page.close().catch(() => {});

      const isRoot = crawledPages.length === 0;
      const localPath = makePageLocalPath(item.url, isRoot, usedPagePaths);
      pageUrlToLocalPath.set(item.url, localPath);
      const normFinal = normalizePageUrl(finalUrl);
      if (normFinal) {
        pageUrlToLocalPath.set(normFinal, localPath);
      }

      const $ = cheerio.load(renderedHtml);

      // Remove <base> tag so relative paths resolve locally
      $('base').remove();

      // Discover internal links if depth < maxDepth
      if (item.depth < maxDepth) {
        $('a[href]').each((_, el) => {
          const href = $(el).attr('href');
          if (isSkippableRef(href)) return;
          const nextUrl = normalizePageUrl(href, finalUrl);
          if (!nextUrl) return;
          if (enqueued.has(nextUrl)) return;

          const nextHost = new URL(nextUrl).hostname.toLowerCase();
          const startHost = parsedStart.hostname.toLowerCase();
          if (sameDomainOnly && nextHost !== startHost) return;

          // Skip obvious non-HTML binary links
          const ext = path.posix.extname(new URL(nextUrl).pathname).toLowerCase();
          if (
            ext &&
            !['.html', '.htm', '.php', '.asp', '.aspx', '.jsp', ''].includes(ext)
          ) {
            return;
          }

          enqueued.add(nextUrl);
          queue.push({ url: nextUrl, depth: item.depth + 1 });
        });
      }

      // Collect & download assets for this page
      updateJob(jobId, {
        step: `Downloading assets for page ${pageNum}...`,
      });

      const assetTasks = [];

      // Stylesheets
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

      // Icons / Favicons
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

      // Preload fonts/styles/scripts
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

      // Scripts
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

      // Images, sources, video posters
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

      // Inline <style> blocks
      $('style').each((_, el) => {
        const cssContent = $(el).html();
        if (!cssContent || !cssContent.trim()) return;
        assetTasks.push(async () => {
          const rewritten = await processCssText(cssContent, finalUrl, localPath, 0);
          $(el).html(rewritten);
        });
      });

      // Inline style="..." attributes
      $('[style]').each((_, el) => {
        const styleVal = $(el).attr('style');
        if (!styleVal || !styleVal.includes('url(')) return;
        assetTasks.push(async () => {
          const rewritten = await processCssText(styleVal, finalUrl, localPath, 0);
          $(el).attr('style', rewritten);
        });
      });

      await mapWithConcurrency(assetTasks, ASSET_CONCURRENCY, (task) => task());

      crawledPages.push({
        url: item.url,
        finalUrl,
        localPath,
        title: pageTitle,
        $,
      });

      updateJob(jobId, {
        pages: crawledPages.map((p) => ({
          url: p.url,
          localPath: p.localPath,
          title: p.title,
        })),
      });
    }

    // Final pass: rewrite <a href> links to local pages and write HTML files
    updateJob(jobId, { step: 'Rewriting internal links and saving HTML...' });
    for (const p of crawledPages) {
      p.$('a[href]').each((_, el) => {
        const href = p.$(el).attr('href');
        if (isSkippableRef(href)) return;
        const targetNorm = normalizePageUrl(href, p.finalUrl);
        if (targetNorm && pageUrlToLocalPath.has(targetNorm)) {
          const targetLocal = pageUrlToLocalPath.get(targetNorm);
          p.$(el).attr('href', getRelativePath(p.localPath, targetLocal));
        }
      });

      await writeLocalFile(p.localPath, p.$.html());
    }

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
