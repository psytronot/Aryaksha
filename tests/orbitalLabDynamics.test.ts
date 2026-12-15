import { describe, expect, it } from "vitest";
import {
  atmosphericDensityExponential, compareTwoBodyPerturbed, inCylindricalEclipse,
  j2Acceleration, MU_EARTH_KM3_S2, propagatePerturbed, thirdBodyAcceleration
} from "../src/orbitalLabDynamics";

const circularState = { positionKm: [7000,0,0] as [number,number,number], velocityKmS: [0,Math.sqrt(MU_EARTH_KM3_S2/7000),0] as [number,number,number] };

describe("Orbital Lab dynamics integration", () => {
  it("computes finite J2 acceleration with the expected equatorial radial sign", () => {
    const a=j2Acceleration([7000,0,0]);
    expect(a.every(Number.isFinite)).toBe(true);
    expect(a[0]).toBeLessThan(0);
    expect(Math.abs(a[1])).toBeLessThan(1e-15);
  });
  it("decreases exponential atmospheric density with altitude", () => {
    expect(atmosphericDensityExponential(500)).toBeLessThan(atmosphericDensityExponential(400));
  });
  it("detects cylindrical eclipse behind Earth and rejects invalid Sun vectors", () => {
    expect(inCylindricalEclipse([-7000,0,0],[149597870.7,0,0])).toBe(true);
    expect(() => inCylindricalEclipse([-7000,0,0],[0,0,0])).toThrow(/Sun vector/);
  });
  it("computes differential third-body acceleration as a finite vector", () => {
    const a=thirdBodyAcceleration([7000,0,0],[149597870.7,0,0],1.32712440018e11);
    expect(a).toHaveLength(3);
    expect(a.every(Number.isFinite)).toBe(true);
  });
  it("propagates a two-body state with adaptive step diagnostics", () => {
    const result=propagatePerturbed(circularState,3600,{},1e-9,30);
    expect(result.acceptedSteps).toBeGreaterThan(0);
    expect(result.finalState.positionKm.every(Number.isFinite)).toBe(true);
    expect(result.elapsedSeconds).toBeCloseTo(3600,8);
  });
  it("separates a J2 trajectory from the two-body reference", () => {
    const result=compareTwoBodyPerturbed(circularState,3600,{j2:true},1e-9);
    expect(result.positionDifferenceKm).toBeGreaterThan(1);
    expect(result.velocityDifferenceKmS).toBeGreaterThan(0);
  });
  it("rejects invalid states, tolerances and propagation horizons", () => {
    expect(() => propagatePerturbed({positionKm:[0,0,0],velocityKmS:[0,0,0]},10)).toThrow(/outside Earth/);
    expect(() => propagatePerturbed(circularState,10,{},1e-15)).toThrow(/tolerance/);
    expect(() => propagatePerturbed(circularState,700000,{})).toThrow(/604800/);
  });
  it("rejects invalid drag properties and evaluates drag with Earth co-rotation", () => {
    expect(() => propagatePerturbed(circularState,60,{drag:{cd:-1,areaM2:2,massKg:500}})).toThrow(/Drag requires/);
    const result=propagatePerturbed(circularState,600,{drag:{cd:2.2,areaM2:2,massKg:500}},1e-8);
    expect(result.finalState.velocityKmS.every(Number.isFinite)).toBe(true);
    expect(result.model).toContain("Exponential-atmosphere drag");
  });
});
