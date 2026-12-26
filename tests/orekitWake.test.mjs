import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrekitUnavailableError, orekitHealthUrl, requestOrbitAnalysis } from '../backend/orekitClient.mjs';
import { securityHeaders } from '../backend/security.mjs';

const connectSrc = () => {
  const headers = {};
  securityHeaders({}, { setHeader: (name, value) => { headers[name] = value; } }, () => {});
  return headers['Content-Security-Policy'].split('; ').find(d => d.startsWith('connect-src'));
};

afterEach(() => vi.unstubAllEnvs());

describe('letting the browser wake the Orekit service', () => {
  it('publishes only public or local engine addresses', () => {
    expect(orekitHealthUrl(' https://orekit.test/ ')).toBe('https://orekit.test/api/v1/health');
    expect(orekitHealthUrl('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080/api/v1/health');
    expect(orekitHealthUrl('http://orekit-internal:10000')).toBeNull();
    expect(orekitHealthUrl('https://user:secret@orekit.test')).toBeNull();
    expect(orekitHealthUrl('not a url')).toBeNull();
    expect(orekitHealthUrl(undefined)).toBeNull();
  });

  it('allows exactly the engine origin in the security policy, and nothing when unset', () => {
    vi.stubEnv('OREKIT_SERVICE_URL', '');
    const base = connectSrc();
    expect(base).toBe("connect-src 'self' https://celestrak.org https://assets.science.nasa.gov");
    vi.stubEnv('OREKIT_SERVICE_URL', 'not a url; script-src *');
    expect(connectSrc()).toBe(base);
    vi.stubEnv('OREKIT_SERVICE_URL', 'https://orekit.test/');
    expect(connectSrc()).toBe(`${base} https://orekit.test`);
  });

  it.each([[429, true], [502, true], [503, true], [500, false], [400, false]])('marks HTTP %i as starting: %s', async (status, starting) => {
    const failure = await requestOrbitAnalysis('https://orekit.test', {}, {
      fetchImpl: async () => new Response('', { status }), sleep: async () => {}
    }).catch(e => e);
    expect(failure).toBeInstanceOf(OrekitUnavailableError);
    expect(failure.engineStarting).toBe(starting);
  });
});
