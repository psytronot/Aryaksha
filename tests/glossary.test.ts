import { describe, expect, it } from 'vitest';
import { getGlossaryEntries, getGlossaryEntry } from '../src/glossary';

describe('glossary lookup', () => {
  it('returns nothing for labels without a definition', () => {
    for (const label of ['Telemetry Intelligence', 'Mission Analysis', 'Run Mission', '', '·']) {
      expect(getGlossaryEntry(label), label).toBeUndefined();
    }
  });

  it('finds every entry by its term and still resolves Greek symbols', () => {
    for (const entry of getGlossaryEntries()) expect(getGlossaryEntry(entry.term), entry.term).toBeDefined();
    expect(getGlossaryEntry('ε')?.term).toBe('Emissivity');
    expect(getGlossaryEntry('Emissivity')?.term).toBe('Emissivity');
  });

  it('keeps field-label aliases working', () => {
    expect(getGlossaryEntry('FIELD OF VIEW')?.acronym).toBe('FOV');
    expect(getGlossaryEntry('MIN ELEVATION')?.term).toBe('Minimum Elevation');
  });
});
