import { Check, Copy, FileCode2, Loader2 } from 'lucide-react';
import { useState } from 'react';

export default function CodeViewer({ file, loading, error }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!file?.content) return;
    try {
      await navigator.clipboard.writeText(file.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  if (loading) {
    return (
      <div className="flex h-full min-h-[420px] items-center justify-center text-sm text-slate-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-400" />
        Loading file...
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full min-h-[420px] items-center justify-center p-6 text-sm text-rose-400">
        {error}
      </div>
    );
  }

  if (!file) {
    return (
      <div className="flex h-full min-h-[420px] flex-col items-center justify-center gap-2 p-6 text-center text-slate-500">
        <FileCode2 className="h-8 w-8 text-slate-600" />
        <p className="text-sm">Select any file from the sidebar to inspect its source.</p>
      </div>
    );
  }

  const lines = file.content.split('\n');

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/70 px-4 py-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <span className="truncate font-mono text-xs text-slate-200">
            /{file.path}
          </span>
          <span className="shrink-0 rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
            {lines.length} lines
          </span>
        </div>
        {!file.binary && (
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-slate-400" />
                Copy
              </>
            )}
          </button>
        )}
      </div>

      <div className="flex-1 overflow-auto bg-slate-950 p-4 font-mono text-xs leading-5">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => (
              <tr key={idx} className="hover:bg-slate-900/50">
                <td className="w-10 select-none pr-4 text-right text-slate-600 align-top">
                  {idx + 1}
                </td>
                <td className="whitespace-pre text-slate-200">{line || ' '}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
