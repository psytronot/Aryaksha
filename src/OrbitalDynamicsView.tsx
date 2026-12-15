import { useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Orbit, Play, RefreshCw } from "lucide-react";
import {
  compareTwoBodyPerturbed, MU_EARTH_KM3_S2, propagatePerturbed,
  type DynamicsConfig, type OrbitState
} from "./orbitalLabDynamics";

const panel: React.CSSProperties = { background:"rgba(12,24,42,.76)", border:"1px solid rgba(100,180,220,.2)", borderRadius:14, padding:20 };
const label: React.CSSProperties = { display:"block", color:"#91a9c4", fontSize:11, letterSpacing:".08em", marginBottom:7 };
const inputStyle: React.CSSProperties = { width:"100%", boxSizing:"border-box", background:"#081525", border:"1px solid #28435f", color:"#e6f1ff", borderRadius:8, padding:"11px 12px", fontSize:14 };
const buttonStyle: React.CSSProperties = { display:"inline-flex", alignItems:"center", gap:8, border:0, borderRadius:8, padding:"11px 15px", background:"linear-gradient(135deg,#0e7490,#2563eb)", color:"white", fontWeight:700, cursor:"pointer" };
const field = (name:string, value:string, set:(v:string)=>void, hint?:string) => <div><label style={label}>{name.toUpperCase()}</label><input aria-label={name} style={inputStyle} value={value} onChange={e=>set(e.target.value)}/>{hint&&<small style={{color:"#7893ae"}}>{hint}</small>}</div>;
const parseVector = (value:string, name:string): [number,number,number] => {
  const values=value.split(",").map(part=>Number(part.trim()));
  if(values.length!==3||!values.every(Number.isFinite)) throw new Error(name+" must contain three comma-separated finite numbers.");
  return values as [number,number,number];
};

