import { fetchBytes, inflate } from '../city/bundle.ts';
import { StreetNet, type RouteEnd } from './street-net.ts';

export type RouteOrder = { file: string } | { id: number; from: RouteEnd; to: RouteEnd };
export type RouteAnswer = { id: number; line: Float32Array | null; error?: string };

let net: Promise<StreetNet>;

self.addEventListener('message', ({ data }: MessageEvent<RouteOrder>) => {
  if ('file' in data) {
    net = fetchBytes(data.file).then((bytes) => inflate(bytes, 'gzip')).then((bytes) => new StreetNet(bytes));
    return;
  }
  const post = (answer: RouteAnswer): void => (self as unknown as { postMessage: (message: RouteAnswer) => void }).postMessage(answer);
  net.then((streets) => post({ id: data.id, line: streets.route(data.from, data.to)?.line ?? null }), (error: unknown) => post({ id: data.id, line: null, error: String(error) }));
});
