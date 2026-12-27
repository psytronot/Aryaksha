/** Simulated telemetry for a small satellite, with one chosen fault. For learning and for testing the diagnosis. */
import { CHANNELS } from './faultLibrary';

const STEP_S = 60, ROWS = 600, FAULT_ROW = 300, ORBIT_MIN = 95.6;
export const SAMPLE_FAULT_TIME = '2026-12-01T05:00:00.000Z';

function random(seed: number) {
  let a = seed >>> 0;
  const uniform = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return (sd: number) => sd * Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
}

/** `faults` holds fault ids from the fault library. An empty list gives a healthy spacecraft. */
export function sampleTelemetryCsv(faults: string[] = [], seed = 1): string {
  const noise = random(seed), start = Date.parse('2026-12-01T00:00:00Z');
  let soc = 75, radiator = 8, battery = 19, storage = 3, uptime = 86400, fired = 0, leaked = 0, momentum = 0;
  const lines = ['timestamp,' + CHANNELS.map(c => c.id).join(',')];
  for (let k = 0; k < ROWS; k++) {
    const active = (id: string) => k >= FAULT_ROW && faults.includes(id), late = k - FAULT_ROW;
    const orbitMinute = k % ORBIT_MIN, sun = orbitMinute < 60 ? 1 : 0;
    const payload = orbitMinute >= 15 && orbitMinute < 35 ? 1 : 0, tx = orbitMinute >= 70 && orbitMinute < 80 ? 1 : 0;
    const heater = k % 40 < 12 ? 1 : 0, thruster = k === 60 || k === 61 || k === 420 || k === 421 ? 1 : 0;

    const bus = active('bus-regulator') ? 26.5 : 28;
    const arrayA = 2.1 * sun * (active('array-a-loss') ? 0.6 : 1), arrayB = 2.1 * sun * (active('array-b-loss') ? 0.6 : 1);
    const heaterA = active('heater-off') ? 0 : (heater || active('heater-stuck-on') ? 1 : 0) * bus / 28;
    const payloadA = payload * (active('payload-off') ? 0 : active('payload-overcurrent') ? 1.3 : 0.8);
    const load = 2.2 + payloadA + 0.6 * tx + heaterA + (active('unexpected-load') ? 0.5 : 0);
    const charge = arrayA + arrayB - load;
    const batteryV = 26 + 0.05 * soc + 0.08 * charge - (active('battery-cell') ? 1.2 : 0);
    const bodyRate = 0.0627 + 0.02 * Math.sin(2 * Math.PI * k / 47) + 0.008 * Math.sin(2 * Math.PI * k / 131);
    if (active('external-torque') || active('propellant-leak')) momentum += 2;
    const wheel = 2000 - 20000 * (bodyRate - 0.0627) + momentum;
    const power = tx * (active('tx-amplifier') ? 2 : 5);
    const range = 700 + 60 * (orbitMinute - 75) ** 2;
    const pressure = 22 - 0.1 * fired - leaked, tankTemp = 20 + 2 * Math.sin(2 * Math.PI * orbitMinute / ORBIT_MIN);

    const biased = (id: string, bias: number) => active(id) ? bias : 0;
    const values: Record<string, number | null> = {
      sunlight: sun, heater_on: heater, tx_on: tx, payload_on: payload, thruster_on: thruster,
      array_a_current_a: arrayA + noise(0.01) + biased('array-a-sensor', 0.3), array_b_current_a: arrayB + noise(0.01) + biased('array-b-sensor', -0.3),
      load_current_a: load + noise(0.01) + biased('load-sensor', 0.3), battery_current_a: charge + noise(0.01) + biased('battery-current-sensor', 0.3),
      battery_voltage_v: batteryV + noise(0.02) + biased('battery-voltage-sensor', 0.6), battery_soc_pct: soc + noise(0.05),
      bus_voltage_v: bus + noise(0.02) + biased('bus-voltage-sensor', -1.5), heater_current_a: heaterA + noise(0.005) + biased('heater-sensor', 0.2),
      battery_temp_a_c: battery + noise(0.1) + biased('battery-temp-a', 3), battery_temp_b_c: battery + noise(0.1) + biased('battery-temp-b', -3),
      radiator_temp_c: radiator + noise(0.1) + biased('radiator-sensor', 5),
      gyro_rate_deg_s: bodyRate + noise(0.0005) + biased('gyro', 0.01), star_tracker_rate_deg_s: bodyRate + noise(0.001) + biased('star-tracker', 0.015),
      wheel_speed_rpm: wheel + noise(2) + biased('wheel-speed-sensor', 600),
      wheel_current_a: 0.05 + 5e-5 * wheel * (active('wheel-friction') ? 1.4 : 1) + noise(0.002) + biased('wheel-current-sensor', -0.03),
      tx_power_w: power + noise(0.02) + biased('tx-power-sensor', 1.5) * tx, slant_range_km: range,
      downlink_cnr_db: tx ? 80 + 10 * Math.log10(power) - 20 * Math.log10(range) + noise(0.2) - biased('downlink-loss', 4) : null,
      payload_current_a: payloadA + noise(0.005) + biased('payload-current-sensor', 0.15),
      storage_used_gb: storage + noise(0.0005) + (active('storage-reading') ? 0.006 * late : 0),
      cpu_load_pct: 25 + 20 * payload + 10 * tx + noise(1) + biased('processor-overload', 30), uptime_s: uptime,
      tank_pressure_bar: pressure * (tankTemp + 273.15) / 293.15 + noise(0.01) + biased('tank-sensor', 0.5), tank_temp_c: tankTemp + noise(0.05)
    };
    lines.push([new Date(start + k * STEP_S * 1000).toISOString(), ...CHANNELS.map(c => { const v = values[c.id]; return v === null ? '' : String(Number(v.toPrecision(7))); })].join(','));

    // Advance the state by one step.
    soc = Math.min(100, Math.max(0, soc + charge / 60 / 12 * 100));
    battery += (1 - Math.exp(-1 / 60)) * (12 + 0.5 * radiator + 10 * heaterA + (active('battery-overheating') ? 6 : 0) - battery);
    radiator += (1 - Math.exp(-1 / 30)) * (-5 + 25 * sun + (active('radiator-loss') ? 8 : 0) - radiator);
    storage += (active('payload-off') || active('data-not-recorded') ? 0 : 0.02 * payload) - (active('recorder-not-emptying') ? 0 : 0.03 * tx);
    uptime = active('computer-reset') && late % 90 === 20 ? 0 : uptime + STEP_S;
    if (thruster && !active('thruster-closed')) fired++;
    if (active('propellant-leak')) leaked += 0.004;
  }
  return lines.join('\n');
}
