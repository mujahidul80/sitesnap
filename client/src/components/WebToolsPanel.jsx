import {
  AlertTriangle,
  Camera,
  Check,
  Copy,
  Download,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Map as MapIcon,
  Palette,
  Search,
} from 'lucide-react';
import { useEffect, useState } from 'react';

const TOOL_META = {
  capture: {
    title: 'Full-Page Screenshot & PDF Exporter',
    desc: 'Capture Desktop, Tablet, or Mobile screenshots (PNG) or export any webpage as an A4 PDF.',
    button: 'Capture Page',
    icon: Camera,
  },
  brand: {
    title: 'Brand, Color & Font Extractor',
    desc: 'Detect frameworks/CMS tech stack, extract color palette (HEX), and list typography fonts.',
    button: 'Analyze Brand',
    icon: Palette,
  },
  media: {
    title: 'Media & SVG Extractor',
    desc: 'Extract all images, icons, and inline SVGs from a page and download them in one ZIP.',
    button: 'Extract Media',
    icon: ImageIcon,
  },
  seo: {
    title: 'SEO & Social Share Previewer',
    desc: 'Preview how a URL appears on Google Search, Facebook/WhatsApp, and X (Twitter), plus Meta & Schema.',
    button: 'Preview SEO',
    icon: Search,
  },
  sitemap: {
    title: 'Sitemap Generator & Broken Link Scanner',
    desc: 'Crawl internal pages, detect 404/broken links, and generate a downloadable sitemap.xml.',
    button: 'Scan Links',
    icon: MapIcon,
  },
  markdown: {
    title: 'Webpage to Clean Markdown (.md)',
    desc: 'Convert any article, blog, or documentation page into clean Markdown without ads or nav clutter.',
    button: 'Convert to Markdown',
    icon: FileText,
  },
};

