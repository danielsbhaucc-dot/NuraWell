import { randomBytes } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { NO_LICENSE_COPY, SIGNIN_ERRORS } from '../../lib/central/parent-signin-text';

/** The product's own sign-in screen stays the screen people see, whatever the parent answers. */
const random = (bytes: number) => randomBytes(bytes).toString('base64url');

async function ownLoginScreen(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/login(\?|$)/);
  await expect(page.getByRole('heading', { level: 1, name: 'כניסה לחשבון' })).toBeVisible();
  await expect(page.locator('#login-email')).toBeVisible();
  await expect(page.locator('#login-password')).toBeVisible();
  await expect(page.getByRole('link', { name: /הרשמה|להירשם/ }).first()).toBeVisible();
}

/** The cookie a browser holds after leaving for the parent. Returns the state the parent sends back. */
async function leftForParent(context: BrowserContext, baseURL: string, intent?: 'signup'): Promise<string> {
  const state = random(24);
  await context.addCookies([{
    name: 'pl_signin', value: [state, random(36), random(18), intent].filter(Boolean).join('.'),
    domain: new URL(baseURL).hostname, path: '/api/v1/central', httpOnly: true, sameSite: 'Lax',
  }]);
  return state;
}

test('the sign-in switch is on, and the plain screen shows no error', async ({ page, request }) => {
  expect(await (await request.get('/api/v1/central/signin?probe=1')).json()).toEqual({ on: true });
  await page.goto('/login');
  await ownLoginScreen(page);
  await expect(page.getByTestId('login-parent-error')).toHaveCount(0);
});

for (const path of ['/home', '/journey', '/settings']) {
  test(`${path} without signing in leads to the sign-in screen`, async ({ page }) => {
    await page.goto(path);
    await ownLoginScreen(page);
  });
}

for (const intent of [undefined, 'signup'] as const) {
  test(`an expired parent request (${intent ?? 'login'}) returns to sign-in and can start again`, async ({ page, context, baseURL }) => {
    const state = await leftForParent(context, baseURL!, intent);
    await page.goto(`/api/v1/central/callback?error=expired&state=${state}`);
    await ownLoginScreen(page);
    expect(new URL(page.url()).searchParams.get('e')).toBe('parent_restart');
    await expect(page.getByTestId('login-parent-error')).toHaveText(SIGNIN_ERRORS.parent_restart!);

    const again = await context.request.get('/api/v1/central/signin', { maxRedirects: 0 });
    expect(again.status()).toBe(307);
    expect(again.headers().location).toMatch(/^https:\/\/parent\.example\.test\/id\/authorize\?/);
  });
}

test('each parent answer has its own message on the same screen', async ({ page }) => {
  await page.goto('/login?e=parent_no_license');
  await ownLoginScreen(page);
  await expect(page.getByTestId('login-parent-error')).toContainText(NO_LICENSE_COPY);
  await page.goto('/login?e=parent_unavailable');
  await ownLoginScreen(page);
  await expect(page.getByTestId('login-parent-error')).toHaveText(SIGNIN_ERRORS.parent_unavailable!);
});

test('new password: an account whose password belongs outside is sent there', async ({ page }) => {
  await page.route('**/api/v1/auth/password-reset/confirm', (route) => route.fulfill({ status: 409, json: { error: 'parent_owned', reset_url: 'https://outside.example/reset/' } }));
  await page.goto('/login/reset#t=synthetic-token-0000');
  await page.locator('#reset-password').fill('Synthetic-pass-1');
  await page.locator('#reset-confirm').fill('Synthetic-pass-1');
  await page.locator('#reset-confirm').press('Enter'); // the cookie notice may cover the button
  await expect(page.locator('a[href="https://outside.example/reset/"]')).toHaveText('לאיפוס בחשבון המרכזי');
});
