export type Vec3 = [number, number, number];
export type OrbitState = { positionKm: Vec3; velocityKmS: Vec3 };
export type ThirdBody = { positionKm: Vec3; muKm3S2: number };
export type DynamicsConfig = {
  j2?: boolean;
  drag?: { cd: number; areaM2: number; massKg: number };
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
const EARTH_ROTATION_RAD_S = 7.2921150e-5;
const SUN_MU_KM3_S2 = 1.32712440018e11;
const MOON_MU_KM3_S2 = 4902.800066;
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

export function atmosphericDensityExponential(altitudeKm: number, rhoRefKgM3 = 3.725e-12, referenceAltitudeKm = 400, scaleHeightKm = 58.5): number {
  if (![altitudeKm,rhoRefKgM3,referenceAltitudeKm,scaleHeightKm].every(Number.isFinite) || altitudeKm < 0 || rhoRefKgM3 < 0 || scaleHeightKm <= 0) throw new Error("Atmospheric density inputs must be finite and non-negative with a positive scale height.");
  return rhoRefKgM3*Math.exp(-(altitudeKm-referenceAltitudeKm)/scaleHeightKm);
}

function dragAcceleration(position: Vec3, velocity: Vec3, cfg: NonNullable<DynamicsConfig["drag"]>): Vec3 {
  if (![cfg.cd,cfg.areaM2,cfg.massKg].every(Number.isFinite) || cfg.cd < 0 || cfg.areaM2 < 0 || cfg.massKg <= 0) throw new Error("Drag requires non-negative Cd and area and positive mass.");
  const radius = norm(position), altitude = radius-EARTH_RADIUS_KM;
  if (altitude < 0) throw new Error("Drag model cannot evaluate a state inside Earth.");
  const atmosphereVelocity = cross([0,0,EARTH_ROTATION_RAD_S],position);
  const relativeMS = scale(sub(velocity,atmosphereVelocity),1000), speedMS = norm(relativeMS);
  const rho = atmosphericDensityExponential(altitude);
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
  const r=vec(initial.positionKm,"Initial position"),v=vec(initial.velocityKmS,"Initial velocity");
  if (!Number.isFinite(durationSeconds)||durationSeconds<0||durationSeconds>7*86400) throw new Error("Propagation duration must be between 0 and 604800 seconds.");
  if (!Number.isFinite(relativeTolerance)||relativeTolerance<1e-12||relativeTolerance>1e-3) throw new Error("Relative tolerance must be between 1e-12 and 1e-3.");
  if (!Number.isFinite(initialStepSeconds)||initialStepSeconds<=0) throw new Error("Initial integration step must be finite and positive.");
  const y0:State6=[...r,...v], model=["Earth central gravity"];
  if(config.j2) model.push("Earth J2"); if(config.drag) model.push("Exponential-atmosphere drag");
  if(config.thirdBodySun) model.push("Third-body Sun"); if(config.thirdBodyMoon) model.push("Third-body Moon"); if(config.srp) model.push("Solar radiation pressure");
  if(durationSeconds===0) return {finalState:{positionKm:r,velocityKmS:v},elapsedSeconds:0,acceptedSteps:0,rejectedSteps:0,minStepSeconds:0,maxStepSeconds:0,relativeTolerance,model};
  let y=y0,t=0,h=Math.min(initialStepSeconds,durationSeconds),accepted=0,rejected=0,minStep=Infinity,maxStep=0;
  while(t<durationSeconds){
    if(accepted+rejected>=200000) throw new Error("Adaptive integration exceeded the 200,000-step safety budget.");
    h=Math.min(h,durationSeconds-t);
    const full=rk4(y,h,config),half1=rk4(y,h/2,config),half2=rk4(half1,h/2,config);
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
