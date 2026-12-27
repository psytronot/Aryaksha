import { evaluateRun, type Outcome, type StudyRequest } from './uncertainty';

export type StudyReply = { done: number } | { outcomes: Outcome[] } | { error: string };

// Each run takes tens of milliseconds, so the work stays off the page's own thread.
self.onmessage = (event: MessageEvent<StudyRequest>) => {
  const reply = (message: StudyReply) => self.postMessage(message);
  try {
    const outcomes: Outcome[] = [];
    let told = performance.now();
    for (let k = 0; k < event.data.count; k++) {
      outcomes.push(evaluateRun(event.data, event.data.first + k));
      if (performance.now() - told > 120) { told = performance.now(); reply({ done: k + 1 }); }
    }
    reply({ outcomes });
  } catch (cause) {
    reply({ error: cause instanceof Error ? cause.message : 'The runs could not be finished.' });
  }
};
