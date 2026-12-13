import { safeFetch } from './ssrf.js';

/**
 * Parses a robots.txt file into rules for User-agent: * and SiteCloner.
 */
function parseRobotsTxt(content) {
  const lines = content.split(/\r?\n/);
  const groups = [];
  let currentAgents = [];
  let currentRules = [];

  const flushGroup = () => {
    if (currentAgents.length > 0) {
      groups.push({ agents: currentAgents, rules: currentRules });
    }
    currentAgents = [];
    currentRules = [];
  };

  for (const rawLine of lines) {
    const commentIdx = rawLine.indexOf('#');
    const line = (commentIdx >= 0 ? rawLine.slice(0, commentIdx) : rawLine).trim();
    if (!line) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const directive = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (directive === 'user-agent') {
      if (currentRules.length > 0) {
        flushGroup();
      }
      currentAgents.push(value.toLowerCase());
    } else if (directive === 'disallow' || directive === 'allow') {
      currentRules.push({ type: directive, path: value });
    }
  }
  flushGroup();

  // Prefer specific "sitecloner" rules if present, otherwise "*"
  const specific = groups.filter((g) => g.agents.includes('sitecloner'));
  const wildcard = groups.filter((g) => g.agents.includes('*'));
  const activeGroups = specific.length > 0 ? specific : wildcard;

  return activeGroups.flatMap((g) => g.rules);
}

/**
 * Converts a robots.txt path pattern into a RegExp.
 */
function patternToRegex(pattern) {
  const anchoredEnd = pattern.endsWith('$');
  const raw = anchoredEnd ? pattern.slice(0, -1) : pattern;
  const escaped = raw
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${escaped}${anchoredEnd ? '$' : ''}`);
}

/**
 * Checks whether a given URL path is allowed by the parsed robots.txt rules.
 * Uses longest-match precedence per RFC 9309.
 */
function evaluateRules(rules, pathWithQuery) {
  let bestMatch = null;
  for (const rule of rules) {
    if (!rule.path) continue; // Empty Disallow: means allow all
    const regex = patternToRegex(rule.path);
    if (regex.test(pathWithQuery)) {
      if (!bestMatch || rule.path.length > bestMatch.path.length) {
        bestMatch = rule;
      } else if (rule.path.length === bestMatch.path.length && rule.type === 'allow') {
        bestMatch = rule;
      }
    }
  }
  return bestMatch ? bestMatch.type !== 'disallow' : true;
}

/**
 * Fetches and caches robots.txt per origin for a crawl session.
 */
export class RobotsChecker {
  constructor() {
    this.cache = new Map();
  }

  async getRulesForOrigin(origin) {
    if (this.cache.has(origin)) {
      return this.cache.get(origin);
    }

    let result = { found: false, rules: [] };
    try {
      const res = await safeFetch(`${origin}/robots.txt`, { timeoutMs: 6000 });
      if (res.ok) {
        const text = await res.text();
        result = { found: true, rules: parseRobotsTxt(text) };
      }
    } catch {
      // If robots.txt cannot be fetched, treat as no restrictions
    }

    this.cache.set(origin, result);
    return result;
  }

  async isAllowed(targetUrl) {
    const parsed = new URL(targetUrl);
    const { found, rules } = await this.getRulesForOrigin(parsed.origin);
    if (!found || rules.length === 0) {
      return { allowed: true };
    }

    const pathWithQuery = `${parsed.pathname}${parsed.search}`;
    const allowed = evaluateRules(rules, pathWithQuery);
    return {
      allowed,
      reason: allowed
        ? undefined
        : `Crawling "${parsed.pathname}" is disallowed by ${parsed.origin}/robots.txt.`,
    };
  }
}
