/**
 * What the fault-diagnosis engine knows about a spacecraft: the telemetry channels it reads, the
 * relations that must hold between them on a healthy spacecraft, and which relations each fault breaks.
 */
export type Subsystem = 'Power' | 'Thermal' | 'Attitude' | 'Communications' | 'Data handling' | 'Payload' | 'Propulsion';
export const SUBSYSTEMS: Subsystem[] = ['Power', 'Thermal', 'Attitude', 'Communications', 'Data handling', 'Payload', 'Propulsion'];

export type ChannelSpec = { id: string; unit: string; meaning: string };
export const CHANNELS: ChannelSpec[] = [
  { id: 'sunlight', unit: '0 or 1', meaning: '1 when the solar arrays are lit' },
  { id: 'array_a_current_a', unit: 'A', meaning: 'Solar array A output current' },
  { id: 'array_b_current_a', unit: 'A', meaning: 'Solar array B output current' },
  { id: 'load_current_a', unit: 'A', meaning: 'Total current drawn by all equipment' },
  { id: 'battery_current_a', unit: 'A', meaning: 'Battery current, positive when charging' },
  { id: 'battery_voltage_v', unit: 'V', meaning: 'Battery terminal voltage' },
  { id: 'battery_soc_pct', unit: '%', meaning: 'Battery state of charge' },
  { id: 'bus_voltage_v', unit: 'V', meaning: 'Regulated bus voltage' },
  { id: 'heater_on', unit: '0 or 1', meaning: 'Battery heater command' },
  { id: 'heater_current_a', unit: 'A', meaning: 'Battery heater current' },
  { id: 'battery_temp_a_c', unit: '°C', meaning: 'Battery temperature, sensor A' },
  { id: 'battery_temp_b_c', unit: '°C', meaning: 'Battery temperature, sensor B' },
  { id: 'radiator_temp_c', unit: '°C', meaning: 'Radiator temperature' },
  { id: 'gyro_rate_deg_s', unit: 'deg/s', meaning: 'Body rate from the gyro' },
  { id: 'star_tracker_rate_deg_s', unit: 'deg/s', meaning: 'Body rate from the star tracker, same axis' },
  { id: 'wheel_speed_rpm', unit: 'rpm', meaning: 'Reaction wheel speed, same axis' },
  { id: 'wheel_current_a', unit: 'A', meaning: 'Reaction wheel motor current' },
  { id: 'tx_on', unit: '0 or 1', meaning: 'Transmitter command' },
  { id: 'tx_power_w', unit: 'W', meaning: 'Measured transmitter output power' },
  { id: 'slant_range_km', unit: 'km', meaning: 'Distance to the ground station' },
  { id: 'downlink_cnr_db', unit: 'dB', meaning: 'Carrier-to-noise ratio at the ground station' },
  { id: 'payload_on', unit: '0 or 1', meaning: 'Payload command' },
  { id: 'payload_current_a', unit: 'A', meaning: 'Payload current' },
  { id: 'storage_used_gb', unit: 'GB', meaning: 'Recorder storage in use' },
  { id: 'cpu_load_pct', unit: '%', meaning: 'On-board computer load' },
  { id: 'uptime_s', unit: 's', meaning: 'Time since the on-board computer last started' },
  { id: 'thruster_on', unit: '0 or 1', meaning: 'Thruster command' },
  { id: 'tank_pressure_bar', unit: 'bar', meaning: 'Propellant tank pressure' },
  { id: 'tank_temp_c', unit: '°C', meaning: 'Propellant tank temperature' }
];

/** One row of numeric telemetry. A missing value is NaN. */
export type Sample = { t: number; dt: number; firedSeconds: number; v: Record<string, number>; prev: Record<string, number> | null };
export type RelationSpec = {
  id: string; name: string; subsystem: Subsystem; unit: string; channels: string[];
  /** The rule in words. */
  rule: string;
  /** Measured side of the relation. NaN means the relation cannot be tested on this row. */
  y: (s: Sample) => number;
  /** Quantities the measured side depends on; their coefficients are learned from the healthy period. */
  x: ((s: Sample) => number)[];
  /** The response is slow: x is passed through a first-order lag whose time constant is learned. */
  lagged?: boolean;
  /** Smallest scatter treated as real, so perfectly clean data does not make rounding look like a fault. */
  floor: number;
  /** A single sample is enough, because the quantity is an event and not a level. */
  event?: boolean;
  /**
   * The relation bends, and its scatter grows, as this quantity goes from zero to full. The healthy period must show both ends,
   * because a guess beyond what was seen raises false alarms. The bend is learned only if the middle was seen too.
   */
  range?: { of: (s: Sample) => number; needs: string };
  /** Weaker check, used only when the named relation lacks a channel and this one does not. */
  insteadOf?: string;
  /** Channels that also explain the measured side. Each one is used if the log has it. */
  optional?: string[];
};

