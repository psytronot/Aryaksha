/**
 * Verified-formula foundation for a prismatic, linearly elastic cantilever
 * with a rectangular section and a transverse point load at its free end.
 *
 * SI units are mandatory. This is an Euler-Bernoulli small-deflection model;
 * it is not a general beam, shell, composite or finite-element solver.
 */

export interface MaterialProvenance {
  /** Traceable source title, URL, standard, datasheet or explicit test-fixture label. */
  source: string;
  /** Source revision, document revision or dataset version. */
  revision: string;
}

export interface BeamMaterial {
  id: string;
  name: string;
  /** Young's modulus in Pa. */
  elasticModulusPa: number;
  /** Mass density in kg/m^3. */
  densityKgM3: number;
  /** User-supplied allowable bending stress in Pa; no default is assumed. */
  allowableBendingStressPa: number;
  provenance: MaterialProvenance;
}

export interface RectangularCantileverCase {
  id: string;
  /** Fixed-to-free beam length in m. */
  lengthM: number;
  /** Rectangular section width in m. */
  widthM: number;
  /** Magnitude of transverse free-end point load in N. */
  tipLoadN: number;
  /** Maximum permitted free-end deflection in m. */
  maximumTipDeflectionM: number;
  material: BeamMaterial;
}

export interface RectangularCantileverAnalysis {
  loadCaseId: string;
  materialId: string;
  widthM: number;
  heightM: number;
  secondMomentOfAreaM4: number;
  maximumBendingMomentNm: number;
  maximumBendingStressPa: number;
  stressUtilization: number;
  tipDeflectionM: number;
  massKg: number;
}

export interface BeamSizingBounds {
  minimumHeightM: number;
  maximumHeightM: number;
  /** Absolute bracket-width tolerance in m. Defaults to 1e-7 m. */
  heightToleranceM?: number;
  /** Maximum bisection iterations. Defaults to 100. */
  maximumIterations?: number;
}

export interface BeamSizingResult {
  status: 'OPTIMAL' | 'INFEASIBLE' | 'MAX_ITERATIONS';
  converged: boolean;
  iterations: number;
  analysis: RectangularCantileverAnalysis | null;
  diagnostics: string[];
}

