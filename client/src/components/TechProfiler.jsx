import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Cookie,
  Copy,
  Cpu,
  Download,
  Globe,
  Layers,
  Loader2,
  Lock,
  Network,
  Search,
  Server,
  Shield,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';

function getCategoryIcon(name) {
  const lower = name.toLowerCase();
  if (lower.includes('framework') || lower.includes('libraries')) return Code2;
  if (lower.includes('server') || lower.includes('hosting') || lower.includes('cdn')) return Server;
  if (lower.includes('security') || lower.includes('payment')) return Shield;
  if (lower.includes('cms')) return Layers;
  return Cpu;
}

function BoolPill({ label, ok }) {
  return (
    <div
      className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
        ok
          ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
          : 'border-rose-500/25 bg-rose-500/10 text-rose-200'
      }`}
    >
      <span>{label}</span>
      {ok ? (
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
      ) : (
        <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
      )}
    </div>
  );
}

export default function TechProfiler() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [copied, setCopied] = useState(false);

  const handleLookup = async (e) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      setError('Please enter a website URL.');
      return;
    }

    setError('');
    setLoading(true);
    setData(null);

    try {
      const res = await fetch('/api/tools/tech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Failed to profile website.');
      } else {
        setData(json);
      }
    } catch {
      setError('Could not connect to the backend server.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyJson = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownloadJson = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = `site-profile-${data.hostname || 'site'}.json`;
    a.click();
    URL.revokeObjectURL(objUrl);
  };

  return (
    <div className="space-y-5">
      {/* Search Bar */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 shadow-lg space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/15 text-violet-400">
            <Cpu className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">
              A–Z Site &amp; Tech Profiler (Wappalyzer-Style)
            </h2>
            <p className="text-xs text-slate-400">
              Complete site intelligence: Tech Stack, DNS, SSL Certificate, Performance, SEO, Security Headers, Cookies &amp; Third-Party Domains.
            </p>
          </div>
        </div>

        <form onSubmit={handleLookup} className="flex flex-col gap-3 sm:flex-row">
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
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-4 text-sm text-slate-100 placeholder-slate-500 focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-60 transition-colors shrink-0"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Scanning A–Z...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Inspect Site
              </>
            )}
          </button>
        </form>

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {data && (
        <div className="space-y-5">
          {/* Top Overview + KPI Tiles */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 shadow-lg space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="truncate text-base font-semibold text-white">
                    {data.title}
                  </h3>
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                    HTTP {data.status}
                  </span>
                </div>
                <p className="truncate text-xs text-slate-400">{data.finalUrl}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  Copy Full JSON
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export JSON
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">Technologies</div>
                <div className="mt-0.5 text-sm font-semibold text-violet-300">
                  {data.totalDetected} ({data.categoryCount} cats)
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">Primary IP</div>
                <div className="mt-0.5 truncate font-mono text-xs font-semibold text-slate-100">
                  {data.dns?.ipv4?.[0] || data.dns?.ipv6?.[0] || '—'}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">SSL Validity</div>
                <div className="mt-0.5 text-sm font-semibold text-emerald-300">
                  {data.ssl?.daysRemaining != null ? `${data.ssl.daysRemaining} days` : 'None'}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">Total Load</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-100">
                  {((data.performance?.totalLoadMs || 0) / 1000).toFixed(2)}s
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">Requests / HTML</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-100">
                  {data.performance?.resources?.total || 0} / {((data.performance?.htmlSizeBytes || 0) / 1024).toFixed(1)} KB
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">Cookies / 3rd-Party</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-100">
                  {data.cookies?.length || 0} / {data.thirdPartyDomains?.length || 0}
                </div>
              </div>
            </div>
          </section>

          {/* 1. Technologies */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-1">
              1. Detected Technologies &amp; Stack
            </h3>
            {data.categories?.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 text-xs text-slate-400">
                No specific frameworks or third-party technologies detected.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {data.categories.map((cat) => {
                  const CatIcon = getCategoryIcon(cat.name);
                  return (
                    <section
                      key={cat.name}
                      className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                        <div className="flex items-center gap-2">
                          <CatIcon className="h-4 w-4 text-violet-400" />
                          <h4 className="text-sm font-semibold text-white">{cat.name}</h4>
                        </div>
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                          {cat.items.length}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {cat.items.map((tech) => (
                          <div
                            key={tech.name}
                            className="rounded-xl border border-slate-800/90 bg-slate-950/70 p-2.5 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-violet-500/15 border border-violet-500/30 text-[10px] font-bold text-violet-300">
                                  {tech.name.slice(0, 2).toUpperCase()}
                                </div>
                                <span className="truncate text-xs font-semibold text-slate-100">
                                  {tech.name}
                                </span>
                                {tech.version && (
                                  <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
                                    v{tech.version}
                                  </span>
                                )}
                              </div>
                              <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
                                {tech.confidence}%
                              </span>
                            </div>
                            <div className="pl-8 text-[11px] text-slate-400">
                              {tech.evidence.join(' • ')}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. DNS, Network & SSL */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
                <Network className="h-4 w-4 text-sky-400" />
                <h4 className="text-sm font-semibold text-white">2. DNS &amp; Network Records</h4>
              </div>
              <div className="space-y-2 text-xs">
                <div className="rounded-lg bg-slate-950 p-2.5">
                  <div className="text-[11px] text-slate-400">IPv4 / IPv6</div>
                  <div className="mt-1 font-mono text-slate-200">
                    {[...(data.dns?.ipv4 || []), ...(data.dns?.ipv6 || [])].join(', ') || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-950 p-2.5">
                  <div className="text-[11px] text-slate-400">Nameservers (NS)</div>
                  <div className="mt-1 font-mono text-slate-200">
                    {data.dns?.ns?.join(', ') || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-950 p-2.5">
                  <div className="text-[11px] text-slate-400">Mail Servers (MX)</div>
                  <div className="mt-1 font-mono text-slate-200">
                    {data.dns?.mx?.join(' • ') || '—'}
                  </div>
                </div>
                {data.dns?.txt?.length > 0 && (
                  <div className="rounded-lg bg-slate-950 p-2.5">
                    <div className="text-[11px] text-slate-400">TXT Records (SPF/DMARC/Verify)</div>
                    <div className="mt-1 max-h-24 overflow-auto space-y-1 font-mono text-[11px] text-slate-300">
                      {data.dns.txt.map((t, i) => (
                        <div key={i} className="truncate" title={t}>
                          {t}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
                <Lock className="h-4 w-4 text-emerald-400" />
                <h4 className="text-sm font-semibold text-white">3. SSL/TLS Certificate &amp; Performance</h4>
              </div>
              {data.ssl ? (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-950 p-2.5">
                    <div className="text-[11px] text-slate-400">Issuer</div>
                    <div className="mt-0.5 font-medium text-slate-200 truncate">{data.ssl.issuer}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-2.5">
                    <div className="text-[11px] text-slate-400">Subject (CN)</div>
                    <div className="mt-0.5 font-mono text-slate-200 truncate">{data.ssl.subject}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-2.5">
                    <div className="text-[11px] text-slate-400">Protocol / Cipher</div>
                    <div className="mt-0.5 font-mono text-slate-200 truncate">
                      {data.ssl.protocol} • {data.ssl.cipher}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-2.5">
                    <div className="text-[11px] text-slate-400">Expires</div>
                    <div className="mt-0.5 text-emerald-300 font-medium">
                      {data.ssl.validTo} ({data.ssl.daysRemaining}d left)
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg bg-slate-950 p-3 text-xs text-rose-300">
                  No SSL/TLS certificate detected (HTTP or unreachable).
                </div>
              )}

              <div className="pt-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 mb-2">
                  <Activity className="h-3.5 w-3.5 text-indigo-400" />
                  Page &amp; Resource Breakdown
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center text-xs">
                  <div className="rounded-lg bg-slate-950 p-2">
                    <div className="text-[10px] text-slate-400">DOM Ready</div>
                    <div className="font-semibold text-slate-200">{data.performance?.domReadyMs}ms</div>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-2">
                    <div className="text-[10px] text-slate-400">Words</div>
                    <div className="font-semibold text-slate-200">{data.performance?.wordCount}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-2">
                    <div className="text-[10px] text-slate-400">Links</div>
                    <div className="font-semibold text-slate-200">{data.performance?.linkCount}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-2">
                    <div className="text-[10px] text-slate-400">Scripts</div>
                    <div className="font-semibold text-slate-200">{data.performance?.resources?.scripts}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-2">
                    <div className="text-[10px] text-slate-400">CSS</div>
                    <div className="font-semibold text-slate-200">{data.performance?.resources?.stylesheets}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-2">
                    <div className="text-[10px] text-slate-400">Images</div>
                    <div className="font-semibold text-slate-200">{data.performance?.resources?.images}</div>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* 4. SEO & Security */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
                <Search className="h-4 w-4 text-amber-400" />
                <h4 className="text-sm font-semibold text-white">4. SEO &amp; Meta Information</h4>
              </div>
              <div className="space-y-2 text-xs">
                <div className="rounded-lg bg-slate-950 p-2.5">
                  <div className="text-[11px] text-slate-400">Meta Description</div>
                  <div className="mt-0.5 text-slate-200">{data.seo?.description || '—'}</div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-slate-950 p-2.5">
                    <div className="text-[11px] text-slate-400">Canonical</div>
                    <div className="mt-0.5 truncate text-slate-200">{data.seo?.canonical || '—'}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-2.5">
                    <div className="text-[11px] text-slate-400">Lang / Charset</div>
                    <div className="mt-0.5 text-slate-200">
                      {data.seo?.lang || '—'} / {data.seo?.charset || '—'}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <BoolPill label="robots.txt" ok={data.seo?.robotsTxt} />
                  <BoolPill label="sitemap.xml" ok={data.seo?.sitemapXml} />
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
                <Shield className="h-4 w-4 text-emerald-400" />
                <h4 className="text-sm font-semibold text-white">5. Security Headers Audit</h4>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <BoolPill label="HTTPS Enabled" ok={data.security?.https} />
                <BoolPill label="HSTS" ok={data.security?.hsts} />
                <BoolPill label="Content-Security-Policy" ok={data.security?.csp} />
                <BoolPill label="X-Frame-Options" ok={data.security?.xFrameOptions} />
                <BoolPill label="X-Content-Type-Options" ok={data.security?.xContentTypeOptions} />
                <BoolPill label="Referrer-Policy" ok={data.security?.referrerPolicy} />
              </div>
            </section>
          </div>

          {/* 5. Cookies & Third-Party Domains */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
                <Cookie className="h-4 w-4 text-orange-400" />
                <h4 className="text-sm font-semibold text-white">
                  6. Cookies ({data.cookies?.length || 0})
                </h4>
              </div>
              {data.cookies?.length === 0 ? (
                <p className="text-xs text-slate-400">No cookies set during initial page load.</p>
              ) : (
                <div className="max-h-48 overflow-auto space-y-1.5 text-xs">
                  {data.cookies.map((c, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between gap-2 rounded-lg bg-slate-950 px-3 py-2"
                    >
                      <span className="font-mono text-slate-200 truncate">{c.name}</span>
                      <span className="shrink-0 text-[10px] text-slate-400">
                        {c.httpOnly ? 'HttpOnly ' : ''}
                        {c.secure ? 'Secure ' : ''}
                        {c.sameSite || ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
              <h4 className="text-sm font-semibold text-white border-b border-slate-800 pb-2">
                7. Third-Party Domains ({data.thirdPartyDomains?.length || 0})
              </h4>
              {data.thirdPartyDomains?.length === 0 ? (
                <p className="text-xs text-slate-400">No external third-party domains contacted.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-48 overflow-auto">
                  {data.thirdPartyDomains.map((dom) => (
                    <span
                      key={dom}
                      className="rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1 font-mono text-[11px] text-slate-300"
                    >
                      {dom}
                    </span>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* 6. Complete HTTP Response Headers */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              8. All HTTP Response Headers ({Object.keys(data.headers || {}).length})
            </h4>
            <div className="max-h-64 overflow-auto grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {Object.entries(data.headers || {}).map(([k, v]) => (
                <div
                  key={k}
                  className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2"
                >
                  <div className="font-mono text-[11px] text-violet-300">{k}</div>
                  <div className="mt-0.5 break-all font-mono text-[11px] text-slate-300">
                    {v}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
