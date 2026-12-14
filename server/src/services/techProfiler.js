import dns from 'node:dns/promises';
import tls from 'node:tls';
import * as cheerio from 'cheerio';
import { chromium } from 'playwright';
import { safeFetch, validatePublicUrl } from '../utils/ssrf.js';

const TIMEOUT_MS = 22000;

async function getDnsInfo(hostname) {
  const safeResolve = async (fn) => {
    try {
      return await fn();
    } catch {
      return [];
    }
  };

  const [ipv4, ipv6, mx, ns, txt] = await Promise.all([
    safeResolve(() => dns.resolve4(hostname)),
    safeResolve(() => dns.resolve6(hostname)),
    safeResolve(() => dns.resolveMx(hostname)),
    safeResolve(() => dns.resolveNs(hostname)),
    safeResolve(() => dns.resolveTxt(hostname)),
  ]);

  return {
    ipv4,
    ipv6,
    mx: mx
      .sort((a, b) => a.priority - b.priority)
      .map((m) => `${m.exchange} (priority ${m.priority})`),
    ns,
    txt: txt.map((parts) => parts.join('')).slice(0, 12),
  };
}

function getSslInfo(hostname, port = 443) {
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host: hostname, port, servername: hostname, rejectUnauthorized: false },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          const protocol = socket.getProtocol();
          const cipher = socket.getCipher();
          socket.end();

          if (!cert || !cert.subject) {
            return resolve(null);
          }

          const validToMs = cert.valid_to ? Date.parse(cert.valid_to) : null;
          const daysRemaining = validToMs
            ? Math.ceil((validToMs - Date.now()) / (1000 * 60 * 60 * 24))
            : null;

          resolve({
            authorized: socket.authorized,
            subject: cert.subject?.CN || hostname,
            issuer: cert.issuer?.O || cert.issuer?.CN || 'Unknown',
            validFrom: cert.valid_from || null,
            validTo: cert.valid_to || null,
            daysRemaining,
            protocol: protocol || null,
            cipher: cipher?.name || null,
          });
        } catch {
          socket.end();
          resolve(null);
        }
      }
    );

    socket.setTimeout(5000, () => {
      socket.destroy();
      resolve(null);
    });
    socket.on('error', () => resolve(null));
  });
}

