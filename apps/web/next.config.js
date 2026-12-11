// Shared platform-core package, installed by scripts/core-sync.mjs (Node 24 loads the .ts source directly).
const { securityHeaders, toNextHeaders } = require('../../packages/@core/security-privacy/src/headers.ts');
/** @type {import('next').NextConfig} */
const nextConfig = {
  // lab-only override via env; default remains .next
  distDir: process.env.NURA_NEXT_DIST_DIR || '.next',
  transpilePackages: ['@core/security-privacy', '@core/a11y-kit', '@saas/billing', '@platform/iam', '@platform/qc', '@platform/access', '@platform/ui', '@platform/ai-engine', '@platform/auth', '@platform/security-crypto', '@platform/module-library-ui', '@platform/licensing'],
  /** Native / heavy deps must not be bundled into Route Handlers (avoids 503 on Vercel). */
  serverExternalPackages: ['@aws-sdk/client-s3', 'web-push', 'sharp', 'isomorphic-dompurify', 'jsdom'],
  outputFileTracingIncludes: { '/api/v1/ops/legal/**': ['./lib/legal/fonts/**', './lib/legal/templates/**'] },
  /**
   * אכיפת TypeScript ב-build — חובה לאבטחה.
   * ignoreBuildErrors:true מסיר את שכבת ההגנה של TypeScript ומאפשר לקוד לא-בטוח
   * (עם `as any`, טיפוסים שגויים, null-safety bypass) להגיע לפרודקשן.
   * אם יש שגיאות טיפוס — יש לתקן אותן, לא לעקוף.
   */
  typescript: {
    ignoreBuildErrors: false,
  },
  // Next 16: ESLint no longer runs inside `next build` — CI runs `npm run lint` (web-test.yml).
  env: {
    /** עד חיבור דומיין קבוע — Vercel; אפשר לעקוף ב־Dashboard או בפאנל (site_settings) */
    NEXT_PUBLIC_APP_URL:
      process.env.NEXT_PUBLIC_APP_URL || 'https://nurawell.vercel.app',
    /** Same value as the server's PLATFORM_PARENT_ORIGIN (validated in lib/central/parent-origin.ts). */
    NEXT_PUBLIC_PLATFORM_PARENT_ORIGIN: process.env.PLATFORM_PARENT_ORIGIN || '',
    NEXT_PUBLIC_OPS_HOSTNAME: process.env.NEXT_PUBLIC_OPS_HOSTNAME || '',
    NEXT_PUBLIC_OPS_URL: process.env.NEXT_PUBLIC_OPS_URL || '',
    NEXT_PUBLIC_AUTH_COOKIE_DOMAIN: process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN || '',
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
    NEXT_PUBLIC_BUNNY_PULL_ORIGIN:
      process.env.NEXT_PUBLIC_BUNNY_PULL_ORIGIN || 'https://video.nurawell.ai',
    NEXT_PUBLIC_BUNNY_STREAM_LIBRARY_ID:
      process.env.NEXT_PUBLIC_BUNNY_STREAM_LIBRARY_ID || '654032',
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
    /** פחות קוד בבנדל — איקונים ואנימציות נטענים פר-סמל/פר קומפוננטה */
    optimizePackageImports: ['lucide-react', 'framer-motion'],
  },
  images: {
    // cost: cache optimized images 31 days (R2/Supabase often send no Cache-Control → frequent re-transforms).
    minimumCacheTTL: 2678400,
    remotePatterns: [
      { protocol: 'https', hostname: '*.supabase.co' },
      { protocol: 'https', hostname: 'uploadthing.com' },
      { protocol: 'https', hostname: '*.uploadthing.com' },
      { protocol: 'https', hostname: '*.utfs.io' },
      { protocol: 'https', hostname: '*.bunnycdn.com' },
      { protocol: 'https', hostname: '*.b-cdn.net' },
      { protocol: 'https', hostname: 'video.nurawell.ai' },
      { protocol: 'https', hostname: 'img.youtube.com' },
      { protocol: 'https', hostname: 'i.vimeocdn.com' },
      { protocol: 'https', hostname: '*.r2.dev' },
      { protocol: 'https', hostname: '*.r2.cloudflarestorage.com' },
      { protocol: 'https', hostname: 'cdn.nurawell.ai' },
      { protocol: 'https', hostname: 'images.unsplash.com' },
    ],
  },
  async redirects() {
    return [
      { source: '/courses', destination: '/guides', permanent: true },
      { source: '/courses/:id', destination: '/guides/:id', permanent: true },
    ];
  },
  // skipcq: JS-0116 -- Next.js config contract: headers() returns a Promise
  async headers() {
    return [
      {
        source: '/(.*)',
        // Shared platform-core kit (@core/security-privacy/headers). CSP is set per request (nonce) in proxy.ts, so removed here.
        headers: toNextHeaders(
          securityHeaders({
            overrides: {
              'Content-Security-Policy': null,
              'Cache-Control': null,
              'Cross-Origin-Embedder-Policy': 'unsafe-none',
              'Cross-Origin-Resource-Policy': 'same-site',
              'X-Permitted-Cross-Domain-Policies': 'none',
              'X-Frame-Options': 'SAMEORIGIN',
              'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
              'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
            },
          })
        ),
      },
      {
        /**
         * CORS ל-API routes — עם אימות Origin למניעת CSRF מצלב-דומיינים.
         * הערה: Next.js Route Handlers לא צריכים CORS בדרך כלל (same-origin),
         * אבל אנחנו משאירים תמיכה לאפליקציית מובייל עתידית / scripts.
         * Origin מאומת מול הדומיינים המורשים (app + ops).
         */
        source: '/api/:path*',
        headers: [
          { key: 'Access-Control-Allow-Methods', value: 'GET,POST,PATCH,DELETE,OPTIONS' },
          {
            key: 'Access-Control-Allow-Headers',
            value:
              'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization',
          },
          // Access-Control-Allow-Origin נקבע דינמית לפי ה-request origin
          // ב-middlware או ב-route handlers עצמם (לא סטטי ב-next.config)
        ],
      },
    ];
  },
};

// Local demo screenshots only (NURAWELL_LOCAL_DEMO=1). Same-origin proxy so the
// browser can reach a local PostgREST + auth stand-in without relaxing CSP.
// Inert unless that env is set. Not for production.
if (process.env.NURAWELL_LOCAL_DEMO === '1') {
  nextConfig.devIndicators = false;
  nextConfig.rewrites = async () => [
    { source: '/auth/v1/:path*', destination: 'http://127.0.0.1:54321/auth/v1/:path*' },
    { source: '/rest/v1/:path*', destination: 'http://127.0.0.1:3001/:path*' },
  ];
}

module.exports = nextConfig;
