import { EARTH_RADIUS, MU, Elements, propagateStateAtEpoch, sampleOrbitAtEpoch, stateToLla } from './orbit';
import { calculateRegionalCoveragePercent, sampleWgs84PolygonArea, type Wgs84Polygon } from './regionalCoverage';

export type GeodeticPointTarget = { latitudeDeg: number; longitudeDeg: number; datum: 'WGS84' };
export type GroundStation = { name: string; latitudeDeg: number; longitudeDeg: number; datum: 'WGS84'; elevationMaskDeg: number };
export type Mission={name:string;type:string;target:string;targetPoint:GeodeticPointTarget;groundStation:GroundStation;revisitDays:number;lifetimeYears:number;minElevationDeg:number;maxMassKg:number;launchSite:string};
export type Payload={name:string;massKg:number;powerW:number;dataRateMbps:number;fovDeg:number;resolutionM:number;dutyCyclePct:number;focalLengthMm:number;detectorPitchUm:number};
export type Spacecraft={busWidthM:number;busHeightM:number;busDepthM:number;dryMassKg:number;panelAreaM2:number;solarEfficiency:number;batteryWh:number;basePowerW:number;txPowerW:number;transmitterDutyCyclePct:number;frequencyMHz:number;bandwidthMHz:number;txGainDb:number;rxGainDb:number;downlinkMbps:number;dataStorageGb:number;thrustN:number;ispS:number;propellantKg:number;inertiaX:number;inertiaY:number;inertiaZ:number;pointingAccuracyDeg:number;settlingTimeS:number;thermalAreaM2:number;absorptivity:number;emissivity:number;batteryEfficiencyPct:number;batteryDoDPct:number;solarDegradationPct:number;thermalHotFactor:number;thermalColdFactor:number;actuatorMaxTorqueNm?:number|null;receiverNoiseFigureDb?:number|null;additionalLinkLossesDb?:number|null;requiredCnrDb?:number|null};
export type OrbitDesign=Elements&{altitudeKm:number};
export const G0=9.80665, SOLAR_CONSTANT=1361, SIGMA=5.670374419e-8, LIGHT_SPEED=299792458, BOLTZMANN_DBM_HZ=-174;

export function orbitFromAltitude(altitudeKm:number,inclinationDeg:number,e=0.001):OrbitDesign{
  if(!Number.isFinite(altitudeKm)||altitudeKm<=0)throw new Error('Orbit altitude must be finite and positive.');
  if(!Number.isFinite(inclinationDeg)||inclinationDeg<0||inclinationDeg>180)throw new Error('Orbit inclination must be finite and between 0 and 180 degrees.');
  if(!Number.isFinite(e)||e<0||e>=1)throw new Error('Orbit eccentricity must be finite and in the range [0, 1).');
  return{altitudeKm,a:EARTH_RADIUS+altitudeKm,e,i:inclinationDeg,raan:0,argp:0,nu:0};
}

/**
 * Nadir pinhole geometric ground-sample distance. Inputs are altitude km,
 * focal length mm and detector pitch µm; output is metres per pixel.
 * This excludes off-nadir projection, terrain, distortion, MTF and motion smear.
 */
export function nadirGroundSampleDistanceM(altitudeKm:number,focalLengthMm:number,detectorPitchUm:number):number{
  if(!Number.isFinite(altitudeKm)||altitudeKm<=0)throw new Error('Imaging altitude must be finite and positive.');
  if(!Number.isFinite(focalLengthMm)||focalLengthMm<=0)throw new Error('Imaging focal length must be finite and positive.');
  if(!Number.isFinite(detectorPitchUm)||detectorPitchUm<=0)throw new Error('Imaging detector pitch must be finite and positive.');
  const altitudeM=altitudeKm*1000;
  const focalLengthM=focalLengthMm/1000;
  const detectorPitchM=detectorPitchUm/1e6;
  const groundSampleDistanceM=altitudeM*detectorPitchM/focalLengthM;
  if (!Number.isFinite(groundSampleDistanceM) || groundSampleDistanceM <= 0) throw new Error('Imaging ground-sample distance overflowed or is not finite.');
  return groundSampleDistanceM;
}
export function footprintCentralAngleDeg(altitudeKm:number,fovDeg:number):number{
  if(!Number.isFinite(altitudeKm)||altitudeKm<=0)throw new Error('Footprint altitude must be finite and positive.');
  if(!Number.isFinite(fovDeg)||fovDeg<=0||fovDeg>180)throw new Error('Field of view must be finite and in (0, 180] degrees.');
  const r=EARTH_RADIUS+altitudeKm;
  const halfFov=fovDeg*Math.PI/360;
  const horizon=Math.acos(Math.min(1,EARTH_RADIUS/r));
  if(halfFov>=horizon)return horizon*180/Math.PI;
  const disc=EARTH_RADIUS**2-r**2*Math.sin(halfFov)**2;
  if(disc<=0)return horizon*180/Math.PI;
  const t=r*Math.cos(halfFov)-Math.sqrt(disc);
  const x=t*Math.sin(halfFov),z=r-t*Math.cos(halfFov);
  return Math.min(horizon*180/Math.PI,Math.max(0,Math.atan2(x,z)*180/Math.PI));
}
export function horizonCentralAngleDeg(altitudeKm:number,elevationDeg:number):number{
  if(!Number.isFinite(altitudeKm)||altitudeKm<=0)throw new Error('Horizon altitude must be finite and positive.');
  if(!Number.isFinite(elevationDeg)||elevationDeg<0||elevationDeg>=90)throw new Error('Elevation mask must be finite and in [0, 90) degrees.');
  const r=EARTH_RADIUS+altitudeKm,e=elevationDeg*Math.PI/180;
  return Math.max(0,(Math.acos(Math.min(1,EARTH_RADIUS/r*Math.cos(e)))-e)*180/Math.PI);
}
function haversineDeg(lat1:number,lon1:number,lat2:number,lon2:number){const p1=lat1*Math.PI/180,p2=lat2*Math.PI/180,dp=(lat2-lat1)*Math.PI/180,dl=(lon2-lon1)*Math.PI/180,a=Math.sin(dp/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2;return 2*Math.atan2(Math.sqrt(a),Math.sqrt(Math.max(0,1-a)))*180/Math.PI;}
function elevationFromCentralAngle(centralAngleDeg:number,altitudeKm:number){const psi=centralAngleDeg*Math.PI/180,r=EARTH_RADIUS+altitudeKm;return Math.atan2(r*Math.cos(psi)-EARTH_RADIUS,r*Math.sin(psi))*180/Math.PI;}

export type AccessWindow = {
  startSeconds: number;
  endSeconds: number;
  startCensored: boolean;
  endCensored: boolean;
};

export function refineThresholdCrossing(
  evaluate: (timeSeconds: number) => number,
  lowerSeconds: number,
  upperSeconds: number,
  toleranceSeconds = 0.1,
) {
  if (![lowerSeconds, upperSeconds, toleranceSeconds].every(Number.isFinite)
    || lowerSeconds >= upperSeconds || toleranceSeconds <= 0) {
    throw new Error('Event refinement requires an ordered finite interval and positive tolerance.');
  }
  let lower = lowerSeconds;
  let upper = upperSeconds;
  let lowerValue = evaluate(lower);
  let upperValue = evaluate(upper);
  if (!Number.isFinite(lowerValue) || !Number.isFinite(upperValue)) {
    throw new Error('Event refinement predicate must return finite values.');
  }
  if (lowerValue === 0) return { timeSeconds: lower, iterations: 0, converged: true };
  if (upperValue === 0) return { timeSeconds: upper, iterations: 0, converged: true };
  if (Math.sign(lowerValue) === Math.sign(upperValue)) {
    throw new Error('Event refinement interval does not bracket a threshold crossing.');
  }

  for (let iteration = 1; iteration <= 80; iteration += 1) {
    const midpoint = (lower + upper) / 2;
    const midpointValue = evaluate(midpoint);
    if (!Number.isFinite(midpointValue)) {
      throw new Error('Event refinement predicate returned a non-finite value.');
    }
    if (midpointValue === 0 || upper - lower <= toleranceSeconds) {
      return { timeSeconds: midpoint, iterations: iteration, converged: true };
    }
    if (Math.sign(midpointValue) === Math.sign(lowerValue)) {
      lower = midpoint;
      lowerValue = midpointValue;
    } else {
      upper = midpoint;
      upperValue = midpointValue;
    }
  }
  return { timeSeconds: (lower + upper) / 2, iterations: 80, converged: upper - lower <= toleranceSeconds };
}

/**
 * Locate sub-cadence threshold windows hidden between sampled epochs.
 *
 * A three-sample local maximum is refined with golden-section maximisation.
 * This catches short positive windows and tangent/grazing contacts when the
 * underlying margin is locally unimodal across the bracket. It is not a
 * mathematical guarantee for multiple extrema inside one coarse interval.
 */
export function detectHiddenThresholdWindows(
  samples: readonly { timeSeconds: number; margin: number }[],
  evaluate: (timeSeconds: number) => number,
  eventToleranceSeconds = 0.1,
): AccessWindow[] {
  if (!Number.isFinite(eventToleranceSeconds) || eventToleranceSeconds <= 0) {
    throw new Error('Hidden-event detection requires a positive finite event tolerance.');
  }
  if (!Array.isArray(samples)) throw new Error('Hidden-event samples must be an array.');
  if (samples.length < 2) return [];
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index];
    if (![sample.timeSeconds, sample.margin].every(Number.isFinite)
      || (index > 0 && sample.timeSeconds <= samples[index - 1].timeSeconds)) {
      throw new Error('Hidden-event samples must contain ordered finite times and margins.');
    }
  }

  const hidden: AccessWindow[] = [];
  const marginTolerance = 1e-6;
  const maximumToleranceSeconds = Math.min(0.001, eventToleranceSeconds / 10);
  const adaptiveOptions = {
    maxSubdivisionDepth: 4,
    curvatureTolerance: 0.02,
    nearThresholdMargin: 0.05,
  };
  const ratio = (Math.sqrt(5) - 1) / 2;

  const refineMaximum = (leftSeconds: number, rightSeconds: number): AccessWindow | null => {
    let lower = leftSeconds;
    let upper = rightSeconds;
    let x1 = upper - ratio * (upper - lower);
    let x2 = lower + ratio * (upper - lower);
    let f1 = evaluate(x1), f2 = evaluate(x2);
    if (!Number.isFinite(f1) || !Number.isFinite(f2)) {
      throw new Error('Hidden-event maximum evaluator must return finite margins.');
    }
    for (let iteration = 0; iteration < 100 && upper - lower > maximumToleranceSeconds; iteration += 1) {
      if (f1 < f2) {
        lower = x1;
        x1 = x2;
        f1 = f2;
        x2 = lower + ratio * (upper - lower);
        f2 = evaluate(x2);
      } else {
        upper = x2;
        x2 = x1;
        f2 = f1;
        x1 = upper - ratio * (upper - lower);
        f1 = evaluate(x1);
      }
      if (!Number.isFinite(f1) || !Number.isFinite(f2)) {
        throw new Error('Hidden-event maximum evaluator must return finite margins.');
      }
    }
    const peakTime = f1 >= f2 ? x1 : x2;
    const peakMargin = Math.max(f1, f2);
    if (peakMargin < -marginTolerance) return null;
    const thresholdOffset = peakMargin < 0 ? -peakMargin : 0;
    const predicate = (timeSeconds: number) => evaluate(timeSeconds) + thresholdOffset;
    const rise = refineThresholdCrossing(predicate, leftSeconds, peakTime, eventToleranceSeconds);
    const set = refineThresholdCrossing(predicate, peakTime, rightSeconds, eventToleranceSeconds);
    if (!rise.converged || !set.converged) {
      throw new Error('Hidden-event boundary refinement did not converge.');
    }
    return {
      startSeconds: rise.timeSeconds,
      endSeconds: Math.max(rise.timeSeconds, set.timeSeconds),
      startCensored: false,
      endCensored: false,
    };
  };

  // Retain the original three-sample local-maximum search for tangent contacts
  // whose peak lies on an original sample epoch.
  for (let index = 1; index < samples.length - 1; index += 1) {
    const left = samples[index - 1];
    const centre = samples[index];
    const right = samples[index + 1];
    if (left.margin >= 0 || centre.margin >= 0 || right.margin >= 0
      || centre.margin < left.margin || centre.margin < right.margin
      || (centre.margin === left.margin && centre.margin === right.margin)) continue;
    const window = refineMaximum(left.timeSeconds, right.timeSeconds);
    if (window) hidden.push(window);
  }

  // Subdivide every all-negative sample interval into four cells. This finds
  // multiple narrow maxima separated by a negative valley inside one original
  // cadence interval, which a single three-sample search can miss.
  for (let index = 0; index < samples.length - 1; index += 1) {
    const left = samples[index];
    const right = samples[index + 1];
    if (left.margin >= 0 || right.margin >= 0) continue;
    const adaptiveSubdivide = (
      start: { timeSeconds: number; margin: number },
      end: { timeSeconds: number; margin: number },
      depth: number,
    ): { timeSeconds: number; margin: number }[] => {
      const midpoint = (start.timeSeconds + end.timeSeconds) / 2;
      const middle = { timeSeconds: midpoint, margin: evaluate(midpoint) };
      if (!Number.isFinite(middle.margin)) {
        throw new Error('Adaptive hidden-event evaluator must return finite margins.');
      }
      const linearMidpoint = (start.margin + end.margin) / 2;
      const curvature = Math.abs(middle.margin - linearMidpoint);
      const nearThreshold = Math.max(start.margin, middle.margin, end.margin)
        >= -adaptiveOptions.nearThresholdMargin;
      const possibleCrossing = Math.min(start.margin, middle.margin, end.margin) <= 0
        && Math.max(start.margin, middle.margin, end.margin) >= 0;
      if (depth < adaptiveOptions.maxSubdivisionDepth
        && (curvature > adaptiveOptions.curvatureTolerance || nearThreshold || possibleCrossing)) {
        const leftHalf = adaptiveSubdivide(start, middle, depth + 1);
        const rightHalf = adaptiveSubdivide(middle, end, depth + 1);
        return [...leftHalf, ...rightHalf.slice(1)];
      }
      return [start, middle, end];
    };
    const dense = adaptiveSubdivide(left, right, 0);

    for (let peakIndex = 1; peakIndex < dense.length - 1; peakIndex += 1) {
      const peak = dense[peakIndex];
      if (peak.margin < dense[peakIndex - 1].margin
        || peak.margin < dense[peakIndex + 1].margin
        || peak.margin < -marginTolerance) continue;

      let leftIndex = peakIndex - 1;
      while (leftIndex > 0 && dense[leftIndex].margin >= 0) leftIndex -= 1;
      let rightIndex = peakIndex + 1;
      while (rightIndex < dense.length - 1 && dense[rightIndex].margin >= 0) rightIndex += 1;
      if (dense[leftIndex].margin >= 0 || dense[rightIndex].margin >= 0) continue;
      const window = refineMaximum(dense[leftIndex].timeSeconds, dense[rightIndex].timeSeconds);
      if (window) hidden.push(window);
    }
  }

  const ordered = hidden.sort((a, b) => a.startSeconds - b.startSeconds);
  const merged: AccessWindow[] = [];
  for (const window of ordered) {
    const previous = merged[merged.length - 1];
    if (previous && window.startSeconds <= previous.endSeconds + eventToleranceSeconds) {
      previous.endSeconds = Math.max(previous.endSeconds, window.endSeconds);
    } else {
      merged.push({ ...window });
    }
  }
  return merged;
}

