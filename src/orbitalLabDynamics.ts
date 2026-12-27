export type Vec3 = [number, number, number];
export type OrbitState = { positionKm: Vec3; velocityKmS: Vec3 };
export type ThirdBody = { positionKm: Vec3; muKm3S2: number };
export type DynamicsConfig = {
  j2?: boolean;
  /** `activity` is an activity index from activityIndex(). Left out, density is for medium solar activity. */
  drag?: { cd: number; areaM2: number; massKg: number; activity?: number };
  /** A steady push in one inertial direction, such as a leak. */
  constantAccelerationMS2?: Vec3;
  thirdBodySun?: ThirdBody;
  thirdBodyMoon?: ThirdBody;
  srp?: { sunPositionKm: Vec3; cr: number; areaM2: number; massKg: number; pressureNm2?: number };
};
export type PropagationResult = {
  finalState: OrbitState; elapsedSeconds: number; acceptedSteps: number; rejectedSteps: number;
  minStepSeconds: number; maxStepSeconds: number; relativeTolerance: number; model: string[];
};

export const MU_EARTH_KM3_S2 = 398600.4418;
export const EARTH_RADIUS_KM = 6378.137;
export const EARTH_J2 = 1.08262668e-3;
export const EARTH_FLATTENING = 1/298.257223563;
export const EARTH_ROTATION_RAD_S = 7.2921150e-5;
const SUN_PRESSURE_N_M2 = 4.56e-6;

const vec = (v: number[], label: string): Vec3 => {
  if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) throw new Error(label + " must contain exactly three finite values.");
  return [v[0], v[1], v[2]];
};
const add = (a: Vec3, b: Vec3): Vec3 => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0]*k,a[1]*k,a[2]*k];
const dot = (a: Vec3,b: Vec3): number => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a: Vec3,b: Vec3): Vec3 => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm = (a: Vec3): number => Math.hypot(...a);

export function j2Acceleration(positionKm: number[], mu = MU_EARTH_KM3_S2, radiusKm = EARTH_RADIUS_KM, j2 = EARTH_J2): Vec3 {
  const r = vec(positionKm, "Position"), r2 = dot(r,r), rNorm = Math.sqrt(r2);
  if (!(rNorm > radiusKm) || ![mu,radiusKm,j2].every(Number.isFinite) || mu <= 0 || radiusKm <= 0 || j2 < 0) throw new Error("J2 acceleration requires a finite exterior Earth position and valid gravity constants.");
  const z2r2 = r[2]*r[2]/r2;
  const factor = 1.5*j2*mu*radiusKm*radiusKm/(rNorm*rNorm*rNorm*rNorm*rNorm);
  return [factor*r[0]*(5*z2r2-1),factor*r[1]*(5*z2r2-1),factor*r[2]*(5*z2r2-3)];
}

/**
 * Altitude in km and air density in kg/m³, from the standard exponential atmosphere (CIRA-72 at moderate
 * solar activity): Vallado, Table 8-4, checked against the copy in NASA's GMAT.
 */
const DENSITY_TABLE: [number, number][] = [
  [0, 1.225], [25, 3.899e-2], [30, 1.774e-2], [40, 3.972e-3], [50, 1.057e-3], [60, 3.206e-4], [70, 8.770e-5],
  [80, 1.905e-5], [90, 3.396e-6], [100, 5.297e-7], [110, 9.661e-8], [120, 2.438e-8], [130, 8.484e-9],
  [140, 3.845e-9], [150, 2.070e-9], [180, 5.464e-10], [200, 2.789e-10], [250, 7.248e-11], [300, 2.418e-11],
  [350, 9.518e-12], [400, 3.725e-12], [450, 1.585e-12], [500, 6.967e-13], [600, 1.454e-13], [700, 3.614e-14],
  [800, 1.170e-14], [900, 5.245e-15], [1000, 3.019e-15]
];
const TOP_SCALE_HEIGHT_KM = 268;

