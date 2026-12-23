import type { IncomingMessage, ServerResponse } from 'node:http';
import app from '../server.ts';

// Route every API request through one Vercel Node.js Function while restoring
// the original path before Tinyhttp performs route matching.
export default async function handler(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const requestUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
  const originalPath = requestUrl.searchParams.get('__originalPath');

  if (originalPath) {
    requestUrl.searchParams.delete('__originalPath');
    request.url = originalPath + requestUrl.search;
  }

  await app.handler(request as any, response as any);
}