export function summarizeRevisit(windows: AccessWindow[], analysisWindowSeconds: number) {
  if (!Number.isFinite(analysisWindowSeconds) || analysisWindowSeconds <= 0) {
    throw new Error('Revisit analysis window must be finite and positive.');
  }
  for (const [index, window] of windows.entries()) {
    if (![window.startSeconds, window.endSeconds].every(Number.isFinite)
      || window.startSeconds < 0
      || window.endSeconds < window.startSeconds
      || window.endSeconds > analysisWindowSeconds) {
      throw new Error(`Access window ${index + 1} is outside the finite analysis interval.`);
    }
    if (index > 0 && window.startSeconds < windows[index - 1].startSeconds) {
      throw new Error('Access windows must be ordered by start time.');
    }
  }

  const gaps = windows.slice(1).map((window, index) => window.startSeconds - windows[index].startSeconds);
  const maxObservedGapSeconds = gaps.length ? Math.max(...gaps) : Infinity;
  const revisitStatus: 'MEASURED' | 'INSUFFICIENT_EVENTS' | 'NO_ACCESS' =
    windows.length === 0 ? 'NO_ACCESS' : windows.length === 1 ? 'INSUFFICIENT_EVENTS' : 'MEASURED';
  return {
    revisitStatus,
    revisitDays: revisitStatus === 'MEASURED' ? maxObservedGapSeconds / 86400 : Infinity,
    maxObservedGapSeconds,
    observedGapCount: gaps.length,
    firstBoundaryCensored: windows.length > 0 && windows[0].startCensored,
    lastBoundaryCensored: windows.length > 0 && windows[windows.length - 1].endCensored,
    analysisWindowSeconds,
  };
}


export type MissionGeometryAnalysisOptions = {
  durationSeconds?: number;
  sampleCadenceSeconds?: number;
  eventTimeToleranceSeconds?: number;
  propagationModel?: 'KEPLERIAN' | 'J2_SECULAR';
};

