import { useRef, useState } from 'react';
import type { Mission, OrbitDesign, Payload } from '../engineering';
import DesignPanel from './DesignPanel';
import ClosePassesPanel from './ClosePassesPanel';
import RealFleetPanel from './RealFleetPanel';
import { useGlide } from '../interfaceMotion';
import { tabKeys } from '../tabKeys';
import './fleet.css';

const TABS = [{ id: 'design', label: 'Design a constellation' }, { id: 'real', label: 'Read a real fleet' }, { id: 'passes', label: 'Close passes' }] as const;

export default function FleetConstellationView({ mission, payload, orbit }: { mission: Mission; payload: Payload; orbit: OrbitDesign }) {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('design');
  const [place, setPlace] = useState(mission.target);
  const [minElevationDeg, setMinElevationDeg] = useState(mission.minElevationDeg);
  const tabs = useRef<HTMLDivElement>(null);
  const marker = useGlide(tabs, '[aria-selected=true]', tab);
  const shared = { place, setPlace, minElevationDeg, setMinElevationDeg };
  return <div className="page fleet-page">
    <div className="page-header"><div><h1>Fleet & Constellation</h1><p>Work out how many satellites a service needs and what happens when one fails, see how real fleets are arranged today, or find which satellites pass near your orbit.</p></div></div>
    <div ref={tabs} className="fleet-tabs" role="tablist" aria-label="Fleet workspace" onKeyDown={tabKeys}><span ref={marker} className="glide-marker" aria-hidden="true" />{TABS.map(item => <button key={item.id} type="button" role="tab" tabIndex={tab === item.id ? 0 : -1} id={`fleet-tab-${item.id}`} aria-selected={tab === item.id} aria-controls={`fleet-panel-${item.id}`} onClick={() => setTab(item.id)}>{item.label}</button>)}</div>
    {/* All stay mounted, so results are still there after a look at another tab. */}
    {TABS.map(item => <div key={item.id} role="tabpanel" id={`fleet-panel-${item.id}`} aria-labelledby={`fleet-tab-${item.id}`} hidden={tab !== item.id}>{item.id === 'design' ? <DesignPanel {...shared} mission={mission} payload={payload} orbit={orbit} /> : item.id === 'real' ? <RealFleetPanel {...shared} /> : <ClosePassesPanel orbit={orbit} />}</div>)}
  </div>;
}
