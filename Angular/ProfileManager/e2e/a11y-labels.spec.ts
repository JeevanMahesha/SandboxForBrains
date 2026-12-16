import { makeProfile, seedProfiles } from './support/emulator';
import {
  expect,
  openNewProfileWizard,
  openProfileDrawer,
  pickOption,
  showMoreButton,
  statusChip,
  statusChips,
  test,
  wizardContinue,
} from './support/fixtures';

// Every select must be reachable by role + accessible name (WCAG 1.3.1 / 4.1.2 / 3.3.2). The
// wizard marks required fields, so its names end in " *"; a prefix match covers both.
const named = (label: string) => new RegExp(`^${label}`);

test.describe('select accessible names', () => {
  test('every select in the create wizard is named, step by step', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();
    await openNewProfileWizard(page);

    await expect(page.getByRole('combobox', { name: named('Profile Status') })).toBeVisible();

    await page.locator('#name').fill('Label Test');
    await page.locator('#mobile').fill('98765 43210');
    await page.locator('#matrimony').fill('M-Label-Test');
    await wizardContinue(page);

    await expect(page.getByRole('combobox', { name: named('Zodiac Sign') })).toBeVisible();
    await expect(page.getByRole('combobox', { name: named('Star Sign') })).toBeVisible();
    await pickOption(page, 'hlm-select#zodiac_sign', 'Mesham (Aries)');
    await page.locator('#age').fill('27');
    await wizardContinue(page);

    await expect(page.getByRole('combobox', { name: named('State') })).toBeVisible();
    await expect(page.getByRole('combobox', { name: named('City') })).toBeVisible();
  });

  test('every select in the edit drawer is named', async ({ page, loginAsAdmin }) => {
    await seedProfiles([makeProfile(0)]);
    await loginAsAdmin();
    await openProfileDrawer(page, 'Edit');

    const drawer = page.getByRole('dialog', { name: 'Edit Profile' });
    for (const label of ['Profile Status', 'Zodiac Sign', 'Star Sign', 'State', 'City']) {
      await expect(drawer.getByRole('combobox', { name: named(label) }), label).toBeVisible();
    }
  });

  test('the Sort select is named in the desktop toolbar', async ({ page, loginAsAdmin }) => {
    await loginAsAdmin();
    await expect(page.getByRole('combobox', { name: named('Sort order') })).toBeVisible();
  });

  test('the Sort select is named in the phone Filters sheet', async ({ page, loginAsAdmin }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAsAdmin();
    await page.getByRole('button', { name: /^Filters/ }).click();

    const sheet = page.getByRole('dialog', { name: 'Filters' });
    await expect(sheet.getByRole('combobox', { name: 'Sort' })).toBeVisible();
  });

  test('the Star Match Score select is named in the desktop toolbar', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();
    await expect(page.getByRole('combobox', { name: 'Star match score' })).toBeVisible();
  });

  test('the status chip row is a named group of aria-pressed buttons on desktop and phone', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0)]);
    await loginAsAdmin();
    await expect(statusChips(page)).toBeVisible();
    // Active is the default; every chip is a button with an explicit pressed state.
    await expect(statusChip(page, 'Active')).toHaveAttribute('aria-pressed', 'true');
    await expect(statusChip(page, 'All')).toHaveAttribute('aria-pressed', 'false');
    // The old desktop status select is gone.
    await expect(page.getByRole('combobox', { name: 'Profile status' })).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(statusChips(page)).toBeVisible();
    await expect(statusChip(page, 'Active')).toHaveAttribute('aria-pressed', 'true');
    await expect(statusChip(page, 'All')).toHaveAttribute('aria-pressed', 'false');
  });

  test('"Show more" is a named button on desktop and phone', async ({ page, loginAsAdmin }) => {
    await seedProfiles(Array.from({ length: 13 }, (_, index) => makeProfile(index)));
    await loginAsAdmin();
    await expect(showMoreButton(page)).toBeVisible();
    await expect(showMoreButton(page)).toHaveAccessibleName('Show 1 more');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(showMoreButton(page)).toBeVisible();
  });

  test('the search box has an accessible name on desktop', async ({ page, loginAsAdmin }) => {
    await loginAsAdmin();
    const search = page.getByRole('textbox', { name: 'Search profiles' });
    await expect(search).toBeVisible();
    // The placeholder stays as the hint, and the 'Searching' spinner is not part of the name.
    await expect(search).toHaveAttribute('placeholder', 'Search name, full ID or phone');
  });

  test('the search box has an accessible name on a phone', async ({ page, loginAsAdmin }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAsAdmin();
    await expect(page.getByRole('textbox', { name: 'Search profiles' })).toBeVisible();
  });
});
