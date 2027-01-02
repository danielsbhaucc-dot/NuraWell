/** RFC 9116 security contact. Public, no auth, no user data. */
export const dynamic = 'force-static';

export function GET() {
  const body = [
    'Contact: mailto:privacy@nurawell.ai',
    'Expires: 2028-01-01T00:00:00.000Z',
    'Preferred-Languages: he, en',
    'Canonical: https://nurawell.vercel.app/.well-known/security.txt',
    '',
  ].join('\n');
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
  });
}
