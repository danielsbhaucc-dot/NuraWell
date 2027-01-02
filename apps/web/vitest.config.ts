import path from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
      '@core/security-privacy/feed': path.resolve(__dirname, '../../packages/@core/security-privacy/src/feed.ts'),
      '@core/security-privacy/rate-limit': path.resolve(__dirname, '../../packages/@core/security-privacy/src/rate-limit.ts'),
      '@core/security-privacy/headers': path.resolve(__dirname, '../../packages/@core/security-privacy/src/headers.ts'),
      '@core/security-privacy/crypto': path.resolve(__dirname, '../../packages/@core/security-privacy/src/crypto.ts'),
      '@core/security-privacy/password': path.resolve(__dirname, '../../packages/@core/security-privacy/src/password.ts'),
      '@core/security-privacy': path.resolve(__dirname, '../../packages/@core/security-privacy/src/index.ts'),
      '@saas/billing': path.resolve(__dirname, '../../packages/billing/src/index.ts'),
      '@platform/iam': path.resolve(__dirname, '../../packages/@platform/iam/src/index.ts'),
      '@platform/qc': path.resolve(__dirname, '../../packages/@platform/qc/src/index.ts'),
      '@platform/content-engine': path.resolve(__dirname, '../../packages/@platform/content-engine/src/index.ts'),
      '@platform/media-rights': path.resolve(__dirname, '../../packages/@platform/media-rights/src/index.ts'),
      '@platform/hooks': path.resolve(__dirname, '../../packages/@platform/hooks/src/index.ts'),
      '@platform/access': path.resolve(__dirname, '../../packages/@platform/access/src/index.ts'),
      '@platform/ui': path.resolve(__dirname, '../../packages/@platform/ui/src/index.ts'),
      '@platform/ai-engine': path.resolve(__dirname, '../../packages/@platform/ai-engine/src/index.ts'),
      '@platform/security-crypto': path.resolve(__dirname, '../../packages/@platform/security-crypto/src/index.ts'),
      '@platform/module-library-ui/server': path.resolve(__dirname, '../../packages/@platform/module-library-ui/src/server/index.ts'),
      '@platform/module-library-ui': path.resolve(__dirname, '../../packages/@platform/module-library-ui/src/index.ts'),
      '@platform/auth': path.resolve(__dirname, '../../packages/@platform/auth/src/index.ts'),
      'server-only': path.resolve(__dirname, 'tests/mocks/server-only.ts'),
    },
  },
  test: {
  exclude: process.env.CI ? [
      '**/*.live.test.ts',
      '**/*.db.test.ts',
      '**/tests/ceo-agent.test.ts',
      '**/tests/pii-auth-combined*.ts',
      '**/tests/billing-invoice-doc-url.test.ts',
      '**/tests/pii-access-guard.test.ts',
      '**/tests/signup-once.integrated.test.ts',
      '**/tests/signup-claim*.test.ts',
      '**/tests/signup-gotrue*.test.ts',
      '**/tests/*recovery*.test.ts',
      '**/tests/telegram-*.test.ts',
      '**/tests/parent-rls*.test.ts',
    ] : [],
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globals: false,
  },
});
