import { EARTH_RADIUS, MU, ecefToLla, type Elements } from './orbit';
import { DAY_S, findWindows, orbitTrack, REFERENCE_STATIONS, stationContacts, stationMaskDeg, totalSeconds, type TimeWindow } from './access';

export type Mission={name:string;type:string;target:string;revisitDays:number;lifetimeYears:number;minElevationDeg:number;maxMassKg:number;launchSite:string};
export type Payload={name:string;massKg:number;powerW:number;dataRateMbps:number;fovDeg:number;resolutionM:number;dutyCyclePct:number;focalLengthMm:number;detectorPitchUm:number};
export type Spacecraft={busWidthM:number;busHeightM:number;busDepthM:number;dryMassKg:number;panelAreaM2:number;solarEfficiency:number;batteryWh:number;basePowerW:number;txPowerW:number;frequencyMHz:number;bandwidthMHz:number;txGainDb:number;rxGainDb:number;codingGainDb:number;pointingLossDb:number;downlinkMbps:number;dataStorageGb:number;thrustN:number;ispS:number;propellantKg:number;inertiaX:number;inertiaY:number;inertiaZ:number;pointingAccuracyDeg:number;settlingTimeS:number;thermalAreaM2:number;absorptivity:number;emissivity:number;batteryEfficiencyPct:number;batteryDoDPct:number;solarDegradationPct:number;/** Lost to heat, angle and wiring, %. */solarLossPct:number;/** Average area facing the wind in flight, m². 0 when it is not known, so it is worked out from the shape. */dragAreaM2:number;thermalHotFactor:number;thermalColdFactor:number};
export type OrbitDesign=Elements&{altitudeKm:number};
export const G0=9.80665, SOLAR_CONSTANT=1361, SIGMA=5.670374419e-8, LIGHT_SPEED=299792458, BOLTZMANN_DBM_HZ=-174;
/** The largest pointing error that passes, as a share of the camera's field of view. Our own choice, not a published standard. */
export const POINTING_SHARE_OF_VIEW=0.1;

