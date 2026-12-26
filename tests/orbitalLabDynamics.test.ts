import { describe, expect, it } from "vitest";
import {
  altitudeAboveEllipsoidKm, atmosphericDensity, compareTwoBodyPerturbed, inCylindricalEclipse,
  j2Acceleration, MU_EARTH_KM3_S2, propagateBackwards, propagatePerturbed, thirdBodyAcceleration
} from "../src/orbitalLabDynamics";

const circularState = { positionKm: [7000,0,0] as [number,number,number], velocityKmS: [0,Math.sqrt(MU_EARTH_KM3_S2/7000),0] as [number,number,number] };

describe("Orbital Lab dynamics integration", () => {
  it("computes finite J2 acceleration with the expected equatorial radial sign", () => {
    const a=j2Acceleration([7000,0,0]);
    expect(a.every(Number.isFinite)).toBe(true);
    expect(a[0]).toBeLessThan(0);
    expect(Math.abs(a[1])).toBeLessThan(1e-15);
  });
  it("returns to the start when it goes back and then forward, with every force on", () => {
    const low={positionKm:[6728,0,0] as [number,number,number],velocityKmS:[0,1,7.63] as [number,number,number]};
    const forces={j2:true,drag:{cd:3,areaM2:2,massKg:500},constantAccelerationMS2:[1e-6,0,0] as [number,number,number]};
    const again=propagatePerturbed(propagateBackwards(low,20000,forces,1e-12),20000,forces,1e-12).finalState;
    expect(Math.hypot(...again.positionKm.map((x,i)=>x-low.positionKm[i]))).toBeLessThan(1e-4);
  });
  it("matches the published standard atmosphere and never jumps or rises with altitude", () => {
    // Values as printed in NASA GMAT's EarthExponentialAtmosphereData.txt.
    for (const [altitude, density] of [[100,5.297e-7],[200,2.789e-10],[400,3.725e-12],[600,1.454e-13],[800,1.170e-14],[1000,3.019e-15]]) {
      expect(atmosphericDensity(altitude)/density).toBeCloseTo(1,9);
      expect(atmosphericDensity(altitude-1e-6)/density).toBeCloseTo(1,5);
    }
    // Between table altitudes the published formula applies: 7.248e-11*exp(-25/45.546).
    expect(atmosphericDensity(275)/(7.248e-11*Math.exp(-25/45.546))).toBeCloseTo(1,2);
    for (let h=0; h<1500; h+=7) expect(atmosphericDensity(h+7)).toBeLessThan(atmosphericDensity(h));
    expect(() => atmosphericDensity(-1)).toThrow(/altitude/);
  });
  it("measures altitude for drag from the flattened Earth", () => {
    expect(altitudeAboveEllipsoidKm([6778.137,0,0])).toBeCloseTo(400,6);
    expect(altitudeAboveEllipsoidKm([0,0,6756.752])).toBeCloseTo(400,2);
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
    expect(result.model).toContain("Exponential-atmosphere drag (medium solar activity)");
  });
});
