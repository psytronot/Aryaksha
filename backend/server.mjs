import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as satellite from 'satellite.js';
import { createCors, createRateLimiter, securityHeaders } from './security.mjs';
import { createIssFeedHandler } from './issFeed.mjs';
import { OrekitUnavailableError, orekitHealthUrl, requestOrbitAnalysis } from './orekitClient.mjs';
import { createPlanetaryImageryHandler } from './planetaryImagery.mjs';

const app = express();
const port = Number(process.env.PORT || 3000);
const EARTH_RADIUS = 6378.137;
// Two-line elements drift by kilometres a day, so a longer prediction would mean nothing.
const MAX_TLE_PREDICTION_S = 30 * 86400;

app.disable('x-powered-by');
// Render terminates TLS and forwards requests through one trusted proxy hop.
app.set('trust proxy', 1);
app.use(securityHeaders);
// Before the body parser, so that its errors are readable from the static site too.
app.use('/api', createCors(process.env.WEB_ORIGINS));
app.use(express.json({ limit: '64kb', strict: false }));
const apiRateLimit = createRateLimiter({ windowMs: 60_000, maxRequests: 60 });
const planetaryImageryHandler = createPlanetaryImageryHandler();
app.get('/api/_healthcheck', (_req, res) => res.json({ message: 'Success', service: 'aryaksha-api' }));
app.get('/api/v1/health', (_req, res) => res.json({ status: 'ok', service: 'aryaksha-api' }));
app.get('/api/imagery/:assetId', apiRateLimit, planetaryImageryHandler);

app.get('/api/mission-analysis/engine', apiRateLimit, (_req, res) => res.json({ healthUrl: orekitHealthUrl(process.env.OREKIT_SERVICE_URL) }));

app.post('/api/mission-analysis/orbit', apiRateLimit, async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'Request body must be a JSON object.' });
  }

  const requiredFields = ['altitudeKm', 'inclinationDeg', 'eccentricity'];
  const allowedFields = new Set([...requiredFields, 'elapsedSeconds']);
  const bodyFields = Object.keys(body);
  if (requiredFields.some(field => !Object.prototype.hasOwnProperty.call(body, field)) || bodyFields.some(field => !allowedFields.has(field))) {
    return res.status(400).json({ error: 'Request must contain altitudeKm, inclinationDeg, eccentricity, and optional elapsedSeconds only.' });
  }

  const { altitudeKm, inclinationDeg, eccentricity } = body;
  const elapsedSeconds = body.elapsedSeconds === undefined ? 0 : body.elapsedSeconds;
  if (![altitudeKm, inclinationDeg, eccentricity, elapsedSeconds].every(value => typeof value === 'number' && Number.isFinite(value))) {
    return res.status(400).json({ error: 'Orbit parameters and elapsedSeconds must be finite JSON numbers.' });
  }
  if (elapsedSeconds < 0 || elapsedSeconds > 604800) return res.status(400).json({ error: 'Elapsed time must be between 0 and 604,800 seconds (7 days).' });
  if (altitudeKm < 120 || altitudeKm > 100000) return res.status(400).json({ error: 'Altitude must be between 120 and 100,000 km for this preliminary model.' });
  if (inclinationDeg < 0 || inclinationDeg > 180) return res.status(400).json({ error: 'Inclination must be between 0 and 180 degrees.' });
  if (eccentricity < 0 || eccentricity >= 1) return res.status(400).json({ error: 'Eccentricity must be at least zero and less than one.' });
  const a = EARTH_RADIUS + altitudeKm;
  const rp = a * (1 - eccentricity);
  const ra = a * (1 + eccentricity);
  if (rp <= EARTH_RADIUS) return res.status(400).json({ error: 'The selected orbit intersects Earth at periapsis.' });

  const serviceUrl = process.env.OREKIT_SERVICE_URL?.trim().replace(/\/$/, '');
  if (!serviceUrl) {
    return res.status(503).json({ error: 'Orekit service is not configured. Mission analysis is unavailable until OREKIT_SERVICE_URL is set.' });
  }
  try {
    const payload = await requestOrbitAnalysis(serviceUrl, { altitudeKm, inclinationDeg, eccentricity, elapsedSeconds });
    if (payload?.valid !== true || payload.engine !== 'Orekit' || payload.comparison?.engineAdapter !== 'orekit-http' || !payload.orbit || !payload.state) {
      return res.status(502).json({ error: 'Orekit service returned an invalid analysis response.' });
    }
    return res.json({ ...payload, comparison: { engineAdapter: 'orekit-http', status: 'connected', note: 'Results returned by the independently hosted Orekit service.' } });
  } catch (err) {
    const message = err instanceof OrekitUnavailableError ? err.message : 'Orekit service is configured but unavailable. Check its deployment and logs.';
    return res.status(502).json({ error: message, engineStarting: err instanceof OrekitUnavailableError && err.engineStarting });
  }
});

