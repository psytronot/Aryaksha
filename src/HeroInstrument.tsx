import { useEffect, useRef, useState } from 'react';

/**
 * Home-page 3D instrument. The rendered still shows first, so the page never waits for WebGL;
 * the live scene replaces it once it has drawn, and the still remains if WebGL is unavailable.
 */
export default function HeroInstrument() {
  const host = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | undefined;
    const start = () => {
      import('./brand3d/heroScene')
        .then(({ startHeroScene }) => {
          if (cancelled || !host.current) return;
          stop = startHeroScene(host.current, () => setLive(true), () => setLive(false));
        })
        .catch(error => console.warn('Aryaksha: the 3D instrument could not start; showing the still image.', error));
    };
    const timer = window.setTimeout(start, 250);
    return () => { cancelled = true; window.clearTimeout(timer); stop?.(); };
  }, []);

  return (
    <div className={live ? 'hero-instrument is-live' : 'hero-instrument'}>
      <img src="/brand/hero.webp" width={1400} height={1400} alt="Brass celestial globe on a tilted axis, circled by graduated rings and a small satellite" />
      <div ref={host} className="hero-instrument-canvas" aria-hidden="true" />
    </div>
  );
}