export default function OrbitalDynamicsView() {
  const [position,setPosition]=useState("7000, 0, 0");
  const [velocity,setVelocity]=useState("0, 7.54605329, 0");
  const [duration,setDuration]=useState("3600");
  const [step,setStep]=useState("30");
  const [tolerance,setTolerance]=useState("1e-9");
  const [j2,setJ2]=useState(true);
  const [drag,setDrag]=useState(false);
  const [thirdSun,setThirdSun]=useState(false);
  const [thirdMoon,setThirdMoon]=useState(false);
  const [srp,setSrp]=useState(false);
  const [cd,setCd]=useState("2.2");
  const [area,setArea]=useState("2");
  const [mass,setMass]=useState("500");
  const [result,setResult]=useState<ReturnType<typeof compareTwoBodyPerturbed>|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);

  const buildConfig=():DynamicsConfig=>{
    const cfg:DynamicsConfig={j2};
    if(drag) cfg.drag={cd:Number(cd),areaM2:Number(area),massKg:Number(mass)};
    const sun:[number,number,number]=[149597870.7,0,0];
    const moon:[number,number,number]=[384400,0,0];
    if(thirdSun) cfg.thirdBodySun={positionKm:sun,muKm3S2:1.32712440018e11};
    if(thirdMoon) cfg.thirdBodyMoon={positionKm:moon,muKm3S2:4902.800066};
    if(srp) cfg.srp={sunPositionKm:sun,cr:1.2,areaM2:Number(area),massKg:Number(mass)};
    return cfg;
  };
  const run=()=>{
    setError("");setResult(null);setBusy(true);
    try {
      const initial:OrbitState={positionKm:parseVector(position,"Position"),velocityKmS:parseVector(velocity,"Velocity")};
      const seconds=Number(duration),rtol=Number(tolerance),initialStep=Number(step);
      const config=buildConfig();
      const perturbed=propagatePerturbed(initial,seconds,config,rtol,initialStep);
      const comparison=compareTwoBodyPerturbed(initial,seconds,config,rtol);
      setResult({...comparison,perturbed});
    } catch(cause) {
      setError(cause instanceof Error?cause.message:"Propagation failed due to an unknown error.");
    } finally {setBusy(false);}
  };

  return <div className="page" style={{display:"grid",gap:18}}>
    <div className="page-header"><div><small>ORBITAL LAB · INTEGRATED ENGINEERING WORKSPACE</small><h1>Advanced Orbital Dynamics</h1><p>Numerical propagation with selectable perturbation forces, compared against a two-body reference.</p></div></div>
    <section style={{...panel,display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:14}}>
      {field("Initial position (km)",position,setPosition,"ECI Cartesian: x, y, z")}
      {field("Initial velocity (km/s)",velocity,setVelocity,"ECI Cartesian: vx, vy, vz")}
      {field("Propagation duration (s)",duration,setDuration)}
      {field("Initial integration step (s)",step,setStep)}
      {field("Relative tolerance",tolerance,setTolerance,"Supported range: 1e-12 to 1e-3")}
    </section>
    <section style={{...panel,display:"grid",gap:12}}>
      <h3 style={{margin:0,display:"flex",alignItems:"center",gap:9}}><Orbit size={18}/> Force model selection</h3>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))",gap:12}}>
        {[
          ["Earth J2 oblateness",j2,setJ2],
          ["Atmospheric drag",drag,setDrag],
          ["Third-body Sun",thirdSun,setThirdSun],
          ["Third-body Moon",thirdMoon,setThirdMoon],
          ["Solar radiation pressure",srp,setSrp]
        ].map(([name,checked,setter])=><label key={String(name)} style={{display:"flex",gap:9,alignItems:"center",color:"#d6e7f7"}}><input type="checkbox" checked={Boolean(checked)} onChange={e=>(setter as (v:boolean)=>void)(e.target.checked)}/>{String(name)}</label>)}
      </div>
      {(drag||srp)&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:12}}>
        {field("Drag coefficient Cd",cd,setCd)}
        {field("Reference area (m²)",area,setArea)}
        {field("Spacecraft mass (kg)",mass,setMass)}
      </div>}
      {(thirdSun||thirdMoon||srp)&&<p style={{color:"#fbbf24",margin:0,fontSize:13}}>Sun and Moon position vectors are fixed illustrative references in this first integration slice, not time-tagged ephemerides. Do not treat these force results as mission-grade predictions.</p>}
      <button type="button" style={buttonStyle} onClick={run} disabled={busy}>{busy?<RefreshCw size={16}/>:<Play size={16}/ >}{busy?"Propagating…":"Propagate and compare"}</button>
    </section>
    {error&&<div role="alert" style={{...panel,borderColor:"#b45353",color:"#fecaca",display:"flex",gap:10}}><AlertTriangle size={18}/><span>{error}</span></div>}
    {result&&<>
      <div style={{...panel,display:"flex",gap:12}}><CheckCircle2 size={22} color="#34d399"/><div><strong>Propagation completed</strong><p style={{color:"#a8bdd4",marginBottom:0}}>Model: {result.perturbed.model.join(" + ")}</p></div></div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(170px,1fr))",gap:12}}>
        {[
          ["Position difference",result.positionDifferenceKm.toFixed(6)+" km"],
          ["Velocity difference",result.velocityDifferenceKmS.toExponential(5)+" km/s"],
          ["Accepted steps",String(result.perturbed.acceptedSteps)],
          ["Rejected steps",String(result.perturbed.rejectedSteps)],
          ["Minimum step",result.perturbed.minStepSeconds.toFixed(4)+" s"],
          ["Maximum step",result.perturbed.maxStepSeconds.toFixed(4)+" s"]
        ].map(([name,value])=><div key={name} style={{...panel,padding:16}}><span style={label}>{name.toUpperCase()}</span><strong style={{fontSize:19}}>{value}</strong></div>)}
      </div>
      <section style={panel}><h3 style={{marginTop:0}}>Final propagated state</h3><b>Position (km)</b><p style={{color:"#a8bdd4",overflowWrap:"anywhere"}}>{result.perturbed.finalState.positionKm.map(v=>v.toFixed(6)).join(", ")}</p><b>Velocity (km/s)</b><p style={{color:"#a8bdd4",overflowWrap:"anywhere"}}>{result.perturbed.finalState.velocityKmS.map(v=>v.toFixed(9)).join(", ")}</p><pre style={{whiteSpace:"pre-wrap",color:"#91a9c4"}}>{JSON.stringify({elapsedSeconds:result.perturbed.elapsedSeconds,relativeTolerance:result.perturbed.relativeTolerance,forceModel:result.perturbed.model},null,2)}</pre></section>
    </>}
    <div style={{...panel,display:"flex",gap:10}}><AlertTriangle size={17} color="#fbbf24"/><div><b>Model fidelity and release boundary</b><p style={{color:"#a8bdd4",margin:"5px 0 0"}}>This first Aryaksha integration slice uses a client-side RK4 step-doubling integrator, J2, an exponential-atmosphere drag approximation, point-mass third-body terms and cylindrical eclipse SRP. Sun/Moon vectors are illustrative fixed inputs. It does not yet include high-accuracy ephemerides, full EOP, a calibrated atmosphere, high-degree gravity, penumbra, attitude coupling or independent reference-ephemeris validation. Educational use only; not flight-certified.</p></div></div>
  </div>;
}
