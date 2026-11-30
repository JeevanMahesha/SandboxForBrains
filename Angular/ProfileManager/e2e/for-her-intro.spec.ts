import { seedForHerContent } from './support/emulator';
import { expect, test } from './support/fixtures';

const envelope = (page: import('@playwright/test').Page) =>
  page.getByRole('button', { name: 'Open the envelope' });

test.describe('For Her: the intro before the envelope', () => {
  test.beforeEach(async () => {
    await seedForHerContent({ displayName: 'Asha', searchedCount: 40 });
  });

  test('takes about 18 seconds, ticking through its lines, then reveals the envelope', async ({
    page,
    loginAsPartner,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.clock.install();
    await loginAsPartner();

    await expect(page.getByText('Getting things ready for Asha')).toBeVisible();
    await expect(
      page.getByRole('status').filter({ hasText: 'Dusting off a secret' }),
    ).toBeAttached();
    await expect(envelope(page)).toHaveCount(0);

    await page.clock.runFor(10_000);
    await expect(page.getByTestId('intro-percent')).toHaveText(/^5\d%$/);
    await expect(
      page.getByRole('status').filter({ hasText: "Checking it's really you" }),
    ).toBeAttached();
    await expect(envelope(page)).toHaveCount(0);

    // 18 s of filling, then the curtains part and the greeting rises in.
    await page.clock.runFor(8_000);
    await expect(page.getByTestId('intro-percent')).toHaveText('100%');
    await page.clock.runFor(3_000);
    await expect(envelope(page)).toBeVisible();
    await expect(page.getByRole('heading', { name: /Hi Asha\./ })).toBeVisible();
    await expect(page.getByText('Getting things ready for Asha')).toHaveCount(0);
  });

  test('she has no skip button', async ({ page, loginAsPartner }) => {
    await loginAsPartner();
    await expect(page.getByText('Getting things ready for Asha')).toBeVisible();
    await expect(page.getByRole('button', { name: /Skip intro/ })).toHaveCount(0);
  });

  test('with reduced motion it is a short fade', async ({ page, loginAsPartner }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loginAsPartner();
    await expect(envelope(page)).toBeVisible({ timeout: 5_000 });
  });

  test('the admin preview can skip it', async ({ page, loginAsAdmin }) => {
    await loginAsAdmin();
    await page.goto('/for-you');
    await page.getByRole('button', { name: 'Skip intro (preview)' }).click();
    await expect(envelope(page)).toBeVisible({ timeout: 5_000 });
  });
});