function requirePositiveFinite(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a finite positive SI value.`);
  }
}

function validateCase(input: RectangularCantileverCase): void {
  if (!input.id.trim()) throw new Error('Load case id is required.');
  requirePositiveFinite(input.lengthM, 'lengthM');
  requirePositiveFinite(input.widthM, 'widthM');
  requirePositiveFinite(input.tipLoadN, 'tipLoadN');
  requirePositiveFinite(input.maximumTipDeflectionM, 'maximumTipDeflectionM');
  const material = input.material;
  if (!material.id.trim() || !material.name.trim()) {
    throw new Error('Material id and name are required.');
  }
  requirePositiveFinite(material.elasticModulusPa, 'elasticModulusPa');
  requirePositiveFinite(material.densityKgM3, 'densityKgM3');
  requirePositiveFinite(material.allowableBendingStressPa, 'allowableBendingStressPa');
  if (!material.provenance.source.trim() || !material.provenance.revision.trim()) {
    throw new Error('Material provenance source and revision are required.');
  }
}

/**
 * Euler-Bernoulli cantilever relations:
 * I = b h^3 / 12; Mmax = F L; sigmaMax = Mmax (h/2) / I;
 * deltaTip = F L^3 / (3 E I); mass = rho b h L.
 */
export function analyzeRectangularCantilever(
  input: RectangularCantileverCase,
  heightM: number,
): RectangularCantileverAnalysis {
  validateCase(input);
  requirePositiveFinite(heightM, 'heightM');

  const { lengthM, widthM, tipLoadN, material } = input;
  const secondMomentOfAreaM4 = (widthM * heightM ** 3) / 12;
  const maximumBendingMomentNm = tipLoadN * lengthM;
  const maximumBendingStressPa =
    (maximumBendingMomentNm * (heightM / 2)) / secondMomentOfAreaM4;
  const tipDeflectionM =
    (tipLoadN * lengthM ** 3) / (3 * material.elasticModulusPa * secondMomentOfAreaM4);
  const massKg = material.densityKgM3 * widthM * heightM * lengthM;
  const derived = [secondMomentOfAreaM4,maximumBendingMomentNm,maximumBendingStressPa,
    maximumBendingStressPa / material.allowableBendingStressPa,tipDeflectionM,massKg];
  if (!derived.every(Number.isFinite) || derived.some(value => value < 0)) {
    throw new Error('Cantilever analysis overflowed or produced non-finite physical results.');
  }

  return {
    loadCaseId: input.id,
    materialId: material.id,
    widthM,
    heightM,
    secondMomentOfAreaM4,
    maximumBendingMomentNm,
    maximumBendingStressPa,
    stressUtilization: maximumBendingStressPa / material.allowableBendingStressPa,
    tipDeflectionM,
    massKg,
  };
}

/**
 * One-dimensional minimum-mass sizing for section height.
 * Feasibility is monotonic for this specific load case: increasing height
 * decreases bending stress and tip deflection while increasing mass.
 */
export function optimizeRectangularCantilever(
  input: RectangularCantileverCase,
  bounds: BeamSizingBounds,
): BeamSizingResult {
  validateCase(input);
  requirePositiveFinite(bounds.minimumHeightM, 'minimumHeightM');
  requirePositiveFinite(bounds.maximumHeightM, 'maximumHeightM');
  if (bounds.maximumHeightM < bounds.minimumHeightM) {
    throw new Error('maximumHeightM must be greater than or equal to minimumHeightM.');
  }
  const tolerance = bounds.heightToleranceM ?? 1e-7;
  const maximumIterations = bounds.maximumIterations ?? 100;
  requirePositiveFinite(tolerance, 'heightToleranceM');
  if (!Number.isInteger(maximumIterations) || maximumIterations < 1 || maximumIterations > 10_000) {
    throw new Error('maximumIterations must be an integer from 1 to 10,000.');
  }

  const feasible = (analysis: RectangularCantileverAnalysis) =>
    analysis.maximumBendingStressPa <= input.material.allowableBendingStressPa &&
    analysis.tipDeflectionM <= input.maximumTipDeflectionM;

  let lower = bounds.minimumHeightM;
  let upper = bounds.maximumHeightM;
  const lowerAnalysis = analyzeRectangularCantilever(input, lower);
  if (feasible(lowerAnalysis)) {
    return { status: 'OPTIMAL', converged: true, iterations: 0, analysis: lowerAnalysis, diagnostics: [] };
  }

  const upperAnalysis = analyzeRectangularCantilever(input, upper);
  if (!feasible(upperAnalysis)) {
    const diagnostics: string[] = [];
    if (upperAnalysis.maximumBendingStressPa > input.material.allowableBendingStressPa) {
      diagnostics.push('maximumHeightM: bending stress exceeds allowableBendingStressPa');
    }
    if (upperAnalysis.tipDeflectionM > input.maximumTipDeflectionM) {
      diagnostics.push('maximumHeightM: tip deflection exceeds maximumTipDeflectionM');
    }
    return { status: 'INFEASIBLE', converged: false, iterations: 0, analysis: null, diagnostics };
  }

  let iterations = 0;
  while (upper - lower > tolerance && iterations < maximumIterations) {
    const midpoint = (lower + upper) / 2;
    const candidate = analyzeRectangularCantilever(input, midpoint);
    if (feasible(candidate)) upper = midpoint;
    else lower = midpoint;
    iterations += 1;
  }

  const analysis = analyzeRectangularCantilever(input, upper);
  const converged = upper - lower <= tolerance;
  return {
    status: converged ? 'OPTIMAL' : 'MAX_ITERATIONS',
    converged,
    iterations,
    analysis,
    diagnostics: converged ? [] : ['maximumIterations reached before heightToleranceM was satisfied'],
  };
}
