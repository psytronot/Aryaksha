import { useState } from 'react';
import type { Mission, OrbitDesign, Payload } from '../engineering';
import DesignPanel from './DesignPanel';
import RealFleetPanel from './RealFleetPanel';
import './fleet.css';

const TABS = [{ id: 'design', label: 'Design a constellation' }, { id: 'real', label: 'Read a real fleet' }] as const;

export default function FleetConstellationView({ mission, payload, orbit }: { mission: Mission; payload: Payload; orbit: OrbitDesign }) {
  const [tab, setTab] = useState<'design' | 'real'>('design');
  const [place, setPlace] = useState(mission.target);
  const [minElevationDeg, setMinElevationDeg] = useState(mission.minElevationDeg);
  const shared = { place, setPlace, minElevationDeg, setMinElevationDeg };
  return <div className="page fleet-page">
    <div className="page-header"><div><small>MANY SATELLITES, ONE SYSTEM</small><h1>Fleet & Constellation</h1><p>Work out how many satellites a service needs and what happens when one fails, or see how real fleets are arranged today.</p></div></div>
    <div className="fleet-tabs" role="tablist" aria-label="Fleet workspace">{TABS.map(item => <button key={item.id} type="button" role="tab" id={`fleet-tab-${item.id}`} aria-selected={tab === item.id} aria-controls={`fleet-panel-${item.id}`} onClick={() => setTab(item.id)}>{item.label}</button>)}</div>
    {/* Both stay mounted, so results are still there after a look at the other tab. */}
    {TABS.map(item => <div key={item.id} role="tabpanel" id={`fleet-panel-${item.id}`} aria-labelledby={`fleet-tab-${item.id}`} hidden={tab !== item.id}>{item.id === 'design' ? <DesignPanel {...shared} mission={mission} payload={payload} orbit={orbit} /> : <RealFleetPanel {...shared} />}</div>)}
  </div>;
}
