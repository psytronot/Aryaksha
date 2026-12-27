import { findClosePasses, type SearchRequest, type SearchResult } from './closePasses';

export type SearchReply = { progress: number } | { result: SearchResult } | { message: string };

const send = (reply: SearchReply) => self.postMessage(reply);

// Thousands of satellites take several seconds to compare, so the work stays off the page's own thread.
self.onmessage = (event: MessageEvent<SearchRequest>) => {
  try {
    const search = findClosePasses(event.data);
    let shown = 0;
    for (;;) {
      const next = search.next();
      if (next.done) { send({ result: next.value }); return; }
      if (next.value - shown >= .01) { shown = next.value; send({ progress: shown }); }
    }
  } catch (cause) {
    send({ message: cause instanceof Error ? cause.message : 'The search could not be finished.' });
  }
};
