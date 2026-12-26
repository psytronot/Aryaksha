import { useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Cpu, Orbit, RefreshCw } from 'lucide-react';
import { runOrbitAnalysis, wakeOrbitEngine } from './orbitEngine';
import { ButtonProgress } from './interfaceMotion';

type Result = {
  valid: boolean; engine: string; engineVersion: string; fidelity: string; assumptions: string[];
  orbit: { altitudeKm: number; semiMajorAxisKm: number; eccentricity: number; inclinationDeg: number; periodSeconds: number; periodMinutes: number; periapsisAltitudeKm: number; apoapsisAltitudeKm: number; circularVelocityKmS: number; specificOrbitalEnergyKm2S2: number };
  state: { elapsedSeconds: number; epoch: string; timeScale: 'TAI'; frame: 'EME2000'; positionKm: number[]; velocityKmS: number[] };
  comparison: { engineAdapter: string; status: string; note: string };
};
const panel: React.CSSProperties = { background: 'rgba(25,31,68,.8)', border: '1px solid rgba(196,190,214,.18)', borderRadius: 14, padding: 20 };
const label: React.CSSProperties = { display: 'block', color: '#b5b1c6', fontSize:12, letterSpacing: '.08em', marginBottom: 7 };
const inputStyle: React.CSSProperties = { width: '100%', background: '#0f1433', border: '1px solid #3a4178', color: '#f5eedf', borderRadius: 8, padding: '11px 12px', fontSize: 14 };
const buttonStyle: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 8, border: 0, borderRadius: 8, padding: '11px 15px', background:'#d9a74a', color:'#14183a', fontWeight: 700, cursor: 'pointer' };

