import { readTextFile } from './files';
import { useState } from "react";
import { AlertTriangle, CheckCircle2, CircleHelp, Download, Eye, OctagonAlert, Stethoscope } from "lucide-react";
import FaultScoreChart from "./FaultScoreChart";
import { DEFAULT_SETTINGS, diagnoseTelemetryCsv, type Candidate, type Diagnosis, type RelationResult, type SubsystemStatus } from "./faultDiagnosis";
import { CHANNELS, FAULTS, SUBSYSTEMS } from "./faultLibrary";
import { sampleTelemetryCsv } from "./faultSampleData";
import { ButtonProgress } from "./interfaceMotion";

const panel:React.CSSProperties={background:"rgba(25,31,68,.8)",border:"1px solid rgba(196,190,214,.18)",borderRadius:14,padding:20,minWidth:0};
const label:React.CSSProperties={display:"block",color:"#b5b1c6",fontSize:12,letterSpacing:".08em",marginBottom:7};
const inputStyle:React.CSSProperties={width:"100%",boxSizing:"border-box",background:"#0f1433",border:"1px solid #3a4178",color:"#f5eedf",borderRadius:8,padding:"11px 12px",fontSize:14};
const buttonStyle:React.CSSProperties={display:"inline-flex",alignItems:"center",gap:8,border:0,borderRadius:8,padding:"11px 15px",background:"#d9a74a",color:"#14183a",fontWeight:700,cursor:"pointer"};
const quietButton:React.CSSProperties={...buttonStyle,background:"transparent",border:"1px solid #3a4178",color:"#f5eedf",fontWeight:600};
const muted:React.CSSProperties={margin:0,color:"#b5b1c6"};
const row:React.CSSProperties={borderBottom:"1px solid rgba(100,180,220,.12)",padding:"10px 0"};
const heading:React.CSSProperties={marginTop:0};

const STATUS:Record<SubsystemStatus,{text:string;color:string;icon:React.ReactNode}>={
  FAULT:{text:"Fault",color:"#ff8a95",icon:<OctagonAlert size={16}/>},
  POSSIBLE:{text:"Possible fault",color:"#ffbf5a",icon:<AlertTriangle size={16}/>},
  WATCH:{text:"Small change",color:"#f0cf8a",icon:<Eye size={16}/>},
  HEALTHY:{text:"Healthy",color:"#34d399",icon:<CheckCircle2 size={16}/>},
  NOT_TESTED:{text:"Not tested",color:"#b5b1c6",icon:<CircleHelp size={16}/>}
};
const RELATION_TEXT:Record<RelationResult["state"],string>={BROKEN:"Broken",WEAK:"Small change",HOLDS:"Holds",NOT_TESTED:"Not tested"};
const RELATION_ORDER:RelationResult["state"][]=["BROKEN","WEAK","HOLDS","NOT_TESTED"];
const utc=(iso:string)=>iso.slice(0,19).replace("T"," ")+" UTC";

function verdictText(d:Diagnosis):{title:string;text:string}{
  const names=d.candidates.map(c=>c.name).join(" and ");
  switch(d.verdict){
    case "NO_FAULT":return{title:"No fault found",text:"Every relation that could be tested still holds after the healthy period."};
    case "NOT_ASSESSED":return{title:"Nothing could be tested",text:"No relation had the channels and healthy data it needs. The table below gives the reason for each one."};
    case "UNEXPLAINED":return{title:"Something changed, but no listed fault explains it",text:"The broken relations do not match any combination of up to three known faults. Start with the broken relations below."};
    case "ISOLATED":return{title:(d.faultCount>1?"Faults isolated: ":"Fault isolated: ")+names,text:"This is the only "+(d.faultCount>1?"combination":"fault")+" in the library that explains all the broken relations."+(d.faultCount>1?"":" Two faults at once can sometimes look like one.")};
    case "NARROWED":return{title:"Narrowed to "+d.candidates.length+" possible faults",text:d.faultCount>1?"At least "+d.faultCount+" faults are needed to explain the broken relations.":"The telemetry fits each of these equally well. The next checks show how to tell them apart."};
  }
}