const col = (id: string) => (s: Sample) => s.v[id];
const rate = (id: string) => (s: Sample) => s.prev && s.dt > 0 ? (s.v[id] - s.prev[id]) / (s.dt / 60) : NaN;
const before = (id: string) => (s: Sample) => s.prev ? s.prev[id] : NaN;
/** A nearly full battery makes the regulator shed array power, so array output no longer follows sunlight. */
const unlessFull = (id: string) => (s: Sample) => s.v.battery_soc_pct >= 98 ? NaN : s.v[id];

const arrays = (s: Sample) => s.v.array_a_current_a + s.v.array_b_current_a;

export const RELATIONS: RelationSpec[] = [
  { id: 'P1', name: 'Bus current balance', subsystem: 'Power', unit: 'A', floor: 0.005, channels: ['array_a_current_a', 'array_b_current_a', 'load_current_a', 'battery_current_a'],
    rule: 'Array A + array B − load = battery current', y: s => s.v.array_a_current_a + s.v.array_b_current_a - s.v.load_current_a - s.v.battery_current_a, x: [] },
  { id: 'P2', name: 'Array A output', subsystem: 'Power', unit: 'A', floor: 0.005, channels: ['array_a_current_a', 'sunlight'],
    rule: 'Array A current follows sunlight', y: unlessFull('array_a_current_a'), x: [col('sunlight')] },
  { id: 'P3', name: 'Array B output', subsystem: 'Power', unit: 'A', floor: 0.005, channels: ['array_b_current_a', 'sunlight'],
    rule: 'Array B current follows sunlight', y: unlessFull('array_b_current_a'), x: [col('sunlight')] },
  { id: 'P4', name: 'Battery voltage', subsystem: 'Power', unit: 'V', floor: 0.005, channels: ['battery_voltage_v', 'battery_soc_pct', 'battery_current_a'],
    rule: 'Battery voltage follows charge level and current', y: col('battery_voltage_v'), x: [col('battery_soc_pct'), col('battery_current_a')] },
  { id: 'P5', name: 'Bus regulation', subsystem: 'Power', unit: 'V', floor: 0.005, channels: ['bus_voltage_v'],
    rule: 'Bus voltage stays at its regulated level', y: col('bus_voltage_v'), x: [] },
  { id: 'P6', name: 'Load demand', subsystem: 'Power', unit: 'A', floor: 0.005, channels: ['load_current_a', 'payload_on', 'tx_on', 'heater_on'],
    rule: 'Load current follows the equipment switched on', y: col('load_current_a'), x: [col('payload_on'), col('tx_on'), col('heater_on')] },
  { id: 'P7', name: 'Battery current without a load reading', subsystem: 'Power', unit: 'A', floor: 0.005, insteadOf: 'P1', channels: ['array_a_current_a', 'array_b_current_a', 'battery_current_a'], optional: ['payload_on', 'tx_on', 'heater_on'],
    rule: 'Battery current follows array A + array B while the load stays the same', y: col('battery_current_a'),
    // The charger loses more at high current. A turning spacecraft makes the array readings noisier in sunlight.
    x: [arrays], range: { of: arrays, needs: 'both sunlight and eclipse' } },
  { id: 'T1', name: 'Heater current', subsystem: 'Thermal', unit: 'A', floor: 0.002, channels: ['heater_current_a', 'heater_on', 'bus_voltage_v'],
    rule: 'Heater current = bus voltage ÷ heater resistance when switched on', y: col('heater_current_a'), x: [s => s.v.heater_on * s.v.bus_voltage_v] },
  { id: 'T2', name: 'Battery temperature agreement', subsystem: 'Thermal', unit: '°C', floor: 0.02, channels: ['battery_temp_a_c', 'battery_temp_b_c'],
    rule: 'Battery sensors A and B agree', y: s => s.v.battery_temp_a_c - s.v.battery_temp_b_c, x: [] },
  { id: 'T3', name: 'Battery heat balance, sensor A', subsystem: 'Thermal', unit: '°C', floor: 0.2, lagged: true, channels: ['battery_temp_a_c', 'radiator_temp_c', 'heater_current_a'],
    rule: 'Battery temperature A slowly follows the radiator and heater', y: col('battery_temp_a_c'), x: [col('radiator_temp_c'), col('heater_current_a')] },
  { id: 'T4', name: 'Battery heat balance, sensor B', subsystem: 'Thermal', unit: '°C', floor: 0.2, lagged: true, channels: ['battery_temp_b_c', 'radiator_temp_c', 'heater_current_a'],
    rule: 'Battery temperature B slowly follows the radiator and heater', y: col('battery_temp_b_c'), x: [col('radiator_temp_c'), col('heater_current_a')] },
  { id: 'T5', name: 'Radiator heat balance', subsystem: 'Thermal', unit: '°C', floor: 0.2, lagged: true, channels: ['radiator_temp_c', 'sunlight'],
    rule: 'Radiator temperature slowly follows sunlight', y: col('radiator_temp_c'), x: [col('sunlight')] },
  { id: 'A1', name: 'Rate sensor agreement', subsystem: 'Attitude', unit: 'deg/s', floor: 1e-5, channels: ['gyro_rate_deg_s', 'star_tracker_rate_deg_s'],
    rule: 'Gyro and star tracker report the same rate', y: s => s.v.gyro_rate_deg_s - s.v.star_tracker_rate_deg_s, x: [] },
  { id: 'A2', name: 'Momentum balance, gyro', subsystem: 'Attitude', unit: 'deg/s', floor: 1e-5, channels: ['gyro_rate_deg_s', 'wheel_speed_rpm'],
    rule: 'Gyro rate changes opposite to wheel speed', y: col('gyro_rate_deg_s'), x: [col('wheel_speed_rpm')] },
  { id: 'A3', name: 'Momentum balance, star tracker', subsystem: 'Attitude', unit: 'deg/s', floor: 1e-5, channels: ['star_tracker_rate_deg_s', 'wheel_speed_rpm'],
    rule: 'Star tracker rate changes opposite to wheel speed', y: col('star_tracker_rate_deg_s'), x: [col('wheel_speed_rpm')] },
  { id: 'A4', name: 'Wheel friction', subsystem: 'Attitude', unit: 'A', floor: 0.0005, channels: ['wheel_current_a', 'wheel_speed_rpm'],
    rule: 'Wheel current follows wheel speed', y: col('wheel_current_a'), x: [col('wheel_speed_rpm')] },
  { id: 'C1', name: 'Transmitter output', subsystem: 'Communications', unit: 'W', floor: 0.005, channels: ['tx_power_w', 'tx_on'],
    rule: 'Output power follows the transmitter command', y: col('tx_power_w'), x: [col('tx_on')] },
  { id: 'C2', name: 'Downlink budget', subsystem: 'Communications', unit: 'dB', floor: 0.05, channels: ['downlink_cnr_db', 'tx_power_w', 'slant_range_km', 'tx_on'],
    rule: 'Received signal follows output power and distance', y: s => s.v.tx_on > 0.5 && s.v.tx_power_w > 0.05 && s.v.slant_range_km > 0 ? s.v.downlink_cnr_db - 10 * Math.log10(s.v.tx_power_w) + 20 * Math.log10(s.v.slant_range_km) : NaN, x: [] },
  { id: 'Y1', name: 'Payload current', subsystem: 'Payload', unit: 'A', floor: 0.002, channels: ['payload_current_a', 'payload_on'],
    rule: 'Payload current follows its command', y: col('payload_current_a'), x: [col('payload_on')] },
  { id: 'D1', name: 'Recorder data flow', subsystem: 'Data handling', unit: 'GB/min', floor: 0.0002, channels: ['storage_used_gb', 'payload_on', 'tx_on'],
    rule: 'Storage fills with the payload on and empties with the transmitter on', y: rate('storage_used_gb'), x: [before('payload_on'), before('tx_on')] },
  { id: 'D2', name: 'Computer uptime', subsystem: 'Data handling', unit: 's', floor: 2, event: true, channels: ['uptime_s'],
    rule: 'Uptime advances with the clock', y: s => s.prev ? s.v.uptime_s - s.prev.uptime_s - s.dt : NaN, x: [] },
  { id: 'D3', name: 'Processor load', subsystem: 'Data handling', unit: '%', floor: 0.2, channels: ['cpu_load_pct', 'payload_on', 'tx_on'],
    rule: 'Processor load follows the active equipment', y: col('cpu_load_pct'), x: [col('payload_on'), col('tx_on')] },
  { id: 'R1', name: 'Tank gas law', subsystem: 'Propulsion', unit: 'bar at 20 °C', floor: 0.002, channels: ['tank_pressure_bar', 'tank_temp_c', 'thruster_on'],
    rule: 'Temperature-corrected tank pressure falls only when the thruster fires', y: s => s.v.tank_pressure_bar * 293.15 / (s.v.tank_temp_c + 273.15), x: [s => s.firedSeconds] }
];