export default function MissionAnalysisView({ initialAltitudeKm = 550, initialInclinationDeg = 97.6, initialEccentricity = 0.001 }: { initialAltitudeKm?: number; initialInclinationDeg?: number; initialEccentricity?: number }) {
  const [altitudeKm, setAltitudeKm] = useState(String(Math.max(120, initialAltitudeKm)));
  const [inclinationDeg, setInclinationDeg] = useState(String(initialInclinationDeg));
  const [eccentricity, setEccentricity] = useState(String(Math.min(.8, Math.max(0, initialEccentricity))));
  const [elapsedSeconds, setElapsedSeconds] = useState('0');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState<'server' | 'engine' | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  // Start the engine while the visitor is still choosing inputs.
  useEffect(() => { void wakeOrbitEngine(); }, []);

  const runAnalysis = async () => {
    setErrorMessage(''); setResult(null);
    const altitude = Number(altitudeKm), inclination = Number(inclinationDeg), ecc = Number(eccentricity), elapsed = Number(elapsedSeconds);
    if (![altitude, inclination, ecc, elapsed].every(Number.isFinite) || altitude < 120 || altitude > 100000 || inclination < 0 || inclination > 180 || ecc < 0 || ecc >= 1 || elapsed < 0 || elapsed > 604800) {
      setErrorMessage('Enter altitude 120–100,000 km, inclination 0°–180°, eccentricity from 0 to less than 1, and propagation time from 0 to 604,800 seconds.'); return;
    }
    setBusy(true);
    try {
      setResult(await runOrbitAnalysis({ altitudeKm: altitude, inclinationDeg: inclination, eccentricity: ecc, elapsedSeconds: elapsed }, { onStarting: setStarting }) as Result);
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Mission analysis service is unavailable. Try again.');
    } finally { setBusy(false); setStarting(null); }
  };

  return <div className="page" style={{ display: 'grid', gap: 18 }}>
    <div className="page-header"><div><small>PHASE 01 · MISSION ANALYSIS FOUNDATION</small><h1>Orbital Mission Analysis</h1><p>Orbit analysis through the independently hosted Orekit numerical-propagation service.</p></div></div>
    <div style={{ ...panel, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 14 }}>
      <div><label style={label}>ALTITUDE ABOVE EARTH (KM)</label><input style={inputStyle} aria-label="Altitude above Earth in kilometres" type="number" min="120" max="100000" value={altitudeKm} onChange={e => setAltitudeKm(e.target.value)} /></div>
      <div><label style={label}>INCLINATION (DEG)</label><input style={inputStyle} aria-label="Orbit inclination in degrees" type="number" min="0" max="180" value={inclinationDeg} onChange={e => setInclinationDeg(e.target.value)} /></div>
      <div><label style={label}>ECCENTRICITY</label><input style={inputStyle} aria-label="Orbit eccentricity" type="number" min="0" max=".999" step=".001" value={eccentricity} onChange={e => setEccentricity(e.target.value)} /></div>
      <div><label style={label}>PROPAGATION TIME FROM J2000 TAI (SECONDS)</label><input style={inputStyle} aria-label="Propagation time in seconds" type="number" min="0" max="604800" step="60" value={elapsedSeconds} onChange={e => setElapsedSeconds(e.target.value)} /></div>
      <div style={{ display: 'flex', alignItems: 'end' }}><button style={buttonStyle} type="button" onClick={runAnalysis} disabled={busy}>{busy && <ButtonProgress />}{busy ? <RefreshCw size={16} className="busy-spin" /> : <Activity size={16} />}{busy ? 'Running…' : 'Run analysis'}</button></div>
    </div>
    {busy && <div role="status" style={{ ...panel, color: '#c8c4d2' }}>{starting ? `The ${starting === 'server' ? 'Aryaksha server' : 'orbit engine'} was asleep and is starting up. This usually takes about a minute, and your analysis will run by itself.` : 'Contacting the orbit engine…'}</div>}
    {busy && <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(165px,1fr))', gap: 12 }}>{Array.from({ length: 6 }, (_, index) => <span key={index} className="skeleton is-tile" />)}</div>}
    {errorMessage && <div role="alert" style={{ ...panel, borderColor: '#b45353', color: '#fecaca', display: 'flex', gap: 10 }}><AlertTriangle size={18} /><span>{errorMessage}</span></div>}
    {result && <div className="hand-off" style={{ display: 'grid', gap: 18 }}>
      <div style={{ ...panel, display: 'flex', gap: 12 }}><CheckCircle2 size={22} color="#34d399" /><div><strong>Analysis completed · {result.engine}</strong><p style={{ color: '#c8c4d2', marginBottom: 0 }}>{result.fidelity}. Only Newtonian central gravity is enabled; this is not a high-fidelity perturbed-orbit solution.</p></div></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(165px,1fr))', gap: 12 }}>
        {[
          ['Orbital period', result.orbit.periodMinutes.toFixed(2) + ' min'],
          ['Semi-major axis', result.orbit.semiMajorAxisKm.toFixed(2) + ' km'],
          ['Periapsis altitude', result.orbit.periapsisAltitudeKm.toFixed(2) + ' km'],
          ['Apoapsis altitude', result.orbit.apoapsisAltitudeKm.toFixed(2) + ' km'],
          ['Circular velocity reference', result.orbit.circularVelocityKmS.toFixed(4) + ' km/s'],
          ['Specific orbital energy', result.orbit.specificOrbitalEnergyKm2S2.toFixed(4) + ' km²/s²']
        ].map(([name, value]) => <div key={name} style={{ ...panel, padding: 16 }}><span style={label}>{name.toUpperCase()}</span><strong style={{ fontSize: 19 }}>{value}</strong></div>)}
      </div>
      <div style={panel}><h3 aria-level={2} style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 9 }}><Cpu size={17} /> Propagated state · {result.state.elapsedSeconds.toFixed(1)} s</h3><p style={{ color: '#c8c4d2' }}>Epoch {result.state.epoch} {result.state.timeScale} · Frame {result.state.frame}</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12 }}><div><b>Position (km)</b><p style={{ color: '#c8c4d2', overflowWrap: 'anywhere' }}>{result.state.positionKm.map(v => v.toFixed(3)).join(', ')}</p></div><div><b>Velocity (km/s)</b><p style={{ color: '#c8c4d2', overflowWrap: 'anywhere' }}>{result.state.velocityKmS.map(v => v.toFixed(6)).join(', ')}</p></div></div></div>
      <div style={panel}><h3 aria-level={2} style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 9 }}><Cpu size={17} /> Engine integration status</h3><b>Current computation</b><p style={{ color: '#c8c4d2', margin: '4px 0 12px' }}>{result.comparison.note}</p><b>Orekit adapter</b><p style={{ color: '#c8c4d2', margin: '4px 0 12px' }}>{result.engine.toLowerCase().includes('orekit') && result.comparison.engineAdapter === 'orekit-http' ? 'Connected: this result came from the Orekit numerical-propagation service.' : 'The Orekit engine was not confirmed; do not use this result as an Orekit result.'}</p><b>GMAT / STK / FreeFlyer</b><p style={{ color: '#c8c4d2', margin: '4px 0 0' }}>GMAT, STK and FreeFlyer remain future optional adapters; their runtimes, APIs and applicable licenses must be available on their compute hosts first.</p></div>
    </div>}
    {!busy && !result && !errorMessage && <div style={{ ...panel, display: 'flex', gap: 12 }}><Orbit size={20} color="#7fd6be" /><div><b>Phase 01 scope</b><p style={{ color: '#c8c4d2', marginBottom: 0 }}>Validated input → Orekit numerical propagation → timestamped EME2000 state vector and orbital metrics. The current force model is Newtonian central gravity only.</p></div></div>}
    <div style={{ ...panel, display: 'flex', gap: 10 }}><AlertTriangle size={17} color="#fbbf24" /><div><b>Engineering fidelity notice</b><p style={{ color: '#c8c4d2', margin: '5px 0 0' }}>Educational preliminary analysis only. The current numerical force model includes Newtonian central gravity only. It excludes J2, atmospheric drag, solar radiation pressure, third-body effects, manoeuvre execution and covariance propagation. Do not use it for operational flight decisions.</p></div></div>
  </div>;
}
