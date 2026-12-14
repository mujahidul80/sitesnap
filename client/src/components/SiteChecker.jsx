import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Globe,
  Info,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';

const SEVERITY_STYLES = {
  critical: {
    border: 'border-rose-500/30',
    bg: 'bg-rose-500/10',
    badge: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
    label: 'গুরুতর',
    icon: AlertCircle,
    iconColor: 'text-rose-400',
  },
  warning: {
    border: 'border-amber-500/30',
    bg: 'bg-amber-500/10',
    badge: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    label: 'সতর্কতা',
    icon: AlertTriangle,
    iconColor: 'text-amber-400',
  },
  info: {
    border: 'border-sky-500/30',
    bg: 'bg-sky-500/10',
    badge: 'bg-sky-500/20 text-sky-300 border-sky-500/30',
    label: 'তথ্য',
    icon: Info,
    iconColor: 'text-sky-400',
  },
};

export default function SiteChecker() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState(null);
  const [copied, setCopied] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);

  const handleCheck = async (e) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      setError('অনুগ্রহ করে একটি ওয়েবসাইট URL দিন।');
      return;
    }

    setError('');
    setLoading(true);
    setReport(null);

    try {
      const res = await fetch('/api/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'সাইট চেক করতে ব্যর্থ হয়েছে।');
      } else {
        setReport(data);
      }
    } catch {
      setError('সার্ভারের সাথে সংযোগ করা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyReport = async () => {
    if (!report?.markdownReport) return;
    try {
      await navigator.clipboard.writeText(report.markdownReport);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownloadReport = () => {
    if (!report?.markdownReport) return;
    const blob = new Blob([report.markdownReport], {
      type: 'text/markdown;charset=utf-8',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    let host = 'site';
    try {
      host = new URL(report.finalUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
    } catch {
      // fallback
    }
    a.download = `site-report-${host}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleDownloadPdf = async () => {
    if (!report) return;
    setPdfLoading(true);
    try {
      const res = await fetch('/api/check/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(report),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'PDF ডাউনলোড করতে সমস্যা হয়েছে।');
        return;
      }
      const blob = await res.blob();
      const urlObj = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = urlObj;
      let host = 'site';
      try {
        host = new URL(report.finalUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
      } catch {
        // fallback
      }
      a.download = `sitesnap-report-${host}.pdf`;
      a.click();
      URL.revokeObjectURL(urlObj);
    } catch {
      setError('PDF তৈরি করতে সার্ভারের সাথে সংযোগ করা যায়নি।');
    } finally {
      setPdfLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Input Form */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 shadow-lg">
        <div className="mb-3 flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <span>
            সাইটের সিকিউরিটি, স্পিড, SEO, ব্রোকেন লিংক, কনসোল এরর ও মোবাইল রেসপন্সিভনেস চেক করে বাংলায় রিপোর্ট তৈরি করুন।
          </span>
        </div>

        <form onSubmit={handleCheck} className="flex flex-col gap-3 sm:flex-row">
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
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-4 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 disabled:cursor-not-allowed disabled:opacity-60 transition-colors shrink-0"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                চেক করা হচ্ছে...
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" />
                সমস্যা চেক করুন
              </>
            )}
          </button>
        </form>

        {error && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Report Output */}
      {report && (
        <div className="space-y-5">
          {/* Summary & Score Card */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-lg">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="flex items-center gap-4">
                <div className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-2xl border border-slate-700 bg-slate-950">
                  <span className="text-2xl font-bold text-white">
                    {report.score}
                  </span>
                  <span className="text-[10px] text-slate-400">/ 100</span>
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-white">
                      {report.grade.label}
                    </h2>
                    <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300">
                      {report.finalUrl}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
                    {report.summary}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyReport}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      কপি হয়েছে
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-slate-400" />
                      রিপোর্ট কপি করুন
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadReport}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  Markdown (.md)
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={pdfLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60 transition-colors"
                >
                  {pdfLoading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      PDF তৈরি হচ্ছে...
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" />
                      PDF ডাউনলোড
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Metrics Bar */}
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">লোড সময়</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-100">
                  {(report.metrics.loadTimeMs / 1000).toFixed(2)}s
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">মোট রিকোয়েস্ট</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-100">
                  {report.metrics.totalRequests}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">ব্যর্থ ফাইল</div>
                <div className="mt-0.5 text-sm font-semibold text-rose-300">
                  {report.metrics.failedRequests}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">JS/কনসোল এরর</div>
                <div className="mt-0.5 text-sm font-semibold text-amber-300">
                  {report.metrics.consoleErrors}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-[11px] text-slate-400">ভাঙা লিংক</div>
                <div className="mt-0.5 text-sm font-semibold text-rose-300">
                  {report.metrics.brokenLinks}
                </div>
              </div>
            </div>
          </section>

          {/* Categorized Issues */}
          <div className="grid gap-4 lg:grid-cols-2">
            {report.categories.map((cat) => (
              <section
                key={cat.id}
                className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3"
              >
                <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                  <h3 className="text-sm font-semibold text-white">
                    {cat.title}
                  </h3>
                  <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] text-slate-300">
                    {cat.issues.length}টি
                  </span>
                </div>

                {cat.issues.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span>এই বিভাগে কোনো সমস্যা পাওয়া যায়নি।</span>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {cat.issues.map((issue, idx) => {
                      const st = SEVERITY_STYLES[issue.severity] || SEVERITY_STYLES.info;
                      const Icon = st.icon;
                      return (
                        <div
                          key={idx}
                          className={`rounded-xl border ${st.border} ${st.bg} p-3 space-y-1.5`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2">
                              <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${st.iconColor}`} />
                              <span className="text-xs font-semibold text-slate-100">
                                {issue.title}
                              </span>
                            </div>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${st.badge}`}
                            >
                              {st.label}
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 pl-6">
                            {issue.description}
                          </p>
                          {issue.fix && (
                            <p className="text-xs text-emerald-300/90 pl-6">
                              <strong>সমাধান:</strong> {issue.fix}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
