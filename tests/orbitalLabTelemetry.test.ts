import { describe, expect, it } from "vitest";
import { analyzeTelemetryCsv, interpolateBoundedGaps, parseUtcTimestamp, segmentOperatingModes, type TelemetryRow } from "../src/orbitalLabTelemetry";

const sample=[
  "timestamp,temperature_c,bus_voltage_v,operating_mode",
  "2026-12-15T00:00:00Z,20,28,NOMINAL",
  "2026-12-15T00:01:00Z,20.1,28,NOMINAL",
  "2026-12-15T00:02:00Z,19.9,28.1,NOMINAL",
  "2026-12-15T00:03:00Z,20.2,27.9,NOMINAL",
  "2026-12-15T00:04:00Z,20,28,NOMINAL",
  "2026-12-15T00:05:00Z,20.1,28,NOMINAL",
  "2026-12-15T00:06:00Z,35,28,NOMINAL",
  "2026-12-15T00:07:00Z,20.2,28,SAFE"
].join("\n");

describe("Orbital Lab telemetry integration",()=>{
  it("parses explicit-offset UTC timestamps and rejects naive epochs",()=>{
    expect(parseUtcTimestamp("2026-12-15T00:00:00Z")).toBe(Date.parse("2026-12-15T00:00:00Z"));
    expect(()=>parseUtcTimestamp("2026-12-15T00:00:00")).toThrow(/explicit UTC offset/);
  });
  it("ingests CSV, infers cadence and produces reproducible SHA-256 provenance",async()=>{
    const result=await analyzeTelemetryCsv(sample,"synthetic.csv");
    expect(result.rowCount).toBe(8);
    expect(result.cadenceSeconds).toBe(60);
    expect(result.jitterSeconds).toBe(0);
    expect(result.provenance.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it("detects duplicate and out-of-order timestamps without silently reordering source rows",async()=>{
    const csv="timestamp,voltage\n2026-12-15T00:00:00Z,28\n2026-12-15T00:02:00Z,28\n2026-12-15T00:01:00Z,28\n2026-12-15T00:01:00Z,28";
    const result=await analyzeTelemetryCsv(csv);
    expect(result.duplicateTimestamps).toBe(1);
    expect(result.outOfOrderTimestamps).toBe(1);
  });
  it("isolates a thermal anomaly and ranks its subsystem",async()=>{
    const result=await analyzeTelemetryCsv(sample);
    expect(result.anomalies.some(event=>event.channel==="temperature_c"&&event.subsystem==="Thermal"&&event.severity==="CRITICAL")).toBe(true);
    expect(result.subsystemRanking[0].subsystem).toBe("Thermal");
  });
  it("reports per-channel missingness and threshold warnings",async()=>{
    const csv="timestamp,bus_voltage_v,temperature_c\n2026-12-15T00:00:00Z,28,20\n2026-12-15T00:01:00Z,,21\n2026-12-15T00:02:00Z,28,22";
    const result=await analyzeTelemetryCsv(csv,"missing.csv","timestamp",{maxMissingFraction:0.2});
    expect(result.channelReports.find(channel=>channel.channel==="bus_voltage_v")?.missingCount).toBe(1);
    expect(result.warnings.some(warning=>warning.includes("bus_voltage_v"))).toBe(true);
  });
  it("interpolates only bounded gaps and never extrapolates at data edges",()=>{
    const rows:TelemetryRow[]=[{x:null},{x:10},{x:null},{x:30},{x:null}];
    const result=interpolateBoundedGaps(rows,["x"],1);
    expect(result[0].x).toBeNull();
    expect(result[2].x).toBe(20);
    expect(result[4].x).toBeNull();
  });
  it("segments contiguous operating modes in source order",()=>{
    const rows:TelemetryRow[]=[
      {timestamp:"a",mode:"IDLE"},{timestamp:"b",mode:"IDLE"},{timestamp:"c",mode:"NOMINAL"}
    ];
    const result=segmentOperatingModes(rows,"mode");
    expect(result.map(segment=>[segment.mode,segment.rowCount])).toEqual([["IDLE",2],["NOMINAL",1]]);
  });
  it("rejects malformed headers, invalid timestamp columns and invalid missingness thresholds",async()=>{
    await expect(analyzeTelemetryCsv("timestamp,timestamp\n2026-12-15T00:00:00Z,1")).rejects.toThrow(/unique/);
    await expect(analyzeTelemetryCsv("timestamp,x\nnot-a-date,1")).rejects.toThrow(/ISO 8601/);
    await expect(analyzeTelemetryCsv(sample,"sample.csv","timestamp",{maxMissingFraction:2})).rejects.toThrow(/between zero and one/);
  });
});
