import { searchScale, type SearchRequest } from '../domain/scaleSearch.ts';

self.onmessage = ({ data }: MessageEvent<SearchRequest>) => {
  self.postMessage(searchScale(data, update => self.postMessage(update)));
};
