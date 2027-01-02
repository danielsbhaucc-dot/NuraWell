/** A pretend database for the browser sign-in check: only the sign-in switch exists, set to `all`. No people, no secrets. */
import { createServer } from 'node:http';

const port = Number(process.env.FAKE_SUPABASE_PORT);
createServer((req, res) => {
  const known = req.url?.startsWith('/rest/v1/platform_link_settings');
  res.writeHead(known || req.url === '/' ? 200 : 404, { 'content-type': 'application/json' });
  res.end(JSON.stringify(known ? { signin: 'all' } : { message: 'not in the pretend database' }));
}).listen(port, '127.0.0.1');
