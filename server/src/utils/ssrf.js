import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
]);

/**
 * Checks if an IPv4 address (dotted quad) falls in private, loopback,
 * link-local, carrier-grade NAT, multicast, or reserved ranges.
 */
function isPrivateIPv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;

  if (a === 0) return true; // 0.0.0.0/8 ("this" network)
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmark)
  if (a === 198 && b === 51 && parts[2] === 100) return true; // 198.51.100.0/24
  if (a === 203 && b === 0 && parts[2] === 113) return true; // 203.0.113.0/24
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved

  return false;
}

/**
 * Checks if an IPv4 or IPv6 address is private/internal/reserved.
 */
export function isPrivateIP(ip) {
  if (!ip) return true;
  const clean = ip.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();

  if (net.isIPv4(clean)) {
    return isPrivateIPv4(clean);
  }

  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice(7);
      if (net.isIPv4(mapped)) return isPrivateIPv4(mapped);
    }
    // Unique local addresses fc00::/7 (fc.. or fd..)
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true;
    // Link-local fe80::/10 (fe80..febf)
    if (/^fe[89ab][0-9a-f]:/i.test(clean)) return true;
    // Multicast ff00::/8
    if (clean.startsWith('ff')) return true;
    return false;
  }

  return true;
}

/**
 * Validates that a URL is a public http/https URL and does not resolve to
 * localhost, private IPs, or internal network ranges.
 */
export async function validatePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format. Please enter a valid http:// or https:// URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new Error('URL must include a valid hostname.');
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error(`Access to internal or local hostname "${hostname}" is blocked.`);
  }

  // If hostname is already an IP literal
  const stripped = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(stripped)) {
    if (isPrivateIP(stripped)) {
      throw new Error(`Access to private or reserved IP address "${stripped}" is blocked.`);
    }
    return parsed;
  }

  // Resolve DNS to prevent DNS rebinding / internal hostname resolution
  let records;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve hostname "${hostname}".`);
  }

  if (!records || records.length === 0) {
    throw new Error(`No DNS records found for "${hostname}".`);
  }

  for (const record of records) {
    if (isPrivateIP(record.address)) {
      throw new Error(
        `Hostname "${hostname}" resolves to a private or internal IP (${record.address}), which is blocked.`
      );
    }
  }

  return parsed;
}

/**
 * Fetches a URL while enforcing SSRF checks on the initial URL and every redirect.
 */
export async function safeFetch(rawUrl, options = {}, maxRedirects = 5) {
  let currentUrl = rawUrl;
  const timeoutMs = options.timeoutMs ?? 15000;

  for (let i = 0; i <= maxRedirects; i++) {
    const parsed = await validatePublicUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(parsed.toString(), {
        ...options,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'SiteCloner/1.0 (+https://localhost; respectful offline archival tool)',
          ...(options.headers || {}),
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) return response;
        currentUrl = new URL(location, parsed).toString();
        continue;
      }

      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects while fetching resource.');
}
