import { readTextFile } from './files';
import { useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from "lucide-react";
import { analyzeTelemetryCsv, type TelemetryAnalysis } from "./orbitalLabTelemetry";
import type { AnomalyKind } from "./telemetryDetector";
import { ButtonProgress } from "./interfaceMotion";

const KINDS:Record<AnomalyKind,string>={OUTLIER:"Unusual readings",JUMP:"Sudden jump",SHIFT:"Lasting shift or drift",FROZEN:"Frozen value"};
const SHOWN_EVENTS=20;

const panel:React.CSSProperties={background:"rgba(25,31,68,.8)",border:"1px solid rgba(196,190,214,.18)",borderRadius:14,padding:20};
const label:React.CSSProperties={display:"block",color:"#b5b1c6",fontSize:12,letterSpacing:".08em",marginBottom:7};
const inputStyle:React.CSSProperties={width:"100%",boxSizing:"border-box",background:"#0f1433",border:"1px solid #3a4178",color:"#f5eedf",borderRadius:8,padding:"11px 12px",fontSize:14};
const buttonStyle:React.CSSProperties={display:"inline-flex",alignItems:"center",gap:8,border:0,borderRadius:8,padding:"11px 15px",background:"#d9a74a", color:"#14183a",fontWeight:700,cursor:"pointer"};

export default function TelemetryIntelligenceView(){
  const [csv,setCsv]=useState("");
  const [fileName,setFileName]=useState("telemetry.csv");
  const [timestampColumn,setTimestampColumn]=useState("timestamp");
  const [maxMissing,setMaxMissing]=useState("0.05");
  const [result,setResult]=useState<TelemetryAnalysis|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const onFile=async(event:React.ChangeEvent<HTMLInputElement>)=>{
    const file=event.target.files?.[0];if(!file)return;
    setError("");setResult(null);setFileName(file.name);
    try{setCsv(await readTextFile(file));}catch(cause){setCsv("");setError((cause as Error).message);}
  };
  const analyze=async()=>{
    setBusy(true);setError("");setResult(null);
    try{setResult(await analyzeTelemetryCsv(csv,fileName,timestampColumn,{maxMissingFraction:Number(maxMissing)}));}
    catch(cause){setError(cause instanceof Error?cause.message:"Telemetry analysis failed.");}
    finally{setBusy(false);}
  };
  const exportReport=()=>{
    if(!result)return;
    const blob=new Blob([JSON.stringify(result,null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob),anchor=document.createElement("a");
    anchor.href=url;anchor.download="orbital-lab-telemetry-report.json";anchor.click();URL.revokeObjectURL(url);
  };
  return <div className="page" style={{display:"grid",gap:18}}>
    <div className="page-header"><div><small>ARYAKSHA · DATA ENGINEERING</small><h1>Telemetry Intelligence</h1><p>Inspect telemetry quality, sampling behaviour, missing data and explainable subsystem anomalies.</p></div></div>
    <section style={{...panel,display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:14}}>
      <div><label style={label}>TELEMETRY CSV FILE</label><input aria-label="Telemetry CSV file" type="file" accept=".csv,text/csv" onClick={event=>{event.currentTarget.value="";}} onChange={onFile} style={{...inputStyle,padding:8}}/><small style={{color:"#aba8bd"}}>{csv?fileName:"CSV is processed locally in this browser session."}</small></div>
      <div><label style={label}>TIMESTAMP COLUMN</label><input aria-label="Timestamp column" style={inputStyle} value={timestampColumn} onChange={e=>setTimestampColumn(e.target.value)}/></div>
      <div><label style={label}>MAXIMUM MISSING FRACTION</label><input aria-label="Maximum missing fraction" style={inputStyle} value={maxMissing} onChange={e=>setMaxMissing(e.target.value)}/></div>
    </section>
    <section style={{...panel,display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
      <div style={{display:"flex",gap:10,alignItems:"center"}}><FileSpreadsheet size={22}/><div><strong>Telemetry processing pipeline</strong><p style={{margin:0,color:"#b5b1c6",fontSize:13}}>UTC validation · cadence · missingness · robust anomaly screening · provenance</p></div></div>
      <button type="button" style={buttonStyle} disabled={!csv||busy} onClick={analyze}>{busy&&<ButtonProgress/>}{busy?<Upload size={16}/>:<CheckCircle2 size={16}/>}{busy?"Analyzing…":"Analyze telemetry"}</button>
    </section>
    {error&&<div role="alert" style={{...panel,borderColor:"#b45353",color:"#fecaca",display:"flex",gap:10}}><AlertTriangle size={18}/>{error}</div>}
    {result&&<>
      <div style={{...panel,display:"flex",gap:10,alignItems:"center"}}><CheckCircle2 size={22} color="#34d399"/><div><strong>Analysis completed</strong><p style={{margin:0,color:"#b5b1c6"}}>{result.sourceName} · {result.rowCount} rows · SHA-256 provenance recorded</p></div><button type="button" style={{...buttonStyle,marginLeft:"auto"}} onClick={exportReport}><Download size={15}/> Export JSON</button></div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(155px,1fr))",gap:12}}>
        {[
          ["Rows",String(result.rowCount)],
          ["Median cadence",result.cadenceSeconds===null?"N/A":result.cadenceSeconds+" s"],
          ["Median jitter",result.jitterSeconds===null?"N/A":result.jitterSeconds+" s"],
          ["Duplicate epochs",String(result.duplicateTimestamps)],
          ["Out-of-order rows",String(result.outOfOrderTimestamps)],
          ["Anomaly events",String(result.events.length)]
        ].map(([name,value])=><div key={name} style={{...panel,padding:15}}><span style={label}>{name.toUpperCase()}</span><strong style={{fontSize:20}}>{value}</strong></div>)}
      </div>
      <section style={panel}><h3 aria-level={2} style={{marginTop:0}}>Channel quality</h3><div style={{display:"grid",gap:8}}>{result.channelReports.map(channel=><div key={channel.channel} style={{display:"grid",gridTemplateColumns:"minmax(120px,1fr) 2fr auto",gap:12,alignItems:"center",borderBottom:"1px solid rgba(100,180,220,.12)",padding:"8px 0"}}><b>{channel.channel}</b><span style={{color:"#b5b1c6"}}>{channel.validCount} valid · {channel.missingCount} missing</span><strong>{(channel.missingFraction*100).toFixed(1)}%</strong></div>)}</div></section>
      <section style={panel}><h3 aria-level={2} style={{marginTop:0}}>Subsystem anomaly ranking</h3>{result.subsystemRanking.length?result.subsystemRanking.map(item=><div key={item.subsystem} style={{display:"flex",justifyContent:"space-between",gap:12,padding:"8px 0",borderBottom:"1px solid rgba(100,180,220,.12)"}}><b>{item.subsystem}</b><span>{item.severity} · score {item.score.toFixed(2)} · {item.eventCount} {item.eventCount===1?"reading":"readings"}</span></div>):<p style={{color:"#b5b1c6"}}>No channel crossed the configured anomaly threshold.</p>}</section>
      <section style={panel}><h3 aria-level={2} style={{marginTop:0}}>What was unusual</h3>{result.events.length?<>{[...result.events].sort((a,b)=>b.peakScore-a.peakScore).slice(0,SHOWN_EVENTS).map(event=><div key={event.channel+event.start} style={{display:"flex",justifyContent:"space-between",flexWrap:"wrap",gap:12,padding:"8px 0",borderBottom:"1px solid rgba(100,180,220,.12)"}}><span><b>{event.channel}</b> · {KINDS[event.kind]}</span><span style={{color:"#b5b1c6"}}>{event.start}{event.end!==event.start&&" to "+event.end} · {event.readings} {event.readings===1?"reading":"readings"} · {event.severity}</span></div>)}{result.events.length>SHOWN_EVENTS&&<p style={{color:"#b5b1c6"}}>Showing the {SHOWN_EVENTS} strongest of {result.events.length}. The JSON export has all of them.</p>}</>:<p style={{color:"#b5b1c6"}}>No channel crossed the configured anomaly threshold.</p>}</section>
      <section style={panel}><h3 aria-level={2} style={{marginTop:0}}>Operating-mode segments</h3>{result.operatingSegments.length?result.operatingSegments.map((segment,index)=><p key={index} style={{color:"#c8c4d2"}}>{segment.mode} · {segment.rowCount} rows · {segment.start} to {segment.end}</p>):<p style={{color:"#b5b1c6"}}>No operating-mode column was detected.</p>}</section>
      {result.warnings.length>0&&<section role="status" style={{...panel,borderColor:"#946c2d"}}><h3 aria-level={2} style={{marginTop:0,color:"#fbbf24"}}>Data-quality warnings</h3>{result.warnings.map((warning,index)=><p key={index} style={{margin:"6px 0"}}>{warning}</p>)}</section>}
      <section style={panel}><h3 aria-level={2} style={{marginTop:0}}>Evidence provenance</h3><code style={{overflowWrap:"anywhere",color:"#b5b1c6"}}>{result.provenance.sha256}</code></section>
    </>}
    <div style={{...panel,display:"flex",gap:10}}><AlertTriangle size={17} color="#fbbf24"/><p style={{margin:0,color:"#c8c4d2"}}>This first integrated telemetry slice performs local CSV quality checks and robust per-channel anomaly screening for unusual readings, sudden jumps, lasting shifts, slow drift and frozen values. A planned change, such as a thruster burn lowering tank pressure, is flagged too. On real telemetry from one satellite it found about three quarters of the faults and raised some false alarms. Model Evaluation has the figures. It does not yet provide calibrated spacecraft fault diagnosis, validated sensor-unit conversion, or flight operations decisions.</p></div>
  </div>;
}
