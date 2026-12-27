export type Matrix = number[][];

export const identity = (n: number): Matrix => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
export const transpose = (a: Matrix): Matrix => a[0].map((_, j) => a.map(row => row[j]));
export const multiply = (a: Matrix, b: Matrix): Matrix => a.map(row => b[0].map((_, j) => row.reduce((sum, value, k) => sum + value * b[k][j], 0)));
export const addMatrix = (a: Matrix, b: Matrix): Matrix => a.map((row, i) => row.map((value, j) => value + b[i][j]));
export const applyMatrix = (a: Matrix, v: number[]): number[] => a.map(row => row.reduce((sum, value, k) => sum + value * v[k], 0));
/** F · P · Fᵀ, forced symmetric so rounding cannot build up over many updates. */
export function congruence(f: Matrix, p: Matrix): Matrix {
  const out = multiply(multiply(f, p), transpose(f));
  return out.map((row, i) => row.map((value, j) => (value + out[j][i]) / 2));
}

/**
 * Inverse of a symmetric positive-definite matrix, or null when it is not one.
 * Rows and columns are scaled to a unit diagonal first because the state mixes km and km/s.
 */
export function invertSpd(a: Matrix): Matrix | null {
  const n = a.length;
  const scale = a.map((row, i) => 1 / Math.sqrt(row[i]));
  if (!scale.every(value => Number.isFinite(value) && value > 0)) return null;
  const l = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = a[i][j] * scale[i] * scale[j];
      for (let k = 0; k < j; k++) sum -= l[i][k] * l[j][k];
      if (i === j) {
        if (!(sum > 1e-13)) return null;
        l[i][i] = Math.sqrt(sum);
      } else l[i][j] = sum / l[j][j];
    }
  }
  const inverseL = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let j = 0; j < n; j++) {
    for (let i = j; i < n; i++) {
      let sum = i === j ? 1 : 0;
      for (let k = j; k < i; k++) sum -= l[i][k] * inverseL[k][j];
      inverseL[i][j] = sum / l[i][i];
    }
  }
  return a.map((_, i) => a.map((_, j) => {
    let sum = 0;
    for (let k = Math.max(i, j); k < n; k++) sum += inverseL[k][i] * inverseL[k][j];
    return sum * scale[i] * scale[j];
  }));
}

/** Inverse of any square matrix, or null when it has none. */
export function invert(a: Matrix): Matrix | null {
  const n = a.length, rows = a.map((row, i) => [...row, ...identity(n)[i]]);
  for (let k = 0; k < n; k++) {
    let best = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(rows[i][k]) > Math.abs(rows[best][k])) best = i;
    [rows[k], rows[best]] = [rows[best], rows[k]];
    const pivot = rows[k][k];
    if (!(Math.abs(pivot) > 0)) return null;
    rows[k] = rows[k].map(v => v / pivot);
    for (let i = 0; i < n; i++) if (i !== k && rows[i][k] !== 0) { const f = rows[i][k]; rows[i] = rows[i].map((v, j) => v - f * rows[k][j]); }
  }
  return rows.map(row => row.slice(n));
}