app.get('/api/live/iss', apiRateLimit, createIssFeedHandler());

app.post('/api/simulation/propagate', apiRateLimit, (req, res) => {
  const seconds = req.body?.seconds ?? 0;
  if (typeof seconds !== 'number') return res.status(400).json({ error: 'Simulation time must be a JSON number.' });
  if (!Number.isFinite(seconds) || seconds < 0) return res.status(400).json({ error: 'Simulation time must be finite and non-negative.' });
  if (seconds > MAX_TLE_PREDICTION_S) return res.status(400).json({ error: 'Simulation time must be at most 2,592,000 seconds (30 days).' });
  const input = req.body ?? {};
  try {
    if (input.mode === 'tle') {
      const { name = '', line1: first = '', line2: second = '' } = input.tle ?? {};
      if (![name, first, second].every(value => typeof value === 'string')) return res.status(400).json({ error: 'The TLE name and lines must be text.' });
      const line1 = first.trim(), line2 = second.trim();
      if (!line1 || !line2) return res.status(400).json({ error: 'Both TLE lines are required.' });
      if (!/^1 .{67}$/.test(line1) || !/^2 .{67}$/.test(line2)) return res.status(400).json({ error: 'Each TLE line must be 69 characters long, starting with its line number.' });
      const satrec = satellite.twoline2satrec(line1, line2);
      if (satrec.error) return res.status(400).json({ error: `TLE rejected by SGP4 parser (code ${satrec.error}).` });
      const epoch = new Date((Number(satrec.jdsatepoch) - 2440587.5) * 86400000);
      if (Number.isNaN(epoch.getTime())) return res.status(400).json({ error: 'The TLE epoch is not a valid date.' });
      const date = new Date(epoch.getTime() + seconds * 1000);
      const state = satellite.propagate(satrec, date);
      if (!state?.position || !state?.velocity || ![...Object.values(state.position), ...Object.values(state.velocity)].every(Number.isFinite)) return res.status(422).json({ error: 'SGP4 propagation failed.' });
      const geo = satellite.eciToGeodetic(state.position, satellite.gstime(date));
      return res.json({ valid: true, source: 'backend', propagator: 'SGP4', epoch: epoch.toISOString(),
        name: (name || 'TLE Satellite').slice(0, 100),
        r: [state.position.x, state.position.y, state.position.z],
        v: [state.velocity.x, state.velocity.y, state.velocity.z],
        lla: { lat: satellite.degreesLat(geo.latitude), lon: satellite.degreesLong(geo.longitude), alt: geo.height } });
    }
    return res.status(400).json({ error: 'Standalone propagation currently supports TLE/SGP4 mode only; use the in-app analytical propagator for classical elements.' });
  } catch (err) {
    console.error('TLE propagation failed:', err);
    return res.status(500).json({ error: 'Simulation core failed.' });
  }
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Unknown API route.' }));
app.use(express.static(path.resolve('dist')));
// Kept in memory, so requests for made-up addresses cannot keep the disk busy.
const pageFile = path.resolve('dist/index.html');
const page = existsSync(pageFile) ? readFileSync(pageFile, 'utf8') : null;
// Only page addresses fall back to the app. A missing file must be a 404, not HTML with a 200 status.
app.get('*', (req, res) => {
  // extname() finds nothing in names such as .env, so look for any dot.
  if (!page || path.posix.basename(req.path).includes('.')) return res.status(404).type('text').send('Not found');
  return res.set('Cache-Control', 'public, max-age=0').type('html').send(page);
});

// Last, so it also covers page and file requests.
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.verify.failed') {
    return res.status(400).json({ error: 'Request body must be valid JSON.' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body exceeds the 64 KiB limit.' });
  }
  // Never send the error itself: Express would print a stack trace with server file paths.
  const status = err?.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error('Request failed:', err);
  return res.status(status).json({ error: status === 500 ? 'The server could not complete the request.' : 'The request could not be understood.' });
});

app.listen(port, '0.0.0.0', () => console.log(`Aryaksha API listening on :${port}`));
