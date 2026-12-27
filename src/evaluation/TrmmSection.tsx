import { useMemo } from 'react';
import { CloudRain } from 'lucide-react';
import type { MissionDesign } from '../missionFile';
import { CLOSE_LIMIT, MATCH_LIMIT } from './comparison';
import ComparisonRows, { countOf } from './ComparisonRows';
import { areasThatFit, compareTrmm, TRMM, TRMM_ASSUMED, TRMM_NOT_COMPARED, TRMM_SOURCES } from './trmmMission';
import { Card, formatPercent } from './ui';

export default function TrmmSection({ onOpen }: { onOpen: (design: MissionDesign) => void }) {
  const { result, areas } = useMemo(() => ({ result: compareTrmm(), areas: areasThatFit() }), []);
  const { rows, boxAreaM2, tumblingAreaM2 } = result;
  const fits: [string, string, number][] = [
    ['Its fuel ran out', '8 July 2014', areas.fuelGone],
    ['138 kg of fuel would be left', 'About 1 January 2006', areas.fuelForReturn],
    ['It had sunk back to 350 km', '12 February 2015', areas.backAt350],
    ['It re-entered', '16 June 2015', areas.reentry]
  ];

  return <Card title="A second real mission: NASA’s TRMM" icon={<CloudRain size={17} />}>
    <p className="eval-text">TRMM measured tropical rain from 1997 to 2015. We picked it because it is unlike EO-1: it flew low, at a 35° tilt, and spent its fuel fighting air drag. Of {rows.length} results, {countOf(rows, 'MATCHES')} match within {formatPercent(MATCH_LIMIT)}, {countOf(rows, 'CLOSE')} are within {formatPercent(CLOSE_LIMIT)} and {countOf(rows, 'MISSES')} miss. Orbit, shadow and camera come out well. Everything that depends on air drag misses, because the app takes the satellite as a solid box of its outer size.</p>
    <div className="know-links real-open"><button type="button" onClick={() => onOpen(TRMM)}>Open TRMM in the app</button></div>

    <ComparisonRows satellite="TRMM" rows={rows} sources={TRMM_SOURCES} after={{ 'Air drag': <>
      <h3 className="real-heading">Why the drag results miss</h3>
      <p className="eval-text">We asked which area would make the app agree with each date on its own. All four give about 13 m², while the app used {boxAreaM2.toFixed(0)} m² for holding the height and {tumblingAreaM2.toFixed(0)} m² for falling. So the drag method holds up, and the area it was given is wrong. We found no published area to check that against. If you know your satellite’s real drag area, compare it with the one the app shows before you trust its fuel life or re-entry date. None of the results above use the fitted areas.</p>
      <div className="eval-scroll" tabIndex={0} role="region" aria-label="Drag area that fits each TRMM date"><table className="eval-table real-heights">
        <thead><tr><th scope="col">What happened</th><th scope="col">When</th><th scope="col">Area that fits</th></tr></thead>
        <tbody>{fits.map(([what, when, area]) => <tr key={what}><th scope="row">{what}</th><td>{when}</td><td>{area.toFixed(1)} m²</td></tr>)}</tbody>
      </table></div>
      <p className="eval-text">After the final switch-off in April 2015 the area that fits rises to {areas.lastFall.toFixed(0)} m², as expected once nothing held the satellite steady. The 138 kg row is a NASA forecast made while TRMM was still flying.</p>
    </> }} />

    <section className="eval-group" aria-label="TRMM: not compared">
      <h2>What we could not compare</h2>
      <dl className="real-gaps">{TRMM_NOT_COMPARED.map(([name, reason]) => <div key={name}><dt>{name}</dt><dd>{reason}</dd></div>)}</dl>
      <p className="eval-text">Some inputs had to be assumed because we found no published figure: {TRMM_ASSUMED}.</p>
    </section>
  </Card>;
}
