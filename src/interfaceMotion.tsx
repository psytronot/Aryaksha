import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, PointerEvent as ReactPointerEvent, RefObject } from 'react';

/** How long a press must last before it counts as a decision. */
export const HOLD_MS = 1200;
/** A page that loads faster than this never shows its skeleton. Matches the delay in interface-motion.css. */
const SKELETON_DELAY_MS = 150;

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
/** Effects that follow the pointer need a mouse, and a person who has not asked for less motion. */
const followsPointer = (event: ReactPointerEvent) => event.pointerType === 'mouse' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Keeps one marker behind the active item of a list, sliding it when the active item changes. */
export function useGlide(list: RefObject<HTMLElement | null>, activeSelector: string, active: string) {
  const marker = useRef<HTMLSpanElement>(null);
  const place = useRef((_slide: boolean) => {});
  place.current = slide => {
    const item = list.current?.querySelector<HTMLElement>(activeSelector), mark = marker.current;
    if (!mark) return;
    mark.hidden = !item;
    if (!item) return;
    if (!slide) mark.style.transition = 'none';
    mark.style.width = `${item.offsetWidth}px`;
    mark.style.height = `${item.offsetHeight}px`;
    mark.style.transform = `translate(${item.offsetLeft}px, ${item.offsetTop}px)`;
    if (!slide) { void mark.offsetWidth; mark.style.transition = ''; }
  };
  const placed = useRef(false);
  useLayoutEffect(() => { place.current(placed.current); placed.current = true; }, [active]);
  // Resizing, late fonts and a list that was hidden move the items without changing which one is active.
  useEffect(() => {
    if (!list.current) return;
    let size = `${list.current.offsetWidth}x${list.current.scrollHeight}`;
    const observer = new ResizeObserver(([{ target }]) => {
      const next = `${(target as HTMLElement).offsetWidth}x${target.scrollHeight}`;
      if (next !== size) { size = next; place.current(false); }
    });
    observer.observe(list.current);
    void document.fonts.ready.then(() => place.current(false));
    return () => observer.disconnect();
  }, [list]);
  return marker;
}

type HoldButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { onPress: () => void; onHold: () => void };
/** Holding confirms. A short press, a key or a screen reader calls onPress instead, so nobody has to hold. */
export function HoldButton({ onPress, onHold, className, children, ...rest }: HoldButtonProps) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(0);
  const held = useRef(false);
  const stop = () => { window.clearTimeout(timer.current); setHolding(false); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return <button type="button" {...rest} className={['hold-button', holding && 'is-holding', className].filter(Boolean).join(' ')}
    style={{ '--hold-ms': `${HOLD_MS}ms` } as React.CSSProperties}
    onPointerDown={event => {
      if (event.button !== 0) return;
      held.current = false;
      setHolding(true);
      timer.current = window.setTimeout(() => { held.current = true; setHolding(false); onHold(); }, HOLD_MS);
    }}
    onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
    onContextMenu={event => { if (holding) event.preventDefault(); }}
    // A key held down repeats, and must not count as the second press.
    onKeyDown={event => { if (event.repeat) event.preventDefault(); }}
    onClick={() => { if (held.current) held.current = false; else onPress(); }}>
    <span className="hold-fill" aria-hidden="true" />{children}
  </button>;
}

/** The button leans a few pixels towards the mouse. */
export const magnetic = {
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
    if (!followsPointer(event)) return;
    const node = event.currentTarget, parent = node.offsetParent?.getBoundingClientRect();
    if (!parent) return;
    // Layout position, which the pull itself does not change.
    const x = event.clientX - parent.left - node.offsetLeft - node.offsetWidth / 2, y = event.clientY - parent.top - node.offsetTop - node.offsetHeight / 2;
    node.style.translate = `${clamp(x * 0.09, 8)}px ${clamp(y * 0.2, 5)}px`;
  },
  onPointerLeave: (event: ReactPointerEvent<HTMLElement>) => { event.currentTarget.style.translate = ''; }
};

/** Leans an element's picture with the speed of the mouse, and lets it settle when the mouse stops. */
export function useVelocityTilt() {
  const last = useRef({ x: 0, time: 0, lean: 0 });
  const settle = useRef(0);
  useEffect(() => () => window.clearTimeout(settle.current), []);
  const rest = (node: HTMLElement) => { window.clearTimeout(settle.current); last.current = { x: 0, time: 0, lean: 0 }; node.style.setProperty('--lean', '0deg'); };
  return {
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      if (!followsPointer(event)) return;
      const node = event.currentTarget, { x, time, lean } = last.current, elapsed = event.timeStamp - time;
      const speed = time && elapsed > 0 && elapsed < 100 ? (event.clientX - x) / elapsed : 0;
      const next = lean * 0.7 + clamp(speed * 14, 16) * 0.3;
      last.current = { x: event.clientX, time: event.timeStamp, lean: next };
      node.style.setProperty('--lean', `${next.toFixed(2)}deg`);
      window.clearTimeout(settle.current);
      settle.current = window.setTimeout(() => rest(node), 90);
    },
    onPointerLeave: (event: ReactPointerEvent<HTMLElement>) => rest(event.currentTarget)
  };
}

/** Sits inside a button while its work runs. Pass a fraction only when the work reports one. */
export function ButtonProgress({ fraction }: { fraction?: number }) {
  return <span aria-hidden="true" className={fraction === undefined ? 'button-progress is-open-ended' : 'button-progress'} style={fraction === undefined ? undefined : { transform: `scaleX(${fraction})` }} />;
}

/** The outline of a workspace while its code loads. The page then fades in where the outline was. */
export function PageSkeleton() {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const main = root.current?.closest('main'), started = performance.now();
    return () => {
      if (!main || performance.now() - started < SKELETON_DELAY_MS) return;
      main.classList.add('is-handing-off');
      window.setTimeout(() => main.classList.remove('is-handing-off'), 400);
    };
  }, []);
  return <div ref={root} role="status" className="page page-skeleton"><p>Loading workspace…</p>
    <span className="skeleton is-title" /><span className="skeleton is-line" />
    <div className="report-grid"><span className="skeleton is-card" /><span className="skeleton is-card" /></div>
  </div>;
}

/** A disk that fills like a glass while the design on screen matches its saved copy, and drains when it does not. */
export function SaveMark({ size, saved }: { size: number; saved: boolean }) {
  const clip = useId();
  return <svg className={saved ? 'save-mark is-saved' : 'save-mark'} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <clipPath id={clip}><path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /></clipPath>
    <g clipPath={`url(#${clip})`} stroke="none"><g className="save-level"><path className="save-wave" d="M-24 3q6-5 12 0t12 0 12 0 12 0V30H-24z" /></g></g>
    <path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7M7 3v4a1 1 0 0 0 1 1h7" />
  </svg>;
}
