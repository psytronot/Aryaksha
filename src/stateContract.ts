export type StateFrame = 'KEPLERIAN_ECI_APPROX' | 'KEPLERIAN_J2_SECULAR_APPROX' | 'TEME' | 'EME2000';
export type StateTimeScale = 'UTC' | 'TAI';
export type StateModel = 'classicalKeplerian' | 'j2SecularKeplerian' | 'sgp4' | 'orekit';

export type CartesianStateVector = {
  positionKm: [number, number, number];
  velocityKmS: [number, number, number];
  frame: StateFrame;
  timeScale: StateTimeScale;
  epoch: string;
};

export const STATE_MODEL_CONTRACTS: Record<StateModel, Pick<CartesianStateVector, 'frame' | 'timeScale'>> = {
  classicalKeplerian: { frame: 'KEPLERIAN_ECI_APPROX', timeScale: 'UTC' },
  j2SecularKeplerian: { frame: 'KEPLERIAN_J2_SECULAR_APPROX', timeScale: 'UTC' },
  sgp4: { frame: 'TEME', timeScale: 'UTC' },
  orekit: { frame: 'EME2000', timeScale: 'TAI' },
};

function isVector3(value: unknown): value is [number, number, number] {
  return Array.isArray(value)
    && value.length === 3
    && value.every(component => typeof component === 'number' && Number.isFinite(component));
}

function isUtcEpoch(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function isTaiEpoch(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(value)
    && Number.isFinite(Date.parse(value + 'Z'));
}

/**
 * Validate a Cartesian state at an API/model boundary. Vector property names
 * fix the units as km and km/s; frame and time scale are never inferred.
 */
export function validateStateVector(value: unknown, model?: StateModel): CartesianStateVector {
  if (!value || typeof value !== 'object') {
    throw new Error('State vector must be an object.');
  }
  const candidate = value as Record<string, unknown>;
  if (!isVector3(candidate.positionKm) || !isVector3(candidate.velocityKmS)) {
    throw new Error('State vector positionKm and velocityKmS must contain three finite components.');
  }
  if (candidate.frame !== 'KEPLERIAN_ECI_APPROX' && candidate.frame !== 'KEPLERIAN_J2_SECULAR_APPROX' && candidate.frame !== 'TEME' && candidate.frame !== 'EME2000') {
    throw new Error('State vector frame is missing or unsupported.');
  }
  if (candidate.timeScale !== 'UTC' && candidate.timeScale !== 'TAI') {
    throw new Error('State vector time scale is missing or unsupported.');
  }
  if (candidate.frame === 'EME2000' && candidate.timeScale !== 'TAI') {
    throw new Error('Frame/time scale mismatch: EME2000 state vectors in this application contract must use TAI.');
  }
  if ((candidate.frame === 'TEME' || candidate.frame === 'KEPLERIAN_ECI_APPROX' || candidate.frame === 'KEPLERIAN_J2_SECULAR_APPROX') && candidate.timeScale !== 'UTC') {
    throw new Error(`Frame/time scale mismatch: ${candidate.frame} state vectors in this application contract must use UTC.`);
  }
  if (typeof candidate.epoch !== 'string'
    || !(candidate.timeScale === 'UTC' ? isUtcEpoch(candidate.epoch) : isTaiEpoch(candidate.epoch))) {
    throw new Error(`State vector epoch must be an explicit valid ${candidate.timeScale} calendar timestamp.`);
  }

  if (model) {
    const expected = STATE_MODEL_CONTRACTS[model];
    if (candidate.frame !== expected.frame) {
      throw new Error(`Expected ${model} frame ${expected.frame}; received ${String(candidate.frame)}.`);
    }
    if (candidate.timeScale !== expected.timeScale) {
      throw new Error(`Expected ${model} time scale ${expected.timeScale}; received ${String(candidate.timeScale)}.`);
    }
  }

  return {
    positionKm: candidate.positionKm,
    velocityKmS: candidate.velocityKmS,
    frame: candidate.frame,
    timeScale: candidate.timeScale,
    epoch: candidate.epoch,
  };
}

/** Reject vector arithmetic unless frame, time scale and epoch all match. */
export function assertCompatibleStateVectors(
  left: CartesianStateVector,
  right: CartesianStateVector,
): void {
  const a = validateStateVector(left);
  const b = validateStateVector(right);
  if (a.frame !== b.frame) {
    throw new Error(`Incompatible state-vector frames: ${a.frame} and ${b.frame}.`);
  }
  if (a.timeScale !== b.timeScale) {
    throw new Error(`Incompatible state-vector time scales: ${a.timeScale} and ${b.timeScale}.`);
  }
  if (a.epoch !== b.epoch) {
    throw new Error('State vectors must refer to the same epoch before comparison or subtraction.');
  }
}