export function missionGeometry(
  mission: Mission,
  payload: Payload,
  orbit: OrbitDesign,
  analysisEpoch: Date,
  options: MissionGeometryAnalysisOptions = {},
) {
  const invalid = (error: string) => ({target:null,footprintDeg:0,footprintRadiusKm:0,horizonDeg:0,accessCount:0,accessFraction:0,accessSeconds:0,revisitDays:Infinity,passesWithinRequirement:false,valid:false as const,error});
  if (!(analysisEpoch instanceof Date) || !Number.isFinite(analysisEpoch.getTime())) return invalid('Mission geometry analysis epoch must be a valid Date.');
  if (!mission || !payload || !orbit) return invalid('Mission, payload and orbit inputs are required.');
  if (![orbit.altitudeKm,orbit.a,orbit.e,orbit.i,orbit.raan,orbit.argp,orbit.nu].every(Number.isFinite)
    || orbit.altitudeKm<=0 || orbit.a<=EARTH_RADIUS || orbit.e<0 || orbit.e>=1 || orbit.i<0 || orbit.i>180) {
    return invalid('Mission geometry orbit elements must be finite and within the supported elliptic-orbit domain.');
  }
  if (!Number.isFinite(payload.fovDeg) || payload.fovDeg<=0 || payload.fovDeg>180) return invalid('Mission geometry payload field of view must be in (0, 180] degrees.');
  if (!Number.isFinite(mission.minElevationDeg) || mission.minElevationDeg<0 || mission.minElevationDeg>=90) return invalid('Mission minimum elevation must be finite and in [0, 90) degrees.');
  if (!Number.isFinite(mission.revisitDays) || mission.revisitDays<=0) return invalid('Mission revisit requirement must be finite and positive.');
  const point = mission.targetPoint;
  if (!point || point.datum !== 'WGS84'
    || !Number.isFinite(point.latitudeDeg) || !Number.isFinite(point.longitudeDeg)) {
    return {target:null,footprintDeg:0,footprintRadiusKm:0,horizonDeg:0,accessCount:0,accessFraction:0,accessSeconds:0,revisitDays:Infinity,passesWithinRequirement:false,valid:false,error:'Explicit WGS84 target coordinates are required.'};
  }
  if (point.latitudeDeg < -90 || point.latitudeDeg > 90) {
    return {target:null,footprintDeg:0,footprintRadiusKm:0,horizonDeg:0,accessCount:0,accessFraction:0,accessSeconds:0,revisitDays:Infinity,passesWithinRequirement:false,valid:false,error:'Target latitude must be between -90 and 90 degrees.'};
  }
  if (point.longitudeDeg < -180 || point.longitudeDeg > 180) {
    return {target:null,footprintDeg:0,footprintRadiusKm:0,horizonDeg:0,accessCount:0,accessFraction:0,accessSeconds:0,revisitDays:Infinity,passesWithinRequirement:false,valid:false,error:'Target longitude must be between -180 and 180 degrees.'};
  }
  const target = { lat: point.latitudeDeg, lon: point.longitudeDeg, datum: point.datum };
  const duration = options.durationSeconds ?? 48 * 3600;
  const step = options.sampleCadenceSeconds ?? 30;
  const eventToleranceSeconds = options.eventTimeToleranceSeconds ?? 0.1;
  if (!Number.isFinite(duration) || duration <= 0) return invalid('Mission geometry analysis duration must be finite and positive.');
  if (!Number.isFinite(step) || step <= 0) return invalid('Mission geometry sample cadence must be finite and positive.');
  if (!Number.isFinite(eventToleranceSeconds) || eventToleranceSeconds <= 0) return invalid('Mission geometry event tolerance must be finite and positive.');
  const propagationModel = options.propagationModel ?? 'KEPLERIAN';
  if (propagationModel !== 'KEPLERIAN' && propagationModel !== 'J2_SECULAR') return invalid('Mission geometry propagation model must be KEPLERIAN or J2_SECULAR.');
  if (Math.ceil(duration / step) + 1 > 100_000) return invalid('Mission geometry analysis exceeds the 100,000-sample budget.');
  const stateModel = propagationModel === 'J2_SECULAR' ? 'j2SecularKeplerian' : 'classicalKeplerian';
  const footprintDeg=footprintCentralAngleDeg(orbit.altitudeKm,payload.fovDeg), horizonDeg=horizonCentralAngleDeg(orbit.altitudeKm,mission.minElevationDeg);
  const samples=sampleOrbitAtEpoch(orbit,duration,analysisEpoch,step,stateModel);
  const accessMarginAt = (timeSeconds:number) => {
    const state=propagateStateAtEpoch(orbit,timeSeconds,analysisEpoch,stateModel);
    const sampleEpoch=new Date(state.stateVector.epoch);
    const lla=stateToLla(state.r,sampleEpoch).lla;
    const angle=haversineDeg(lla.lat,lla.lon,target.lat,target.lon);
    const elevation=elevationFromCentralAngle(angle,orbit.altitudeKm);
    return Math.min(footprintDeg-angle,elevation-mission.minElevationDeg);
  };
  const margins=samples.map(sample=>{
    const angle=haversineDeg(sample.lla.lat,sample.lla.lon,target.lat,target.lon);
    const elevation=elevationFromCentralAngle(angle,orbit.altitudeKm);
    return {timeSeconds:sample.t,margin:Math.min(footprintDeg-angle,elevation-mission.minElevationDeg)};
  });
  const accessWindows:AccessWindow[]=[];
  let active=margins[0]?.margin>=0;
  let activeStart=active?0:0;
  let activeStartCensored=Boolean(active);
  for(let index=1;index<margins.length;index+=1){
    const previous=margins[index-1],current=margins[index];
    const wasVisible=previous.margin>=0,isVisible=current.margin>=0;
    if(!wasVisible&&isVisible){
      const event=refineThresholdCrossing(accessMarginAt,previous.timeSeconds,current.timeSeconds,eventToleranceSeconds);
      if (!event.converged) throw new Error('Access rise event refinement did not converge within tolerance.');
      activeStart=event.timeSeconds;
      activeStartCensored=false;
      active=true;
    }else if(wasVisible&&!isVisible){
      const event=refineThresholdCrossing(accessMarginAt,previous.timeSeconds,current.timeSeconds,eventToleranceSeconds);
      if (!event.converged) throw new Error('Access set event refinement did not converge within tolerance.');
      accessWindows.push({startSeconds:activeStart,endSeconds:event.timeSeconds,startCensored:activeStartCensored,endCensored:false});
      active=false;
    }
  }
  if(active){
    accessWindows.push({startSeconds:activeStart,endSeconds:duration,startCensored:activeStartCensored,endCensored:true});
  }
  const hiddenAccessWindows = detectHiddenThresholdWindows(
    margins.map(sample => ({ timeSeconds: sample.timeSeconds, margin: sample.margin })),
    accessMarginAt,
    eventToleranceSeconds,
  );
  accessWindows.push(...hiddenAccessWindows);
  accessWindows.sort((a, b) => a.startSeconds - b.startSeconds);
  const accessSeconds=accessWindows.reduce((sum,window)=>sum+Math.max(0,window.endSeconds-window.startSeconds),0);
  const revisit=summarizeRevisit(accessWindows,duration);
  const accessCount=accessWindows.length;
  return{
    target,footprintDeg,footprintRadiusKm:EARTH_RADIUS*footprintDeg*Math.PI/180,horizonDeg,
    accessCount,accessWindows,accessFraction:duration>0?accessSeconds/duration:0,accessSeconds,
    revisitDays:revisit.revisitDays,revisitStatus:revisit.revisitStatus,revisit,
    accessPredicate:'Point target is inside the nadir footprint and meets the minimum elevation angle.',
    grazingEventDetection:'Three-sample local maxima are refined by golden-section maximisation; short and tangent windows are captured when the margin is locally unimodal across the sampled neighbourhood.',
    sampleCadenceSeconds:step,eventTimeToleranceSeconds:eventToleranceSeconds,propagationModel,
    passesWithinRequirement:revisit.revisitStatus==='MEASURED'&&revisit.revisitDays<=mission.revisitDays,valid:true
  };
}

export type LaunchVehicleStage = {
  name: string;
  dryMassKg: number;
  propellantMassKg: number;
  residualPropellantKg: number;
  ispS: number;
};

export type StageMassClosure = {
  name: string;
  ignitionMassKg: number;
  usablePropellantKg: number;
  burnoutMassKg: number;
  jettisonMassKg: number;
  postSeparationMassKg: number;
  idealDeltaVms: number;
};

export function stagingMassClosure(stages: LaunchVehicleStage[], payloadMassKg: number) {
  if (!Array.isArray(stages) || stages.length === 0) {
    throw new Error('At least one launch vehicle stage is required.');
  }
  if (!Number.isFinite(payloadMassKg) || payloadMassKg <= 0) {
    throw new Error('Payload mass must be a finite positive mass.');
  }

  for (const [index, stage] of stages.entries()) {
    if (stage.residualPropellantKg == null) throw new Error(`Stage ${index + 1} residual propellant must be explicitly supplied.`);
    const residual = stage.residualPropellantKg;
    if (!stage.name?.trim()) throw new Error(`Stage ${index + 1} must have a name.`);
    if (![stage.dryMassKg, stage.propellantMassKg, residual].every(Number.isFinite)
      || stage.dryMassKg <= 0 || stage.propellantMassKg <= 0 || residual < 0) {
      throw new Error(`Stage ${stage.name} has invalid dry or propellant mass.`);
    }
    if (residual >= stage.propellantMassKg) {
      throw new Error(`Stage ${stage.name} residual propellant must be less than loaded propellant.`);
    }
    if (!Number.isFinite(stage.ispS) || stage.ispS <= 0) {
      throw new Error(`Stage ${stage.name} specific impulse must be finite and positive.`);
    }
  }

  let currentMassKg = payloadMassKg + stages.reduce(
    (sum, stage) => sum + stage.dryMassKg + stage.propellantMassKg, 0
  );
  if (!Number.isFinite(currentMassKg) || currentMassKg <= payloadMassKg) {
    throw new Error('Launch vehicle initial mass aggregate overflowed or is not finite.');
  }
  const initialMassKg = currentMassKg;
  const results: StageMassClosure[] = [];

  for (const stage of stages) {
    const residual = stage.residualPropellantKg;
    const usablePropellantKg = stage.propellantMassKg - residual;
    const ignitionMassKg = currentMassKg;
    const burnoutMassKg = ignitionMassKg - usablePropellantKg;
    const jettisonMassKg = stage.dryMassKg + residual;
    const postSeparationMassKg = burnoutMassKg - jettisonMassKg;
    if (!(ignitionMassKg > burnoutMassKg && burnoutMassKg > jettisonMassKg
      && postSeparationMassKg > 0)) {
      throw new Error(`Stage ${stage.name} produces a non-physical mass sequence.`);
    }
    const idealDeltaVms = stage.ispS * G0 * Math.log(ignitionMassKg / burnoutMassKg);
    if (![usablePropellantKg,ignitionMassKg,burnoutMassKg,jettisonMassKg,postSeparationMassKg,idealDeltaVms].every(Number.isFinite)) {
      throw new Error(`Stage ${stage.name} mass closure or ideal delta-v overflowed or is not finite.`);
    }
    results.push({
      name: stage.name,
      ignitionMassKg,
      usablePropellantKg,
      burnoutMassKg,
      jettisonMassKg,
      postSeparationMassKg,
      idealDeltaVms,
    });
    currentMassKg = postSeparationMassKg;
  }

  const totalIdealDeltaVms = results.reduce((sum, stage) => sum + stage.idealDeltaVms, 0);
  const massClosureErrorKg = currentMassKg - payloadMassKg;
  if (![currentMassKg,totalIdealDeltaVms,massClosureErrorKg].every(Number.isFinite)) {
    throw new Error('Launch vehicle final mass, total delta-v or mass-closure residual is not finite.');
  }
  return {
    valid: true as const,
    initialMassKg,
    finalPayloadMassKg: currentMassKg,
    payloadMassKg,
    stages: results,
    totalIdealDeltaVms,
    massClosureErrorKg,
    fidelity: 'Ideal rocket equation; instantaneous staging; no gravity, drag, steering or finite-burn losses',
  };
}

export type MassPropertyComponent = {
  name: string;
  massKg: number;
  positionM: [number, number, number];
  // [Ixx, Iyy, Izz, Ixy, Ixz, Iyz], expressed in common spacecraft body axes
  // and about the component's own centre of mass.
  inertiaKgM2: [number, number, number, number, number, number];
};

