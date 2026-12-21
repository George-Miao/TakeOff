import { expect } from '@playwright/test';
import { test } from './fixtures';

test.describe('link previews behind a reverse proxy', () => {
  const origin = 'https://travel.example:8443';
  test.use({
    javaScriptEnabled: false,
    auth: { PUBLIC_URL: origin, OIDC_ISSUER: 'https://issuer.example.org' },
  });

  test('metadata is readable without JavaScript and omits private paths and link tokens', async ({ page }) => {
    for (const [path, canonical] of [
      ['/flights/private-id', '/'],
      ['/profile/morgan', '/profile/morgan'],
      ['/profile/morgan/logbook', '/profile/morgan/logbook'],
      ['/trip', '/trip'],
      ['/trip/20240312-LHR-CDG-2-r7_T-9Lp', '/trip'],
    ]) {
      await page.goto(`${path}?token=private-query#private-share`);
      await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', origin + canonical);
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', origin + canonical);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', `${origin}/preview.png`);
      await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', `${origin}/preview.png`);
      expect(await page.locator('head').innerHTML()).not.toContain('private-');
    }
  });
});

test('install icons, screenshots and social cards decode at their declared sizes on deep links', async ({
  baseURL, launchOptions, playwright,
}) => {
  // Chromium disables installation in Playwright's normal incognito contexts.
  await using context = await playwright.chromium.launchPersistentContext('', { ...launchOptions, baseURL });
  const [page] = context.pages();
  await page.goto('/flights/example');
  const session = await context.newCDPSession(page);
  const { data, errors } = await session.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  const { installabilityErrors } = await session.send('Page.getInstallabilityErrors');
  expect(installabilityErrors).toEqual([]);
  const manifest = JSON.parse(data!);
  const images = await page.evaluate(async (assets: { src: string; sizes: string }[]) => {
    const meta = (property: string) => document.querySelector<HTMLMetaElement>(`meta[property="${property}"]`)!.content;
    const apple = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')!;
    assets.push({ src: apple.href, sizes: apple.sizes.value });
    assets.push({ src: meta('og:image'), sizes: `${meta('og:image:width')}x${meta('og:image:height')}` });
    return Promise.all(assets.map(async ({ src, sizes }) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return { src, sizes, actual: `${image.naturalWidth}x${image.naturalHeight}` };
    }));
  }, [...manifest.icons, ...manifest.screenshots]);
  for (const { src, sizes, actual } of images) expect(actual, src).toBe(sizes);
});
