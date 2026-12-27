import { describe, expect, it } from 'vitest';
import { nextTab } from '../src/tabKeys';

describe('nextTab', () => {
  it('moves with the arrow keys and wraps at both ends', () => {
    expect(nextTab('ArrowRight', 0, 3)).toBe(1);
    expect(nextTab('ArrowRight', 2, 3)).toBe(0);
    expect(nextTab('ArrowLeft', 0, 3)).toBe(2);
  });
  it('jumps to the first and last tab', () => {
    expect(nextTab('Home', 1, 3)).toBe(0);
    expect(nextTab('End', 1, 3)).toBe(2);
  });
  it('leaves other keys alone', () => {
    for (const key of ['Tab', 'Enter', ' ', 'ArrowDown', 'a']) expect(nextTab(key, 1, 3)).toBeNull();
  });
});