export function aggregateMassProperties(components: MassPropertyComponent[]) {
  if (!Array.isArray(components) || components.length === 0) {
    throw new Error('At least one spacecraft mass-property component is required.');
  }
  for (const [index, component] of components.entries()) {
    if (!component.name?.trim()) throw new Error(`Component ${index + 1} must have a name.`);
    if (!Number.isFinite(component.massKg) || component.massKg <= 0) {
      throw new Error(`Component ${component.name} mass must be finite and positive.`);
    }
    if (!Array.isArray(component.positionM) || component.positionM.length !== 3 || !component.positionM.every(Number.isFinite)) {
      throw new Error(`Component ${component.name} position must contain three finite metres values.`);
    }
    if (!Array.isArray(component.inertiaKgM2) || component.inertiaKgM2.length !== 6 || !component.inertiaKgM2.every(Number.isFinite)) {
      throw new Error(`Component ${component.name} inertia tensor must contain six finite kg·m² values.`);
    }
    const [ixx, iyy, izz, ixy, ixz, iyz] = component.inertiaKgM2;
    const tolerance = 1e-10;
    const determinant = ixx * iyy * izz + 2 * ixy * ixz * iyz
      - ixx * iyz * iyz - iyy * ixz * ixz - izz * ixy * ixy;
    if (ixx < 0 || iyy < 0 || izz < 0
      || ixx * iyy - ixy * ixy < -tolerance
      || ixx * izz - ixz * ixz < -tolerance
      || iyy * izz - iyz * iyz < -tolerance
      || determinant < -tolerance) {
      throw new Error(`Component ${component.name} inertia tensor is not positive semidefinite.`);
    }
  }

  const totalMassKg = components.reduce((sum, component) => sum + component.massKg, 0);
  if (!Number.isFinite(totalMassKg) || totalMassKg <= 0) {
    throw new Error('Mass-property aggregate total mass overflowed or is not finite.');
  }
  const centerOfMassM: [number, number, number] = [0, 1, 2].map(axis =>
    components.reduce((sum, component) => sum + component.massKg * component.positionM[axis], 0) / totalMassKg
  ) as [number, number, number];
  if (!centerOfMassM.every(Number.isFinite)) {
    throw new Error('Mass-property aggregate centre of mass overflowed or is not finite.');
  }

  const inertia = [0, 0, 0, 0, 0, 0];
  for (const component of components) {
    const [dx, dy, dz] = component.positionM.map((value, axis) => value - centerOfMassM[axis]);
    const [ixx, iyy, izz, ixy, ixz, iyz] = component.inertiaKgM2;
    const mass = component.massKg;
    inertia[0] += ixx + mass * (dy * dy + dz * dz);
    inertia[1] += iyy + mass * (dx * dx + dz * dz);
    inertia[2] += izz + mass * (dx * dx + dy * dy);
    inertia[3] += ixy - mass * dx * dy;
    inertia[4] += ixz - mass * dx * dz;
    inertia[5] += iyz - mass * dy * dz;
  }
  if (!inertia.every(Number.isFinite)) {
    throw new Error('Mass-property aggregate inertia tensor overflowed or is not finite.');
  }

  return {
    totalMassKg,
    centerOfMassM,
    inertiaKgM2: inertia as [number, number, number, number, number, number],
    componentCount: components.length,
    assumptions: [
      'All component positions and inertia tensors are expressed in the same spacecraft body axes.',
      'Each component tensor is referenced to its own centre of mass.',
      'Component orientation transforms must be applied by the caller before aggregation.',
    ],
    fidelity: 'Rigid-body component aggregation using the parallel-axis theorem; not a CAD mass-properties solver',
  };
}

export function propulsionAnalysis(spacecraft:Spacecraft,payloadMassKg:number){
  const invalidReason =
    ![spacecraft.dryMassKg,spacecraft.propellantKg,spacecraft.ispS,spacecraft.thrustN,payloadMassKg].every(Number.isFinite)
      ? 'Propulsion dry mass, propellant, specific impulse, thrust and payload mass must be finite.'
      : spacecraft.dryMassKg<=0||payloadMassKg<=0
        ? 'Propulsion dry mass and payload mass must be positive.'
        : spacecraft.propellantKg<0
          ? 'Propellant mass cannot be negative.'
          : spacecraft.ispS<=0
            ? 'Specific impulse must be positive.'
            : spacecraft.thrustN<0
              ? 'Thrust cannot be negative.'
              : null;
  if(invalidReason){
    return {valid:false as const,error:invalidReason,wetMassKg:NaN,dryPlusPayloadKg:NaN,deltaVms:NaN,massFlowKgs:NaN,burnTimeS:NaN,initialAccelerationMs2:NaN};
  }
  const prop=spacecraft.propellantKg,m0=spacecraft.dryMassKg+payloadMassKg+prop,mf=spacecraft.dryMassKg+payloadMassKg;
  if (!Number.isFinite(m0) || !Number.isFinite(mf) || m0 <= 0 || mf <= 0) {
    return {valid:false as const,error:'Propulsion wet and dry-plus-payload mass calculations must remain finite and positive.',wetMassKg:NaN,dryPlusPayloadKg:NaN,deltaVms:NaN,massFlowKgs:NaN,burnTimeS:NaN,initialAccelerationMs2:NaN};
  }
  const deltaV=prop>0?spacecraft.ispS*G0*Math.log(m0/mf):0;
  const massFlow=spacecraft.thrustN>0?spacecraft.thrustN/(spacecraft.ispS*G0):0;
  const burnTime=massFlow>0?prop/massFlow:0;
  const initialAcceleration=spacecraft.thrustN/m0;
  if (![deltaV,massFlow,burnTime,initialAcceleration].every(Number.isFinite)) {
    return {valid:false as const,error:'Propulsion derived results overflowed or are not finite for the supplied inputs.',wetMassKg:NaN,dryPlusPayloadKg:NaN,deltaVms:NaN,massFlowKgs:NaN,burnTimeS:NaN,initialAccelerationMs2:NaN};
  }
  return{valid:true as const,wetMassKg:m0,dryPlusPayloadKg:mf,deltaVms:deltaV,massFlowKgs:massFlow,burnTimeS:burnTime,initialAccelerationMs2:initialAcceleration};
}
export function maneuverDeltaV(before:OrbitDesign,afterAltitudeKm:number,afterInclinationDeg:number){
  const invalidReason =
    !before || ![before.altitudeKm,before.i,before.e,before.a,afterAltitudeKm,afterInclinationDeg].every(Number.isFinite)
      ? 'Maneuver orbit altitude, semi-major axis, eccentricity and inclination inputs must be finite.'
      : before.altitudeKm<=0||afterAltitudeKm<=0
        ? 'Maneuver orbit altitudes must be positive.'
        : Math.abs(before.a-(EARTH_RADIUS+before.altitudeKm))>1e-6
          ? 'Maneuver orbit semi-major axis must match its stated altitude for the circular transfer approximation.'
          : before.e<0||before.e>0.01
            ? 'Maneuver delta-v uses a near-circular initial-orbit approximation; eccentricity must be in [0, 0.01].'
            : before.i<0||before.i>180||afterInclinationDeg<0||afterInclinationDeg>180
              ? 'Maneuver inclinations must be in [0, 180] degrees.'
              : null;
  if(invalidReason)return{valid:false as const,error:invalidReason,radialDvMs:NaN,planeChangeDvMs:NaN,totalDvMs:NaN};
  const r=EARTH_RADIUS+before.altitudeKm,r2=EARTH_RADIUS+afterAltitudeKm,v1=Math.sqrt(MU/r),v2=Math.sqrt(MU/r2),transferA=(r+r2)/2,transferAtR=Math.sqrt(MU*(2/r-1/transferA)),transferAtR2=Math.sqrt(MU*(2/r2-1/transferA)),radialDv=Math.abs(transferAtR-v1)+Math.abs(v2-transferAtR2),planeDv=2*Math.sin(Math.abs(afterInclinationDeg-before.i)*Math.PI/360)*v2;
  const radialDvMs=radialDv*1000,planeChangeDvMs=planeDv*1000,totalDvMs=(radialDv+planeDv)*1000;
  if (![radialDvMs,planeChangeDvMs,totalDvMs].every(Number.isFinite)) return {valid:false as const,error:'Maneuver delta-v calculation overflowed or produced a non-finite result.',radialDvMs:NaN,planeChangeDvMs:NaN,totalDvMs:NaN};
  return{valid:true as const,radialDvMs,planeChangeDvMs,totalDvMs};
}

export function adcsAnalysis(spacecraft:Spacecraft,payload:Payload,orbit:OrbitDesign){
  const requiredValues=[spacecraft.inertiaX,spacecraft.inertiaY,spacecraft.inertiaZ,spacecraft.pointingAccuracyDeg,spacecraft.settlingTimeS,orbit.altitudeKm,payload.resolutionM];
  const invalidReason = !requiredValues.every(Number.isFinite)
    ? 'ADCS inertia, pointing, settling-time, altitude and payload-resolution inputs must be finite.'
    : [spacecraft.inertiaX,spacecraft.inertiaY,spacecraft.inertiaZ].some(value=>value<=0)
      ? 'ADCS inertia values must be positive kg·m² values.'
      : spacecraft.pointingAccuracyDeg<0||spacecraft.pointingAccuracyDeg>=90
        ? 'ADCS pointing angle must be in the range [0, 90) degrees.'
        : spacecraft.settlingTimeS<=0
          ? 'ADCS settling time must be positive.'
          : orbit.altitudeKm<=0||payload.resolutionM<=0
            ? 'Orbit altitude and payload ground resolution must be positive.'
            : spacecraft.actuatorMaxTorqueNm!=null&&(!Number.isFinite(spacecraft.actuatorMaxTorqueNm)||spacecraft.actuatorMaxTorqueNm<=0)
              ? 'User-supplied actuator maximum torque must be finite and positive.'
              : null;
  if(invalidReason){
    return {valid:false as const,error:invalidReason,requiredTorqueNm:null,actuatorMarginNm:null,actuatorAssessment:'INVALID_INPUT' as const,pointingMarginDeg:null,pointingGroundErrorM:null,allowedGroundErrorM:null,requiredPointingDeg:null,pointingPass:false,altitudeKm:orbit.altitudeKm,fidelity:'Not calculated: invalid ADCS inputs.'};
  }
  const altitudeM=orbit.altitudeKm*1000;
  const maxInertia=Math.max(spacecraft.inertiaX,spacecraft.inertiaY,spacecraft.inertiaZ);
  const angleRad=spacecraft.pointingAccuracyDeg*Math.PI/180;
  const settlingTime=spacecraft.settlingTimeS;
  const requiredTorqueNm=maxInertia*4*angleRad/(settlingTime**2);
  const suppliedActuatorTorqueNm=spacecraft.actuatorMaxTorqueNm??null;
  const actuatorMarginNm=suppliedActuatorTorqueNm===null?null:suppliedActuatorTorqueNm-requiredTorqueNm;
  const pointingGroundErrorM=Math.tan(angleRad)*altitudeM;
  const allowedGroundErrorM=Math.max(0.5,payload.resolutionM*0.5);
  const requiredPointingDeg=Math.atan2(allowedGroundErrorM,altitudeM)*180/Math.PI;
  if (![altitudeM,maxInertia,requiredTorqueNm,pointingGroundErrorM,allowedGroundErrorM,requiredPointingDeg].every(Number.isFinite)) {
    return {valid:false as const,error:'ADCS derived torque or pointing results overflowed or are not finite.',requiredTorqueNm:null,actuatorMarginNm:null,actuatorAssessment:'INVALID_INPUT' as const,pointingMarginDeg:null,pointingGroundErrorM:null,allowedGroundErrorM:null,requiredPointingDeg:null,pointingPass:false,altitudeKm:orbit.altitudeKm,fidelity:'Not calculated: non-finite ADCS result.'};
  }
  return{
    valid:true as const,
    requiredTorqueNm,
    actuatorMarginNm,
    actuatorAssessment:suppliedActuatorTorqueNm===null?'NOT_ASSESSED' as const:'USER_INPUT_NOT_VERIFIED' as const,
    pointingMarginDeg:requiredPointingDeg-spacecraft.pointingAccuracyDeg,
    pointingGroundErrorM,
    allowedGroundErrorM,
    requiredPointingDeg,
    pointingPass:pointingGroundErrorM<=allowedGroundErrorM,
    altitudeKm:orbit.altitudeKm,
    torqueModel:'Approximate rigid-body manoeuvre torque: 4 × Imax × pointing angle / settling time².',
    fidelity:'Preliminary estimate only; excludes momentum storage, actuator saturation, disturbance rejection, control-law dynamics and validated hardware response.',
  };
}
export const SOLAR_ARRAY_PERFORMANCE_FACTOR = 0.72;

