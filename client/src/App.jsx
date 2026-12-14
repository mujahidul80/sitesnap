import {
  AlertTriangle,
  Camera,
  Code2,
  Cpu,
  Download,
  Eye,
  FileText,
  FolderTree,
  Globe,
  Image as ImageIcon,
  Loader2,
  Map as MapIcon,
  Palette,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import CodeViewer from './components/CodeViewer.jsx';
import FileTree from './components/FileTree.jsx';
import LivePreview from './components/LivePreview.jsx';
import SiteChecker from './components/SiteChecker.jsx';
import TechProfiler from './components/TechProfiler.jsx';
import WebToolsPanel from './components/WebToolsPanel.jsx';

const NAV_TOOLS = [
  { id: 'cloner', label: 'Site Cloner', icon: Sparkles, activeClass: 'bg-indigo-600 text-white' },
  { id: 'checker', label: 'Problem Checker (বাংলা)', icon: ShieldCheck, activeClass: 'bg-emerald-600 text-white' },
  { id: 'tech', label: 'Tech Profiler', icon: Cpu, activeClass: 'bg-violet-600 text-white' },
  { id: 'capture', label: 'Screenshot & PDF', icon: Camera, activeClass: 'bg-indigo-600 text-white' },
  { id: 'brand', label: 'Brand & Tech', icon: Palette, activeClass: 'bg-indigo-600 text-white' },
  { id: 'media', label: 'Media & SVG', icon: ImageIcon, activeClass: 'bg-indigo-600 text-white' },
  { id: 'seo', label: 'SEO & Social', icon: Search, activeClass: 'bg-indigo-600 text-white' },
  { id: 'sitemap', label: 'Sitemap & Links', icon: MapIcon, activeClass: 'bg-indigo-600 text-white' },
  { id: 'markdown', label: 'Web to Markdown', icon: FileText, activeClass: 'bg-indigo-600 text-white' },
];

function validateUrlInput(raw) {
  const trimmed = raw.trim();
  if (!trimmed) {
    return 'Please enter a website URL.';
  }
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'Only http:// and https:// URLs are supported.';
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      if (parsed.hostname.toLowerCase() === 'localhost') {
        return 'Localhost and private network URLs are blocked for security.';
      }
      return 'Please enter a valid public domain name (e.g. https://example.com).';
    }
    return null;
  } catch {
    return 'Invalid URL format. Example: https://example.com';
  }
}

