import { getAllowedOrigins } from './bff-config';

export function withCors<T extends Response>(request: Request, response: T): T {
  const origin = request.headers.get('origin');
  if (!origin || !getAllowedOrigins().includes(origin)) {
    return response;
  }

  response.headers.set('Access-Control-Allow-Origin', origin);
  response.headers.set('Access-Control-Allow-Credentials', 'true');
  // Lets the portal (another origin) read the server's file name on the exports.
  response.headers.set('Access-Control-Expose-Headers', 'Content-Disposition');
  response.headers.set('Vary', 'Origin');
  return response;
}