export function powerAnalysis(mission:Mission,payload:Payload,spacecraft:Spacecraft,orbit:OrbitDesign){
  const assumptions=[
    'Circular-orbit, zero-beta-angle eclipse approximation based on semi-major axis.',
    'Solar-array performance factor 0.72 is an aggregate conceptual assumption, not a sourced hardware value.',
    'Transmitter duty cycle is an explicit spacecraft input; payload duty cycle is a separate input.',
    'Average-load model applies the same average load during sunlight and eclipse.',
    'Battery usable energy is rated capacity multiplied by depth-of-discharge and efficiency fractions.',
    'Orbit-average generation is not an instantaneous power or state-of-charge simulation.',
  ];
  const values=[orbit.a,spacecraft.panelAreaM2,spacecraft.solarEfficiency,spacecraft.solarDegradationPct,spacecraft.batteryWh,spacecraft.batteryDoDPct,spacecraft.batteryEfficiencyPct,spacecraft.basePowerW,spacecraft.txPowerW,spacecraft.transmitterDutyCyclePct,payload.powerW,payload.dutyCyclePct,mission.lifetimeYears];
  const invalidReason=!values.every(Number.isFinite)
    ? 'EPS orbit, generation, load, battery and duty-cycle inputs must be finite.'
    : orbit.a<=EARTH_RADIUS
      ? 'EPS orbit semi-major axis must be above the Earth reference radius.'
      : spacecraft.panelAreaM2<=0
        ? 'Solar panel area must be positive.'
        : spacecraft.solarEfficiency<=0||spacecraft.solarEfficiency>1
          ? 'Solar efficiency must be in the range (0, 1].'
          : spacecraft.solarDegradationPct<0||spacecraft.solarDegradationPct>=100
            ? 'Solar degradation must be in the range [0, 100).'
            : spacecraft.batteryWh<=0||spacecraft.batteryDoDPct<0||spacecraft.batteryDoDPct>100||spacecraft.batteryEfficiencyPct<=0||spacecraft.batteryEfficiencyPct>100
              ? 'Battery capacity must be positive; DoD and efficiency must be within their percentage ranges.'
              : spacecraft.basePowerW<0||spacecraft.txPowerW<0||payload.powerW<0
                ? 'EPS load and transmitter power inputs cannot be negative.'
                : spacecraft.transmitterDutyCyclePct<0||spacecraft.transmitterDutyCyclePct>100||payload.dutyCyclePct<0||payload.dutyCyclePct>100
                  ? 'Payload and transmitter duty cycles must be between 0 and 100 percent.'
                  : mission.lifetimeYears<=0
                    ? 'Mission lifetime must be positive.'
                    : null;
  if(invalidReason){
    return {valid:false as const,error:invalidReason,periodMin:null,eclipseMin:null,eclipseFraction:null,sunlightFraction:null,sunlitGenerationW:null,generationW:null,averageLoadW:null,eclipseEnergyWh:null,usableBatteryWh:null,batteryEndWh:null,unmetEclipseEnergyWh:null,batteryMarginPct:null,marginW:null,pass:false,transmitterDutyCyclePct:spacecraft.transmitterDutyCyclePct,solarArrayPerformanceFactor:SOLAR_ARRAY_PERFORMANCE_FACTOR,assumptions,lifetimeYears:mission.lifetimeYears};
  }
  const periodMin=2*Math.PI*Math.sqrt(orbit.a**3/MU)/60;
  const eclipseFraction=Math.asin(EARTH_RADIUS/orbit.a)/Math.PI;
  const eclipseMin=periodMin*eclipseFraction;
  const sunlightFraction=1-eclipseFraction;
  const eolFactor=1-spacecraft.solarDegradationPct/100;
  const sunlitGenerationW=SOLAR_CONSTANT*spacecraft.panelAreaM2*spacecraft.solarEfficiency*eolFactor*SOLAR_ARRAY_PERFORMANCE_FACTOR;
  const generationW=sunlitGenerationW*sunlightFraction;
  const averageLoadW=spacecraft.basePowerW+payload.powerW*payload.dutyCyclePct/100+spacecraft.txPowerW*spacecraft.transmitterDutyCyclePct/100;
  const eclipseEnergyWh=averageLoadW*eclipseMin/60;
  const usableBatteryWh=spacecraft.batteryWh*(spacecraft.batteryDoDPct/100)*(spacecraft.batteryEfficiencyPct/100);
  const batteryEndWh=usableBatteryWh-eclipseEnergyWh;
  const unmetEclipseEnergyWh=Math.max(0,-batteryEndWh);
  const batteryMarginPct=usableBatteryWh>0?batteryEndWh/usableBatteryWh*100:0;
  const marginW=generationW-averageLoadW;
  if (![periodMin,eclipseMin,eclipseFraction,sunlightFraction,sunlitGenerationW,generationW,averageLoadW,eclipseEnergyWh,usableBatteryWh,batteryEndWh,unmetEclipseEnergyWh,batteryMarginPct,marginW].every(Number.isFinite)) {
    return {valid:false as const,error:'EPS derived energy balance overflowed or produced non-finite results.',periodMin:null,eclipseMin:null,eclipseFraction:null,sunlightFraction:null,sunlitGenerationW:null,generationW:null,averageLoadW:null,eclipseEnergyWh:null,usableBatteryWh:null,batteryEndWh:null,unmetEclipseEnergyWh:null,batteryMarginPct:null,marginW:null,pass:false,transmitterDutyCyclePct:spacecraft.transmitterDutyCyclePct,solarArrayPerformanceFactor:SOLAR_ARRAY_PERFORMANCE_FACTOR,assumptions,lifetimeYears:mission.lifetimeYears};
  }
  return{valid:true as const,periodMin,eclipseMin,eclipseFraction,sunlightFraction,sunlitGenerationW,generationW,averageLoadW,eclipseEnergyWh,usableBatteryWh,batteryEndWh,unmetEclipseEnergyWh,batteryMarginPct,marginW,pass:marginW>=0&&batteryEndWh>=0,transmitterDutyCyclePct:spacecraft.transmitterDutyCyclePct,solarArrayPerformanceFactor:SOLAR_ARRAY_PERFORMANCE_FACTOR,assumptions,lifetimeYears:mission.lifetimeYears};
}
export function thermalAnalysis(payload:Payload,spacecraft:Spacecraft){
  const assumptions=[
    'Conceptual lumped-body radiative equilibrium; no conductive heat-transfer network is modelled.',
    'Solar incidence factor 0.5; albedo flux 0.25 with view factor 0.25; Earth infrared flux 237 W/m² with view factor 0.25.',
    'Radiating area is assumed to be 1.35 times the supplied thermal area.',
    'All payload electrical power is treated as internal heat; spacecraft-bus and subsystem heat dissipation are omitted.',
    'Hot/cold scenario factors are user inputs; cold solar/albedo/Earth-IR/internal multipliers are 0.55/0.4/0.9/0.7.',
    'Illustrative temperature limits are -40 °C and 70 °C; they are not programme-approved component limits.',
  ];
  const values=[spacecraft.thermalAreaM2,spacecraft.absorptivity,spacecraft.emissivity,spacecraft.thermalHotFactor,spacecraft.thermalColdFactor,payload.powerW];
  const invalidReason=!values.every(Number.isFinite)
    ? 'Thermal area, optical properties, scenario factors and payload heat input must be finite.'
    : spacecraft.thermalAreaM2<=0
      ? 'Thermal area must be positive.'
      : spacecraft.absorptivity<0||spacecraft.absorptivity>1
        ? 'Solar absorptivity must be between 0 and 1.'
        : spacecraft.emissivity<=0||spacecraft.emissivity>1
          ? 'Thermal emissivity must be greater than 0 and no greater than 1.'
          : spacecraft.thermalHotFactor<1||spacecraft.thermalColdFactor<=0||spacecraft.thermalColdFactor>1
            ? 'Thermal hot factor must be at least 1 and cold factor must be in (0, 1].'
            : payload.powerW<0
              ? 'Payload internal heat input cannot be negative.'
              : null;
  const lowerLimitC=-40,upperLimitC=70;
  if(invalidReason){
    return {valid:false as const,error:invalidReason,absorbedW:null,solarAbsorbedW:null,albedoAbsorbedW:null,earthIrAbsorbedW:null,internalHeatW:null,conductiveHeatW:0,conductiveModelled:false,temperatureC:null,hotTemperatureC:null,coldTemperatureC:null,lowerLimitC,upperLimitC,marginC:null,hotMarginC:null,coldMarginC:null,pass:false,radiatingAreaM2:null,sensitivityCForPlus10Percent:null,assumptions};
  }
  const area=spacecraft.thermalAreaM2;
  const absorptivity=spacecraft.absorptivity;
  const emissivity=spacecraft.emissivity;
  const solarAbsorbedW=SOLAR_CONSTANT*area*absorptivity*0.5;
  const albedoAbsorbedW=SOLAR_CONSTANT*0.25*area*absorptivity*0.25;
  const earthIrAbsorbedW=237*area*absorptivity*0.25;
  const internalHeatW=payload.powerW;
  const conductiveHeatW=0;
  const nominal=solarAbsorbedW+albedoAbsorbedW+earthIrAbsorbedW+internalHeatW+conductiveHeatW;
  const hot=nominal*spacecraft.thermalHotFactor;
  const cold=(solarAbsorbedW*0.55+albedoAbsorbedW*0.4+earthIrAbsorbedW*0.9+internalHeatW*0.7)*spacecraft.thermalColdFactor;
  const radiatingAreaM2=area*1.35;
  const toC=(q:number,e=emissivity,a=radiatingAreaM2)=>Math.pow(q/(e*SIGMA*a),0.25)-273.15;
  const temperatureC=toC(nominal),hotTemperatureC=toC(hot),coldTemperatureC=toC(cold);
  const sensitivityCForPlus10Percent={
    thermalAreaM2:toC(nominal,emissivity,radiatingAreaM2*1.1)-temperatureC,
    absorptivity:toC(solarAbsorbedW*1.1+albedoAbsorbedW*1.1+earthIrAbsorbedW*1.1+internalHeatW)-temperatureC,
    emissivity:toC(nominal,Math.min(1,emissivity*1.1),radiatingAreaM2)-temperatureC,
  };
  const derived=[nominal,solarAbsorbedW,albedoAbsorbedW,earthIrAbsorbedW,internalHeatW,temperatureC,hotTemperatureC,coldTemperatureC,radiatingAreaM2,...Object.values(sensitivityCForPlus10Percent)];
  if (!derived.every(Number.isFinite)) {
    return {valid:false as const,error:'Thermal derived heat balance or equilibrium temperature overflowed or is not finite.',absorbedW:null,solarAbsorbedW:null,albedoAbsorbedW:null,earthIrAbsorbedW:null,internalHeatW:null,conductiveHeatW:0,conductiveModelled:false,temperatureC:null,hotTemperatureC:null,coldTemperatureC:null,lowerLimitC,upperLimitC,marginC:null,hotMarginC:null,coldMarginC:null,pass:false,radiatingAreaM2:null,sensitivityCForPlus10Percent:null,assumptions};
  }
  return{valid:true as const,absorbedW:nominal,solarAbsorbedW,albedoAbsorbedW,earthIrAbsorbedW,internalHeatW,conductiveHeatW,conductiveModelled:false,temperatureC,hotTemperatureC,coldTemperatureC,lowerLimitC,upperLimitC,marginC:upperLimitC-hotTemperatureC,hotMarginC:upperLimitC-hotTemperatureC,coldMarginC:coldTemperatureC-lowerLimitC,pass:hotTemperatureC<=upperLimitC&&coldTemperatureC>=lowerLimitC,radiatingAreaM2,sensitivityCForPlus10Percent,assumptions};
}
export function communicationsAnalysis(mission:Mission,payload:Payload,spacecraft:Spacecraft,orbit:OrbitDesign,analysisEpoch:Date){
  const station=mission.groundStation;
  const noiseFigureDb=spacecraft.receiverNoiseFigureDb??3;
  const additionalLinkLossesDb=spacecraft.additionalLinkLossesDb??2;
  const requiredCnrDb=spacecraft.requiredCnrDb??10;
  const assumptions=[
    'Ground-station contact windows are geometric opportunities from the explicit WGS84 station point and elevation mask.',
    'No station operating schedule, network availability, weather, antenna pointing schedule or regulatory coordination is modelled.',
    'Link budget uses isotropic free-space path loss, supplied antenna gains, user/default losses, receiver noise figure and required C/N.',
    'Default receiver noise figure is 3 dB, additional link losses are 2 dB and required C/N is 10 dB unless the user supplies alternatives.',
    'Capacity assumes the configured downlink rate is sustained for every geometric contact window.',
  ];
  const invalidReason=!(analysisEpoch instanceof Date)||!Number.isFinite(analysisEpoch.getTime())
    ? 'Communications analysis epoch must be a valid Date.'
    : !station||!station.name.trim()||station.datum!=='WGS84'
      ? 'An explicit WGS84 ground-station record is required.'
    : ![station.latitudeDeg,station.longitudeDeg,station.elevationMaskDeg,spacecraft.txPowerW,spacecraft.frequencyMHz,spacecraft.bandwidthMHz,spacecraft.txGainDb,spacecraft.rxGainDb,spacecraft.downlinkMbps,payload.dataRateMbps,payload.dutyCyclePct,spacecraft.dataStorageGb,noiseFigureDb,additionalLinkLossesDb,requiredCnrDb,orbit.altitudeKm].every(Number.isFinite)
      ? 'Ground-station, RF, data-rate and orbit inputs must be finite.'
      : station.latitudeDeg < -90 || station.latitudeDeg > 90
        ? 'Ground-station latitude must be between -90 and 90 degrees.'
        : station.longitudeDeg < -180 || station.longitudeDeg > 180
          ? 'Ground-station longitude must be between -180 and 180 degrees.'
          : station.elevationMaskDeg < 0 || station.elevationMaskDeg >= 90
            ? 'Ground-station elevation mask must be in the range [0, 90) degrees.'
            : spacecraft.txPowerW<=0||spacecraft.frequencyMHz<=0||spacecraft.bandwidthMHz<=0||spacecraft.downlinkMbps<=0
              ? 'Transmit power, frequency, bandwidth and downlink rate must be positive.'
              : noiseFigureDb<0||additionalLinkLossesDb<0||requiredCnrDb<0
                ? 'Noise figure, additional link losses and required C/N cannot be negative.'
                : payload.dataRateMbps<0||payload.dutyCyclePct<0||payload.dutyCyclePct>100||spacecraft.dataStorageGb<0||orbit.altitudeKm<=0
                  ? 'Data rate, duty cycle, storage and orbit altitude are outside the supported domain.'
                  : null;
  if(invalidReason){
    return {valid:false as const,error:invalidReason,groundStation:station??null,referenceElevationDeg:station?.elevationMaskDeg??null,rangeKm:null,fsplDb:null,receivedDbm:null,noiseDbm:null,cnrDb:null,marginDb:null,contactWindows:[],contactMinutesPerDay:null,referenceContactMinutes:null,contactsPerDay:0,capacityGb:null,generatedGbPerDay:null,storageOverflowGb:null,dataMarginGbPerDay:null,noiseFigureDb,additionalLinkLossesDb,requiredCnrDb,assumptions,pass:false};
  }

  const duration=86400,step=30,eventToleranceSeconds=0.1;
  const elevationAt=(timeSeconds:number)=>{
    const state=propagateStateAtEpoch(orbit,timeSeconds,analysisEpoch);
    const lla=stateToLla(state.r,new Date(state.stateVector.epoch)).lla;
    const angle=haversineDeg(lla.lat,lla.lon,station.latitudeDeg,station.longitudeDeg);
    return elevationFromCentralAngle(angle,orbit.altitudeKm);
  };
  const samples=sampleOrbitAtEpoch(orbit,duration,analysisEpoch,step);
  const margins=samples.map(sample=>{
    const angle=haversineDeg(sample.lla.lat,sample.lla.lon,station.latitudeDeg,station.longitudeDeg);
    return {timeSeconds:sample.t,margin:elevationFromCentralAngle(angle,orbit.altitudeKm)-station.elevationMaskDeg};
  });
  const contactWindows:AccessWindow[]=[];
  let active=margins[0]?.margin>=0;
  let activeStart=0;
  let activeStartCensored=Boolean(active);
  for(let index=1;index<margins.length;index+=1){
    const previous=margins[index-1],current=margins[index];
    const wasVisible=previous.margin>=0,isVisible=current.margin>=0;
    if(!wasVisible&&isVisible){
      const event=refineThresholdCrossing(time=>elevationAt(time)-station.elevationMaskDeg,previous.timeSeconds,current.timeSeconds,eventToleranceSeconds);
      if(!event.converged)throw new Error('Ground-station rise event refinement did not converge.');
      activeStart=event.timeSeconds;activeStartCensored=false;active=true;
    }else if(wasVisible&&!isVisible){
      const event=refineThresholdCrossing(time=>elevationAt(time)-station.elevationMaskDeg,previous.timeSeconds,current.timeSeconds,eventToleranceSeconds);
      if(!event.converged)throw new Error('Ground-station set event refinement did not converge.');
      contactWindows.push({startSeconds:activeStart,endSeconds:event.timeSeconds,startCensored:activeStartCensored,endCensored:false});
      active=false;
    }
  }
  if(active)contactWindows.push({startSeconds:activeStart,endSeconds:duration,startCensored:activeStartCensored,endCensored:true});
  const totalContactSeconds=contactWindows.reduce((sum,window)=>sum+Math.max(0,window.endSeconds-window.startSeconds),0);
  const elevation=station.elevationMaskDeg*Math.PI/180;
  const orbitalRadiusKm=EARTH_RADIUS+orbit.altitudeKm;
  const rangeKm=-EARTH_RADIUS*Math.sin(elevation)+Math.sqrt(orbitalRadiusKm**2-EARTH_RADIUS**2*Math.cos(elevation)**2);
  const frequencyHz=spacecraft.frequencyMHz*1e6,bandwidthHz=spacecraft.bandwidthMHz*1e6;
  const fsplDb=20*Math.log10(4*Math.PI*rangeKm*1000*frequencyHz/LIGHT_SPEED);
  const txDbm=10*Math.log10(spacecraft.txPowerW*1000);
  const receivedDbm=txDbm+spacecraft.txGainDb+spacecraft.rxGainDb-fsplDb-additionalLinkLossesDb;
  const noiseDbm=BOLTZMANN_DBM_HZ+10*Math.log10(bandwidthHz)+noiseFigureDb;
  const cnrDb=receivedDbm-noiseDbm;
  const marginDb=cnrDb-requiredCnrDb;
  const contactsPerDay=contactWindows.length;
  const referenceContactMinutes=contactsPerDay?totalContactSeconds/60/contactsPerDay:0;
  const contactMinutesPerDay=totalContactSeconds/60;
  const capacityGb=spacecraft.downlinkMbps*totalContactSeconds/8000;
  const generatedGbPerDay=payload.dataRateMbps*86400*payload.dutyCyclePct/100/8000;
  const storageOverflowGb=Math.max(0,generatedGbPerDay-spacecraft.dataStorageGb);
  const dataMarginGbPerDay=capacityGb-generatedGbPerDay;
  if (![rangeKm,fsplDb,txDbm,receivedDbm,noiseDbm,cnrDb,marginDb,totalContactSeconds,referenceContactMinutes,contactMinutesPerDay,capacityGb,generatedGbPerDay,storageOverflowGb,dataMarginGbPerDay].every(Number.isFinite)) {
    return {valid:false as const,error:'Communications link budget or contact metrics overflowed or produced non-finite results.',groundStation:station,referenceElevationDeg:station.elevationMaskDeg,rangeKm:null,fsplDb:null,receivedDbm:null,noiseDbm:null,cnrDb:null,marginDb:null,contactWindows:[],contactMinutesPerDay:null,referenceContactMinutes:null,contactsPerDay:0,capacityGb:null,generatedGbPerDay:null,storageOverflowGb:null,dataMarginGbPerDay:null,noiseFigureDb,additionalLinkLossesDb,requiredCnrDb,assumptions,pass:false};
  }
  return{valid:true as const,groundStation:station,referenceElevationDeg:station.elevationMaskDeg,rangeKm,fsplDb,receivedDbm,noiseDbm,cnrDb,marginDb,contactWindows,contactMinutesPerDay,referenceContactMinutes,contactsPerDay,capacityGb,generatedGbPerDay,storageOverflowGb,dataMarginGbPerDay,noiseFigureDb,additionalLinkLossesDb,requiredCnrDb,eventTimeToleranceSeconds:eventToleranceSeconds,sampleCadenceSeconds:step,assumptions,pass:marginDb>=0&&storageOverflowGb<=0&&dataMarginGbPerDay>=0};
}
export const ENGINEERING_MODEL_VERSION = '0.2.0';
export type EngineeringValidationIssue = { field: string; message: string };
export type EngineeringInputValidation = { valid: boolean; issues: EngineeringValidationIssue[] };

