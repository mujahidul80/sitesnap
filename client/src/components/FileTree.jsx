import {
  ChevronDown,
  ChevronRight,
  FileCode,
  FileImage,
  FileText,
  FileType,
  Folder,
  FolderOpen,
} from 'lucide-react';
import { useState } from 'react';

function getFileIcon(name) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    return <FileCode className="h-4 w-4 shrink-0 text-orange-400" />;
  }
  if (lower.endsWith('.css')) {
    return <FileCode className="h-4 w-4 shrink-0 text-sky-400" />;
  }
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) {
    return <FileCode className="h-4 w-4 shrink-0 text-amber-300" />;
  }
  if (/\.(png|jpe?g|gif|webp|svg|ico|avif)$/i.test(lower)) {
    return <FileImage className="h-4 w-4 shrink-0 text-emerald-400" />;
  }
  if (/\.(woff2?|ttf|otf|eot)$/i.test(lower)) {
    return <FileType className="h-4 w-4 shrink-0 text-purple-400" />;
  }
  return <FileText className="h-4 w-4 shrink-0 text-slate-400" />;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function TreeNode({ node, depth, selectedPath, onSelectFile }) {
  const [open, setOpen] = useState(depth === 0);

  if (node.type === 'directory') {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-medium text-slate-300 hover:bg-slate-800/70 transition-colors"
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
        >
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          )}
          {open ? (
            <FolderOpen className="h-4 w-4 shrink-0 text-indigo-400" />
          ) : (
            <Folder className="h-4 w-4 shrink-0 text-indigo-400" />
          )}
          <span className="truncate">{node.name}</span>
          <span className="ml-auto text-[10px] text-slate-500">
            {node.children?.length || 0}
          </span>
        </button>
        {open && node.children && (
          <div>
            {node.children.map((child) => (
              <TreeNode
                key={child.path}
                node={child}
                depth={depth + 1}
                selectedPath={selectedPath}
                onSelectFile={onSelectFile}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  const isSelected = selectedPath === node.path;

  return (
    <button
      type="button"
      onClick={() => onSelectFile(node.path)}
      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
        isSelected
          ? 'bg-indigo-500/20 text-indigo-200 font-medium'
          : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
      }`}
      style={{ paddingLeft: `${depth * 12 + 24}px` }}
      title={node.path}
    >
      {getFileIcon(node.name)}
      <span className="truncate">{node.name}</span>
      <span className="ml-auto shrink-0 text-[10px] text-slate-500">
        {formatBytes(node.size ?? 0)}
      </span>
    </button>
  );
}

export default function FileTree({ tree, selectedPath, onSelectFile }) {
  if (!tree || tree.length === 0) {
    return (
      <div className="p-4 text-xs text-slate-500">
        No files generated yet.
      </div>
    );
  }

  return (
    <div className="space-y-0.5 p-2">
      {tree.map((node) => (
        <TreeNode
          key={node.path}
          node={node}
          depth={0}
          selectedPath={selectedPath}
          onSelectFile={onSelectFile}
        />
      ))}
    </div>
  );
}
