import { seedForHerContent } from './support/emulator';
import { expect, test } from './support/fixtures';

test.describe('For Her: access and light mode', () => {
  test.beforeEach(async ({ page }) => {
    // The intro is covered by for-her-intro.spec.ts; reduced motion keeps it to 2 seconds here.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedForHerContent({ displayName: 'Asha', searchedCount: 128 });
  });

  test('the partner is sent from the list to /for-you and sees her greeting', async ({
    page,
    loginAsPartner,
  }) => {
    await loginAsPartner();
    await expect(page).toHaveURL(/\/for-you$/);
    await expect(page.getByRole('heading', { name: /Hi Asha\./ })).toBeVisible();
    await expect(page.getByTestId('profile-card')).toHaveCount(0);
  });

  test('the admin cannot be sent away from the list, but can preview /for-you', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/for-you');
    await expect(page.getByRole('heading', { name: /Hi Asha\./ })).toBeVisible();
  });

  test('stays light even when the device and the stored preference are dark', async ({
    page,
    loginAsPartner,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.addInitScript(() => localStorage.setItem('theme-preference', 'dark'));
    await loginAsPartner();
    await expect(page.getByRole('heading', { name: /Hi Asha\./ })).toBeVisible();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem('theme-preference'))).toBe('dark');
  });

  test('signed-out visitors are sent to the login', async ({ page }) => {
    await page.goto('/for-you');
    await expect(page).toHaveURL(/\/login/);
  });
});