export function validateEngineeringInputs(mission:Mission,payload:Payload,spacecraft:Spacecraft,orbit:OrbitDesign):EngineeringInputValidation{
  const issues:EngineeringValidationIssue[]=[];
  const finiteObject=(prefix:string,value:unknown)=>{
    if(!value||typeof value!=='object'){
      issues.push({field:prefix,message:'Required object is missing.'});
      return;
    }
    for(const [key,item] of Object.entries(value as Record<string,unknown>)){
      if(typeof item==='number'&&!Number.isFinite(item))issues.push({field:`${prefix}.${key}`,message:'Must be a finite number.'});
    }
  };
  finiteObject('mission',mission as unknown as Record<string,unknown>);
  finiteObject('mission.targetPoint',mission.targetPoint as unknown as Record<string,unknown>);
  finiteObject('mission.groundStation',mission.groundStation as unknown as Record<string,unknown>);
  finiteObject('payload',payload as unknown as Record<string,unknown>);
  finiteObject('spacecraft',spacecraft as unknown as Record<string,unknown>);
  finiteObject('orbit',orbit as unknown as Record<string,unknown>);
  const range=(field:string,value:number,valid:boolean,message:string)=>{
    if(Number.isFinite(value)&&!valid)issues.push({field,message});
  };

  range('mission.revisitDays',mission.revisitDays,mission.revisitDays>0,'Must be positive days.');
  range('mission.lifetimeYears',mission.lifetimeYears,mission.lifetimeYears>0,'Must be positive years.');
  range('mission.minElevationDeg',mission.minElevationDeg,mission.minElevationDeg>=0&&mission.minElevationDeg<90,'Must be in [0, 90) degrees.');
  range('mission.maxMassKg',mission.maxMassKg,mission.maxMassKg>0,'Must be positive kg.');
  if(mission.targetPoint?.datum!=='WGS84')issues.push({field:'mission.targetPoint.datum',message:'Only WGS84 geodetic point coordinates are supported.'});
  if(mission.targetPoint) {
    range('mission.targetPoint.latitudeDeg',mission.targetPoint.latitudeDeg,mission.targetPoint.latitudeDeg>=-90&&mission.targetPoint.latitudeDeg<=90,'Must be in [-90, 90] degrees.');
    range('mission.targetPoint.longitudeDeg',mission.targetPoint.longitudeDeg,mission.targetPoint.longitudeDeg>=-180&&mission.targetPoint.longitudeDeg<=180,'Must be in [-180, 180] degrees.');
  }
  if(!mission.groundStation?.name?.trim())issues.push({field:'mission.groundStation.name',message:'A ground-station name/label is required.'});
  if(mission.groundStation?.datum!=='WGS84')issues.push({field:'mission.groundStation.datum',message:'Only WGS84 station coordinates are supported.'});
  if(mission.groundStation){
    range('mission.groundStation.latitudeDeg',mission.groundStation.latitudeDeg,mission.groundStation.latitudeDeg>=-90&&mission.groundStation.latitudeDeg<=90,'Must be in [-90, 90] degrees.');
    range('mission.groundStation.longitudeDeg',mission.groundStation.longitudeDeg,mission.groundStation.longitudeDeg>=-180&&mission.groundStation.longitudeDeg<=180,'Must be in [-180, 180] degrees.');
    range('mission.groundStation.elevationMaskDeg',mission.groundStation.elevationMaskDeg,mission.groundStation.elevationMaskDeg>=0&&mission.groundStation.elevationMaskDeg<90,'Must be in [0, 90) degrees.');
  }

  range('payload.massKg',payload.massKg,payload.massKg>0,'Must be positive kg.');
  range('payload.powerW',payload.powerW,payload.powerW>=0,'Cannot be negative W.');
  range('payload.dataRateMbps',payload.dataRateMbps,payload.dataRateMbps>=0,'Cannot be negative Mbps.');
  range('payload.fovDeg',payload.fovDeg,payload.fovDeg>0&&payload.fovDeg<=180,'Must be in (0, 180] degrees.');
  range('payload.resolutionM',payload.resolutionM,payload.resolutionM>0,'Must be positive metres.');
  range('payload.dutyCyclePct',payload.dutyCyclePct,payload.dutyCyclePct>=0&&payload.dutyCyclePct<=100,'Must be in [0, 100] percent.');
  range('payload.focalLengthMm',payload.focalLengthMm,payload.focalLengthMm>0,'Must be positive mm.');
  range('payload.detectorPitchUm',payload.detectorPitchUm,payload.detectorPitchUm>0,'Must be positive µm.');

  for(const field of ['busWidthM','busHeightM','busDepthM','dryMassKg','panelAreaM2','batteryWh','frequencyMHz','bandwidthMHz','downlinkMbps','ispS','inertiaX','inertiaY','inertiaZ','settlingTimeS','thermalAreaM2'] as const){
    range(`spacecraft.${field}`,spacecraft[field],spacecraft[field]>0,'Must be positive.');
  }
  for(const field of ['basePowerW','txPowerW','dataStorageGb','thrustN','propellantKg'] as const){
    range(`spacecraft.${field}`,spacecraft[field],spacecraft[field]>=0,'Cannot be negative.');
  }
  range('spacecraft.solarEfficiency',spacecraft.solarEfficiency,spacecraft.solarEfficiency>0&&spacecraft.solarEfficiency<=1,'Must be in (0, 1].');
  range('spacecraft.transmitterDutyCyclePct',spacecraft.transmitterDutyCyclePct,spacecraft.transmitterDutyCyclePct>=0&&spacecraft.transmitterDutyCyclePct<=100,'Must be in [0, 100] percent.');
  range('spacecraft.batteryDoDPct',spacecraft.batteryDoDPct,spacecraft.batteryDoDPct>=0&&spacecraft.batteryDoDPct<=100,'Must be in [0, 100] percent.');
  range('spacecraft.batteryEfficiencyPct',spacecraft.batteryEfficiencyPct,spacecraft.batteryEfficiencyPct>0&&spacecraft.batteryEfficiencyPct<=100,'Must be in (0, 100] percent.');
  range('spacecraft.solarDegradationPct',spacecraft.solarDegradationPct,spacecraft.solarDegradationPct>=0&&spacecraft.solarDegradationPct<100,'Must be in [0, 100) percent.');
  range('spacecraft.pointingAccuracyDeg',spacecraft.pointingAccuracyDeg,spacecraft.pointingAccuracyDeg>=0&&spacecraft.pointingAccuracyDeg<90,'Must be in [0, 90) degrees.');
  range('spacecraft.absorptivity',spacecraft.absorptivity,spacecraft.absorptivity>=0&&spacecraft.absorptivity<=1,'Must be in [0, 1].');
  range('spacecraft.emissivity',spacecraft.emissivity,spacecraft.emissivity>0&&spacecraft.emissivity<=1,'Must be in (0, 1].');
  range('spacecraft.thermalHotFactor',spacecraft.thermalHotFactor,spacecraft.thermalHotFactor>=1,'Must be at least 1.');
  range('spacecraft.thermalColdFactor',spacecraft.thermalColdFactor,spacecraft.thermalColdFactor>0&&spacecraft.thermalColdFactor<=1,'Must be in (0, 1].');
  if(spacecraft.actuatorMaxTorqueNm!=null)range('spacecraft.actuatorMaxTorqueNm',spacecraft.actuatorMaxTorqueNm,spacecraft.actuatorMaxTorqueNm>0,'Must be positive N·m when supplied.');
  if(spacecraft.receiverNoiseFigureDb!=null)range('spacecraft.receiverNoiseFigureDb',spacecraft.receiverNoiseFigureDb,spacecraft.receiverNoiseFigureDb>=0,'Cannot be negative dB.');
  if(spacecraft.additionalLinkLossesDb!=null)range('spacecraft.additionalLinkLossesDb',spacecraft.additionalLinkLossesDb,spacecraft.additionalLinkLossesDb>=0,'Cannot be negative dB.');
  if(spacecraft.requiredCnrDb!=null)range('spacecraft.requiredCnrDb',spacecraft.requiredCnrDb,spacecraft.requiredCnrDb>=0,'Cannot be negative dB.');

  range('orbit.altitudeKm',orbit.altitudeKm,orbit.altitudeKm>0,'Must be positive km.');
  range('orbit.a',orbit.a,orbit.a>EARTH_RADIUS,'Semi-major axis must exceed the Earth reference radius.');
  range('orbit.e',orbit.e,orbit.e>=0&&orbit.e<1,'Eccentricity must be in [0, 1).');
  range('orbit.i',orbit.i,orbit.i>=0&&orbit.i<=180,'Inclination must be in [0, 180] degrees.');
  return {valid:issues.length===0,issues};
}

