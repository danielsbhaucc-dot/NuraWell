# NuraWell R2 CDN worker

Deploy **only** from source: `npm run deploy` (wrangler) in this folder.
Do not paste code into the Cloudflare dashboard — a stale dashboard copy once
lagged behind `src/index.ts` on `/files/*` auth and stored-XSS headers, so the
dashboard copy was deleted (2027-01-01 security audit). `src/index.ts` is the
single source of truth; verify in Cloudflare that the deployed version matches it.

`/files/*` serves public media files (UUID keys). If `FILES_ACCESS_KEY` is set
as a worker secret, every `/files/*` request must carry `?key=<secret>`; if it
is not set, the route is public by design. Setting it will break existing
public file URLs, which do not carry the key — decide deliberately.
