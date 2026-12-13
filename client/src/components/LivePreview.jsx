import { ExternalLink, Monitor, Smartphone, Tablet } from 'lucide-react';

const VIEWPORTS = {
  desktop: { label: 'Desktop', width: '100%', icon: Monitor },
  tablet: { label: 'Tablet', width: '768px', icon: Tablet },
  mobile: { label: 'Mobile', width: '375px', icon: Smartphone },
};

export default function LivePreview({
  jobId,
  pages,
  activePagePath,
  onChangePage,
  viewport,
  onChangeViewport,
}) {
  const previewUrl = `/preview/${jobId}/${activePagePath || 'index.html'}`;

  return (
    <div className="flex h-full flex-col">
      {/* Preview Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/70 px-4 py-2.5">
        {/* Page Switcher */}
        <div className="flex items-center gap-2 min-w-0">
          <label htmlFor="page-switcher" className="text-xs font-medium text-slate-400 shrink-0">
            Page:
          </label>
          <select
            id="page-switcher"
            value={activePagePath}
            onChange={(e) => onChangePage(e.target.value)}
            className="max-w-[260px] rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
          >
            {pages.map((p) => (
              <option key={p.localPath} value={p.localPath}>
                /{p.localPath} — {p.title}
              </option>
            ))}
          </select>
        </div>

        {/* Viewport Toggle + Open */}
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5">
            {Object.entries(VIEWPORTS).map(([key, cfg]) => {
              const Icon = cfg.icon;
              const active = viewport === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onChangeViewport(key)}
                  title={cfg.label}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{cfg.label}</span>
                </button>
              );
            })}
          </div>

          <a
            href={previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors"
            title="Open preview in new tab"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Open</span>
          </a>
        </div>
      </div>

      {/* Sandboxed Iframe Container */}
      <div className="flex-1 overflow-auto bg-slate-950/80 p-3 sm:p-4 flex justify-center">
        <div
          className="h-full min-h-[540px] w-full transition-all duration-200 rounded-lg border border-slate-800 bg-white overflow-hidden shadow-2xl"
          style={{
            maxWidth: VIEWPORTS[viewport]?.width || '100%',
          }}
        >
          <iframe
            key={previewUrl}
            src={previewUrl}
            title="Cloned Site Live Preview"
            sandbox="allow-scripts allow-same-origin"
            className="h-full w-full min-h-[540px] border-0 bg-white"
          />
        </div>
      </div>
    </div>
  );
}
