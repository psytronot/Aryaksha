import { isIP } from 'node:net';
import { orekitHealthUrl } from './orekitClient.mjs';

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_REQUESTS = 60;
const DEFAULT_MAX_CLIENTS = 10_000;

export function securityHeaders(_req, res, next) {
  // The browser wakes the sleeping orbit engine, so its origin must be allowed.
  const engineHealthUrl = orekitHealthUrl(process.env.OREKIT_SERVICE_URL);
  const engineOrigin = engineHealthUrl ? ` ${new URL(engineHealthUrl).origin}` : '';
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  // Browsers ignore this over plain HTTP, so local use is unaffected.
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' https://celestrak.org https://assets.science.nasa.gov${engineOrigin}`,
    "worker-src 'self' blob:"
  ].join('; '));
  next();
}

/**
 * Lets the statically hosted copy of the site call this API. `allowedOrigins` is a comma-separated list
 * of exact origins; when it is empty, no other site can read the answers.
 */
export function createCors(allowedOrigins = '') {
  const allowed = new Set(allowedOrigins.split(',').map(value => value.trim()).filter(value => URL.canParse(value)).map(value => new URL(value).origin));
  // Opaque origins all read as "null", which would match any sandboxed page.
  allowed.delete('null');
  return (req, res, next) => {
    if (!allowed.size) return next();
    res.setHeader('Vary', 'Origin');
    if (!allowed.has(req.headers.origin)) return next();
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    if (req.method !== 'OPTIONS') return next();
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    res.setHeader('Access-Control-Max-Age', '600');
    return res.status(204).end();
  };
}

/**
 * The address a visitor is counted by. Render serves every site through Cloudflare, so req.ip there is
 * one of Cloudflare's changing addresses, shared by many visitors. Cloudflare puts the visitor's own
 * address in CF-Connecting-IP and refuses requests that already carry it. Elsewhere anyone could send
 * that header, so it counts only on Render, which sets RENDER.
 */
export function visitorAddress(req, onRender = process.env.RENDER === 'true') {
  const address = onRender ? req.headers?.['cf-connecting-ip'] : undefined;
  return String((address && isIP(address) && address) || req.ip || req.socket?.remoteAddress || 'unknown');
}

/**
 * One IPv6 customer is given at least a /64, 2^64 addresses, and could use a new one for every request.
 * So IPv6 visitors are counted by that network, and IPv4 visitors by their address.
 */
export function visitorKey(address) {
  const [value] = address.split('%');
  if (isIP(value) !== 6) return address;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(value);
  if (mapped) return mapped[1];
  // The URL parser writes every IPv6 address in one short form, so equal networks give equal keys.
  const [head, tail] = new URL(`http://[${value}]`).hostname.slice(1, -1).split('::');
  const start = head ? head.split(':') : [], end = tail ? tail.split(':') : [];
  const groups = tail === undefined ? start : [...start, ...Array(8 - start.length - end.length).fill('0'), ...end];
  return `${groups.slice(0, 4).join(':')}::/64`;
}

export function createRateLimiter({
  windowMs = DEFAULT_WINDOW_MS,
  maxRequests = DEFAULT_MAX_REQUESTS,
  maxClients = DEFAULT_MAX_CLIENTS,
  now = Date.now
} = {}) {
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new RangeError('windowMs must be positive.');
  if (!Number.isInteger(maxRequests) || maxRequests < 1) throw new RangeError('maxRequests must be a positive integer.');
  if (!Number.isInteger(maxClients) || maxClients < 1) throw new RangeError('maxClients must be a positive integer.');

  const clients = new Map();

  return (req, res, next) => {
    const currentTime = now();
    const key = visitorKey(visitorAddress(req));

    if (clients.size >= maxClients && !clients.has(key)) {
      for (const [clientKey, entry] of clients) {
        if (currentTime - entry.windowStartedAt >= windowMs) clients.delete(clientKey);
        if (clients.size < maxClients) break;
      }
      if (clients.size >= maxClients) {
        const oldestKey = clients.keys().next().value;
        if (oldestKey !== undefined) clients.delete(oldestKey);
      }
    }

    let entry = clients.get(key);
    if (!entry || currentTime - entry.windowStartedAt >= windowMs) {
      entry = { windowStartedAt: currentTime, count: 0 };
      clients.set(key, entry);
    }

    entry.count += 1;
    const remainingSeconds = Math.max(0, Math.ceil((entry.windowStartedAt + windowMs - currentTime) / 1000));
    const remaining = Math.max(0, maxRequests - entry.count);
    res.setHeader('RateLimit-Limit', String(maxRequests));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(remainingSeconds));

    if (entry.count > maxRequests) {
      res.setHeader('Retry-After', String(Math.max(1, remainingSeconds)));
      return res.status(429).json({ error: 'Rate limit exceeded. Retry after the reset window.' });
    }

    return next();
  };
}