export default function App() {
  const [appMode, setAppMode] = useState('cloner'); // 'cloner' | 'checker'
  const [url, setUrl] = useState('');
  const [depth, setDepth] = useState(1);
  const [maxPages, setMaxPages] = useState(10);
  const [sameDomainOnly, setSameDomainOnly] = useState(true);

  const [job, setJob] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const [activeTab, setActiveTab] = useState('preview'); // 'preview' | 'code'
  const [activePagePath, setActivePagePath] = useState('index.html');
  const [viewport, setViewport] = useState('desktop');
  const [showSidebar, setShowSidebar] = useState(true);

  const [selectedFilePath, setSelectedFilePath] = useState('');
  const [fileData, setFileData] = useState(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState('');

  const eventSourceRef = useRef(null);

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  const handleStartClone = async (e) => {
    e.preventDefault();
    const validationError = validateUrlInput(url);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setFormError('');
    setSubmitting(true);
    setJob(null);
    setSelectedFilePath('');
    setFileData(null);
    setFileError('');
    setActivePagePath('index.html');
    setActiveTab('preview');

    eventSourceRef.current?.close();

    try {
      const res = await fetch('/api/clone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: url.trim(),
          depth: Number(depth),
          maxPages: Number(maxPages),
          sameDomainOnly,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Failed to start clone job.');
        setSubmitting(false);
        return;
      }

      const es = new EventSource(`/api/clone/${data.jobId}/events`);
      eventSourceRef.current = es;

      es.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          setJob(payload);
          if (payload.status === 'completed' || payload.status === 'error') {
            setSubmitting(false);
            es.close();
          }
        } catch {
          // ignore malformed SSE chunk
        }
      };

      es.onerror = () => {
        setSubmitting(false);
        es.close();
      };
    } catch {
      setFormError('Could not connect to the Site Cloner backend server.');
      setSubmitting(false);
    }
  };

  const handleSelectFile = async (filePath) => {
    if (!job?.jobId) return;
    setSelectedFilePath(filePath);
    setActiveTab('code');
    setFileLoading(true);
    setFileError('');

    try {
      const res = await fetch(
        `/api/clone/${job.jobId}/file?path=${encodeURIComponent(filePath)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setFileError(data.error || 'Failed to load file.');
        setFileData(null);
      } else {
        setFileData(data);
      }
    } catch {
      setFileError('Network error while loading file.');
      setFileData(null);
    } finally {
      setFileLoading(false);
    }
  };

  const isRunning = submitting || job?.status === 'running' || job?.status === 'queued';
  const isCompleted = job?.status === 'completed';

  const progressPercent = isCompleted
    ? 100
    : job?.totalPages > 0
      ? Math.min(92, Math.round((job.currentPage / job.totalPages) * 85) + 10)
      : isRunning
        ? 15
        : 0;

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur sticky top-0 z-30">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600/20 border border-indigo-500/30 text-indigo-400">
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-white">
                SiteSnap
              </h1>
              <p className="text-xs text-slate-400">
                All-in-one website cloner, Bangla auditor &amp; web toolkit
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs text-amber-200">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>Only clone sites you own or have permission to copy.</span>
          </div>
        </div>

        {/* Tool Switcher Bar */}
        <div className="border-t border-slate-800/70 bg-slate-950/60">
          <div className="mx-auto flex max-w-7xl items-center gap-1.5 overflow-x-auto px-4 py-2 sm:px-6">
            {NAV_TOOLS.map((t) => {
              const Icon = t.icon;
              const active = appMode === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAppMode(t.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? t.activeClass
                      : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6">
        {appMode === 'checker' ? (
          <SiteChecker />
        ) : appMode === 'tech' ? (
          <TechProfiler />
        ) : appMode !== 'cloner' ? (
          <WebToolsPanel toolId={appMode} />
        ) : (
          <>
        {/* Clone Configuration Form */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 shadow-lg">
          <form onSubmit={handleStartClone} className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Globe className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="https://example.com"
                  disabled={isRunning}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-4 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-60"
                />
              </div>

              <button
                type="submit"
                disabled={isRunning}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 disabled:cursor-not-allowed disabled:opacity-60 transition-colors shrink-0"
              >
                {isRunning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Cloning...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Clone Site
                  </>
                )}
              </button>
            </div>

            {/* Options Row */}
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-300">
              <label className="flex items-center gap-2">
                <span className="text-slate-400">Crawl Depth:</span>
                <select
                  value={depth}
                  onChange={(e) => setDepth(Number(e.target.value))}
                  disabled={isRunning}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                >
                  <option value={1}>1 (Single page)</option>
                  <option value={2}>2 (Direct links)</option>
                  <option value={3}>3 (Deep crawl)</option>
                  <option value={5}>5 (Very deep)</option>
                  <option value={10}>10 (Full site + sitemap)</option>
                </select>
              </label>

              <label className="flex items-center gap-2">
                <span className="text-slate-400">Max Pages:</span>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={maxPages}
                  onChange={(e) => setMaxPages(e.target.value)}
                  disabled={isRunning}
                  className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                />
              </label>

              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sameDomainOnly}
                  onChange={(e) => setSameDomainOnly(e.target.checked)}
                  disabled={isRunning}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-slate-300">Same domain only</span>
              </label>

              <span className="ml-auto hidden md:inline text-[11px] text-slate-500">
                Respects robots.txt • SSRF protected • Auto-deletes after 1 hour
              </span>
            </div>
          </form>

          {/* Validation or Request Error */}
          {formError && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}
        </section>

        {/* Progress & Status Panel */}
        {job && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {isRunning && (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-400" />
                )}
                <span className="truncate text-sm font-medium text-slate-200">
                  {job.step}
                </span>
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-400 shrink-0">
                <span>
                  Pages: <strong className="text-slate-200">{job.pages?.length || 0}</strong>
                </span>
                <span>
                  Assets: <strong className="text-slate-200">{job.assetsDownloaded || 0}</strong>
                </span>
                {isCompleted && (
                  <a
                    href={`/api/clone/${job.jobId}/zip`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 transition-colors"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download ZIP
                  </a>
                )}
              </div>
            </div>

            {/* Progress Bar */}
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-300 ${
                  job.status === 'error'
                    ? 'bg-rose-500'
                    : isCompleted
                      ? 'bg-emerald-500'
                      : 'bg-indigo-500'
                }`}
                style={{ width: `${job.status === 'error' ? 100 : progressPercent}%` }}
              />
            </div>

            {/* Job Error */}
            {job.error && (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{job.error}</span>
              </div>
            )}

            {/* Warnings (e.g. robots.txt notices) */}
            {job.warnings?.length > 0 && (
              <div className="space-y-1.5">
                {job.warnings.map((w, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Workspace: File Tree + Live Preview / Code Viewer */}
        {isCompleted && (
          <section className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/50 shadow-xl min-h-[620px]">
            {/* Workspace Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSidebar((s) => !s)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors"
                >
                  <FolderTree className="h-3.5 w-3.5 text-indigo-400" />
                  <span>{showSidebar ? 'Hide Files' : 'Show Files'}</span>
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('preview')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    activeTab === 'preview'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Live Preview
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('code')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    activeTab === 'code'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  Code Viewer
                </button>
              </div>
            </div>

            {/* Split Body */}
            <div className="flex flex-1 flex-col md:flex-row overflow-hidden">
              {showSidebar && (
                <aside className="w-full md:w-64 lg:w-72 shrink-0 border-b md:border-b-0 md:border-r border-slate-800 bg-slate-950/60 overflow-y-auto max-h-64 md:max-h-none">
                  <div className="border-b border-slate-800/80 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Cloned Files
                  </div>
                  <FileTree
                    tree={job.fileTree}
                    selectedPath={selectedFilePath}
                    onSelectFile={handleSelectFile}
                  />
                </aside>
              )}

              <div className="flex-1 overflow-hidden">
                {activeTab === 'preview' ? (
                  <LivePreview
                    jobId={job.jobId}
                    pages={job.pages || []}
                    activePagePath={activePagePath}
                    onChangePage={setActivePagePath}
                    viewport={viewport}
                    onChangeViewport={setViewport}
                  />
                ) : (
                  <CodeViewer
                    file={fileData}
                    loading={fileLoading}
                    error={fileError}
                  />
                )}
              </div>
            </div>
          </section>
        )}
          </>
        )}
      </main>
    </div>
  );
}