export async function profileTechStack(rawUrl) {
  const parsed = await validatePublicUrl(rawUrl);
  const targetUrl = parsed.toString();

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 SiteSnapProfiler/2.0',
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
    const requestUrls = [];
    const resourceStats = { total: 0, scripts: 0, stylesheets: 0, images: 0, fonts: 0, xhr: 0 };

    page.on('request', (req) => {
      requestUrls.push(req.url());
      resourceStats.total += 1;
      const rt = req.resourceType();
      if (rt === 'script') resourceStats.scripts += 1;
      else if (rt === 'stylesheet') resourceStats.stylesheets += 1;
      else if (rt === 'image') resourceStats.images += 1;
      else if (rt === 'font') resourceStats.fonts += 1;
      else if (rt === 'xhr' || rt === 'fetch') resourceStats.xhr += 1;
    });

    const startMs = Date.now();
    const response = await page.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: TIMEOUT_MS,
    });
    const domReadyMs = Date.now() - startMs;

    await page
      .waitForLoadState('networkidle', { timeout: 6000 })
      .catch(() => {});
    const totalLoadMs = Date.now() - startMs;
    await page.waitForTimeout(200);

    const finalUrl = page.url();
    const finalParsed = new URL(finalUrl);
    const status = response ? response.status() : 0;
    const headers = response ? response.headers() : {};
    const cookies = await context.cookies().catch(() => []);
    const html = await page.content();

    const domSignals = await page.evaluate(() => {
      const ngEl = document.querySelector('[ng-version]');
      return {
        react: Boolean(
          window.__REACT_DEVTOOLS_GLOBAL_HOOK__ ||
            document.querySelector('[data-reactroot]') ||
            document.querySelector('#__next')
        ),
        nextjs: Boolean(window.__NEXT_DATA__ || document.querySelector('#__next')),
        nextVersion: window.next?.version || null,
        vue: Boolean(window.__VUE__ || document.querySelector('[data-v-]')),
        nuxt: Boolean(window.__NUXT__ || window.$nuxt || document.querySelector('#__nuxt')),
        angular: Boolean(window.ng || ngEl),
        angularVersion: ngEl?.getAttribute('ng-version') || null,
        svelte: Boolean(document.querySelector('[class*="svelte-"]')),
        astro: Boolean(document.querySelector('astro-island, [data-astro-cid-]')),
        alpine: Boolean(window.Alpine || document.querySelector('[x-data]')),
        htmx: Boolean(window.htmx || document.querySelector('[hx-get], [hx-post]')),
        jquery: Boolean(window.jQuery || window.$?.fn?.jquery),
        jqueryVersion: window.jQuery?.fn?.jquery || window.$?.fn?.jquery || null,
        gsap: Boolean(window.gsap || window.TweenMax),
        threejs: Boolean(window.THREE),
        threeVersion: window.THREE?.REVISION ? `r${window.THREE.REVISION}` : null,
        bootstrap: Boolean(window.bootstrap || document.querySelector('[data-bs-toggle]')),
        tailwindCheck: (() => {
          const all = Array.from(document.querySelectorAll('[class]')).slice(0, 120);
          let hits = 0;
          for (const el of all) {
            const c = el.className;
            if (typeof c === 'string' && /\b(flex|grid|px-\d|py-\d|bg-slate-|bg-gray-|text-sm|rounded-)\b/.test(c)) {
              hits++;
            }
          }
          return hits >= 5;
        })(),
        mui: Boolean(document.querySelector('[class*="MuiBox-"], [class*="MuiButton-"]')),
        chakra: Boolean(document.querySelector('[class*="chakra-"]')),
        antd: Boolean(document.querySelector('[class*="ant-btn"], [class*="ant-layout"]')),
        gtag: Boolean(window.gtag || window.dataLayer),
        fbq: Boolean(window.fbq),
        stripe: Boolean(window.Stripe),
        wordCount: (document.body?.innerText || '').trim().split(/\s+/).filter(Boolean).length,
        linkCount: document.querySelectorAll('a[href]').length,
      };
    });

    await browser.close();
    browser = null;

    // Fetch DNS, SSL, robots.txt & sitemap.xml in parallel
    const [dnsInfo, sslInfo, robotsOk, sitemapOk] = await Promise.all([
      getDnsInfo(finalParsed.hostname),
      finalParsed.protocol === 'https:'
        ? getSslInfo(finalParsed.hostname, Number(finalParsed.port) || 443)
        : Promise.resolve(null),
      safeFetch(`${finalParsed.origin}/robots.txt`, { timeoutMs: 4000 })
        .then((r) => r.ok)
        .catch(() => false),
      safeFetch(`${finalParsed.origin}/sitemap.xml`, { timeoutMs: 4000 })
        .then((r) => r.ok)
        .catch(() => false),
    ]);

    const $ = cheerio.load(html);
    const title = $('title').first().text().trim() || finalUrl;
    const generator = ($('meta[name="generator"]').attr('content') || '').trim();
    const scriptSrcs = $('script[src]')
      .map((_, el) => $(el).attr('src') || '')
      .get()
      .join('\n');
    const linkHrefs = $('link[href]')
      .map((_, el) => $(el).attr('href') || '')
      .get()
      .join('\n');
    const allNet = requestUrls.join('\n');
    const cookieNames = cookies.map((c) => c.name.toLowerCase());

    const detected = [];
    const add = (name, category, confidence, evidence, version = null) => {
      const existing = detected.find((d) => d.name === name);
      if (existing) {
        existing.confidence = Math.max(existing.confidence, confidence);
        if (!existing.evidence.includes(evidence)) {
          existing.evidence.push(evidence);
        }
        if (version && !existing.version) existing.version = version;
        return;
      }
      detected.push({
        name,
        category,
        confidence,
        version,
        evidence: [evidence],
      });
    };

    // --- JavaScript Frameworks ---
    if (domSignals.nextjs || (headers['x-powered-by'] || '').includes('Next.js')) {
      add('Next.js', 'JavaScript Frameworks', 100, 'DOM: #__next / __NEXT_DATA__', domSignals.nextVersion);
      add('React', 'JavaScript Frameworks', 100, 'Implied by Next.js');
    } else if (domSignals.react) {
      add('React', 'JavaScript Frameworks', 95, 'DOM: React root / devtools hook');
    }

    if (domSignals.nuxt) {
      add('Nuxt.js', 'JavaScript Frameworks', 100, 'DOM: #__nuxt / __NUXT__');
      add('Vue.js', 'JavaScript Frameworks', 100, 'Implied by Nuxt.js');
    } else if (domSignals.vue) {
      add('Vue.js', 'JavaScript Frameworks', 95, 'DOM: Vue instance / data-v-*');
    }

    if (domSignals.angular) {
      add('Angular', 'JavaScript Frameworks', 100, 'DOM: ng-version attribute', domSignals.angularVersion);
    }
    if (domSignals.svelte) add('Svelte', 'JavaScript Frameworks', 90, 'DOM: svelte-* classes');
    if (domSignals.astro) add('Astro', 'JavaScript Frameworks', 100, 'DOM: astro-island');
    if (domSignals.alpine) add('Alpine.js', 'JavaScript Frameworks', 95, 'DOM: x-data / window.Alpine');
    if (domSignals.htmx) add('htmx', 'JavaScript Frameworks', 95, 'DOM: hx-get / window.htmx');

    // --- JavaScript Libraries ---
    if (domSignals.jquery) {
      add('jQuery', 'JavaScript Libraries', 100, 'Global: window.jQuery', domSignals.jqueryVersion);
    }
    if (domSignals.gsap) add('GSAP', 'JavaScript Libraries', 95, 'Global: window.gsap');
    if (domSignals.threejs) {
      add('Three.js', 'JavaScript Libraries', 100, 'Global: window.THREE', domSignals.threeVersion);
    }

    // --- UI & CSS Frameworks ---
    if (domSignals.tailwindCheck || linkHrefs.includes('tailwind')) {
      add('Tailwind CSS', 'UI & CSS Frameworks', 90, 'CSS utility class patterns');
    }
    if (domSignals.bootstrap || linkHrefs.includes('bootstrap')) {
      add('Bootstrap', 'UI & CSS Frameworks', 95, 'DOM/Link: Bootstrap');
    }
    if (domSignals.mui) add('Material UI (MUI)', 'UI & CSS Frameworks', 95, 'DOM: Mui* classes');
    if (domSignals.chakra) add('Chakra UI', 'UI & CSS Frameworks', 95, 'DOM: chakra-* classes');
    if (domSignals.antd) add('Ant Design', 'UI & CSS Frameworks', 95, 'DOM: ant-* classes');
    if (linkHrefs.includes('font-awesome') || linkHrefs.includes('fontawesome')) {
      add('Font Awesome', 'Icons & Typography', 100, 'Stylesheet: Font Awesome');
    }
    if (linkHrefs.includes('fonts.googleapis.com') || allNet.includes('fonts.gstatic.com')) {
      add('Google Fonts', 'Icons & Typography', 100, 'Stylesheet: fonts.googleapis.com');
    }

    // --- CMS & E-Commerce ---
    if (
      generator.toLowerCase().includes('wordpress') ||
      html.includes('wp-content/') ||
      cookieNames.some((c) => c.startsWith('wp-'))
    ) {
      const wpVer = generator.match(/WordPress\s+([\d.]+)/i)?.[1] || null;
      add('WordPress', 'CMS & E-Commerce', 100, 'HTML: wp-content / meta generator', wpVer);
      add('PHP', 'Backend & Languages', 90, 'Implied by WordPress');
    }
    if (html.includes('woocommerce')) {
      add('WooCommerce', 'CMS & E-Commerce', 95, 'HTML: woocommerce assets');
    }
    if (
      html.includes('cdn.shopify.com') ||
      headers['x-shopify-stage'] ||
      cookieNames.includes('_shopify_s')
    ) {
      add('Shopify', 'CMS & E-Commerce', 100, 'CDN/Header: cdn.shopify.com');
    }
    if (generator.toLowerCase().includes('webflow') || html.includes('website-files.com')) {
      add('Webflow', 'CMS & E-Commerce', 100, 'HTML/Meta: Webflow');
    }
    if (generator.toLowerCase().includes('wix') || allNet.includes('static.wixstatic.com')) {
      add('Wix', 'CMS & E-Commerce', 100, 'Meta/CDN: Wix');
    }
    if (generator.toLowerCase().includes('ghost')) {
      add('Ghost', 'CMS & E-Commerce', 100, 'Meta generator: Ghost');
    }

    // --- Web Servers, Hosting & CDN ---
    const serverHeader = (headers['server'] || '').toLowerCase();
    if (serverHeader.includes('cloudflare') || headers['cf-ray']) {
      add('Cloudflare', 'Hosting, Servers & CDN', 100, 'Header: cf-ray / server: cloudflare');
    }
    if (headers['x-vercel-id'] || serverHeader.includes('vercel')) {
      add('Vercel', 'Hosting, Servers & CDN', 100, 'Header: x-vercel-id');
    }
    if (headers['x-nf-request-id'] || serverHeader.includes('netlify')) {
      add('Netlify', 'Hosting, Servers & CDN', 100, 'Header: x-nf-request-id');
    }
    if (serverHeader.includes('nginx')) {
      add('Nginx', 'Hosting, Servers & CDN', 100, `Header: server: ${headers['server']}`);
    }
    if (serverHeader.includes('apache')) {
      add('Apache', 'Hosting, Servers & CDN', 100, `Header: server: ${headers['server']}`);
    }
    if (serverHeader.includes('litespeed')) {
      add('LiteSpeed', 'Hosting, Servers & CDN', 100, `Header: server: ${headers['server']}`);
    }
    if (headers['x-amz-cf-id'] || serverHeader.includes('cloudfront')) {
      add('Amazon CloudFront', 'Hosting, Servers & CDN', 100, 'Header: x-amz-cf-id');
    }
    if (serverHeader.includes('github.com')) {
      add('GitHub Pages', 'Hosting, Servers & CDN', 100, 'Header: server: GitHub.com');
    }

    // --- Backend / Languages ---
    const poweredBy = (headers['x-powered-by'] || '').toLowerCase();
    if (poweredBy.includes('express')) {
      add('Express.js', 'Backend & Languages', 100, 'Header: x-powered-by: Express');
      add('Node.js', 'Backend & Languages', 95, 'Implied by Express.js');
    }
    if (poweredBy.includes('php') || cookieNames.includes('phpsessid')) {
      add('PHP', 'Backend & Languages', 100, 'Header/Cookie: PHP');
    }
    if (cookieNames.includes('laravel_session')) {
      add('Laravel', 'Backend & Languages', 100, 'Cookie: laravel_session');
    }
    if (poweredBy.includes('asp.net') || cookieNames.includes('asp.net_sessionid')) {
      add('ASP.NET', 'Backend & Languages', 100, 'Header/Cookie: ASP.NET');
    }

    // --- Analytics, Security & Payments ---
    if (domSignals.gtag || scriptSrcs.includes('googletagmanager.com')) {
      add('Google Tag Manager / GA4', 'Analytics & Marketing', 100, 'Script/Global: gtag / GTM');
    }
    if (domSignals.fbq || scriptSrcs.includes('connect.facebook.net')) {
      add('Meta Pixel', 'Analytics & Marketing', 100, 'Script/Global: fbq');
    }
    if (scriptSrcs.includes('clarity.ms')) {
      add('Microsoft Clarity', 'Analytics & Marketing', 100, 'Script: clarity.ms');
    }
    if (scriptSrcs.includes('hotjar.com')) {
      add('Hotjar', 'Analytics & Marketing', 100, 'Script: hotjar.com');
    }
    if (domSignals.stripe || scriptSrcs.includes('js.stripe.com')) {
      add('Stripe', 'Payments & Security', 100, 'Script/Global: Stripe');
    }
    if (scriptSrcs.includes('recaptcha') || allNet.includes('google.com/recaptcha')) {
      add('Google reCAPTCHA', 'Payments & Security', 100, 'Script: recaptcha');
    }
    if (scriptSrcs.includes('challenges.cloudflare.com/turnstile')) {
      add('Cloudflare Turnstile', 'Payments & Security', 100, 'Script: turnstile');
    }

    const categoryMap = new Map();
    for (const item of detected) {
      if (!categoryMap.has(item.category)) {
        categoryMap.set(item.category, []);
      }
      categoryMap.get(item.category).push(item);
    }

    const categories = [...categoryMap.entries()].map(([name, items]) => ({
      name,
      items: items.sort((a, b) => b.confidence - a.confidence),
    }));

    // Third-party domains contacted
    const thirdPartyDomains = [
      ...new Set(
        requestUrls
          .map((u) => {
            try {
              const h = new URL(u).hostname;
              return h !== finalParsed.hostname ? h : null;
            } catch {
              return null;
            }
          })
          .filter(Boolean)
      ),
    ].sort();

    // SEO & Meta
    const seo = {
      title,
      description: $('meta[name="description"]').attr('content')?.trim() || '',
      canonical: $('link[rel="canonical"]').attr('href')?.trim() || '',
      robots: $('meta[name="robots"]').attr('content')?.trim() || '',
      lang: $('html').attr('lang') || '',
      viewport: $('meta[name="viewport"]').attr('content')?.trim() || '',
      charset: $('meta[charset]').attr('charset') || '',
      generator: generator || '',
      ogTitle: $('meta[property="og:title"]').attr('content')?.trim() || '',
      ogImage: $('meta[property="og:image"]').attr('content')?.trim() || '',
      robotsTxt: robotsOk,
      sitemapXml: sitemapOk,
    };

    // Security headers audit
    const security = {
      https: finalParsed.protocol === 'https:',
      hsts: Boolean(headers['strict-transport-security']),
      csp: Boolean(headers['content-security-policy']),
      xFrameOptions: Boolean(headers['x-frame-options']),
      xContentTypeOptions: Boolean(headers['x-content-type-options']),
      referrerPolicy: Boolean(headers['referrer-policy']),
    };

    return {
      finalUrl,
      hostname: finalParsed.hostname,
      title,
      status,
      totalDetected: detected.length,
      categoryCount: categories.length,
      categories,
      technologies: detected,
      performance: {
        domReadyMs,
        totalLoadMs,
        htmlSizeBytes: Buffer.byteLength(html, 'utf8'),
        wordCount: domSignals.wordCount,
        linkCount: domSignals.linkCount,
        resources: resourceStats,
      },
      dns: dnsInfo,
      ssl: sslInfo,
      seo,
      security,
      cookies: cookies.map((c) => ({
        name: c.name,
        domain: c.domain,
        httpOnly: c.httpOnly,
        secure: c.secure,
        sameSite: c.sameSite,
      })),
      thirdPartyDomains,
      headers,
      checkedAt: new Date().toISOString(),
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}