export default function WebToolsPanel({ toolId }) {
  const meta = TOOL_META[toolId];
  const ToolIcon = meta.icon;

  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');

  // Capture options
  const [captureFormat, setCaptureFormat] = useState('png');
  const [captureViewport, setCaptureViewport] = useState('desktop');
  const [fullPage, setFullPage] = useState(true);
  const [capturePreviewUrl, setCapturePreviewUrl] = useState('');

  // Sitemap options
  const [sitemapMaxPages, setSitemapMaxPages] = useState(30);

  // Media ZIP state
  const [mediaZipLoading, setMediaZipLoading] = useState(false);

  useEffect(() => {
    setError('');
    setResult(null);
    if (capturePreviewUrl) {
      URL.revokeObjectURL(capturePreviewUrl);
      setCapturePreviewUrl('');
    }
  }, [toolId]);

  const copyText = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1600);
    } catch {
      // ignore
    }
  };

  const handleRun = async (e) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      setError('Please enter a website URL.');
      return;
    }

    setError('');
    setLoading(true);
    setResult(null);
    if (capturePreviewUrl) {
      URL.revokeObjectURL(capturePreviewUrl);
      setCapturePreviewUrl('');
    }

    try {
      if (toolId === 'capture') {
        const res = await fetch('/api/tools/capture', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: trimmed,
            format: captureFormat,
            viewport: captureViewport,
            fullPage,
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(data.error || 'Capture failed.');
          return;
        }
        const blob = await res.blob();
        const objUrl = URL.createObjectURL(blob);
        setCapturePreviewUrl(objUrl);
        setResult({ format: captureFormat, viewport: captureViewport, blob });
        return;
      }

      const endpointMap = {
        brand: '/api/tools/brand',
        media: '/api/tools/media',
        seo: '/api/tools/seo',
        sitemap: '/api/tools/sitemap',
        markdown: '/api/tools/markdown',
      };

      const body =
        toolId === 'sitemap'
          ? { url: trimmed, maxPages: Number(sitemapMaxPages) || 30 }
          : { url: trimmed };

      const res = await fetch(endpointMap[toolId], {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Request failed.');
      } else {
        setResult(data);
      }
    } catch {
      setError('Could not connect to server.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadMediaZip = async () => {
    if (!result) return;
    setMediaZipLoading(true);
    try {
      const res = await fetch('/api/tools/media/zip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          images: result.images,
          svgs: result.svgs,
          siteUrl: result.finalUrl,
        }),
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = 'sitesnap-media.zip';
      a.click();
      URL.revokeObjectURL(objUrl);
    } finally {
      setMediaZipLoading(false);
    }
  };

  const downloadTextFile = (content, filename, mime = 'text/plain;charset=utf-8') => {
    const blob = new Blob([content], { type: mime });
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(objUrl);
  };

  return (
    <div className="space-y-5">
      {/* Input Card */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 shadow-lg space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
            <ToolIcon className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">{meta.title}</h2>
            <p className="text-xs text-slate-400">{meta.desc}</p>
          </div>
        </div>

        <form onSubmit={handleRun} className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Globe className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  if (error) setError('');
                }}
                placeholder="https://example.com"
                disabled={loading}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-4 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-60"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-60 transition-colors shrink-0"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Processing...
                </>
              ) : (
                <>
                  <ToolIcon className="h-4 w-4" />
                  {meta.button}
                </>
              )}
            </button>
          </div>

          {toolId === 'capture' && (
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
              <label className="flex items-center gap-2">
                <span className="text-slate-400">Format:</span>
                <select
                  value={captureFormat}
                  onChange={(e) => setCaptureFormat(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
                >
                  <option value="png">PNG Screenshot</option>
                  <option value="pdf">A4 PDF Document</option>
                </select>
              </label>
              <label className="flex items-center gap-2">
                <span className="text-slate-400">Viewport:</span>
                <select
                  value={captureViewport}
                  onChange={(e) => setCaptureViewport(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
                >
                  <option value="desktop">Desktop (1440px)</option>
                  <option value="tablet">Tablet (768px)</option>
                  <option value="mobile">Mobile (375px)</option>
                </select>
              </label>
              {captureFormat === 'png' && (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fullPage}
                    onChange={(e) => setFullPage(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-indigo-600"
                  />
                  <span>Full-page capture</span>
                </label>
              )}
            </div>
          )}

          {toolId === 'sitemap' && (
            <div className="flex items-center gap-3 text-xs text-slate-300">
              <span className="text-slate-400">Max Pages to Scan:</span>
              <input
                type="number"
                min={5}
                max={100}
                value={sitemapMaxPages}
                onChange={(e) => setSitemapMaxPages(e.target.value)}
                className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
              />
            </div>
          )}
        </form>

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Results Area */}
      {toolId === 'capture' && result && capturePreviewUrl && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-300">
              Captured {result.format.toUpperCase()} ({result.viewport})
            </span>
            <a
              href={capturePreviewUrl}
              download={`sitesnap-${result.viewport}.${result.format}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-500"
            >
              <Download className="h-3.5 w-3.5" />
              Download {result.format.toUpperCase()}
            </a>
          </div>
          {result.format === 'png' ? (
            <div className="max-h-[640px] overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-2">
              <img
                src={capturePreviewUrl}
                alt="Captured Screenshot"
                className="mx-auto max-w-full rounded"
              />
            </div>
          ) : (
            <iframe
              src={capturePreviewUrl}
              title="PDF Preview"
              className="h-[600px] w-full rounded-xl border border-slate-800 bg-white"
            />
          )}
        </section>
      )}

      {toolId === 'brand' && result && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Layers className="h-4 w-4 text-indigo-400" />
              Detected Tech Stack ({result.techStack?.length || 0})
            </h3>
            {result.techStack?.length === 0 ? (
              <p className="text-xs text-slate-400">No specific frameworks detected.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {result.techStack.map((t) => (
                  <span
                    key={t.name}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
                  >
                    <strong className="text-indigo-300">{t.name}</strong>
                    <span className="text-slate-500">• {t.category}</span>
                  </span>
                ))}
              </div>
            )}

            <h3 className="pt-3 text-sm font-semibold text-white">
              Typography / Fonts ({result.fonts?.length || 0})
            </h3>
            <div className="space-y-1.5">
              {result.fonts?.map((f) => (
                <div
                  key={f.name}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                >
                  <span className="font-medium text-slate-200">{f.name}</span>
                  <span className="text-slate-500">{f.count} elements</span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-white">
              Color Palette ({result.colors?.length || 0}) — Click to Copy
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {result.colors?.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => copyText(c.hex, c.hex)}
                  className="flex flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-left hover:border-indigo-500 transition-colors"
                >
                  <div className="h-12 w-full" style={{ backgroundColor: c.hex }} />
                  <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] font-mono text-slate-200">
                    <span>{c.hex}</span>
                    {copiedKey === c.hex ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3 text-slate-500" />
                    )}
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {toolId === 'media' && result && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-300">
              Found <strong>{result.images?.length || 0}</strong> images and{' '}
              <strong>{result.svgs?.length || 0}</strong> inline SVGs
            </div>
            <button
              type="button"
              onClick={handleDownloadMediaZip}
              disabled={mediaZipLoading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-60"
            >
              {mediaZipLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Download All as ZIP
            </button>
          </div>

          {result.images?.length > 0 && (
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Images
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
                {result.images.map((imgUrl, idx) => (
                  <a
                    key={idx}
                    href={imgUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-950 p-2 hover:border-indigo-500"
                  >
                    <div className="flex h-24 items-center justify-center overflow-hidden rounded bg-slate-900">
                      <img
                        src={imgUrl}
                        alt=""
                        loading="lazy"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <span className="mt-1.5 truncate text-[10px] text-slate-400 group-hover:text-slate-200">
                      {imgUrl.split('/').pop()?.split('?')[0] || 'image'}
                    </span>
                  </a>
                ))}
              </div>
            </div>
          )}

          {result.svgs?.length > 0 && (
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Inline SVGs
              </h4>
              <div className="grid grid-cols-3 sm:grid-cols-6 md:grid-cols-8 gap-2.5">
                {result.svgs.map((svg) => (
                  <button
                    key={svg.id}
                    type="button"
                    onClick={() => copyText(svg.code, svg.id)}
                    title="Click to copy SVG code"
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-3 hover:border-indigo-500"
                  >
                    <div
                      className="h-8 w-8 text-slate-200 [&>svg]:h-full [&>svg]:w-full"
                      dangerouslySetInnerHTML={{ __html: svg.code }}
                    />
                    <span className="text-[10px] text-slate-400">
                      {copiedKey === svg.id ? 'Copied!' : svg.id}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {toolId === 'seo' && result && (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Google Search Preview */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Google Search Preview
            </h3>
            <div className="rounded-xl bg-white p-4 text-slate-900">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                {result.favicon && (
                  <img src={result.favicon} alt="" className="h-4 w-4 rounded-sm" />
                )}
                <span className="truncate">{result.finalUrl}</span>
              </div>
              <div className="mt-1 text-base font-medium text-blue-700 hover:underline">
                {result.title || 'No Title Found'}
              </div>
              <p className="mt-1 text-xs text-slate-600 line-clamp-2">
                {result.description || 'No meta description provided on this page.'}
              </p>
            </div>

            <div className="space-y-1.5 pt-2 text-xs">
              <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                <span className="text-slate-400">Canonical:</span>
                <span className="truncate max-w-[260px] text-slate-200">
                  {result.canonical || '—'}
                </span>
              </div>
              <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                <span className="text-slate-400">Robots Meta:</span>
                <span className="text-slate-200">{result.robots || '—'}</span>
              </div>
              <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                <span className="text-slate-400">JSON-LD Schemas:</span>
                <span className="text-slate-200">{result.schemas?.length || 0}</span>
              </div>
            </div>
          </section>

          {/* Facebook / WhatsApp / X Card Preview */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Social Share Card (Facebook / WhatsApp / X)
            </h3>
            <div className="overflow-hidden rounded-xl border border-slate-700 bg-slate-950">
              {result.og?.image ? (
                <img
                  src={result.og.image}
                  alt="OG Preview"
                  className="h-48 w-full object-cover bg-slate-900"
                />
              ) : (
                <div className="flex h-36 items-center justify-center bg-slate-900 text-xs text-slate-500">
                  No og:image found
                </div>
              )}
              <div className="p-3.5 space-y-1">
                <div className="text-[11px] uppercase text-slate-400">
                  {result.og?.siteName}
                </div>
                <div className="text-sm font-semibold text-white">
                  {result.og?.title || 'No og:title'}
                </div>
                <p className="text-xs text-slate-400 line-clamp-2">
                  {result.og?.description || 'No og:description'}
                </p>
              </div>
            </div>
          </section>
        </div>
      )}

      {toolId === 'sitemap' && result && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-3 text-xs">
              <span className="rounded-lg bg-slate-950 px-3 py-1.5 text-slate-300">
                Scanned: <strong>{result.totalScanned}</strong>
              </span>
              <span className="rounded-lg bg-emerald-500/10 px-3 py-1.5 text-emerald-300">
                Healthy: <strong>{result.healthyCount}</strong>
              </span>
              <span className="rounded-lg bg-rose-500/10 px-3 py-1.5 text-rose-300">
                Broken: <strong>{result.brokenCount}</strong>
              </span>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => copyText(result.sitemapXml, 'sitemap')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
              >
                {copiedKey === 'sitemap' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy XML
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(result.sitemapXml, 'sitemap.xml', 'application/xml')
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
              >
                <Download className="h-3.5 w-3.5" />
                Download sitemap.xml
              </button>
            </div>
          </div>

          {result.brokenLinks?.length > 0 && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 space-y-1.5">
              <h4 className="text-xs font-semibold text-rose-200">
                Broken Links Found ({result.brokenLinks.length})
              </h4>
              <div className="max-h-40 overflow-auto space-y-1 text-xs">
                {result.brokenLinks.map((b, i) => (
                  <div key={i} className="flex justify-between gap-2 text-rose-200/90">
                    <span className="truncate">{b.url}</span>
                    <span className="shrink-0 font-mono">{b.status}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <pre className="max-h-80 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-300">
            {result.sitemapXml}
          </pre>
        </section>
      )}

      {toolId === 'markdown' && result && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300 truncate">
              {result.title}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => copyText(result.markdown, 'md')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
              >
                {copiedKey === 'md' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy Markdown
              </button>
              <button
                type="button"
                onClick={() => downloadTextFile(result.markdown, 'page.md', 'text/markdown')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
              >
                <Download className="h-3.5 w-3.5" />
                Download .md
              </button>
            </div>
          </div>
          <pre className="max-h-[540px] overflow-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-200 leading-relaxed">
            {result.markdown}
          </pre>
        </section>
      )}
    </div>
  );
}
