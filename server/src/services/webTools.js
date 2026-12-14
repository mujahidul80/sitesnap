import path from 'node:path';
import * as cheerio from 'cheerio';
import { chromium } from 'playwright';
import { safeFetch, validatePublicUrl } from '../utils/ssrf.js';

const TOOL_TIMEOUT_MS = 22000;

const VIEWPORT_MAP = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 375, height: 812 },
};

async function openSafePage(rawUrl, viewportKey = 'desktop') {
  const parsed = await validatePublicUrl(rawUrl);
  const targetUrl = parsed.toString();
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 SiteSnapTools/1.0',
      viewport: VIEWPORT_MAP[viewportKey] || VIEWPORT_MAP.desktop,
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
    await page.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: TOOL_TIMEOUT_MS,
    });
    await page
      .waitForLoadState('networkidle', { timeout: 6000 })
      .catch(() => {});
    await page.waitForTimeout(250);

    return { browser, page, finalUrl: page.url() };
  } catch (err) {
    await browser.close().catch(() => {});
    throw err;
  }
}

/**
 * 1. Screenshot (PNG) or PDF Export
 */
export async function capturePage(rawUrl, options = {}) {
  const format = options.format === 'pdf' ? 'pdf' : 'png';
  const viewport = options.viewport || 'desktop';
  const fullPage = options.fullPage !== false;

  const { browser, page, finalUrl } = await openSafePage(rawUrl, viewport);
  try {
    if (format === 'pdf') {
      const buffer = await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' },
      });
      return { buffer, mime: 'application/pdf', ext: 'pdf', finalUrl };
    }

    const buffer = await page.screenshot({
      type: 'png',
      fullPage,
    });
    return { buffer, mime: 'image/png', ext: 'png', finalUrl };
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * 2. Brand, Color Palette, Fonts & Tech Stack Detector
 */