export function orbitFromAltitude(altitudeKm:number,inclinationDeg:number,e=0.001):OrbitDesign{return{altitudeKm,a:EARTH_RADIUS+altitudeKm,e,i:inclinationDeg,raan:0,argp:0,nu:0};}
/** Explains why an orbit cannot be propagated, or returns null when it can. */
export function orbitInputError(orbit:OrbitDesign):string|null{
  if(![orbit.a,orbit.altitudeKm,orbit.e,orbit.i,orbit.raan,orbit.argp,orbit.nu].every(Number.isFinite))return 'Every orbital element must be a number.';
  if(orbit.altitudeKm<120||orbit.altitudeKm>50000)return 'Altitude must be between 120 and 50,000 km.';
  if(orbit.e<0||orbit.e>=1)return 'Eccentricity must be at least 0 and less than 1.';
  if(orbit.i<0||orbit.i>180)return 'Inclination must be between 0 and 180 degrees.';
  if(orbit.a*(1-orbit.e)<=EARTH_RADIUS)return 'At this eccentricity the orbit hits Earth at perigee. Lower the eccentricity or raise the altitude.';
  return null;
}
/** Signal quality the link needs before coding, dB. */
export const REQUIRED_CNR_DB=10;
/** No code can work below an Eb/N0 of ln 2 (Shannon), so this is the most that coding can take off the requirement. */
export const MAX_CODING_GAIN_DB=REQUIRED_CNR_DB-10*Math.log10(Math.LN2);
/** What the panels lose to heat, angle and wiring when nobody has measured it, %. */
export const USUAL_SOLAR_LOSS_PCT=28;
/** Explains why the panel loss or drag area cannot be real, or returns null when they can. */
export function surfaceInputError(spacecraft:Spacecraft):string|null{
  if(!(spacecraft.solarLossPct>=0&&spacecraft.solarLossPct<100))return 'Solar losses must be at least 0% and less than 100%.';
  if(!(spacecraft.dragAreaM2>=0&&Number.isFinite(spacecraft.dragAreaM2)))return 'The drag area must be a positive number of m², or 0 if you do not know it.';
  return null;
}
/** Explains why the radio link settings cannot be real, or returns null when they can. */
export function linkInputError(spacecraft:Spacecraft):string|null{
  if(!(spacecraft.codingGainDb>=0&&spacecraft.codingGainDb<=MAX_CODING_GAIN_DB))return `Coding gain must be between 0 and ${MAX_CODING_GAIN_DB.toFixed(1)} dB. No code can do better than that.`;
  if(!(spacecraft.pointingLossDb>=0))return 'Pointing loss is entered as a positive number of dB, or 0 for none.';
  return null;
}
export function footprintCentralAngleDeg(altitudeKm:number,fovDeg:number):number{
  const r=EARTH_RADIUS+Math.max(0,altitudeKm);
  const halfFov=Math.min(Math.PI/2,Math.max(1e-7,fovDeg*Math.PI/360));
  const horizon=Math.acos(Math.min(1,EARTH_RADIUS/r));
  const disc=EARTH_RADIUS**2-r**2*Math.sin(halfFov)**2;
  if(disc<=0)return horizon*180/Math.PI;
  const t=r*Math.cos(halfFov)-Math.sqrt(disc);
  const x=t*Math.sin(halfFov),z=r-t*Math.cos(halfFov);
  return Math.min(horizon*180/Math.PI,Math.max(0,Math.atan2(x,z)*180/Math.PI));
}
export function horizonCentralAngleDeg(altitudeKm:number,elevationDeg:number):number{
  const r=EARTH_RADIUS+altitudeKm,e=Math.max(0,elevationDeg)*Math.PI/180;
  return Math.max(0,(Math.acos(Math.min(1,EARTH_RADIUS/r*Math.cos(e)))-e)*180/Math.PI);
}
function haversineDeg(lat1:number,lon1:number,lat2:number,lon2:number){const p1=lat1*Math.PI/180,p2=lat2*Math.PI/180,dp=(lat2-lat1)*Math.PI/180,dl=(lon2-lon1)*Math.PI/180,a=Math.sin(dp/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2;return 2*Math.atan2(Math.sqrt(a),Math.sqrt(Math.max(0,1-a)))*180/Math.PI;}
export function targetCoordinates(target:string){
  const pair=target.trim().match(/^([+-]?\d+(?:\.\d+)?)\s*°?\s*[,\s]\s*([+-]?\d+(?:\.\d+)?)\s*°?$/);
  if(pair){const lat=Number(pair[1]),lon=Number(pair[2]);return Math.abs(lat)<=90&&Math.abs(lon)<=180?{lat,lon}:null;}
  const v=target.toLowerCase();if(v.includes('india'))return{lat:22.5,lon:78.96};if(v.includes('bengaluru')||v.includes('bangalore'))return{lat:12.9716,lon:77.5946};if(v.includes('chennai'))return{lat:13.0827,lon:80.2707};if(v.includes('mumbai'))return{lat:19.076,lon:72.8777};if(v.includes('delhi'))return{lat:28.6139,lon:77.209};return null;}

export type RevisitStatus='MEASURED'|'HORIZON_BOUND'|'NO_ACCESS'|'UNKNOWN_TARGET';
export function missionGeometry(mission:Mission,payload:Payload,orbit:OrbitDesign){
  const target=targetCoordinates(mission.target);
  const footprintDeg=footprintCentralAngleDeg(orbit.altitudeKm,payload.fovDeg), footprintRadiusKm=EARTH_RADIUS*footprintDeg*Math.PI/180, horizonDeg=horizonCentralAngleDeg(orbit.altitudeKm,mission.minElevationDeg);
  if(!target) return {target:null,footprintDeg,footprintRadiusKm,horizonDeg,accessCount:0,accessFraction:0,accessSeconds:0,revisitDays:Infinity,revisitStatus:'UNKNOWN_TARGET' as RevisitStatus,passesWithinRequirement:false,valid:false};
  // Inside the camera's footprint and above the minimum elevation, whichever is tighter.
  const duration=2*DAY_S,limitDeg=Math.min(footprintDeg,horizonDeg),{position,step}=orbitTrack(orbit);
  const windows=findWindows(t=>{const lla=ecefToLla(position(t).ecef);return limitDeg-haversineDeg(lla.lat,lla.lon,target.lat,target.lon);},duration,step);
  const starts=windows.map(window=>window.start),accessSeconds=totalSeconds(windows);
  let maxGap=Infinity; let revisitStatus:RevisitStatus='NO_ACCESS';
  if(accessSeconds>=duration){maxGap=0;revisitStatus='MEASURED';}
  else if(starts.length>=2){const gaps:number[]=[];for(let i=1;i<starts.length;i++)gaps.push(starts[i]-starts[i-1]);gaps.push(duration-starts[starts.length-1]+starts[0]);maxGap=Math.max(...gaps);revisitStatus='MEASURED';}
  else if(starts.length===1){maxGap=duration;revisitStatus='HORIZON_BOUND';}
  const revisitDays=Number.isFinite(maxGap)?maxGap/86400:Infinity;
  return{target,footprintDeg,footprintRadiusKm,horizonDeg,accessCount:starts.length,accessFraction:accessSeconds/duration,accessSeconds,revisitDays,revisitStatus,passesWithinRequirement:revisitStatus==='MEASURED'&&revisitDays<=mission.revisitDays,valid:true};
}

export function propulsionAnalysis(spacecraft:Spacecraft,payloadMassKg:number){
  const prop=Math.max(0,spacecraft.propellantKg),m0=spacecraft.dryMassKg+payloadMassKg+prop,mf=spacecraft.dryMassKg+payloadMassKg,deltaV=m0>mf&&spacecraft.ispS>0?spacecraft.ispS*G0*Math.log(m0/mf):0,massFlow=spacecraft.thrustN>0&&spacecraft.ispS>0?spacecraft.thrustN/(spacecraft.ispS*G0):0,burnTime=massFlow>0?prop/massFlow:0,initialAcceleration=m0>0?spacecraft.thrustN/m0:0;
  return{wetMassKg:m0,dryPlusPayloadKg:mf,deltaVms:deltaV,massFlowKgs:massFlow,burnTimeS:burnTime,initialAccelerationMs2:initialAcceleration};
}
export function maneuverDeltaV(before:OrbitDesign,afterAltitudeKm:number,afterInclinationDeg:number){
  const r=EARTH_RADIUS+before.altitudeKm,r2=EARTH_RADIUS+afterAltitudeKm,v1=Math.sqrt(MU/r),v2=Math.sqrt(MU/r2),transferA=(r+r2)/2,transferAtR=Math.sqrt(MU*(2/r-1/transferA)),transferAtR2=Math.sqrt(MU*(2/r2-1/transferA)),radialDv=Math.abs(transferAtR-v1)+Math.abs(v2-transferAtR2),planeDv=2*Math.sin(Math.abs(afterInclinationDeg-before.i)*Math.PI/360)*v2;
  return{radialDvMs:radialDv*1000,planeChangeDvMs:planeDv*1000,totalDvMs:(radialDv+planeDv)*1000};
}
export function adcsAnalysis(spacecraft:Spacecraft,payload:Payload,orbit:OrbitDesign){
  const altitudeM=Math.max(1,orbit.altitudeKm*1000);
  const maxInertia=Math.max(spacecraft.inertiaX,spacecraft.inertiaY,spacecraft.inertiaZ);
  const angleRad=Math.max(0,spacecraft.pointingAccuracyDeg*Math.PI/180);
  const settlingTime=Math.max(0.25,spacecraft.settlingTimeS);
  const requiredTorqueNm=maxInertia*4*angleRad/(settlingTime**2);
  const assumedActuatorTorqueNm=0.002;
  const pointingGroundErrorM=Math.tan(angleRad)*altitudeM;
  // The target has to land well inside the picture, so the aim may be off by a tenth of the field of view.
  const requiredPointingDeg=POINTING_SHARE_OF_VIEW*Math.max(0,payload.fovDeg);
  // Sharpness depends on how fast the aim drifts, not on where it points: half a pixel while one line is taken, the time to cross one pixel.
  const groundSpeedMs=Math.sqrt(MU/orbit.a)*EARTH_RADIUS/orbit.a*1000;
  const steadinessDegPerS=0.5*groundSpeedMs/altitudeM*180/Math.PI;
  return{requiredTorqueNm,actuatorMarginNm:assumedActuatorTorqueNm-requiredTorqueNm,pointingMarginDeg:requiredPointingDeg-spacecraft.pointingAccuracyDeg,pointingGroundErrorM,requiredPointingDeg,steadinessDegPerS,pointingPass:spacecraft.pointingAccuracyDeg<=requiredPointingDeg,altitudeKm:orbit.altitudeKm};
}
export function powerAnalysis(mission:Mission,payload:Payload,spacecraft:Spacecraft,orbit:OrbitDesign){
  const periodMin=2*Math.PI*Math.sqrt(orbit.a**3/MU)/60;
  const eclipseFraction=Math.asin(Math.min(1,EARTH_RADIUS/orbit.a))/Math.PI;
  const eclipseMin=periodMin*eclipseFraction;
  const sunlightFraction=1-eclipseFraction;
  const eolFactor=Math.max(0,1-spacecraft.solarDegradationPct/100);
  const sunlitGenerationW=SOLAR_CONSTANT*Math.max(0,spacecraft.panelAreaM2)*Math.max(0,spacecraft.solarEfficiency)*eolFactor*Math.max(0,1-spacecraft.solarLossPct/100);
  const generationW=sunlitGenerationW*sunlightFraction;
  const averageLoadW=Math.max(0,spacecraft.basePowerW)+Math.max(0,payload.powerW)*Math.max(0,payload.dutyCyclePct)/100+Math.max(0,spacecraft.txPowerW)*0.1;
  const eclipseEnergyWh=averageLoadW*eclipseMin/60;
  const usableBatteryWh=Math.max(0,spacecraft.batteryWh)*(spacecraft.batteryDoDPct/100)*(spacecraft.batteryEfficiencyPct/100);
  const batteryMarginWh=usableBatteryWh-eclipseEnergyWh,batteryEndWh=Math.max(0,batteryMarginWh);
  const marginW=generationW-averageLoadW;
  return{periodMin,eclipseMin,sunlightFraction,sunlitGenerationW,generationW,averageLoadW,eclipseEnergyWh,usableBatteryWh,batteryMarginWh,batteryEndWh,batteryMarginPct:usableBatteryWh>0?batteryEndWh/usableBatteryWh*100:0,marginW,pass:marginW>=0&&batteryMarginWh>=0,lifetimeYears:Math.max(0.1,mission.lifetimeYears)};
}
export function thermalAnalysis(payload:Payload,spacecraft:Spacecraft){
  const area=Math.max(0.2,spacecraft.thermalAreaM2);
  const a=Math.min(1,Math.max(0,spacecraft.absorptivity));
  const e=Math.min(1,Math.max(0.001,spacecraft.emissivity));
  const solar=SOLAR_CONSTANT*area*a*0.5;
  const albedo=SOLAR_CONSTANT*0.25*area*a*0.25;
  const earthIr=237*area*a*0.25;
  const internal=Math.max(0,payload.powerW);
  const nominal=solar+albedo+earthIr+internal;
  const hot=nominal*Math.max(1,spacecraft.thermalHotFactor);
  const cold=Math.max(0,solar*0.55+albedo*0.4+earthIr*0.9+internal*0.7)*Math.min(1,spacecraft.thermalColdFactor);
  const radiatingArea=Math.max(0.2,area*1.35);
  const toC=(q:number)=>Math.pow(q/(e*SIGMA*radiatingArea),0.25)-273.15;
  const temperatureC=toC(nominal),hotTemperatureC=toC(hot),coldTemperatureC=toC(cold);
  const lowerLimitC=-40,upperLimitC=70;
  return{absorbedW:nominal,temperatureC,hotTemperatureC,coldTemperatureC,lowerLimitC,upperLimitC,marginC:upperLimitC-hotTemperatureC,hotMarginC:upperLimitC-hotTemperatureC,coldMarginC:coldTemperatureC-lowerLimitC,pass:hotTemperatureC<=upperLimitC&&coldTemperatureC>=lowerLimitC,radiatingAreaM2:radiatingArea};
}
/** The reference station whose name appears in the launch site. */
export function groundStation(launchSite:string){const v=launchSite.toLowerCase().replace('bangalore','bengaluru');return REFERENCE_STATIONS.find(station=>v.includes(station.id))??REFERENCE_STATIONS[REFERENCE_STATIONS.length-1];}
/** Contacts vary from day to day, so the daily figures are averaged over this many days. */
export const CONTACT_DAYS=3;
/** The ground contacts the link budget counts. */
export const missionContacts=(mission:Mission,orbit:OrbitDesign)=>stationContacts(orbit,groundStation(mission.launchSite),stationMaskDeg(mission.minElevationDeg),CONTACT_DAYS*DAY_S);
export function communicationsAnalysis(mission:Mission,payload:Payload,spacecraft:Spacecraft,orbit:OrbitDesign,contacts:TimeWindow[]=missionContacts(mission,orbit)){
  const station=groundStation(mission.launchSite);
  const elevation=stationMaskDeg(mission.minElevationDeg);
  const r=EARTH_RADIUS+Math.max(1,orbit.altitudeKm),e=elevation*Math.PI/180;
  const rangeKm=-EARTH_RADIUS*Math.sin(e)+Math.sqrt(Math.max(0,r*r-EARTH_RADIUS*EARTH_RADIUS*Math.cos(e)**2));
  const frequencyHz=Math.max(1,spacecraft.frequencyMHz)*1e6,bandwidthHz=Math.max(1e3,spacecraft.bandwidthMHz*1e6);
  const fsplDb=20*Math.log10(4*Math.PI*rangeKm*1000*frequencyHz/LIGHT_SPEED);
  const txDbm=10*Math.log10(Math.max(1e-9,spacecraft.txPowerW)*1000);
  const receivedDbm=txDbm+spacecraft.txGainDb+spacecraft.rxGainDb-spacecraft.pointingLossDb-fsplDb;
  const noiseDbm=BOLTZMANN_DBM_HZ+10*Math.log10(bandwidthHz),cnrDb=receivedDbm-noiseDbm,requiredCnrDb=REQUIRED_CNR_DB-spacecraft.codingGainDb,marginDb=cnrDb-requiredCnrDb;
  const contactMinutesPerDay=totalSeconds(contacts)/60/CONTACT_DAYS,contactsPerDay=contacts.length/CONTACT_DAYS;
  const capacityGb=spacecraft.downlinkMbps*1e6*contactMinutesPerDay*60/8/1e9;
  const generatedGbPerDay=payload.dataRateMbps*1e6*86400*Math.max(0,payload.dutyCyclePct)/100/8/1e9;
  const storageOverflowGb=Math.max(0,generatedGbPerDay-spacecraft.dataStorageGb),dataMarginGbPerDay=capacityGb-generatedGbPerDay;
  return{groundStation:station.name,referenceElevationDeg:elevation,rangeKm,fsplDb,receivedDbm,noiseDbm,cnrDb,requiredCnrDb,marginDb,contactMinutesPerDay,contactsPerDay,capacityGb,generatedGbPerDay,storageOverflowGb,dataMarginGbPerDay,pass:marginDb>=0&&storageOverflowGb<=0&&dataMarginGbPerDay>=0};
}
/** Finding passes is the slow part. A search over many designs passes in what it already knows about an orbit and camera. */
export type KnownPasses={geometry:ReturnType<typeof missionGeometry>;contacts:TimeWindow[]};
export function systemVerification(mission:Mission,payload:Payload,spacecraft:Spacecraft,orbit:OrbitDesign,orbitError:string|null=orbitInputError(orbit),known?:KnownPasses){
  const geometry=known?.geometry??missionGeometry(mission,payload,orbit),propulsion=propulsionAnalysis(spacecraft,payload.massKg),power=powerAnalysis(mission,payload,spacecraft,orbit),thermal=thermalAnalysis(payload,spacecraft),comms=communicationsAnalysis(mission,payload,spacecraft,orbit,known?.contacts),adcs=adcsAnalysis(spacecraft,payload,orbit),massKg=propulsion.wetMassKg;
  const finite=[mission.revisitDays,mission.lifetimeYears,mission.minElevationDeg,mission.maxMassKg,payload.massKg,payload.powerW,payload.dataRateMbps,payload.fovDeg,payload.resolutionM,payload.dutyCyclePct,payload.focalLengthMm,payload.detectorPitchUm,spacecraft.dryMassKg,spacecraft.panelAreaM2,spacecraft.solarEfficiency,spacecraft.batteryWh,spacecraft.basePowerW,spacecraft.txPowerW,spacecraft.frequencyMHz,spacecraft.bandwidthMHz,spacecraft.downlinkMbps,spacecraft.dataStorageGb,spacecraft.thrustN,spacecraft.ispS,spacecraft.propellantKg,spacecraft.inertiaX,spacecraft.inertiaY,spacecraft.inertiaZ,spacecraft.pointingAccuracyDeg,spacecraft.settlingTimeS,spacecraft.thermalAreaM2,spacecraft.absorptivity,spacecraft.emissivity,spacecraft.batteryEfficiencyPct,spacecraft.batteryDoDPct,spacecraft.solarDegradationPct,spacecraft.thermalHotFactor,spacecraft.thermalColdFactor,orbit.altitudeKm,orbit.e,orbit.i,orbit.raan,orbit.argp,orbit.nu].every(Number.isFinite);
  const validOrbit=finite&&orbitError===null;
  const validPayload=payload.massKg>=0&&payload.fovDeg>0&&payload.fovDeg<=180&&payload.resolutionM>0&&payload.dutyCyclePct>=0&&payload.dutyCyclePct<=100&&payload.focalLengthMm>0&&payload.detectorPitchUm>0;
  const validSpacecraft=spacecraft.solarEfficiency>0&&spacecraft.solarEfficiency<=1&&spacecraft.emissivity>0&&spacecraft.emissivity<=1&&spacecraft.absorptivity>=0&&spacecraft.absorptivity<=1&&spacecraft.batteryEfficiencyPct>0&&spacecraft.batteryEfficiencyPct<=100&&spacecraft.batteryDoDPct>0&&spacecraft.batteryDoDPct<=100&&spacecraft.solarDegradationPct>=0&&spacecraft.solarDegradationPct<100&&spacecraft.thermalHotFactor>0&&spacecraft.thermalColdFactor>0&&linkInputError(spacecraft)===null&&surfaceInputError(spacecraft)===null;
  const validInputs=validOrbit&&validPayload&&validSpacecraft&&mission.revisitDays>0&&mission.lifetimeYears>0&&mission.minElevationDeg>=0&&mission.minElevationDeg<90&&mission.maxMassKg>0;
  const gsdM=orbit.altitudeKm*1000*(payload.detectorPitchUm*1e-6)/(payload.focalLengthMm*1e-3),gsdPass=Number.isFinite(gsdM)&&gsdM<=payload.resolutionM;
  const maneuver=maneuverDeltaV(orbit,Math.max(120,orbit.altitudeKm+100),orbit.i),maneuverFeasible=propulsion.deltaVms>=maneuver.totalDvMs;
  const checks=[
    {id:'SYS-INPUT',name:'Engineering inputs valid',value:validInputs?1:0,limit:1,unit:'bool',pass:validInputs},
    {id:'SYS-MASS',name:'Spacecraft mass limit',value:massKg,limit:mission.maxMassKg,unit:'kg',pass:massKg<=mission.maxMassKg},
    {id:'MIS-REV',name:'Target revisit',value:geometry.revisitDays,limit:mission.revisitDays,unit:'days',pass:geometry.passesWithinRequirement&&geometry.valid},
    {id:'PAY-GSD',name:'Payload GSD',value:gsdM,limit:payload.resolutionM,unit:'m',pass:gsdPass},
    {id:'ADCS-POINT',name:'Pointing error against field of view',value:spacecraft.pointingAccuracyDeg,limit:adcs.requiredPointingDeg,unit:'deg',pass:adcs.pointingPass},
    // Report whichever half of the power balance is failing, so a FAIL never sits beside a healthy number.
    power.marginW>=0&&power.batteryMarginWh<0
      ?{id:'EPS-MARGIN',name:'Battery margin in eclipse',value:power.batteryMarginWh,limit:0,unit:'Wh',pass:false}
      :{id:'EPS-MARGIN',name:'Average power margin',value:power.marginW,limit:0,unit:'W',pass:power.pass},
    {id:'THM-HOT',name:'Thermal hot-case margin',value:thermal.hotMarginC,limit:0,unit:'°C',pass:thermal.hotMarginC>=0},
    {id:'THM-COLD',name:'Thermal cold-case margin',value:thermal.coldMarginC,limit:0,unit:'°C',pass:thermal.coldMarginC>=0},
    {id:'COMMS-LINK',name:'Communications/data capacity',value:comms.dataMarginGbPerDay,limit:0,unit:'GB/day',pass:comms.pass},
    {id:'PROP-DV',name:'Available propulsion ΔV',value:propulsion.deltaVms,limit:maneuver.totalDvMs,unit:'m/s',pass:maneuverFeasible}
  ];
  return{geometry,propulsion,power,thermal,comms,adcs,massKg,maneuver,performance:{gsdM,requirementM:payload.resolutionM,pass:gsdPass},checks,passCount:checks.filter(x=>x.pass).length,failCount:checks.filter(x=>!x.pass).length};
}
export function formatNumber(value:number,digits=2){return Number.isFinite(value)?value.toFixed(digits):'N/A';}
