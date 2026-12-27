import { median, screenChannel, type AnomalyKind } from './telemetryDetector';

export type TelemetryValue = string | number | null;
export type TelemetryRow = Record<string, TelemetryValue>;
export type ChannelReport = { channel:string; validCount:number; missingCount:number; missingFraction:number; median:number; scale:number; cycleSeconds:number|null };
export type TelemetryAnomaly = { timestamp:string; channel:string; kind:AnomalyKind; value:number; robustScore:number; subsystem:string; severity:'MEDIUM'|'HIGH'|'CRITICAL' };
/** Neighbouring anomalous readings of one kind in one channel. */
export type TelemetryEvent = { channel:string; kind:AnomalyKind; start:string; end:string; readings:number; peakScore:number; severity:'MEDIUM'|'HIGH'|'CRITICAL' };
export type TelemetryAnalysis = {
  sourceName:string; rowCount:number; timestampColumn:string; duplicateTimestamps:number; outOfOrderTimestamps:number;
  cadenceSeconds:number|null; jitterSeconds:number|null; channelReports:ChannelReport[];
  anomalies:TelemetryAnomaly[]; events:TelemetryEvent[]; subsystemRanking:{subsystem:string;score:number;severity:string;eventCount:number}[];
  operatingSegments:{mode:string;start:string;end:string;rowCount:number}[]; warnings:string[];
  provenance:{sha256:string;rowCount:number;sourceName:string;timestampColumn:string};
};

function parseCsv(text:string):string[][] {
  const rows:string[][]=[]; let row:string[]=[], field='', quoted=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){
      if(ch==='"'&&text[i+1]==='"'){field+='"';i++;}
      else if(ch==='"')quoted=false;
      else field+=ch;
    }else if(ch==='"'&&field.length===0)quoted=true;
    else if(ch===','){row.push(field);field='';}
    else if(ch==='\n'||ch==='\r'){
      if(ch==='\r'&&text[i+1]==='\n')i++;
      row.push(field);field='';
      if(row.some(value=>value.trim()!==''))rows.push(row);
      row=[];
    }else field+=ch;
  }
  if(quoted)throw new Error('CSV contains an unterminated quoted field.');
  if(field.length||row.length){row.push(field);if(row.some(value=>value.trim()!==''))rows.push(row);}
  if(rows.length<2)throw new Error('CSV must contain a header and at least one telemetry row.');
  return rows;
}

export function parseUtcTimestamp(value:string):number {
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value.trim())) throw new Error('Timestamp must be ISO 8601 with an explicit UTC offset or Z suffix: '+value);
  const parsed=Date.parse(value);
  if(!Number.isFinite(parsed))throw new Error('Timestamp is invalid: '+value);
  return parsed;
}

const subsystemFor=(channel:string,registry:Record<string,string>):string=>registry[channel]||(/temp|thermal/i.test(channel)?'Thermal':/volt|current|battery|power/i.test(channel)?'Power':/gyro|wheel|adcs|attitude/i.test(channel)?'ADCS':'Unclassified');
const severityFor=(score:number):'MEDIUM'|'HIGH'|'CRITICAL'=>score>=8?'CRITICAL':score>=6?'HIGH':'MEDIUM';

export async function sha256(text:string):Promise<string>{
  if(!globalThis.crypto?.subtle)throw new Error('SHA-256 provenance is unavailable in this runtime.');
  const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map(value=>value.toString(16).padStart(2,'0')).join('');
}

export function interpolateBoundedGaps(rows:TelemetryRow[],channels:string[],maxGap=2):TelemetryRow[]{
  if(!Number.isSafeInteger(maxGap)||maxGap<0)throw new Error('Maximum interpolation gap must be a non-negative integer.');
  const output=rows.map(row=>({...row}));
  for(const channel of channels){
    for(let i=0;i<output.length;){
      if(output[i][channel]!==null&&output[i][channel]!==undefined){i++;continue;}
      const start=i;while(i<output.length&&(output[i][channel]===null||output[i][channel]===undefined||output[i][channel]===''))i++;
      const count=i-start,left=start-1,right=i;
      if(count>0&&count<=maxGap&&left>=0&&right<output.length&&typeof output[left][channel]==='number'&&typeof output[right][channel]==='number'){
        const a=output[left][channel] as number,b=output[right][channel] as number;
        for(let j=0;j<count;j++)output[start+j][channel]=a+(b-a)*(j+1)/(count+1);
      }
    }
  }
  return output;
}

export function segmentOperatingModes(rows:TelemetryRow[],modeColumn='operating_mode'){
  const segments:{mode:string;start:string;end:string;rowCount:number}[]=[];
  let current:{mode:string;start:string;end:string;rowCount:number}|null=null;
  for(const row of rows){
    const mode=String(row[modeColumn]??'UNSPECIFIED'),timestamp=String(row.timestamp??'');
    if(!current||current.mode!==mode){if(current)segments.push(current);current={mode,start:timestamp,end:timestamp,rowCount:1};}
    else{current.end=timestamp;current.rowCount++;}
  }
  if(current)segments.push(current);
  return segments;
}

