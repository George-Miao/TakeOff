import { expect } from '@playwright/test';
import { signIn, test } from './fixtures';

// Neither the one-time reveal nor the authorization header belongs in test artifacts.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
const initialize = {
  jsonrpc: '2.0', id: 1, method: 'initialize',
  params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'TakeOff test', version: '1' } },
};

async function checkAccess(url: string, token: string, status: 200 | 401) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...headers, Authorization: `Bearer ${token}` },
    body: JSON.stringify(initialize),
  });
  expect(response.status).toBe(status);
  const body = await response.text();
  if (status === 200) expect(/"protocolVersion"\s*:\s*"2025-11-25"/.test(body)).toBe(true);
}

test('MCP tokens are shown once and rotate or revoke only for the confirming account', async ({
  owner, identity, page,
}) => {
  const url = new URL('/mcp', owner.url()).href;
  const settings = owner.getByRole('link', { name: 'Settings' });
  const button = (name: string) => owner.getByRole('button', { name, exact: true });
  const secret = owner.getByRole('textbox', { name: 'Bearer token' });
  await settings.click();
  await expect(owner.getByRole('textbox', { name: 'MCP URL' })).toHaveValue(url);
  await owner.context().grantPermissions(['clipboard-write', 'clipboard-read']);
  await button('Copy MCP URL').click();
  await expect.poll(() => owner.evaluate(() => navigator.clipboard.readText())).toBe(url);
  await button('Generate token').click();
  const original = await secret.inputValue();
  await checkAccess(url, original, 200);
  const saved = await fetch(url, {
    method: 'POST',
    headers: { ...headers, Authorization: `Bearer ${original}`, 'MCP-Protocol-Version': '2025-11-25' },
    body: JSON.stringify({
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: {
        name: 'add_flight', arguments: {
          flight: {
            from: 'LHR', to: 'CDG', date: '2024-03-12', number: 'BA304', outcome: 'flown',
          }
        }
      },
    }),
  });
  expect(await saved.json()).toMatchObject({ result: { structuredContent: { flight: { number: 'BA304' } } } });
  const cookieOnly = await owner.request.post(url, { headers, data: initialize });
  expect(cookieOnly.status()).toBe(401);

  await owner.getByRole('link', { name: 'Logbook' }).click();
  await owner.getByRole('button', { name: /^Synced/ }).click();
  await expect(owner.getByRole('button', { name: /BA304.*Arrived/ })).toBeVisible();
  await settings.click();
  await expect(button('Rotate token')).toBeVisible();
  await expect(secret).toHaveCount(0);
  const status = await owner.request.get('/api/mcp/token');
  expect(Object.hasOwn(await status.json(), 'token')).toBe(false);

  identity.subject = 'another-traveler';
  await page.goto('/settings');
  await signIn(page);
  await page.getByRole('button', { name: 'Generate token' }).click();
  const other = await page.getByRole('textbox', { name: 'Bearer token' }).inputValue();
  await checkAccess(url, other, 200);
  expect((await (await page.request.get('/api/backup')).json()).flights).toEqual([]);

  await button('Rotate token').click();
  await expect(owner.getByRole('alert')).toContainText('immediately');
  await button('Cancel').click();
  await checkAccess(url, original, 200);
  await button('Rotate token').click();
  await button('Confirm rotation').click();
  const replacement = await secret.inputValue();
  await checkAccess(url, original, 401);
  await checkAccess(url, replacement, 200);
  await button('Dismiss token').click();
  await expect(secret).toHaveCount(0);

  await button('Revoke token').click();
  await button('Cancel').click();
  await checkAccess(url, replacement, 200);
  await button('Revoke token').click();
  await button('Confirm revocation').click();
  await expect(button('Generate token')).toBeVisible();
  await checkAccess(url, replacement, 401);
  await checkAccess(url, other, 200);
});
