import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { orbitFromAltitude } from '../src/engineering';
import { benchmarks, REFERENCE_MISSION, REFERENCE_PAYLOAD, REFERENCE_SPACECRAFT } from '../src/evaluation/benchmarks';
import { getGlossaryEntry } from '../src/glossary';
import { modelCards } from '../src/knowledge/modelCards';
import { evaluationTerms } from '../src/knowledge/terms';

const design = { mission: REFERENCE_MISSION, payload: REFERENCE_PAYLOAD, spacecraft: REFERENCE_SPACECRAFT, orbit: orbitFromAltitude(550, 97.6) };
const steps = (id: string) => modelCards.find(card => card.id === id)!.worked(design).map(step => step.result);

describe('engineering knowledge', () => {
  it('has one card per model and a card for every benchmarked model', () => {
    const ids = modelCards.map(card => card.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const benchmark of benchmarks) expect(ids, benchmark.id).toContain(benchmark.model);
    // The telemetry detector is scored separately; every other card needs at least one benchmark.
    for (const id of ids.filter(id => id !== 'telemetry')) expect(benchmarks.some(item => item.model === id), id).toBe(true);
  });

  it('works every example with real numbers', () => {
    for (const card of modelCards) for (const step of card.worked(design)) {
      expect(`${step.working} ${step.result}`, `${card.id}: ${step.label}`).not.toMatch(/NaN|N\/A|Infinity|undefined/);
    }
  });

  it('gives known answers for a 550 km Sun-synchronous orbit', () => {
    expect(steps('two-body')).toEqual(['6928.1 km', '95.65 min', '15.05']);
    expect(steps('numerical')[1]).toMatch(/^0\.98\d° per day$/);
  });

  it('keeps the engineer’s review pack in step with the models', () => {
    const pack = readFileSync('docs/ENGINEERING_REVIEW_PACK.md', 'utf8');
    for (const [index, card] of modelCards.entries()) {
      for (const text of [`### ${index + 1}. ${card.name}\n`, card.equation, card.useFor, card.doNotUseFor, ...card.assumptions]) expect(pack).toContain(text);
    }
    for (const benchmark of benchmarks) expect(pack).toContain(`\`${benchmark.id}\``);
  });

  it('adds its terms to the shared glossary without replacing any', () => {
    for (const term of evaluationTerms) expect(getGlossaryEntry(term.term)).toBe(term);
    expect(getGlossaryEntry('Verification')?.term).toBe('Verification');
  });
});
