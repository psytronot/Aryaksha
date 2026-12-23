import { solve, type SolveReply, type SolveRequest } from './solve';

// Long arcs take several seconds, so the work stays off the page's own thread.
self.onmessage = (event: MessageEvent<SolveRequest>) => {
  let reply: SolveReply;
  try {
    reply = { ok: true, result: solve(event.data) };
  } catch (cause) {
    reply = { ok: false, message: cause instanceof Error ? cause.message : 'The orbit could not be estimated.' };
  }
  self.postMessage(reply);
};