export function systemVerification(mission:Mission,payload:Payload,spacecraft:Spacecraft,orbit:OrbitDesign,analysisEpoch:Date){
  const geometry=missionGeometry(mission,payload,orbit,analysisEpoch),propulsion=propulsionAnalysis(spacecraft,payload.massKg),power=powerAnalysis(mission,payload,spacecraft,orbit),thermal=thermalAnalysis(payload,spacecraft),comms=communicationsAnalysis(mission,payload,spacecraft,orbit,analysisEpoch),adcs=adcsAnalysis(spacecraft,payload,orbit),massKg=propulsion.wetMassKg;
  const inputValidation=validateEngineeringInputs(mission,payload,spacecraft,orbit);
  const validInputs=inputValidation.valid&&geometry.valid&&propulsion.valid&&power.valid&&thermal.valid&&comms.valid&&adcs.valid;
  const gsdM=(()=>{try{return nadirGroundSampleDistanceM(orbit.altitudeKm,payload.focalLengthMm,payload.detectorPitchUm);}catch{return NaN;}})(),gsdPass=Number.isFinite(gsdM)&&gsdM<=payload.resolutionM;
  const maneuverTargetAltitudeKm=Math.max(120,orbit.altitudeKm+100);
  const maneuver=maneuverDeltaV(orbit,maneuverTargetAltitudeKm,orbit.i),maneuverFeasible=propulsion.valid&&maneuver.valid&&propulsion.deltaVms>=maneuver.totalDvMs;
  const checks=[
    {id:'SYS-INPUT',name:'Engineering inputs valid',value:inputValidation.valid?1:0,limit:1,unit:'bool',pass:inputValidation.valid},
    {id:'SYS-MASS',name:'Spacecraft mass limit',value:massKg,limit:mission.maxMassKg,unit:'kg',pass:propulsion.valid&&massKg<=mission.maxMassKg},
    {id:'MIS-REV',name:'Target revisit',value:geometry.revisitDays,limit:mission.revisitDays,unit:'days',pass:geometry.passesWithinRequirement&&geometry.valid},
    {id:'PAY-GSD',name:'Payload GSD',value:gsdM,limit:payload.resolutionM,unit:'m',pass:gsdPass},
    {id:'ADCS-POINT',name:'Pointing ground error',value:adcs.pointingGroundErrorM??Infinity,limit:adcs.allowedGroundErrorM??0,unit:'m',pass:adcs.valid&&adcs.pointingPass},
    {id:'EPS-MARGIN',name:'Average power margin',value:power.marginW??Infinity,limit:0,unit:'W',pass:power.valid&&power.pass},
    {id:'THM-HOT',name:'Thermal hot-case margin',value:thermal.hotMarginC??-Infinity,limit:0,unit:'°C',pass:thermal.valid&&thermal.pass},
    {id:'THM-COLD',name:'Thermal cold-case margin',value:thermal.coldMarginC??-Infinity,limit:0,unit:'°C',pass:thermal.valid&&thermal.pass},
    {id:'COMMS-LINK',name:'Communications/data capacity',value:comms.dataMarginGbPerDay??-Infinity,limit:0,unit:'GB/day',pass:comms.valid&&comms.pass},
    {id:'PROP-DV',name:'Available propulsion ΔV',value:propulsion.deltaVms,limit:maneuver.totalDvMs,unit:'m/s',pass:maneuverFeasible&&maneuver.valid}
  ];
  return{modelVersion:ENGINEERING_MODEL_VERSION,validInputs,inputValidation,geometry,propulsion,power,thermal,comms,adcs,massKg,maneuver,maneuverScenario:{targetAltitudeKm:maneuverTargetAltitudeKm,targetInclinationDeg:orbit.i,basis:'Demonstration transfer scenario; not a mission requirement.'},performance:{gsdM,requirementM:payload.resolutionM,pass:gsdPass},checks,passCount:checks.filter(x=>x.pass).length,failCount:checks.filter(x=>!x.pass).length};
}
export function formatNumber(value:number,digits=2){return Number.isFinite(value)?value.toFixed(digits):'N/A';}