export async function extractBrandAndTech(rawUrl) {
  const { browser, page, finalUrl } = await openSafePage(rawUrl, 'desktop');
  try {
    const html = await page.content();
    const extracted = await page.evaluate(() => {
      const rgbToHex = (rgb) => {
        const match = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (!match) return null;
        const [, r, g, b] = match.map(Number);
        if (rgb.includes('rgba') && /,\s*0(\.0+)?\)$/.test(rgb)) return null;
        return (
          '#' +
          [r, g, b]
            .map((v) => v.toString(16).padStart(2, '0'))
            .join('')
            .toUpperCase()
        );
      };

      const colorCounts = new Map();
      const fontCounts = new Map();
      const elements = Array.from(document.querySelectorAll('body, header, nav, main, section, h1, h2, h3, p, a, button')).slice(0, 250);

      for (const el of elements) {
        const cs = window.getComputedStyle(el);
        for (const prop of ['color', 'backgroundColor', 'borderTopColor']) {
          const hex = rgbToHex(cs[prop]);
          if (hex) {
            colorCounts.set(hex, (colorCounts.get(hex) || 0) + 1);
          }
        }
        const fam = cs.fontFamily?.split(',')[0]?.replace(/['"]/g, '').trim();
        if (fam) {
          fontCounts.set(fam, (fontCounts.get(fam) || 0) + 1);
        }
      }

      const colors = [...colorCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 16)
        .map(([hex, count]) => ({ hex, count }));

      const fonts = [...fontCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([name, count]) => ({ name, count }));

      const globals = {
        react: Boolean(window.__REACT_DEVTOOLS_GLOBAL_HOOK__ || document.querySelector('[data-reactroot], #__next')),
        nextjs: Boolean(window.__NEXT_DATA__ || document.querySelector('#__next')),
        vue: Boolean(window.__VUE__ || document.querySelector('[data-v-]')),
        nuxt: Boolean(window.__NUXT__ || document.querySelector('#__nuxt')),
        angular: Boolean(window.ng || document.querySelector('[ng-version]')),
        svelte: Boolean(document.querySelector('[class*="svelte-"]')),
        jquery: Boolean(window.jQuery || window.$?.fn?.jquery),
      };

      return { colors, fonts, globals };
    });

    const $ = cheerio.load(html);
    const tech = [];
    const addTech = (name, category) => {
      if (!tech.some((t) => t.name === name)) {
        tech.push({ name, category });
      }
    };

    if (extracted.globals.nextjs) addTech('Next.js', 'Framework');
    else if (extracted.globals.react) addTech('React', 'Framework');
    if (extracted.globals.nuxt) addTech('Nuxt', 'Framework');
    else if (extracted.globals.vue) addTech('Vue.js', 'Framework');
    if (extracted.globals.angular) addTech('Angular', 'Framework');
    if (extracted.globals.svelte) addTech('Svelte', 'Framework');
    if (extracted.globals.jquery) addTech('jQuery', 'Library');

    const generator = ($('meta[name="generator"]').attr('content') || '').toLowerCase();
    if (generator.includes('wordpress') || html.includes('wp-content/')) {
      addTech('WordPress', 'CMS');
    }
    if (html.includes('cdn.shopify.com')) addTech('Shopify', 'E-Commerce');
    if (html.includes('tailwindcss') || /class="[^"]*\b(flex|grid|bg-slate-|text-sm|px-4)\b/.test(html)) {
      addTech('Tailwind CSS', 'CSS');
    }
    if (html.includes('bootstrap') || $('link[href*="bootstrap"]').length > 0) {
      addTech('Bootstrap', 'CSS');
    }
    if ($('link[href*="fonts.googleapis.com"]').length > 0) {
      addTech('Google Fonts', 'Typography');
    }
    if ($('script[src*="googletagmanager"], script[src*="google-analytics"]').length > 0) {
      addTech('Google Analytics / GTM', 'Analytics');
    }

    return {
      finalUrl,
      title: $('title').first().text().trim() || finalUrl,
      colors: extracted.colors,
      fonts: extracted.fonts,
      techStack: tech,
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * 3. Media & SVG Extractor
 */
export async function extractMediaAndSvgs(rawUrl) {
  const { browser, page, finalUrl } = await openSafePage(rawUrl, 'desktop');
  try {
    const data = await page.evaluate((base) => {
      const imageSet = new Set();
      const addImg = (u) => {
        if (!u || u.startsWith('data:') || u.startsWith('blob:')) return;
        try {
          imageSet.add(new URL(u, base).toString());
        } catch {
          // ignore
        }
      };

      document.querySelectorAll('img').forEach((img) => {
        addImg(img.currentSrc || img.getAttribute('src'));
      });
      document.querySelectorAll('video[poster]').forEach((v) => {
        addImg(v.getAttribute('poster'));
      });
      document.querySelectorAll('link[rel*="icon"]').forEach((l) => {
        addImg(l.getAttribute('href'));
      });
      document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]').forEach((m) => {
        addImg(m.getAttribute('content'));
      });

      // Background images
      document.querySelectorAll('*').forEach((el) => {
        const bg = window.getComputedStyle(el).backgroundImage;
        if (bg && bg !== 'none' && bg.includes('url(')) {
          const matches = bg.matchAll(/url\(["']?([^"')]+)["']?\)/g);
          for (const m of matches) {
            addImg(m[1]);
          }
        }
      });

      const svgs = [];
      const seenSvg = new Set();
      document.querySelectorAll('svg').forEach((svg, idx) => {
        const clone = svg.cloneNode(true);
        if (!clone.getAttribute('xmlns')) {
          clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        }
        const serialized = clone.outerHTML;
        if (serialized.length < 30000 && !seenSvg.has(serialized)) {
          seenSvg.add(serialized);
          svgs.push({
            id: `icon-${idx + 1}.svg`,
            code: serialized,
          });
        }
      });

      return {
        images: [...imageSet].slice(0, 120),
        svgs: svgs.slice(0, 60),
      };
    }, finalUrl);

    return {
      finalUrl,
      images: data.images,
      svgs: data.svgs,
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * 4. SEO & Social Share Previewer
 */
export async function extractSeoAndSocial(rawUrl) {
  const { browser, page, finalUrl } = await openSafePage(rawUrl, 'desktop');
  try {
    const html = await page.content();
    const $ = cheerio.load(html);

    const resolveAbs = (u) => {
      if (!u) return '';
      try {
        return new URL(u, finalUrl).toString();
      } catch {
        return u;
      }
    };

    const title = $('title').first().text().trim();
    const description = $('meta[name="description"]').attr('content')?.trim() || '';
    const canonical = $('link[rel="canonical"]').attr('href')?.trim() || '';
    const robots = $('meta[name="robots"]').attr('content')?.trim() || '';
    const favicon = resolveAbs(
      $('link[rel="icon"], link[rel="shortcut icon"]').first().attr('href') || '/favicon.ico'
    );

    const og = {
      title: $('meta[property="og:title"]').attr('content')?.trim() || title,
      description: $('meta[property="og:description"]').attr('content')?.trim() || description,
      image: resolveAbs($('meta[property="og:image"]').attr('content')?.trim() || ''),
      url: $('meta[property="og:url"]').attr('content')?.trim() || finalUrl,
      siteName: $('meta[property="og:site_name"]').attr('content')?.trim() || new URL(finalUrl).hostname,
      type: $('meta[property="og:type"]').attr('content')?.trim() || 'website',
    };

    const twitter = {
      card: $('meta[name="twitter:card"]').attr('content')?.trim() || 'summary_large_image',
      title: $('meta[name="twitter:title"]').attr('content')?.trim() || og.title,
      description: $('meta[name="twitter:description"]').attr('content')?.trim() || og.description,
      image: resolveAbs($('meta[name="twitter:image"]').attr('content')?.trim() || og.image),
    };

    const schemas = [];
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        schemas.push(JSON.parse($(el).html() || '{}'));
      } catch {
        // ignore invalid json-ld
      }
    });

    return {
      finalUrl,
      title,
      description,
      canonical,
      robots,
      favicon,
      og,
      twitter,
      schemas,
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * 5. Sitemap Generator & Broken Link Scanner
 */
export async function scanSitemapAndLinks(rawUrl, maxPages = 40) {
  const parsed = await validatePublicUrl(rawUrl);
  const startUrl = parsed.toString();
  const origin = parsed.origin;
  const limit = Math.min(100, Math.max(5, Number(maxPages) || 40));

  const queue = [startUrl];
  const visited = new Set();
  const healthyPages = [];
  const brokenLinks = [];
  const externalLinks = new Set();

  while (queue.length > 0 && visited.size < limit) {
    const batch = queue.splice(0, 6);
    await Promise.all(
      batch.map(async (currentUrl) => {
        if (visited.has(currentUrl) || visited.size >= limit) return;
        visited.add(currentUrl);

        try {
          const res = await safeFetch(currentUrl, { timeoutMs: 8000 });
          if (res.status >= 400) {
            brokenLinks.push({ url: currentUrl, status: res.status, type: 'internal' });
            return;
          }

          const ct = res.headers.get('content-type') || '';
          if (!ct.includes('text/html')) return;

          healthyPages.push(currentUrl);
          const html = await res.text();
          const $ = cheerio.load(html);

          $('a[href]').each((_, el) => {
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
              const u = new URL(href, currentUrl);
              u.hash = '';
              if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
              const abs = u.toString();
              if (u.origin === origin) {
                const ext = path.posix.extname(u.pathname).toLowerCase();
                if (
                  !ext ||
                  ['.html', '.htm', '.php', '.asp', '.aspx'].includes(ext)
                ) {
                  if (!visited.has(abs) && !queue.includes(abs) && visited.size + queue.length < limit) {
                    queue.push(abs);
                  }
                }
              } else if (externalLinks.size < 25) {
                externalLinks.add(abs);
              }
            } catch {
              // ignore invalid URL
            }
          });
        } catch {
          brokenLinks.push({ url: currentUrl, status: 'Timeout/Error', type: 'internal' });
        }
      })
    );
  }

  // Probe up to 15 external links
  await Promise.all(
    [...externalLinks].slice(0, 15).map(async (extUrl) => {
      try {
        const res = await safeFetch(extUrl, { method: 'HEAD', timeoutMs: 6000 });
        if (res.status >= 400 && res.status !== 405 && res.status !== 403) {
          brokenLinks.push({ url: extUrl, status: res.status, type: 'external' });
        }
      } catch {
        // ignore external timeout
      }
    })
  );

  const today = new Date().toISOString().split('T')[0];
  const xmlLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...healthyPages.map(
      (u) =>
        `  <url>\n    <loc>${u.replace(/&/g, '&amp;')}</loc>\n    <lastmod>${today}</lastmod>\n  </url>`
    ),
    '</urlset>',
  ];

  return {
    origin,
    totalScanned: visited.size,
    healthyCount: healthyPages.length,
    brokenCount: brokenLinks.length,
    healthyPages,
    brokenLinks,
    sitemapXml: xmlLines.join('\n'),
  };
}

/**
 * 6. Webpage to Clean Markdown
 */
export async function extractCleanMarkdown(rawUrl) {
  const { browser, page, finalUrl } = await openSafePage(rawUrl, 'desktop');
  try {
    const html = await page.content();
    const $ = cheerio.load(html);
    const title = $('title').first().text().trim() || finalUrl;

    // Remove noisy non-content elements
    $('script, style, noscript, iframe, nav, footer, aside, svg, form, button').remove();

    const root = $('main').length
      ? $('main').first()
      : $('article').length
        ? $('article').first()
        : $('body');

    const lines = [`# ${title}`, `> Source: ${finalUrl}`, ''];

    const walk = (el) => {
      const tag = (el.tagName || '').toLowerCase();
      if (!tag) return;

      if (/^h[1-6]$/.test(tag)) {
        const level = Number(tag[1]);
        const txt = $(el).text().replace(/\s+/g, ' ').trim();
        if (txt) lines.push(`${'#'.repeat(level)} ${txt}`, '');
        return;
      }

      if (tag === 'p') {
        const txt = $(el).text().replace(/\s+/g, ' ').trim();
        if (txt) lines.push(txt, '');
        return;
      }

      if (tag === 'blockquote') {
        const txt = $(el).text().replace(/\s+/g, ' ').trim();
        if (txt) lines.push(`> ${txt}`, '');
        return;
      }

      if (tag === 'pre') {
        const code = $(el).text().trim();
        if (code) lines.push('```', code, '```', '');
        return;
      }

      if (tag === 'ul' || tag === 'ol') {
        $(el)
          .children('li')
          .each((i, li) => {
            const txt = $(li).text().replace(/\s+/g, ' ').trim();
            if (txt) {
              lines.push(tag === 'ol' ? `${i + 1}. ${txt}` : `- ${txt}`);
            }
          });
        lines.push('');
        return;
      }

      if (tag === 'a') {
        const href = $(el).attr('href');
        const txt = $(el).text().replace(/\s+/g, ' ').trim();
        if (txt && href && !href.startsWith('#') && !href.startsWith('javascript:')) {
          try {
            const abs = new URL(href, finalUrl).toString();
            lines.push(`[${txt}](${abs})`);
          } catch {
            // ignore
          }
        }
        return;
      }

      if (tag === 'img') {
        const src = $(el).attr('src');
        const alt = ($(el).attr('alt') || 'image').trim();
        if (src && !src.startsWith('data:')) {
          try {
            const abs = new URL(src, finalUrl).toString();
            lines.push(`![${alt}](${abs})`, '');
          } catch {
            // ignore
          }
        }
        return;
      }

      $(el)
        .children()
        .each((_, child) => walk(child));
    };

    root.children().each((_, child) => walk(child));

    const markdown = lines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    return {
      finalUrl,
      title,
      markdown,
    };
  } finally {
    await browser.close().catch(() => {});
  }
}