/** Reads telemetry rows in source order. Every workspace that accepts a telemetry CSV uses this, so they all apply the same rules. */
export function parseTelemetryCsv(csvText:string,timestampColumn='timestamp'):{headers:string[];timeIndex:number;rows:TelemetryRow[];epochMs:number[]}{
  if(typeof csvText!=='string'||!csvText.trim())throw new Error('Upload a non-empty telemetry CSV file.');
  const matrix=parseCsv(csvText),headers=matrix[0].map(value=>value.trim());
  if(headers.some(value=>!value)||new Set(headers).size!==headers.length)throw new Error('CSV headers must be non-empty and unique.');
  const timeIndex=headers.indexOf(timestampColumn);
  if(timeIndex<0)throw new Error('Timestamp column not found: '+timestampColumn);
  const rows:TelemetryRow[]=[],epochMs:number[]=[];
  for(let i=1;i<matrix.length;i++){
    const cells=matrix[i];if(cells.length>headers.length)throw new Error('CSV row '+(i+1)+' has more cells than the header.');
    const record:TelemetryRow={};
    headers.forEach((header,index)=>{
      const raw=(cells[index]??'').trim();
      if(index===timeIndex){const ms=parseUtcTimestamp(raw);epochMs.push(ms);record.timestamp=new Date(ms).toISOString();}
      else if(raw==='')record[header]=null;
      else if(Number.isFinite(Number(raw)))record[header]=Number(raw);
      else record[header]=raw;
    });
    rows.push(record);
  }
  return {headers,timeIndex,rows,epochMs};
}

export async function analyzeTelemetryCsv(csvText:string,sourceName='telemetry.csv',timestampColumn='timestamp',options:{maxMissingFraction?:number;anomalyThreshold?:number;subsystemRegistry?:Record<string,string>}={}):Promise<TelemetryAnalysis>{
  if(typeof csvText!=='string'||!csvText.trim())throw new Error('Upload a non-empty telemetry CSV file.');
  const maxMissing=options.maxMissingFraction??0.05,threshold=options.anomalyThreshold??4.5;
  if(!Number.isFinite(maxMissing)||maxMissing<0||maxMissing>1)throw new Error('Maximum missing fraction must be between zero and one.');
  if(!Number.isFinite(threshold)||threshold<=0)throw new Error('Anomaly threshold must be positive and finite.');
  const {headers,timeIndex,rows,epochMs}=parseTelemetryCsv(csvText,timestampColumn);
  const sortedTimes=[...epochMs].sort((a,b)=>a-b),uniqueTimes=new Set(epochMs);
  let outOfOrder=0;for(let i=1;i<epochMs.length;i++)if(epochMs[i]<epochMs[i-1])outOfOrder++;
  const diffs:number[]=[];for(let i=1;i<sortedTimes.length;i++)if(sortedTimes[i]>sortedTimes[i-1])diffs.push((sortedTimes[i]-sortedTimes[i-1])/1000);
  const cadence=diffs.length?median(diffs):null,jitter=cadence===null?null:median(diffs.map(value=>Math.abs(value-cadence)));
  const numericChannels=headers.filter((header,index)=>index!==timeIndex&&!['operating_mode','mode','satellite','satellite_id'].includes(header.toLowerCase())&&rows.some(row=>typeof row[header]==='number'));
  const channelReports:ChannelReport[]=[],anomalies:TelemetryAnomaly[]=[],events:TelemetryEvent[]=[],subsystems=new Map<string,{score:number;eventCount:number}>();
  const registry=options.subsystemRegistry??{};
  // Drift and frozen values only show in time order, so a file with rows out of order is read by its timestamps.
  const order=epochMs.map((_,index)=>index).sort((a,b)=>epochMs[a]-epochMs[b]||a-b);
  for(const channel of numericChannels){
    const used=order.filter(index=>typeof rows[index][channel]==='number'),values=used.map(index=>rows[index][channel] as number);
    const missing=rows.length-values.length,subsystem=subsystemFor(channel,registry);
    const {center,scale,cycleSeconds,findings}=screenChannel(used.map(index=>epochMs[index]/1000),values,threshold);
    channelReports.push({channel,validCount:values.length,missingCount:missing,missingFraction:missing/rows.length,median:center,scale,cycleSeconds});
    let open:TelemetryEvent|undefined,lastIndex=-2;
    for(const {index,kind,score} of findings){
      const timestamp=String(rows[used[index]].timestamp),severity=severityFor(score);
      anomalies.push({timestamp,channel,kind,value:values[index],robustScore:score,subsystem,severity});
      if(open&&open.kind===kind&&index===lastIndex+1){open.end=timestamp;open.readings++;if(score>open.peakScore){open.peakScore=score;open.severity=severity;}}
      else events.push(open={channel,kind,start:timestamp,end:timestamp,readings:1,peakScore:score,severity});
      lastIndex=index;
      const prior=subsystems.get(subsystem)||{score:0,eventCount:0};
      subsystems.set(subsystem,{score:Math.max(prior.score,score),eventCount:prior.eventCount+1});
    }
  }
  const modeColumn=headers.find(value=>value.toLowerCase()==='operating_mode'||value.toLowerCase()==='mode');
  const operatingSegments=modeColumn?segmentOperatingModes(rows,modeColumn):[];
  const warnings:string[]=[];
  const duplicates=epochMs.length-uniqueTimes.size;
  if(duplicates)warnings.push('Duplicate timestamps detected: '+duplicates+'.');
  if(outOfOrder)warnings.push('Out-of-order timestamps detected: '+outOfOrder+'. Cadence was calculated from sorted unique epochs.');
  for(const report of channelReports)if(report.missingFraction>maxMissing)warnings.push(report.channel+' exceeds the configured missing-data threshold.');
  const subsystemRanking=[...subsystems.entries()].map(([subsystem,value])=>({subsystem,score:value.score,severity:severityFor(value.score),eventCount:value.eventCount})).sort((a,b)=>b.score-a.score);
  const provenance={sha256:await sha256(csvText),rowCount:rows.length,sourceName,timestampColumn};
  return {sourceName,rowCount:rows.length,timestampColumn,duplicateTimestamps:duplicates,outOfOrderTimestamps:outOfOrder,cadenceSeconds:cadence,jitterSeconds:jitter,channelReports,anomalies,events,subsystemRanking,operatingSegments,warnings,provenance};
}