export type RegionalCoverageWindow = {
  startSeconds: number;
  endSeconds: number;
  startCensored: boolean;
  endCensored: boolean;
};

/**
 * Evaluate instantaneous regional area coverage over a finite propagated
 * timeline. Coverage is the area-weighted sampled fraction simultaneously
 * inside the spherical nadir footprint and above the minimum elevation mask.
 */
export function regionalMissionCoverage(
  polygon: Wgs84Polygon,
  orbit: OrbitDesign,
  payload: Payload,
  minElevationDeg: number,
  analysisEpoch: Date,
  durationSeconds: number,
  sampleStepSeconds: number,
  minimumCoveragePercent: number,
  gridSpacingDeg = 0.1,
) {
  if (!Number.isFinite(minElevationDeg) || minElevationDeg < 0 || minElevationDeg >= 90) {
    throw new Error('Regional coverage elevation mask must be finite and in [0, 90) degrees.');
  }
  if (!Number.isFinite(minimumCoveragePercent) || minimumCoveragePercent <= 0 || minimumCoveragePercent > 100) {
    throw new Error('Minimum regional coverage threshold must be greater than 0 and at most 100 percent.');
  }
  if (!Number.isFinite(payload.fovDeg) || payload.fovDeg <= 0 || payload.fovDeg >= 180) {
    throw new Error('Regional coverage payload field of view must be finite and between 0 and 180 degrees.');
  }
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error('Regional coverage duration must be finite and positive.');
  }
  if (!(analysisEpoch instanceof Date) || !Number.isFinite(analysisEpoch.getTime())) {
    throw new Error('Regional coverage analysis epoch must be a valid Date.');
  }
  if (!Number.isFinite(sampleStepSeconds) || sampleStepSeconds <= 0) {
    throw new Error('Regional coverage sample step must be finite and positive.');
  }
  const grid = sampleWgs84PolygonArea(polygon, gridSpacingDeg);
  const samples = sampleOrbitAtEpoch(orbit, durationSeconds, analysisEpoch, sampleStepSeconds);
  const timeline = samples.map(sample => {
    const altitudeKm = Math.hypot(...sample.r) - EARTH_RADIUS;
    if (!Number.isFinite(altitudeKm) || altitudeKm <= 0) {
      throw new Error('Regional coverage propagation produced a non-positive altitude.');
    }
    const footprintAngle = footprintCentralAngleDeg(altitudeKm, payload.fovDeg);
    const elevationLimitAngle = horizonCentralAngleDeg(altitudeKm, minElevationDeg);
    const effectiveFootprintAngle = Math.min(footprintAngle, elevationLimitAngle);
    const coverage = calculateRegionalCoveragePercent(
      grid,
      { latitudeDeg: sample.lla.lat, longitudeDeg: sample.lla.lon },
      effectiveFootprintAngle,
    );
    return {
      timeSeconds: sample.t,
      altitudeKm,
      footprintCentralAngleDeg: footprintAngle,
      elevationLimitCentralAngleDeg: elevationLimitAngle,
      coveragePercent: coverage.coveragePercent,
      coveredSampleCount: coverage.coveredSampleCount,
      totalSampleCount: coverage.totalSampleCount,
      meetsThreshold: coverage.coveragePercent >= minimumCoveragePercent,
    };
  });

  const coverageMarginAt = (timeSeconds: number) => {
    const state = propagateStateAtEpoch(orbit, timeSeconds, analysisEpoch);
    const sampleEpoch = new Date(state.stateVector.epoch);
    const lla = stateToLla(state.r, sampleEpoch).lla;
    const altitudeKm = Math.hypot(...state.r) - EARTH_RADIUS;
    if (!Number.isFinite(altitudeKm) || altitudeKm <= 0) {
      throw new Error('Regional coverage event refinement produced a non-positive altitude.');
    }
    const footprintAngle = footprintCentralAngleDeg(altitudeKm, payload.fovDeg);
    const elevationLimitAngle = horizonCentralAngleDeg(altitudeKm, minElevationDeg);
    const coverage = calculateRegionalCoveragePercent(
      grid,
      { latitudeDeg: lla.lat, longitudeDeg: lla.lon },
      Math.min(footprintAngle, elevationLimitAngle),
    );
    return coverage.coveragePercent - minimumCoveragePercent;
  };

  const accessWindows: RegionalCoverageWindow[] = [];
  let active = timeline[0].meetsThreshold;
  let activeStart = 0;
  let activeStartCensored = active;
  for (let index = 1; index < timeline.length; index += 1) {
    const previous = timeline[index - 1], current = timeline[index];
    if (!previous.meetsThreshold && current.meetsThreshold) {
      const crossing = refineThresholdCrossing(
        coverageMarginAt,
        previous.timeSeconds,
        current.timeSeconds,
        0.1,
      );
      if (!crossing.converged) {
        throw new Error('Regional coverage start-event refinement did not converge to 0.1 seconds.');
      }
      activeStart = crossing.timeSeconds;
      activeStartCensored = false;
      active = true;
    } else if (previous.meetsThreshold && !current.meetsThreshold) {
      const crossing = refineThresholdCrossing(
        coverageMarginAt,
        previous.timeSeconds,
        current.timeSeconds,
        0.1,
      );
      if (!crossing.converged) {
        throw new Error('Regional coverage end-event refinement did not converge to 0.1 seconds.');
      }
      accessWindows.push({
        startSeconds: activeStart,
        endSeconds: crossing.timeSeconds,
        startCensored: activeStartCensored,
        endCensored: false,
      });
      active = false;
    }
  }
  if (active) {
    accessWindows.push({
      startSeconds: activeStart,
      endSeconds: durationSeconds,
      startCensored: activeStartCensored,
      endCensored: true,
    });
  }

  const hiddenRegionalWindows = detectHiddenThresholdWindows(
    timeline.map(sample => ({
      timeSeconds: sample.timeSeconds,
      margin: sample.coveragePercent - minimumCoveragePercent,
    })),
    coverageMarginAt,
    0.1,
  );
  accessWindows.push(...hiddenRegionalWindows);
  accessWindows.sort((a, b) => a.startSeconds - b.startSeconds);

  const best = timeline.reduce((winner, sample) =>
    sample.coveragePercent > winner.coveragePercent ? sample : winner, timeline[0]);
  return {
    valid: true as const,
    semantics: 'Instantaneous percentage of sampled polygon area simultaneously inside the spherical nadir footprint and minimum-elevation mask.',
    minimumCoveragePercent,
    maximumCoveragePercent: best.coveragePercent,
    bestCoverageTimeSeconds: best.timeSeconds,
    accessWindows,
    accessWindowBoundaryMethod: 'Bisection refinement of sampled crossings plus golden-section local-maximum probes for hidden sub-cadence windows; completeness remains limited to locally unimodal events within each sampled neighbourhood.',
    accessWindowEventToleranceSeconds: 0.1,
    grazingEventDetection:'Three-sample local maxima are refined by golden-section maximisation; short and tangent windows are captured when the margin is locally unimodal across the sampled neighbourhood.',
    timeline,
    gridSpacingDeg: grid.spacingDeg,
    areaSampleCount: grid.sampleCount,
    estimatedAreaWeight: grid.estimatedAreaWeight,
    sampleCadenceSeconds: sampleStepSeconds,
    analysisDurationSeconds: durationSeconds,
    epoch: analysisEpoch.toISOString(),
    fidelity: 'Spherical Earth screening geometry with latitude-weighted regular-grid area approximation; not ellipsoidal geodesic coverage.',
  };
}
