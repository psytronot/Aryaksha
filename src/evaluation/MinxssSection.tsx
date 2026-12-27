import { useMemo } from 'react';
import { Box } from 'lucide-react';
import type { MissionDesign } from '../missionFile';
import { CLOSE_LIMIT, MATCH_LIMIT } from './comparison';
import ComparisonRows, { countOf } from './ComparisonRows';
import { compareMinxss, contactDataKbPerDay, MINXSS, MINXSS_ASSUMED, MINXSS_SOURCES, minxssAreaThatFits } from './minxssMission';
import { Card, formatPercent } from './ui';

const day = (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export default function MinxssSection({ onOpen }: { onOpen: (design: MissionDesign) => void }) {
  const { rows, areaM2, fall, fits, contactKb } = useMemo(() => ({ ...compareMinxss(), fits: minxssAreaThatFits(), contactKb: contactDataKbPerDay() }), []);
  const cm2 = (area: number) => Math.round(area * 10000);

  return <Card title="A real CubeSat: MinXSS-1" icon={<Box size={17} />}>
    <p className="eval-text">MinXSS-1 weighed 3.5 kg and measured the Sun’s X-rays from May 2016 to May 2017. We picked it because it is small, like the app’s sample mission. It had no thrusters, so its height was left to the air. Of {rows.length} results, {countOf(rows, 'MATCHES')} matches within {formatPercent(MATCH_LIMIT)}, {countOf(rows, 'CLOSE')} are within {formatPercent(CLOSE_LIMIT)} and {countOf(rows, 'MISSES')} miss. Both misses are about solar power.</p>
    <div className="know-links real-open"><button type="button" onClick={() => onOpen(MINXSS)}>Open MinXSS-1 in the app</button></div>

    <ComparisonRows satellite="MinXSS-1" rows={rows} sources={MINXSS_SOURCES} after={{
      Power: <p className="eval-text">The two misses point in opposite directions. The app says less than the team designed for, and more than the satellite took in flight. A small satellite takes only what its battery and electronics can use, so read the app’s figure as the most you could get and leave room below it.</p>,
      'Air drag': <p className="eval-text">The app takes a falling satellite to tumble, which gives {cm2(areaM2)} cm² here. The real date needs {cm2(fits)} cm². So the size alone gave a good area for this CubeSat, where it was more than twice too large for TRMM. With the usual allowance for more or less drag, the app’s dates run from {day(fall.early.reentry!)} to {day(fall.late.reentry!)}, and the real one, 6 May 2017, is inside.</p>
    }} />

    <section className="eval-group" aria-label="MinXSS-1: not compared">
      <h2>What we could not compare</h2>
      <dl className="real-gaps">
        <div><dt>Data sent down each day</dt><dd>The team expected 449 to 600 kB a day. Radio contact time alone would allow about {(contactKb / 1000).toFixed(1)} MB in the app. The papers give no transmit power or full antenna pattern, so we could not work out how much of that time the link was good enough.</dd></div>
        <div><dt>Battery use and temperature</dt><dd>The charge level in flight is published, 40 to 80%, but not how much one shadow used. The papers give no surface values to work out a temperature.</dd></div>
        <div><dt>Pointing</dt><dd>The app takes the pointing error as an input. It does not predict one.</dd></div>
      </dl>
      <p className="eval-text">Some inputs had to be assumed because we found no published figure: {MINXSS_ASSUMED}. The camera fields are only filled in so that the mission opens. MinXSS-1 had no camera.</p>
    </section>
  </Card>;
}
