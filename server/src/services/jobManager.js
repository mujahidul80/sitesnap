import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CLONES_ROOT = path.resolve(__dirname, '../../tmp-clones');
const ONE_HOUR_MS = 60 * 60 * 1000;

const jobs = new Map();

export async function ensureClonesRoot() {
  await fs.mkdir(CLONES_ROOT, { recursive: true });
}

export function createJob({ url, depth, maxPages, sameDomainOnly }) {
  const jobId = crypto.randomUUID();
  const outputDir = path.join(CLONES_ROOT, jobId);

  const job = {
    jobId,
    url,
    depth,
    maxPages,
    sameDomainOnly,
    outputDir,
    status: 'queued', // queued | running | completed | error
    step: 'Initializing...',
    currentPage: 0,
    totalPages: 0,
    assetsDownloaded: 0,
    pages: [], // { url, localPath, title }
    warnings: [],
    fileTree: [],
    error: null,
    createdAt: Date.now(),
    subscribers: new Set(),
    lastBroadcastAt: 0,
    broadcastTimer: null,
  };

  jobs.set(jobId, job);
  return job;
}

export function getJob(jobId) {
  return jobs.get(jobId) || null;
}

export function serializeJob(job) {
  return {
    jobId: job.jobId,
    url: job.url,
    status: job.status,
    step: job.step,
    currentPage: job.currentPage,
    totalPages: job.totalPages,
    assetsDownloaded: job.assetsDownloaded,
    pages: job.pages,
    warnings: job.warnings,
    fileTree: job.fileTree,
    error: job.error,
    createdAt: job.createdAt,
  };
}

export function updateJob(jobId, patch) {
  const job = jobs.get(jobId);
  if (!job) return;
  Object.assign(job, patch);
  broadcastJob(job);
}

export function addJobWarning(jobId, message) {
  const job = jobs.get(jobId);
  if (!job) return;
  if (!job.warnings.includes(message)) {
    job.warnings.push(message);
    broadcastJob(job);
  }
}

export function subscribeJob(jobId, res) {
  const job = jobs.get(jobId);
  if (!job) return false;
  job.subscribers.add(res);
  // Send initial snapshot immediately
  res.write(`data: ${JSON.stringify(serializeJob(job))}\n\n`);
  return true;
}

export function unsubscribeJob(jobId, res) {
  const job = jobs.get(jobId);
  if (!job) return;
  job.subscribers.delete(res);
}

function sendSnapshot(job) {
  job.lastBroadcastAt = Date.now();
  const payload = `data: ${JSON.stringify(serializeJob(job))}\n\n`;
  for (const res of job.subscribers) {
    try {
      res.write(payload);
    } catch {
      job.subscribers.delete(res);
    }
  }
}

function broadcastJob(job) {
  if (job.status === 'completed' || job.status === 'error') {
    if (job.broadcastTimer) {
      clearTimeout(job.broadcastTimer);
      job.broadcastTimer = null;
    }
    sendSnapshot(job);
    return;
  }

  const elapsed = Date.now() - job.lastBroadcastAt;
  if (elapsed >= 200) {
    if (job.broadcastTimer) {
      clearTimeout(job.broadcastTimer);
      job.broadcastTimer = null;
    }
    sendSnapshot(job);
  } else if (!job.broadcastTimer) {
    job.broadcastTimer = setTimeout(() => {
      job.broadcastTimer = null;
      sendSnapshot(job);
    }, 200 - elapsed);
  }
}

/**
 * Recursively builds a sorted file tree for the UI sidebar.
 */
export async function buildFileTree(dirPath, relativeBase = '') {
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const nodes = [];
  for (const entry of entries) {
    const relPath = relativeBase ? `${relativeBase}/${entry.name}` : entry.name;
    const fullPath = path.join(dirPath, entry.name);

    if (entry.isDirectory()) {
      const children = await buildFileTree(fullPath, relPath);
      if (children.length > 0) {
        nodes.push({
          name: entry.name,
          path: relPath,
          type: 'directory',
          children,
        });
      }
    } else {
      const stat = await fs.stat(fullPath);
      nodes.push({
        name: entry.name,
        path: relPath,
        type: 'file',
        size: stat.size,
      });
    }
  }

  // Directories first, then alphabetical
  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return nodes;
}

/**
 * Deletes temp clone folders and expired jobs older than 1 hour.
 */
export async function cleanupExpiredClones() {
  const now = Date.now();
  await ensureClonesRoot();

  for (const [jobId, job] of jobs.entries()) {
    if (now - job.createdAt > ONE_HOUR_MS && job.status !== 'running') {
      jobs.delete(jobId);
    }
  }

  try {
    const entries = await fs.readdir(CLONES_ROOT, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const fullPath = path.join(CLONES_ROOT, entry.name);
      const stat = await fs.stat(fullPath);
      if (now - stat.mtimeMs > ONE_HOUR_MS) {
        await fs.rm(fullPath, { recursive: true, force: true });
      }
    }
  } catch (err) {
    console.error('[Cleanup] Failed to clean expired clones:', err.message);
  }
}
