import type { MissionDesign } from '../missionFile';
import { searchDesigns, type SearchOptions, type SearchResult } from './search';

export type SearchRequest = { base: MissionDesign; options: SearchOptions };
export type SearchReply = { kind: 'progress'; fraction: number; tried: number } | { kind: 'done'; result: SearchResult } | { kind: 'failed'; message: string };

const reply = (message: SearchReply) => self.postMessage(message);

// Hundreds of thousands of designs take several seconds, so the work stays off the page's own thread.
self.onmessage = (event: MessageEvent<SearchRequest>) => {
  try {
    const search = searchDesigns(event.data.base, event.data.options);
    for (let step = search.next(); ; step = search.next()) {
      if (step.done) { reply({ kind: 'done', result: step.value }); return; }
      reply({ kind: 'progress', ...step.value });
    }
  } catch (cause) {
    reply({ kind: 'failed', message: cause instanceof Error ? cause.message : 'The search stopped before it finished.' });
  }
};
