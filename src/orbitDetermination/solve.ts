import type { OrbitState } from '../orbitalLabDynamics';
import type { Motion } from './burns';
import { estimateOrbit, type Estimate, type EstimationInput } from './estimate';
import type { Observation, Station } from './observations';
import { simulateTracking, type Scenario } from './simulate';

export type SolveRequest = Pick<EstimationInput, 'forces' | 'noise' | 'rejectSigma' | 'processNoiseUmS2' | 'solveFor' | 'findBurn' | 'signalEffects'> & { stations: Station[] } & (
  | { source: 'simulated'; scenario: Scenario; satelliteForces: Motion }
  | { source: 'file'; observations: Observation[]; startState?: OrbitState }
);
export type SolveResult = { estimate: Estimate; observations: Observation[]; simulated: boolean };
export type SolveReply = { ok: true; result: SolveResult } | { ok: false; message: string };

export function solve(request: SolveRequest): SolveResult {
  if (request.source === 'file') return { estimate: estimateOrbit(request), observations: request.observations, simulated: false };
  const { observations, truthAtEpoch, biases } = simulateTracking({ ...request.scenario, signalEffects: request.signalEffects }, request.stations, request.satelliteForces, request.noise);
  const truth = { state: truthAtEpoch, epochMs: request.scenario.epochMs, forces: request.satelliteForces, biases };
  return { estimate: estimateOrbit({ ...request, observations, truth }), observations, simulated: true };
}
