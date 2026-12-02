export type HardwareTolerance = {
  kind: 'ABSOLUTE' | 'RELATIVE';
  value: number;
  unit: string;
};

export type HardwareEvidenceRecord = {
  evidenceId: string;
  subsystem: string;
  parameter: string;
  value: number;
  unit: string;
  operatingMode: string;
  tolerance: HardwareTolerance;
  conditions: Record<string, string | number | boolean>;
  source: {
    issuer: string;
    documentNumber: string;
    revision: string;
    issueDate: string;
    page: string;
    section: string;
    sourceUri: string;
  };
};

export type HardwareBaseline = {
  schemaVersion: '1.0';
  baselineId: string;
  revision: string;
  effectiveAt: string;
  spacecraft: { busId: string; busRevision: string };
  subsystems: Array<{
    subsystem: string;
    manufacturer: string;
    model: string;
    partNumber: string;
    operatingModes: string[];
  }>;
  evidence: HardwareEvidenceRecord[];
};

export type HardwareBaselineValidation = {
  valid: boolean;
  errors: string[];
  warnings: string[];
  evidenceCount: number;
};

export type HardwareBaselineSnapshot = {
  schemaVersion: '1.0';
  baselineId: string;
  baselineRevision: string;
  snapshotHash: string;
  baseline: HardwareBaseline;
};

export type HardwareValidationOptions = {
  now: Date;
  /** Optional explicit freshness policy. No implicit age limit is applied. */
  maxEvidenceAgeDays?: number;
};

const SUPPORTED_UNITS = new Set([
  'N m', 'N m s', 'W', 'Wh', 'J', 'kg', 'kg m2', 'K', '°C',
  'Hz', 'MHz', 'GHz', 'dB', 'dBm', 'dBi', 'm', 'mm', 'µm',
  'deg', 'arcsec', 'bit/s', 'Mbps', 'km', 'km/s', 'V', 'A',
  'kg/m3', 'W/m2', 'm2', 'pixels', '1', '%',
]);

function nonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string'
    || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?$/.test(value)) return false;
  const normalized = value.length === 10 ? value + 'T00:00:00Z' : value;
  const parsed = new Date(normalized);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value.slice(0, 10);
}

