import type { KeyboardEvent } from 'react';

/** The tab that a key moves to, or null when the key does nothing in a row of tabs. */
export function nextTab(key: string, index: number, count: number): number | null {
  if (key === 'ArrowRight') return (index + 1) % count;
  if (key === 'ArrowLeft') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/** onKeyDown for a role="tablist": arrow keys, Home and End open another tab and move focus to it. */
export function tabKeys(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')];
  const index = tabs.indexOf(event.target as HTMLElement);
  const next = index < 0 ? null : nextTab(event.key, index, tabs.length);
  if (next === null) return;
  event.preventDefault();
  tabs[next].focus();
  tabs[next].click();
}
