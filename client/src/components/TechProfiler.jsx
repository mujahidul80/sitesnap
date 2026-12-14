import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Cpu,
  Download,
  Globe,
  Layers,
  Loader2,
  Server,
  Shield,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';

function getCategoryIcon(name) {
  const lower = name.toLowerCase();
  if (lower.includes('framework') || lower.includes('libraries')) {
    return Code2;
  }
  if (lower.includes('server') || lower.includes('hosting') || lower.includes('cdn')) {
    return Server;
  }
  if (lower.includes('security') || lower.includes('payment')) {
    return Shield;
  }
  if (lower.includes('cms')) {
    return Layers;
  }
  return Cpu;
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
    let host = 'site';
    try {
      host = new URL(data.finalUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
    } catch {
      // fallback
    }
    a.download = `tech-profile-${host}.json`;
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
              Tech Stack Profiler (Wappalyzer-Style)
            </h2>
            <p className="text-xs text-slate-400">
              Inspect frameworks, CMS, hosting/CDN, analytics, cookies, and HTTP headers with confidence scores.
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
                Profiling...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Lookup Stack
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

      {/* Results */}
      {data && (
        <div className="space-y-5">
          {/* Overview Card */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 shadow-lg">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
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
                <span className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-300">
                  Technologies: <strong className="text-violet-300">{data.totalDetected}</strong>
                </span>
                <span className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-300">
                  Categories: <strong className="text-slate-100">{data.categoryCount}</strong>
                </span>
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
                  Copy JSON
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
          </section>

          {/* Categories Grid */}
          {data.categories?.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 text-center text-sm text-slate-400">
              No recognizable frameworks or third-party technologies were detected on this URL.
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
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                      <div className="flex items-center gap-2">
                        <CatIcon className="h-4 w-4 text-violet-400" />
                        <h4 className="text-sm font-semibold text-white">
                          {cat.name}
                        </h4>
                      </div>
                      <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                        {cat.items.length}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {cat.items.map((tech) => (
                        <div
                          key={tech.name}
                          className="rounded-xl border border-slate-800/90 bg-slate-950/70 p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 border border-violet-500/30 text-xs font-bold text-violet-300">
                                {tech.name.slice(0, 2).toUpperCase()}
                              </div>
                              <span className="truncate text-sm font-medium text-slate-100">
                                {tech.name}
                              </span>
                              {tech.version && (
                                <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
                                  v{tech.version}
                                </span>
                              )}
                            </div>

                            <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                              {tech.confidence}% match
                            </span>
                          </div>

                          <div className="pl-9 text-[11px] text-slate-400">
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

          {/* HTTP Response Headers */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Key HTTP Response Headers
            </h4>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {Object.entries(data.headers || {}).map(([k, v]) => (
                <div
                  key={k}
                  className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2"
                >
                  <div className="font-mono text-[11px] text-slate-400">{k}</div>
                  <div className="mt-0.5 truncate font-mono text-slate-200">
                    {v || '—'}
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