/** Solar flux F10.7 (daily and 81-day average, in solar flux units) and the daily magnetic index Ap. */
export type SolarActivity = { f107: number; f107Average: number; ap: number };
/** Medium solar activity, which DENSITY_TABLE describes. */
export const MEDIUM_ACTIVITY = 140;

/**
 * How strongly the Sun is heating the upper air, as one number: the steady F10.7 at Ap 10 that gives the same
 * density. Fitted to NRLMSISE-00 by tools/atmosphere/activity.py.
 */
export function activityIndex({ f107, f107Average, ap }: SolarActivity): number {
  if (![f107,f107Average,ap].every(Number.isFinite) || f107 <= 0 || f107Average <= 0 || ap < 0) throw new Error("Solar activity needs a positive F10.7 and an Ap of zero or more.");
  const magnetic = (value: number) => 14.214*(1-Math.exp(-value/6.858))+0.281*value;
  return f107Average+0.385*(f107-f107Average)+magnetic(ap)-magnetic(10);
}

const ACTIVITY_ALTITUDES_KM = [120, 150, 200, 300, 400, 500, 600, 700, 800, 900, 1000];
/** Activity index, then ln(density / density at medium activity) at each altitude above. Same source as activityIndex. */
const ACTIVITY_TABLE: [number, number[]][] = [
  [60, [-0.035, -0.11, -0.46, -1.173, -1.761, -2.243, -2.418, -2.147, -1.7, -1.361, -1.186]],
  [80, [-0.026, -0.083, -0.317, -0.785, -1.172, -1.506, -1.701, -1.62, -1.319, -1.035, -0.877]],
  [100, [-0.017, -0.055, -0.198, -0.476, -0.704, -0.906, -1.049, -1.055, -0.901, -0.706, -0.579]],
  [120, [-0.009, -0.028, -0.094, -0.219, -0.321, -0.413, -0.484, -0.504, -0.453, -0.362, -0.291]],
  [MEDIUM_ACTIVITY, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  [170, [0.013, 0.041, 0.126, 0.277, 0.398, 0.507, 0.599, 0.652, 0.637, 0.552, 0.448]],
  [200, [0.025, 0.081, 0.24, 0.51, 0.722, 0.913, 1.078, 1.187, 1.19, 1.073, 0.896]],
  [250, [0.045, 0.146, 0.408, 0.824, 1.144, 1.429, 1.682, 1.866, 1.917, 1.802, 1.575]],
  [300, [0.063, 0.21, 0.556, 1.07, 1.456, 1.798, 2.106, 2.34, 2.433, 2.341, 2.109]]
];

/** Where x falls in an ascending list: the entry below it and the fraction of the way to the next. Held at the ends. */
function bracket(list: number[], x: number): [number, number] {
  let i = list.length-2;
  while (i > 0 && list[i] > x) i--;
  return [i, Math.min(1,Math.max(0,(x-list[i])/(list[i+1]-list[i])))];
}
const ACTIVITY_LEVELS = ACTIVITY_TABLE.map(([level]) => level);

function activityFactor(altitudeKm: number, activity: number): number {
  if (!Number.isFinite(activity)) throw new Error("The activity index must be a finite number.");
  if (activity === MEDIUM_ACTIVITY) return 1;
  const [row,up] = bracket(ACTIVITY_LEVELS,activity), [column,along] = bracket(ACTIVITY_ALTITUDES_KM,altitudeKm);
  const at = (values: number[]) => values[column]+along*(values[column+1]-values[column]);
  // Below 120 km solar activity makes little difference, so the effect fades out by 100 km.
  const fade = Math.min(1,Math.max(0,(altitudeKm-100)/20));
  return Math.exp(fade*((1-up)*at(ACTIVITY_TABLE[row][1])+up*at(ACTIVITY_TABLE[row+1][1])));
}

/**
 * Average air density in kg/m³ for an activity index, or for medium solar activity when none is given. Between
 * table altitudes the logarithm is interpolated, so there are no jumps for the integrator to trip on. This is an
 * average over the globe: density also changes between day and night, with season and with latitude.
 */
export function atmosphericDensity(altitudeKm: number, activity = MEDIUM_ACTIVITY): number {
  if (!Number.isFinite(altitudeKm) || altitudeKm < 0) throw new Error("Atmospheric density needs a finite altitude of zero or more.");
  return standardDensity(altitudeKm)*activityFactor(altitudeKm,activity);
}

function standardDensity(altitudeKm: number): number {
  const last = DENSITY_TABLE.length - 1;
  if (altitudeKm >= DENSITY_TABLE[last][0]) return DENSITY_TABLE[last][1]*Math.exp(-(altitudeKm-DENSITY_TABLE[last][0])/TOP_SCALE_HEIGHT_KM);
  let i = last-1;
  while (DENSITY_TABLE[i][0] > altitudeKm) i--;
  const [h0,rho0] = DENSITY_TABLE[i], [h1,rho1] = DENSITY_TABLE[i+1];
  return rho0*(rho1/rho0)**((altitudeKm-h0)/(h1-h0));
}

/** Height above the WGS84 ellipsoid, good to about 0.1 km. Over the poles the ground is 21 km lower than at the equator. */
export function altitudeAboveEllipsoidKm(positionKm: Vec3): number {
  const radius = norm(positionKm), sine = positionKm[2]/radius;
  return radius-EARTH_RADIUS_KM*(1-EARTH_FLATTENING*sine*sine);
}

function dragAcceleration(position: Vec3, velocity: Vec3, cfg: NonNullable<DynamicsConfig["drag"]>): Vec3 {
  if (![cfg.cd,cfg.areaM2,cfg.massKg].every(Number.isFinite) || cfg.cd < 0 || cfg.areaM2 < 0 || cfg.massKg <= 0) throw new Error("Drag requires non-negative Cd and area and positive mass.");
  const altitude = altitudeAboveEllipsoidKm(position);
  if (altitude < 0) throw new Error("Drag model cannot evaluate a state inside Earth.");
  const atmosphereVelocity = cross([0,0,EARTH_ROTATION_RAD_S],position);
  const relativeMS = scale(sub(velocity,atmosphereVelocity),1000), speedMS = norm(relativeMS);
  const rho = atmosphericDensity(altitude,cfg.activity);
  return scale(relativeMS,-0.5*rho*cfg.cd*cfg.areaM2*speedMS/cfg.massKg*0.001);
}

export function thirdBodyAcceleration(positionKm: number[], bodyPositionKm: number[], muBodyKm3S2: number): Vec3 {
  const r=vec(positionKm,"Spacecraft position"), rb=vec(bodyPositionKm,"Third-body position");
  const relative=sub(rb,r), relativeNorm=norm(relative), bodyNorm=norm(rb);
  if (![muBodyKm3S2,relativeNorm,bodyNorm].every(Number.isFinite) || muBodyKm3S2 <= 0 || relativeNorm <= 0 || bodyNorm <= 0) throw new Error("Third-body geometry and gravitational parameter must be positive and finite.");
  return sub(scale(relative,muBodyKm3S2/relativeNorm**3),scale(rb,muBodyKm3S2/bodyNorm**3));
}

export function inCylindricalEclipse(positionKm: number[], sunPositionKm: number[], earthRadiusKm = EARTH_RADIUS_KM): boolean {
  const r=vec(positionKm,"Spacecraft position"), sun=vec(sunPositionKm,"Sun position"), sunNorm=norm(sun);
  if (sunNorm <= 0 || !Number.isFinite(earthRadiusKm) || earthRadiusKm <= 0) throw new Error("Eclipse geometry requires a non-zero Sun vector and positive Earth radius.");
  const projection=dot(r,sun)/sunNorm;
  const perpendicular=sub(r,scale(sun,projection/sunNorm));
  return projection < 0 && norm(perpendicular) < earthRadiusKm;
}

function srpAcceleration(position: Vec3, cfg: NonNullable<DynamicsConfig["srp"]>): Vec3 {
  if (![cfg.cr,cfg.areaM2,cfg.massKg,cfg.pressureNm2 ?? SUN_PRESSURE_N_M2].every(Number.isFinite) || cfg.cr < 0 || cfg.areaM2 < 0 || cfg.massKg <= 0 || (cfg.pressureNm2 ?? SUN_PRESSURE_N_M2) < 0) throw new Error("SRP requires non-negative Cr, area and pressure and positive mass.");
  const sun=vec(cfg.sunPositionKm,"Sun position");
  if (inCylindricalEclipse(position,sun)) return [0,0,0];
  const awayFromSun=sub(position,sun), distance=norm(awayFromSun);
  if (distance <= 0) throw new Error("Spacecraft and Sun positions cannot coincide.");
  const magnitude=(cfg.pressureNm2 ?? SUN_PRESSURE_N_M2)*cfg.cr*cfg.areaM2/cfg.massKg*0.001;
  return scale(awayFromSun,magnitude/distance);
}

function acceleration(position: Vec3, velocity: Vec3, cfg: DynamicsConfig): Vec3 {
  const radius=norm(position);
  if (!(radius > EARTH_RADIUS_KM)) throw new Error("Orbit propagation state must remain outside Earth.");
  let total=scale(position,-MU_EARTH_KM3_S2/radius**3);
  if (cfg.j2) total=add(total,j2Acceleration(position));
  if (cfg.drag) total=add(total,dragAcceleration(position,velocity,cfg.drag));
  if (cfg.constantAccelerationMS2) total=add(total,scale(cfg.constantAccelerationMS2,0.001));
  if (cfg.thirdBodySun) total=add(total,thirdBodyAcceleration(position,cfg.thirdBodySun.positionKm,cfg.thirdBodySun.muKm3S2));
  if (cfg.thirdBodyMoon) total=add(total,thirdBodyAcceleration(position,cfg.thirdBodyMoon.positionKm,cfg.thirdBodyMoon.muKm3S2));
  if (cfg.srp) total=add(total,srpAcceleration(position,cfg.srp));
  return total;
}

type State6 = [number,number,number,number,number,number];
const deriv=(y:State6,cfg:DynamicsConfig):State6=>{const a=acceleration([y[0],y[1],y[2]],[y[3],y[4],y[5]],cfg);return [y[3],y[4],y[5],a[0],a[1],a[2]];};
const plus=(a:State6,b:State6,k:number):State6=>a.map((v,i)=>v+k*b[i]) as State6;
const rk4=(y:State6,h:number,cfg:DynamicsConfig):State6=>{
  const k1=deriv(y,cfg),k2=deriv(plus(y,k1,h/2),cfg),k3=deriv(plus(y,k2,h/2),cfg),k4=deriv(plus(y,k3,h),cfg);
  return y.map((v,i)=>v+h*(k1[i]+2*k2[i]+2*k3[i]+k4[i])/6) as State6;
};
const stateNorm=(y:State6):number=>Math.hypot(...y);

export function propagatePerturbed(initial: OrbitState, durationSeconds: number, config: DynamicsConfig = {}, relativeTolerance = 1e-9, initialStepSeconds = 30): PropagationResult {
  return integrate(initial,durationSeconds,config,relativeTolerance,initialStepSeconds,1);
}

/** Where the satellite was, a given time earlier. Every force is included, so going back and then forward returns to the start. */
export function propagateBackwards(initial: OrbitState, durationSeconds: number, config: DynamicsConfig = {}, relativeTolerance = 1e-9): OrbitState {
  return integrate(initial,durationSeconds,config,relativeTolerance,30,-1).finalState;
}

function integrate(initial: OrbitState, durationSeconds: number, config: DynamicsConfig, relativeTolerance: number, initialStepSeconds: number, direction: 1|-1): PropagationResult {
  const r=vec(initial.positionKm,"Initial position"),v=vec(initial.velocityKmS,"Initial velocity");
  if (!Number.isFinite(durationSeconds)||durationSeconds<0||durationSeconds>7*86400) throw new Error("Propagation duration must be between 0 and 604800 seconds.");
  if (!Number.isFinite(relativeTolerance)||relativeTolerance<1e-12||relativeTolerance>1e-3) throw new Error("Relative tolerance must be between 1e-12 and 1e-3.");
  if (!Number.isFinite(initialStepSeconds)||initialStepSeconds<=0) throw new Error("Initial integration step must be finite and positive.");
  const y0:State6=[...r,...v], model=["Earth central gravity"];
  if(config.j2) model.push("Earth J2"); if(config.drag) model.push(`Exponential-atmosphere drag (${config.drag.activity===undefined?"medium solar activity":`activity index ${config.drag.activity.toFixed(0)}`})`);
  if(config.constantAccelerationMS2){vec(config.constantAccelerationMS2,"Constant acceleration");model.push("Constant acceleration");}
  if(config.thirdBodySun) model.push("Third-body Sun"); if(config.thirdBodyMoon) model.push("Third-body Moon"); if(config.srp) model.push("Solar radiation pressure");
  if(durationSeconds===0) return {finalState:{positionKm:r,velocityKmS:v},elapsedSeconds:0,acceptedSteps:0,rejectedSteps:0,minStepSeconds:0,maxStepSeconds:0,relativeTolerance,model};
  let y=y0,t=0,h=Math.min(initialStepSeconds,durationSeconds),accepted=0,rejected=0,minStep=Infinity,maxStep=0;
  while(t<durationSeconds){
    if(accepted+rejected>=200000) throw new Error("Adaptive integration exceeded the 200,000-step safety budget.");
    h=Math.min(h,durationSeconds-t);
    const full=rk4(y,direction*h,config),half1=rk4(y,direction*h/2,config),half2=rk4(half1,direction*h/2,config);
    const error=stateNorm(half2.map((value,i)=>(value-full[i])/15) as State6);
    const tolerance=relativeTolerance*Math.max(1,stateNorm(half2));
    if(error<=tolerance||h<=1e-6){
      y=half2.map((value,i)=>value+(value-full[i])/15) as State6;
      t+=h;accepted++;minStep=Math.min(minStep,h);maxStep=Math.max(maxStep,h);
    }else rejected++;
    const factor=error===0?2:Math.max(0.2,Math.min(5,0.9*(tolerance/error)**0.2));
    h=Math.max(1e-6,Math.min(300,h*factor));
  }
  return {finalState:{positionKm:[y[0],y[1],y[2]],velocityKmS:[y[3],y[4],y[5]]},elapsedSeconds:t,acceptedSteps:accepted,rejectedSteps:rejected,minStepSeconds:minStep===Infinity?0:minStep,maxStepSeconds:maxStep,relativeTolerance,model};
}

export function compareTwoBodyPerturbed(initial: OrbitState, durationSeconds: number, config: DynamicsConfig, relativeTolerance = 1e-9) {
  const baseline=propagatePerturbed(initial,durationSeconds,{},relativeTolerance);
  const perturbed=propagatePerturbed(initial,durationSeconds,config,relativeTolerance);
  const positionDifferenceKm=norm(sub(perturbed.finalState.positionKm,baseline.finalState.positionKm));
  const velocityDifferenceKmS=norm(sub(perturbed.finalState.velocityKmS,baseline.finalState.velocityKmS));
  return {baseline,perturbed,positionDifferenceKm,velocityDifferenceKmS};
}