export function validateHardwareBaseline(
  baseline: HardwareBaseline,
  options: HardwareValidationOptions,
): HardwareBaselineValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!baseline || typeof baseline !== 'object') {
    return { valid: false, errors: ['Hardware baseline must be an object.'], warnings, evidenceCount: 0 };
  }
  if (baseline.schemaVersion !== '1.0') errors.push('Unsupported hardware baseline schema version.');
  if (!nonBlank(baseline.baselineId)) errors.push('Baseline ID is required.');
  if (!nonBlank(baseline.revision)) errors.push('Baseline revision is required.');
  if (!validDate(baseline.effectiveAt)) errors.push('Baseline effectiveAt must be a valid ISO date/time.');
  if (!baseline.spacecraft || !nonBlank(baseline.spacecraft.busId) || !nonBlank(baseline.spacecraft.busRevision)) {
    errors.push('Spacecraft bus ID and revision are required.');
  }
  if (!Array.isArray(baseline.subsystems) || baseline.subsystems.length === 0) {
    errors.push('At least one spacecraft subsystem is required.');
  }
  if (!Array.isArray(baseline.evidence) || baseline.evidence.length === 0) {
    errors.push('At least one traceable hardware evidence record is required.');
  }
  if (!(options?.now instanceof Date) || !Number.isFinite(options.now.getTime())) {
    errors.push('A valid validation clock is required.');
  }
  if (options?.maxEvidenceAgeDays !== undefined
    && (!Number.isFinite(options.maxEvidenceAgeDays) || options.maxEvidenceAgeDays < 0)) {
    errors.push('Maximum evidence age must be a finite non-negative number of days.');
  }

  const subsystemKeys = new Set<string>();
  for (const [index, item] of (baseline.subsystems ?? []).entries()) {
    const label = `Subsystem ${index + 1}`;
    if (!item || ![item.subsystem, item.manufacturer, item.model, item.partNumber].every(nonBlank)) {
      errors.push(`${label} requires subsystem, manufacturer, model and part number.`);
      continue;
    }
    const key = item.subsystem.trim().toUpperCase();
    if (subsystemKeys.has(key)) errors.push(`Duplicate subsystem baseline entry: ${item.subsystem}.`);
    subsystemKeys.add(key);
    if (!Array.isArray(item.operatingModes) || item.operatingModes.length === 0
      || !item.operatingModes.every(nonBlank)) {
      errors.push(`${label} must declare at least one operating mode.`);
    }
  }

  const evidenceIds = new Set<string>();
  const valuesByCondition = new Map<string, HardwareEvidenceRecord>();
  for (const [index, record] of (baseline.evidence ?? []).entries()) {
    const label = `Evidence record ${index + 1}`;
    if (!record || !nonBlank(record.evidenceId)) {
      errors.push(`${label} requires an evidence ID.`);
      continue;
    }
    if (evidenceIds.has(record.evidenceId)) errors.push(`Duplicate evidence ID: ${record.evidenceId}.`);
    evidenceIds.add(record.evidenceId);

    if (!nonBlank(record.subsystem) || !nonBlank(record.parameter) || !nonBlank(record.operatingMode)) {
      errors.push(`${label} requires subsystem, parameter and operating mode.`);
    }
    if (!Number.isFinite(record.value)) errors.push(`${label} value must be finite.`);
    if (!nonBlank(record.unit) || !SUPPORTED_UNITS.has(record.unit)) {
      errors.push(`${label} unit is missing or unsupported: ${String(record.unit)}.`);
    }
    const toleranceValid = !!record.tolerance
      && ['ABSOLUTE', 'RELATIVE'].includes(record.tolerance.kind)
      && Number.isFinite(record.tolerance.value)
      && record.tolerance.value >= 0
      && (record.tolerance.kind === 'ABSOLUTE'
        ? record.tolerance.unit === record.unit
        : record.tolerance.unit === '1' && record.tolerance.value <= 1);
    if (!toleranceValid) {
      errors.push(`${label} tolerance must be finite and non-negative; absolute tolerance uses the evidence unit, relative tolerance uses unit '1' and a fraction from 0 to 1.`);
    }
    if (!record.conditions || typeof record.conditions !== 'object' || Array.isArray(record.conditions)
      || !Object.values(record.conditions).every(value =>
        typeof value === 'string' || typeof value === 'boolean'
        || (typeof value === 'number' && Number.isFinite(value)))) {
      errors.push(`${label} conditions must be a finite, typed condition map.`);
    }
    const source = record.source;
    if (!source || ![
      source.issuer, source.documentNumber, source.revision, source.page, source.section, source.sourceUri,
    ].every(nonBlank) || !validDate(source.issueDate)) {
      errors.push(`${label} source must identify issuer, document number, revision, issue date, page, section and URI.`);
    } else {
      try {
        const uri = new URL(source.sourceUri);
        if (uri.protocol !== 'https:' && uri.protocol !== 'http:') errors.push(`${label} source URI must use HTTP or HTTPS.`);
      } catch {
        errors.push(`${label} source URI must be a valid HTTP or HTTPS URL.`);
      }
      if (options.maxEvidenceAgeDays !== undefined && options.now instanceof Date) {
        const ageDays = (options.now.getTime() - Date.parse(
          source.issueDate.length === 10 ? source.issueDate + 'T00:00:00Z' : source.issueDate,
        )) / 86400000;
        if (ageDays > options.maxEvidenceAgeDays) {
          errors.push(`${label} is stale under the explicit ${options.maxEvidenceAgeDays}-day evidence policy.`);
        }
        if (ageDays < 0) warnings.push(`${label} issue date is later than the validation clock.`);
      }
    }

    const key = [
      record.subsystem?.trim().toUpperCase(),
      record.parameter?.trim().toLowerCase(),
      record.operatingMode?.trim().toUpperCase(),
      canonicalJson(record.conditions ?? {}),
    ].join('|');
    const previous = valuesByCondition.get(key);
    if (previous && (previous.value !== record.value
      || previous.unit !== record.unit
      || previous.tolerance?.kind !== record.tolerance?.kind
      || previous.tolerance?.value !== record.tolerance?.value)) {
      errors.push(`Conflicting hardware evidence values for ${record.subsystem}.${record.parameter} in mode ${record.operatingMode}.`);
    } else if (!previous) {
      valuesByCondition.set(key, record);
    }
    const subsystemBaseline = (baseline.subsystems ?? []).find(item => item.subsystem.trim().toUpperCase() === record.subsystem?.trim().toUpperCase());
    if (!subsystemBaseline) {
      errors.push(`${label} references a subsystem absent from the baseline.`);
    } else if (!subsystemBaseline.operatingModes.includes(record.operatingMode)) {
      errors.push(`${label} uses operating mode ${record.operatingMode} not declared by its subsystem baseline.`);
    }
  }

  return { valid: errors.length === 0, errors, warnings, evidenceCount: baseline.evidence?.length ?? 0 };
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const object = value as Record<string, unknown>;
  return '{' + Object.keys(object).sort()
    .map(key => JSON.stringify(key) + ':' + canonicalJson(object[key]))
    .join(',') + '}';
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

/** Create a deterministic SHA-256 snapshot; no timestamp is added implicitly. */
export async function createHardwareBaselineSnapshot(
  baseline: HardwareBaseline,
): Promise<HardwareBaselineSnapshot> {
  const validation = validateHardwareBaseline(baseline, { now: new Date() });
  if (!validation.valid) throw new Error(`Cannot snapshot an invalid hardware baseline: ${validation.errors.join(' ')}`);
  const detached = JSON.parse(JSON.stringify(baseline)) as HardwareBaseline;
  const canonical = canonicalJson(detached);
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto SHA-256 is unavailable in this runtime.');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const snapshotHash = [...new Uint8Array(digest)]
    .map(byte => byte.toString(16).padStart(2, '0')).join('');
  return deepFreeze({
    schemaVersion: '1.0',
    baselineId: detached.baselineId,
    baselineRevision: detached.revision,
    snapshotHash,
    baseline: detached,
  });
}