/**
 * How a fault moves a relation. '+', '-' and '±' must appear if the relation can be tested.
 * A trailing '?' means the effect may or may not be large enough to see.
 * A relation that is not listed is unaffected, so seeing it break rules the fault out as the only cause.
 */
export type Effect = '+' | '-' | '±' | '+?' | '-?' | '±?';
export type FaultSpec = { id: string; name: string; subsystem: Subsystem; kind: 'equipment' | 'sensor'; signature: Record<string, Effect>; effect: string; nextCheck: string };

const SENSOR_EFFECT = 'The equipment may be healthy. Control loops and limits that use this reading are not reliable.';
export const FAULTS: FaultSpec[] = [
  { id: 'array-a-loss', name: 'Solar array A losing output', subsystem: 'Power', kind: 'equipment', signature: { P2: '-' }, effect: 'Less charging in sunlight and a deeper battery discharge in eclipse.', nextCheck: 'Compare array A with array B at the same Sun angle, then check its string currents and pointing.' },
  { id: 'array-b-loss', name: 'Solar array B losing output', subsystem: 'Power', kind: 'equipment', signature: { P3: '-' }, effect: 'Less charging in sunlight and a deeper battery discharge in eclipse.', nextCheck: 'Compare array B with array A at the same Sun angle, then check its string currents and pointing.' },
  { id: 'array-a-sensor', name: 'Array A current sensor', subsystem: 'Power', kind: 'sensor', signature: { P1: '±', P2: '±', P7: '±' }, effect: SENSOR_EFFECT, nextCheck: 'Read the sensor in eclipse, when the true current is zero.' },
  { id: 'array-b-sensor', name: 'Array B current sensor', subsystem: 'Power', kind: 'sensor', signature: { P1: '±', P3: '±', P7: '±' }, effect: SENSOR_EFFECT, nextCheck: 'Read the sensor in eclipse, when the true current is zero.' },
  { id: 'battery-cell', name: 'Battery cell failure', subsystem: 'Power', kind: 'equipment', signature: { P4: '-', T3: '+?', T4: '+?' }, effect: 'Lower voltage and less stored energy for eclipse.', nextCheck: 'Compare individual cell voltages, if available. A drop that grows with discharge current points to the cell, not the sensor.' },
  { id: 'battery-voltage-sensor', name: 'Battery voltage sensor', subsystem: 'Power', kind: 'sensor', signature: { P4: '±' }, effect: SENSOR_EFFECT, nextCheck: 'Compare with a second voltage reading or the charge regulator input.' },
  { id: 'battery-current-sensor', name: 'Battery current sensor', subsystem: 'Power', kind: 'sensor', signature: { P1: '±', P4: '±?', P7: '±' }, effect: 'State of charge based on this sensor will drift.', nextCheck: 'Compare with array current minus load current over a full orbit.' },
  { id: 'load-sensor', name: 'Load current sensor', subsystem: 'Power', kind: 'sensor', signature: { P1: '±', P6: '±' }, effect: SENSOR_EFFECT, nextCheck: 'Compare with array current minus battery current.' },
  { id: 'unexpected-load', name: 'Unexpected load or partial short', subsystem: 'Power', kind: 'equipment', signature: { P6: '+', P7: '-' }, effect: 'The battery drains faster than planned.', nextCheck: 'Switch off non-essential circuits one at a time and watch the load current.' },
  { id: 'bus-regulator', name: 'Bus voltage regulator', subsystem: 'Power', kind: 'equipment', signature: { P5: '±', P6: '±?', P7: '±?' }, effect: 'All equipment on the bus runs outside its normal voltage.', nextCheck: 'Turn the heater on. If its current changes with the bus reading, the voltage change is real.' },
  { id: 'bus-voltage-sensor', name: 'Bus voltage sensor', subsystem: 'Power', kind: 'sensor', signature: { P5: '±', T1: '±' }, effect: SENSOR_EFFECT, nextCheck: 'Turn the heater on. If its current stays normal, the bus voltage has not changed.' },
  { id: 'heater-off', name: 'Heater not drawing current', subsystem: 'Thermal', kind: 'equipment', signature: { T1: '-', P6: '-', P7: '+' }, effect: 'The battery can fall below its lower temperature limit in eclipse.', nextCheck: 'Command the backup heater or the other heater switch.' },
  { id: 'heater-stuck-on', name: 'Heater stuck on', subsystem: 'Thermal', kind: 'equipment', signature: { T1: '+', P6: '+', P7: '-' }, effect: 'Wasted power and a battery that runs too warm.', nextCheck: 'Send the heater off command again, then open its upstream switch.' },
  { id: 'heater-sensor', name: 'Heater current sensor', subsystem: 'Thermal', kind: 'sensor', signature: { T1: '±', T3: '±?', T4: '±?' }, effect: SENSOR_EFFECT, nextCheck: 'Check whether the load current changes when the heater switches.' },
  { id: 'battery-temp-a', name: 'Battery temperature sensor A', subsystem: 'Thermal', kind: 'sensor', signature: { T2: '±', T3: '±' }, effect: SENSOR_EFFECT, nextCheck: 'Use sensor B for heater control and keep comparing.' },
  { id: 'battery-temp-b', name: 'Battery temperature sensor B', subsystem: 'Thermal', kind: 'sensor', signature: { T2: '±', T4: '±' }, effect: SENSOR_EFFECT, nextCheck: 'Use sensor A for heater control and keep comparing.' },
  { id: 'battery-overheating', name: 'Battery producing extra heat', subsystem: 'Thermal', kind: 'equipment', signature: { T3: '+', T4: '+', P4: '±?' }, effect: 'The battery ages faster. Rising heat can become a safety risk.', nextCheck: 'Reduce the charge current and see whether the temperature falls.' },
  { id: 'radiator-loss', name: 'Radiator rejecting less heat', subsystem: 'Thermal', kind: 'equipment', signature: { T5: '+' }, effect: 'Equipment mounted on the radiator runs warmer.', nextCheck: 'Compare other temperatures near the radiator. If they rise too, the change is real.' },
  { id: 'radiator-sensor', name: 'Radiator temperature sensor', subsystem: 'Thermal', kind: 'sensor', signature: { T5: '±', T3: '±?', T4: '±?' }, effect: SENSOR_EFFECT, nextCheck: 'Compare other temperatures near the radiator. If they stay normal, suspect the sensor.' },
  { id: 'gyro', name: 'Gyro', subsystem: 'Attitude', kind: 'sensor', signature: { A1: '±', A2: '±' }, effect: 'The controller sees rotation that is not there, so pointing drifts.', nextCheck: 'Estimate the gyro bias against the star tracker, or change to the spare gyro.' },
  { id: 'star-tracker', name: 'Star tracker', subsystem: 'Attitude', kind: 'sensor', signature: { A1: '±', A3: '±' }, effect: 'The absolute pointing reference is not reliable.', nextCheck: 'Check for Sun, Moon or Earth in the field of view, then compare with the Sun sensor.' },
  { id: 'wheel-speed-sensor', name: 'Wheel speed sensor', subsystem: 'Attitude', kind: 'sensor', signature: { A2: '±', A3: '±', A4: '±?' }, effect: SENSOR_EFFECT, nextCheck: 'Command a known wheel speed step and compare it with the body rate change.' },
  { id: 'wheel-friction', name: 'Wheel bearing friction', subsystem: 'Attitude', kind: 'equipment', signature: { A4: '+' }, effect: 'Higher power use and less torque. The bearing may be wearing out.', nextCheck: 'Run the wheel at several speeds. Friction rises with speed, while a sensor offset does not.' },
  { id: 'wheel-current-sensor', name: 'Wheel current sensor', subsystem: 'Attitude', kind: 'sensor', signature: { A4: '±' }, effect: SENSOR_EFFECT, nextCheck: 'Read the sensor with the wheel off, when the true current is zero.' },
  { id: 'external-torque', name: 'Unplanned external torque', subsystem: 'Attitude', kind: 'equipment', signature: { A2: '±', A3: '±' }, effect: 'The wheel gains momentum and will reach its speed limit.', nextCheck: 'Check tank pressure for a leak, then the magnetorquer commands and residual magnetic moment.' },
  { id: 'tx-amplifier', name: 'Transmitter amplifier', subsystem: 'Communications', kind: 'equipment', signature: { C1: '-', P6: '±?', P7: '±?' }, effect: 'A weaker downlink, or none at all.', nextCheck: 'Change to the backup transmitter, or lower the data rate.' },
  { id: 'tx-power-sensor', name: 'Transmitter power sensor', subsystem: 'Communications', kind: 'sensor', signature: { C1: '±', C2: '±' }, effect: SENSOR_EFFECT, nextCheck: 'Trust the received signal level during the next pass.' },
  { id: 'downlink-loss', name: 'Extra loss in the downlink path', subsystem: 'Communications', kind: 'equipment', signature: { C2: '-' }, effect: 'Less data returned in each pass.', nextCheck: 'Repeat the pass with another ground station. If the loss remains, check the spacecraft antenna and its pointing.' },
  { id: 'payload-overcurrent', name: 'Payload drawing too much current', subsystem: 'Payload', kind: 'equipment', signature: { Y1: '+', P6: '+', P7: '-' }, effect: 'Extra battery drain and possible damage to the payload.', nextCheck: 'Turn the payload off and confirm that the load current returns to normal.' },
  { id: 'payload-off', name: 'Payload not starting', subsystem: 'Payload', kind: 'equipment', signature: { Y1: '-', P6: '-', D1: '-?', P7: '+' }, effect: 'No payload data is collected.', nextCheck: 'Send the payload on command again and check its power switch.' },
  { id: 'payload-current-sensor', name: 'Payload current sensor', subsystem: 'Payload', kind: 'sensor', signature: { Y1: '±' }, effect: SENSOR_EFFECT, nextCheck: 'Compare with the step in load current when the payload switches on.' },
  { id: 'data-not-recorded', name: 'Payload data not reaching the recorder', subsystem: 'Data handling', kind: 'equipment', signature: { D1: '-' }, effect: 'Observations are lost although the payload is running.', nextCheck: 'Check the payload data link counters and the recorder write errors.' },
  { id: 'recorder-not-emptying', name: 'Downlink not emptying the recorder', subsystem: 'Data handling', kind: 'equipment', signature: { D1: '+' }, effect: 'Storage fills up and new data is lost.', nextCheck: 'Check that files are released after the ground station confirms them.' },
  { id: 'storage-reading', name: 'Storage level reading', subsystem: 'Data handling', kind: 'sensor', signature: { D1: '±' }, effect: SENSOR_EFFECT, nextCheck: 'List the stored files and compare their total size with the reading.' },
  { id: 'computer-reset', name: 'On-board computer restarting', subsystem: 'Data handling', kind: 'equipment', signature: { D2: '-' }, effect: 'Each restart interrupts control and can put the spacecraft in safe mode.', nextCheck: 'Read the reset cause register and compare restart times with radiation regions and load changes.' },
  { id: 'processor-overload', name: 'Processor overload', subsystem: 'Data handling', kind: 'equipment', signature: { D3: '+' }, effect: 'Time-critical tasks can miss their deadlines.', nextCheck: 'List tasks by processor time and stop the one that grew.' },
  { id: 'propellant-leak', name: 'Propellant or pressurant leak', subsystem: 'Propulsion', kind: 'equipment', signature: { R1: '-', A2: '±?', A3: '±?' }, effect: 'Lost propellant shortens the mission. Escaping gas can turn the spacecraft.', nextCheck: 'Close the isolation valve and see whether the pressure stops falling.' },
  { id: 'thruster-closed', name: 'Thruster valve not opening', subsystem: 'Propulsion', kind: 'equipment', signature: { R1: '+' }, effect: 'Planned maneuvers do not happen.', nextCheck: 'Compare the tracked orbit before and after the firing.' },
  { id: 'tank-sensor', name: 'Tank pressure or temperature sensor', subsystem: 'Propulsion', kind: 'sensor', signature: { R1: '±' }, effect: SENSOR_EFFECT, nextCheck: 'A sudden step suggests a sensor. A steady fall suggests a leak.' }
];
