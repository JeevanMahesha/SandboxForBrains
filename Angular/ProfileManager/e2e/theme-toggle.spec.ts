import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';

// The theme choice lives in the account menu (mockups/ux-decisions.md, decision 3): a "Theme"
// group of three radio items, System (the default), Light and Dark. The account menu is in the
// list toolbar, so every test logs in first.
const accountMenu = (page: Page) => page.getByRole('button', { name: 'Account menu' });
const themeItem = (page: Page, label: 'System' | 'Light' | 'Dark') =>
  page.getByRole('menuitemradio', { name: label });

/** Opens the account menu and picks a theme. */
async function chooseTheme(page: Page, label: 'System' | 'Light' | 'Dark'): Promise<void> {
  await accountMenu(page).click();
  await themeItem(page, label).click();
  await expect(themeItem(page, label)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(themeItem(page, label)).toBeHidden();
}

/** Opens the account menu and asserts which theme is checked, then closes it. */
async function expectChecked(page: Page, label: 'System' | 'Light' | 'Dark'): Promise<void> {
  await accountMenu(page).click();
  await expect(themeItem(page, label)).toHaveAttribute('aria-checked', 'true');
  for (const other of (['System', 'Light', 'Dark'] as const).filter((l) => l !== label)) {
    await expect(themeItem(page, other)).toHaveAttribute('aria-checked', 'false');
  }
  await page.keyboard.press('Escape');
}

test.describe('theme choice in the account menu', () => {
  test('the toolbar has no theme button; the account menu offers System, Light and Dark', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();
    await expect(page.getByRole('button', { name: /^Theme/ })).toHaveCount(0);

    await accountMenu(page).click();
    await expect(page.getByRole('menu')).toContainText('Theme');
    await expect(page.getByRole('menuitemradio')).toHaveText(['System', 'Light', 'Dark']);
  });

  test('switches system -> light -> dark -> system, toggling the .dark class on <html>', async ({
    page,
    loginAsAdmin,
  }) => {
    // Pins the OS-level scheme so the 'system' preference is deterministic (light, no .dark
    // class) instead of depending on whatever the test machine's actual color scheme is.
    await page.emulateMedia({ colorScheme: 'light' });
    await loginAsAdmin();
    const html = page.locator('html');

    // Fresh session, nothing in localStorage yet: follows the device.
    await expectChecked(page, 'System');
    await expect(html).not.toHaveClass(/dark/);

    await chooseTheme(page, 'Light');
    await expect(html).not.toHaveClass(/dark/);

    await chooseTheme(page, 'Dark');
    await expect(html).toHaveClass(/dark/);

    await chooseTheme(page, 'System');
    await expect(html).not.toHaveClass(/dark/);
  });

  test('System follows the OS dark-scheme media query', async ({ page, loginAsAdmin }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await loginAsAdmin();

    await expectChecked(page, 'System');
    await expect(page.locator('html')).toHaveClass(/dark/);
  });

  test('persists the chosen theme across a reload', async ({ page, loginAsAdmin }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await loginAsAdmin();

    await chooseTheme(page, 'Dark');
    await expect(page.locator('html')).toHaveClass(/dark/);

    // Auth uses session persistence, which survives a reload of the same tab (unlike
    // Playwright's storageState across tests), so the profiles page renders again post-reload.
    await page.reload();

    await expectChecked(page, 'Dark');
    await expect(page.locator('html')).toHaveClass(/dark/);
  });

  test('works the same on a phone', async ({ page, loginAsAdmin }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light' });
    await loginAsAdmin();

    await chooseTheme(page, 'Dark');
    await expect(page.locator('html')).toHaveClass(/dark/);
  });
});