function CandidateItem({candidate,relations,several}:{candidate:Candidate;relations:RelationResult[];several:boolean}){
  return <li style={{...row,display:"grid",gap:6}}>
    <div style={{display:"flex",flexWrap:"wrap",gap:"4px 12px",alignItems:"baseline"}}><b style={{fontSize:16}}>{candidate.name}</b><span style={muted}>{candidate.subsystem} · {candidate.kind==="sensor"?"sensor":"equipment"}{several?candidate.inEveryExplanation?" · present in every explanation":" · one of several options":""}</span></div>
    <span>{candidate.effect}</span>
    <span style={muted}>Breaks: {candidate.explains.map(id=>relations.find(r=>r.id===id)!.name).join(", ")}</span>
    <span><b>Next check:</b> {candidate.nextCheck}</span>
  </li>;
}

export default function FaultDiagnosisView(){
  const [csv,setCsv]=useState("");
  const [sourceName,setSourceName]=useState("");
  const [sample,setSample]=useState("");
  const [baseline,setBaseline]=useState(String(DEFAULT_SETTINGS.baselinePercent));
  const [threshold,setThreshold]=useState(String(DEFAULT_SETTINGS.threshold));
  const [persistence,setPersistence]=useState(String(DEFAULT_SETTINGS.persistence));
  const [result,setResult]=useState<Diagnosis|null>(null);
  const [selected,setSelected]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);

  const load=(text:string,name:string,sampleId:string)=>{setCsv(text);setSourceName(name);setSample(sampleId);setResult(null);setError("");};
  const onFile=async(event:React.ChangeEvent<HTMLInputElement>)=>{
    const file=event.target.files?.[0];if(!file)return;
    try{load(await readTextFile(file),file.name,"");}catch(cause){load("","","");setError((cause as Error).message);}
  };
  const onSample=(id:string)=>id?load(sampleTelemetryCsv(id==="healthy"?[]:[id]),"simulated-"+id+".csv",id):load("","","");
  const number=(value:string)=>value.trim()===""?NaN:Number(value);
  const diagnose=async()=>{
    setBusy(true);setError("");setResult(null);
    // Let the button repaint before the calculation holds the page.
    await new Promise(resolve=>setTimeout(resolve,20));
    try{
      const next=await diagnoseTelemetryCsv(csv,sourceName,{baselinePercent:number(baseline),threshold:number(threshold),persistence:number(persistence)});
      setResult(next);
      const charted=next.relations.filter(r=>r.points.length);
      setSelected((charted.find(r=>r.state==="BROKEN")??charted[0])?.id??"");
    }catch(cause){setError(cause instanceof Error?cause.message:"Fault diagnosis failed.");}
    finally{setBusy(false);}
  };
  const save=(text:string,type:string,name:string)=>{
    const url=URL.createObjectURL(new Blob([text],{type})),anchor=document.createElement("a");
    anchor.href=url;anchor.download=name;anchor.click();URL.revokeObjectURL(url);
  };
  const exportReport=()=>result&&save(JSON.stringify({...result,relations:result.relations.map(({points,...rest})=>({...rest,testedRows:points.length}))},null,2),"application/json","aryaksha-fault-diagnosis.json");

  const verdict=result&&verdictText(result);
  const charted=result?.relations.filter(r=>r.points.length)??[];
  const shown=charted.find(r=>r.id===selected);
  const alarm=result&&["ISOLATED","NARROWED","UNEXPLAINED"].includes(result.verdict);
  const simulated=FAULTS.find(f=>f.id===sample);
  return <div className="page" style={{display:"grid",gridTemplateColumns:"minmax(0,1fr)",gap:18}}>
    <div className="page-header"><div><small>ARYAKSHA · SPACECRAFT HEALTH</small><h1>Fault Diagnosis</h1><p>Find which part of a spacecraft failed, and tell a failed part from a failed sensor.</p></div></div>
    <section style={{...panel,display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:14}}>
      <div><label style={label} htmlFor="fault-sample">SIMULATED SPACECRAFT</label><select id="fault-sample" aria-label="Simulated spacecraft" style={inputStyle} value={sample} onChange={e=>onSample(e.target.value)}>
        <option value="">Choose a sample</option><option value="healthy">Healthy spacecraft</option>
        {SUBSYSTEMS.map(subsystem=><optgroup key={subsystem} label={subsystem}>{FAULTS.filter(f=>f.subsystem===subsystem).map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</optgroup>)}
      </select></div>
      <div><label style={label} htmlFor="fault-file">OR YOUR TELEMETRY CSV</label><input id="fault-file" aria-label="Telemetry CSV file" type="file" accept=".csv,text/csv" onClick={event=>{event.currentTarget.value="";}} onChange={onFile} style={{...inputStyle,padding:8}}/><small style={{color:"#aba8bd"}}>Stays in this browser.</small></div>
      <div><label style={label} htmlFor="fault-baseline">HEALTHY PERIOD (% OF LOG)</label><input id="fault-baseline" aria-label="Healthy period" inputMode="decimal" style={inputStyle} value={baseline} onChange={e=>setBaseline(e.target.value)}/><small style={{color:"#aba8bd"}}>The start of the log must be fault-free.</small></div>
      <div><label style={label} htmlFor="fault-threshold">DETECTION THRESHOLD</label><input id="fault-threshold" aria-label="Detection threshold" inputMode="decimal" style={inputStyle} value={threshold} onChange={e=>setThreshold(e.target.value)}/><small style={{color:"#aba8bd"}}>Times normal scatter, 3 to 20.</small></div>
      <div><label style={label} htmlFor="fault-persistence">SAMPLES IN A ROW</label><input id="fault-persistence" aria-label="Samples in a row" inputMode="numeric" style={inputStyle} value={persistence} onChange={e=>setPersistence(e.target.value)}/><small style={{color:"#aba8bd"}}>Ignores shorter spikes.</small></div>
    </section>
    <section style={{...panel,display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
      <div style={{display:"flex",gap:10,alignItems:"center",minWidth:0}}><Stethoscope size={22} style={{flex:"none"}}/><div style={{minWidth:0}}><strong style={{overflowWrap:"anywhere"}}>{csv?sourceName:"No telemetry loaded"}</strong><p style={{...muted,fontSize:13}}>{simulated?"Simulated fault: "+simulated.name+", after 5 hours":sample==="healthy"?"Simulated spacecraft with no fault":csv?"Ready to diagnose":"Choose a sample or upload a file to start."}</p></div></div>
      <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
        {sample&&<button type="button" style={quietButton} onClick={()=>save(csv,"text/csv",sourceName)}><Download size={15}/> Download sample CSV</button>}
        <button type="button" style={{...buttonStyle,opacity:csv?1:.55}} disabled={!csv||busy} onClick={diagnose}>{busy&&<ButtonProgress/>}<Stethoscope size={16}/>{busy?"Diagnosing…":"Diagnose"}</button>
      </div>
    </section>
    {error&&<div role="alert" style={{...panel,borderColor:"#b45353",color:"#fecaca",display:"flex",gap:10}}><AlertTriangle size={18} style={{flex:"none"}}/>{error}</div>}
    {result&&verdict&&<>
      <section role="status" style={{...panel,borderColor:alarm?"#b45353":undefined,display:"flex",gap:12,alignItems:"flex-start",flexWrap:"wrap"}}>
        <span style={{color:alarm?"#ff8a95":result.verdict==="NO_FAULT"?"#34d399":"#b5b1c6"}}>{alarm?<OctagonAlert size={24}/>:result.verdict==="NO_FAULT"?<CheckCircle2 size={24}/>:<CircleHelp size={24}/>}</span>
        <div style={{flex:"1 1 240px",minWidth:0}}><strong style={{fontSize:20,lineHeight:1.3}}>{verdict.title}</strong><p style={{...muted,marginTop:4}}>{verdict.text}</p>{result.onset&&<p style={{margin:"6px 0 0"}}>First seen {utc(result.onset)}</p>}</div>
        <button type="button" style={quietButton} onClick={exportReport}><Download size={15}/> Export JSON</button>
      </section>
      <div aria-label="Subsystem status" role="list" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:12}}>
        {result.subsystems.map(({subsystem,status})=><div role="listitem" key={subsystem} style={{...panel,padding:15}}><span style={label}>{subsystem.toUpperCase()}</span><strong style={{display:"flex",gap:7,alignItems:"center",color:STATUS[status].color}}>{STATUS[status].icon}{STATUS[status].text}</strong></div>)}
      </div>
      {result.warnings.length>0&&<section style={{...panel,borderColor:"#946c2d"}}><h3 aria-level={2} style={{...heading,color:"#fbbf24"}}>Check the data first</h3>{result.warnings.map(warning=><p key={warning} style={{margin:"6px 0",overflowWrap:"anywhere"}}>{warning}</p>)}</section>}
      {result.candidates.length>0&&<section style={panel}><h3 aria-level={2} style={heading}>{result.verdict==="ISOLATED"?"Cause and next check":"Possible causes and next checks"}</h3><ul style={{listStyle:"none",margin:0,padding:0}}>{result.candidates.map(c=><CandidateItem key={c.id} candidate={c} relations={result.relations} several={result.faultCount>1&&result.verdict==="NARROWED"}/>)}</ul></section>}
      {shown&&<section style={panel}>
        <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:12}}><div><h3 aria-level={2} style={{margin:0}}>Difference from normal</h3><p style={muted}>{shown.rule}. Dashed lines mark the threshold, in multiples of normal scatter.</p></div>
        <select aria-label="Relation to plot" style={{...inputStyle,width:"auto",maxWidth:"100%"}} value={selected} onChange={e=>setSelected(e.target.value)}>{charted.map(r=><option key={r.id} value={r.id}>{r.name}{r.state==="BROKEN"?" (broken)":""}</option>)}</select></div>
        <FaultScoreChart name={shown.name} points={shown.points} threshold={result.settings.threshold} baselineEnd={Date.parse(result.baselineEnd)} onset={shown.onset?Date.parse(shown.onset):null}/>
      </section>}
      <section style={panel}><h3 aria-level={2} style={heading}>Relations checked</h3>
        {[...result.relations].sort((a,b)=>RELATION_ORDER.indexOf(a.state)-RELATION_ORDER.indexOf(b.state)).map(r=><div key={r.id} style={{...row,display:"grid",gridTemplateColumns:"minmax(0,1fr) auto",gap:12,alignItems:"center"}}>
          <div><b>{r.name}</b> <span style={muted}>· {r.subsystem}</span><p style={{...muted,fontSize:13,overflowWrap:"anywhere"}}>{r.state==="NOT_TESTED"?r.reason:r.rule}</p></div>
          <div style={{textAlign:"right"}}><strong style={{color:r.state==="BROKEN"?"#ff8a95":r.state==="WEAK"?"#f0cf8a":r.state==="HOLDS"?"#f5eedf":"#b5b1c6"}}>{RELATION_TEXT[r.state]}</strong>{r.level!==null&&r.state!=="NOT_TESTED"&&<p style={{...muted,fontSize:13}}>{r.state==="BROKEN"?(r.direction==="+"?"high, ":"low, "):""}{r.level.toFixed(1)}×</p>}</div>
        </div>)}
      </section>
      <section style={panel}><h3 aria-level={2} style={heading}>What this telemetry can show</h3><p style={{margin:0}}>It can reveal {result.coverage.detectable} of the {result.coverage.total} listed faults. {result.coverage.isolable} of them can be pinned to one cause when they occur alone. The others can look the same as another fault and need a follow-up check.</p>{result.channelsMissing.length>0&&<p style={{...muted,marginTop:8,overflowWrap:"anywhere"}}>Missing channels: {result.channelsMissing.join(", ")}</p>}<p style={{...muted,marginTop:8,fontSize:13,overflowWrap:"anywhere"}}>{result.rowCount} rows · {utc(result.start)} to {utc(result.end)} · SHA-256 {result.sha256}</p></section>
    </>}
    <details style={panel}><summary style={{cursor:"pointer",fontWeight:700}}>Columns your CSV can contain</summary>
      <p style={{...muted,margin:"10px 0"}}>Use a <code>timestamp</code> column in ISO 8601 with a time zone, such as 2026-12-01T05:00:00Z. All other columns are optional, but each missing one leaves some faults untested.</p>
      {CHANNELS.map(c=><div key={c.id} style={{...row,display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))",gap:"2px 12px"}}><code style={{overflowWrap:"anywhere"}}>{c.id}</code><span style={muted}>{c.meaning} ({c.unit})</span></div>)}
    </details>
    <div style={{...panel,display:"flex",gap:10}}><AlertTriangle size={17} color="#fbbf24" style={{flex:"none"}}/><p style={{margin:0,color:"#c8c4d2"}}>For learning and preliminary analysis. On real satellites, only the check of battery current against array current has been tested, and small faults were missed. Model Evaluation has the results. All other checks have been tested on simulated telemetry only. It covers one axis, one battery and one unit of each type, and it cannot name a fault that is not in its library. Do not use it for flight operations.</p></div>
  </div>;
}
