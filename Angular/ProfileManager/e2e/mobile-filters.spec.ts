import type { Page } from '@playwright/test';
import { makeProfile, seedProfiles } from './support/emulator';
import {
  expect,
  profileRows,
  profilesTotal,
  selectStatusFilter,
  showMoreButton,
  statusChip,
  test,
} from './support/fixtures';

// The phone toolbar (< 768px) hides the desktop selects: sort and star-match score live in the
// bottom "Filters" sheet. Only the star-match filter shows as a removable chip and in the count
// badge; the status chip row sits on the toolbar itself. The list shows 12 rows and a "Show more"
// button instead of pages. This spec covers that end to end.
test.use({ viewport: { width: 390, height: 844 } });

const filtersButton = (page: Page) =>
  page.locator('app-toolbar').getByRole('button', { name: /^Filters/ });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Filters' });
const activeFilters = (page: Page) => page.getByRole('group', { name: 'Active filters' });

/**
 * Opens the sheet and waits until its content is shown. The dialog's own host element has no box
 * of its own (Playwright reports it as hidden even while open), so "open" is the heading being
 * visible and "closed" is the dialog leaving the DOM, never `toBeHidden()` on the host.
 */
async function openSheet(page: Page) {
  await filtersButton(page).click();
  await expect(sheet(page).getByRole('heading', { name: 'Filters' })).toBeVisible();
  return sheet(page);
}

/**
 * Seeds one profile per scenario. The default list is "Active" (everything but Accepted and
 * Rejected) sorted "Waiting longest" (lowest index first), so it holds the first three of these.
 */
async function seedMixed() {
  await seedProfiles([
    makeProfile(0, { name: 'First New', profileStatusId: 'NEW', starMatchScore: 6 }),
    makeProfile(1, { name: 'Middle Contacted', profileStatusId: 'CONTACTED', starMatchScore: 8 }),
    makeProfile(2, { name: 'Last New', profileStatusId: 'NEW', starMatchScore: 8 }),
    makeProfile(3, { name: 'Done Accepted', profileStatusId: 'ACCEPTED', starMatchScore: 8 }),
  ]);
}

test.describe('phone Filters sheet: open, close and focus', () => {
  test('opens as a dialog with focus inside, closes with Esc and returns focus to Filters', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMixed();
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(3);

    const dialog = await openSheet(page);
    await expect
      .poll(() => dialog.evaluate((el) => el.contains(document.activeElement)))
      .toBe(true);

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(filtersButton(page)).toBeFocused();
  });

  test('the sheet holds only Sort and Star Match Score, no status buttons', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMixed();
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(3);

    const dialog = await openSheet(page);
    await expect(dialog.getByRole('combobox', { name: 'Sort' })).toHaveText('Waiting longest');
    await expect(dialog.getByRole('combobox', { name: 'Star match score' })).toBeVisible();
    await expect(dialog.getByRole('group', { name: 'Profile status' })).toHaveCount(0);
  });

  test('the "Show N profiles" button closes it and its label follows the filtered total', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMixed();
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(3);

    const dialog = await openSheet(page);
    await expect(dialog.getByRole('button', { name: 'Show 3 profiles' })).toBeVisible();

    await dialog.getByRole('combobox', { name: 'Star match score' }).click();
    await page.getByRole('option', { name: '6', exact: true }).click();
    await expect(profileRows(page)).toHaveCount(1);
    // Singular once exactly one profile matches.
    await dialog.getByRole('button', { name: 'Show 1 profile', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(filtersButton(page)).toBeFocused();
  });

  test('tapping outside the sheet closes it and keeps the chosen filter', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMixed();
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(3);

    const dialog = await openSheet(page);
    await dialog.getByRole('combobox', { name: 'Star match score' }).click();
    await page.getByRole('option', { name: '8', exact: true }).click();
    await expect(profileRows(page)).toHaveCount(2);

    // The backdrop covers the page above the bottom sheet.
    await page.mouse.click(195, 40);
    await expect(dialog).toHaveCount(0);
    await expect(profileRows(page)).toHaveCount(2);
  });
});

test.describe('phone Filters sheet: keyboard', () => {
  // Esc closes the sheet however many of its selects were used, as long as the listbox is gone. Esc
  // pressed during the listbox's own exit animation (~150 ms after picking an option) is swallowed:
  // Brain keeps that overlay topmost while it animates out and nobody handles the key. That window
  // is inside Spartan, so each test waits for the listbox to leave the DOM before pressing Esc.
  test('Esc closes the sheet after the Sort select was used', async ({ page, loginAsAdmin }) => {
    await seedMixed();
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(3);

    const dialog = await openSheet(page);
    await dialog.getByRole('combobox', { name: 'Sort' }).click();
    await page.getByRole('option', { name: 'Oldest First', exact: true }).click();
    await expect(page.getByRole('listbox')).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('Esc closes the sheet after the Star Match Score select was used', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMixed();
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(3);

    const dialog = await openSheet(page);
    await dialog.getByRole('combobox', { name: 'Star match score' }).click();
    await page.getByRole('option', { name: '8', exact: true }).click();
    await expect(page.getByRole('listbox')).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('Esc closes the sheet after both selects were used, and again after reopening it', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMixed();
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(3);

    let dialog = await openSheet(page);
    await dialog.getByRole('combobox', { name: 'Sort' }).click();
    await page.getByRole('option', { name: 'Oldest First', exact: true }).click();
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await dialog.getByRole('combobox', { name: 'Star match score' }).click();
    await page.getByRole('option', { name: '8', exact: true }).click();
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(filtersButton(page)).toBeFocused();

    // A second visit: the selects keep working and Esc still closes the sheet.
    dialog = await openSheet(page);
    await dialog.getByRole('combobox', { name: 'Sort' }).click();
    await page.getByRole('option', { name: 'Newest First', exact: true }).click();
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});

test.describe('phone Filters sheet: controls change the list', () => {
  test('Sort switches to newest first and Clear puts it back', async ({ page, loginAsAdmin }) => {
    await seedMixed();
    await loginAsAdmin();
    const rows = profileRows(page);
    // "Waiting longest" is the default: lowest index (never contacted, created first) on top.
    await expect(rows.first()).toContainText('First New');
    await expect(rows.last()).toContainText('Last New');

    const dialog = await openSheet(page);
    // Waiting longest is the default, so there is nothing to clear yet.
    await expect(dialog.getByRole('button', { name: 'Clear' })).toBeDisabled();

    await dialog.getByRole('combobox', { name: 'Sort' }).click();
    await page.getByRole('option', { name: 'Newest First', exact: true }).click();
    await expect(rows.first()).toContainText('Last New');
    await expect(rows.last()).toContainText('First New');
    // A non-default sort is not a "filter" (no chip), but Clear becomes useful.
    await expect(activeFilters(page)).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Clear' })).toBeEnabled();

    await dialog.getByRole('button', { name: 'Clear' }).click();
    await expect(rows.first()).toContainText('First New');
    await expect(dialog.getByRole('combobox', { name: 'Sort' })).toHaveText('Waiting longest');
    await expect(dialog.getByRole('button', { name: 'Clear' })).toBeDisabled();

    // Closed again, the button reports no active filter: sort alone never counts as one.
    await dialog.getByRole('button', { name: 'Show 3 profiles' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(filtersButton(page)).toHaveAccessibleName('Filters');
  });

  test('Star Match Score filters the list, shows a chip and a badge, and the chip removes it', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMixed();
    await loginAsAdmin();
    const rows = profileRows(page);
    await expect(rows).toHaveCount(3);
    await expect(activeFilters(page)).toHaveCount(0);

    const dialog = await openSheet(page);
    await dialog.getByRole('combobox', { name: 'Star match score' }).click();
    await page.getByRole('option', { name: '8', exact: true }).click();
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('Middle Contacted');
    await expect(rows.last()).toContainText('Last New');
    await dialog.getByRole('button', { name: /^Show 2 profiles/ }).click();

    // One active filter: the button's name carries the count, the chip is removable.
    await expect(filtersButton(page)).toHaveAccessibleName('Filters, 1 active');
    await expect(filtersButton(page)).toContainText('1');
    await expect(activeFilters(page)).toBeVisible();
    await activeFilters(page).getByRole('button', { name: 'Remove filter Score 8' }).click();

    await expect(rows).toHaveCount(3);
    await expect(activeFilters(page)).toHaveCount(0);
    await expect(filtersButton(page)).toHaveAccessibleName('Filters');
  });

  test('the status chip and score combine, but only the score counts as a sheet filter', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMixed();
    await loginAsAdmin();
    const rows = profileRows(page);
    await expect(rows).toHaveCount(3);

    // Status is picked on the toolbar chip row, not in the sheet.
    await selectStatusFilter(page, 'All');
    await expect(rows).toHaveCount(4);
    await expect(filtersButton(page)).toHaveAccessibleName('Filters');
    await expect(activeFilters(page)).toHaveCount(0);

    const dialog = await openSheet(page);
    await dialog.getByRole('combobox', { name: 'Star match score' }).click();
    await page.getByRole('option', { name: '8', exact: true }).click();
    await expect(rows).toHaveCount(3);
    await dialog.getByRole('button', { name: /^Show \d+ profiles?$/ }).click();
    await expect(dialog).toHaveCount(0);

    // The badge and the removable chips count the score only; the status chip stays on the row.
    await expect(filtersButton(page)).toHaveAccessibleName('Filters, 1 active');
    const chips = activeFilters(page);
    await expect(chips.getByRole('button')).toHaveCount(1);
    await expect(statusChip(page, 'All')).toHaveAttribute('aria-pressed', 'true');

    await chips.getByRole('button', { name: 'Remove filter Score 8' }).click();
    // Only the score goes: the "All" status chip still shows all four.
    await expect(rows).toHaveCount(4);
    await expect(filtersButton(page)).toHaveAccessibleName('Filters');
    await expect(statusChip(page, 'All')).toHaveAttribute('aria-pressed', 'true');
  });

  test('Clear in the sheet resets sort and score but keeps the status chip and the search text', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMixed();
    await loginAsAdmin();
    const rows = profileRows(page);
    await expect(rows).toHaveCount(3);

    await selectStatusFilter(page, 'All');
    await expect(rows).toHaveCount(4);
    // Search is on the toolbar, not in the sheet; Clear must not wipe it. M1003 is "Done Accepted".
    const search = page.getByPlaceholder('Search name, full ID or phone');
    await search.fill('M1003');
    await expect(rows).toHaveCount(1);

    const dialog = await openSheet(page);
    await dialog.getByRole('combobox', { name: 'Sort' }).click();
    await page.getByRole('option', { name: 'Oldest First', exact: true }).click();
    await dialog.getByRole('combobox', { name: 'Star match score' }).click();
    await page.getByRole('option', { name: '8', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Clear' })).toBeEnabled();
    await dialog.getByRole('button', { name: 'Clear' }).click();
    await expect(dialog.getByRole('combobox', { name: 'Sort' })).toHaveText('Waiting longest');
    await expect(dialog.getByRole('combobox', { name: 'Star match score' })).toHaveText(
      'Star match score',
    );
    await expect(dialog.getByRole('button', { name: 'Clear' })).toBeDisabled();
    await dialog.getByRole('button', { name: /^Show \d+ profiles?$/ }).click();
    await expect(dialog).toHaveCount(0);

    await expect(statusChip(page, 'All')).toHaveAttribute('aria-pressed', 'true');
    await expect(search).toHaveValue('M1003');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Done Accepted');
  });

  test('chosen filters are still selected when the sheet is reopened', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMixed();
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(3);

    let dialog = await openSheet(page);
    await dialog.getByRole('combobox', { name: 'Sort' }).click();
    await page.getByRole('option', { name: 'Oldest First', exact: true }).click();
    await dialog.getByRole('combobox', { name: 'Star match score' }).click();
    await page.getByRole('option', { name: '6', exact: true }).click();
    await dialog.getByRole('button', { name: /^Show \d+ profiles?$/ }).click();
    await expect(dialog).toHaveCount(0);
    await expect(profileRows(page)).toHaveCount(1);

    dialog = await openSheet(page);
    await expect(dialog.getByRole('combobox', { name: 'Sort' })).toHaveText('Oldest First');
    await expect(dialog.getByRole('combobox', { name: 'Star match score' })).toHaveText('6');
    await expect(dialog.getByRole('button', { name: 'Clear' })).toBeEnabled();
  });
});

test.describe('phone "Show more"', () => {
  test('the list shows 12 rows and "Show more" appends the rest', async ({
    page,
    loginAsAdmin,
  }) => {
    // 14 profiles: the first 12 show, the last 2 come with "Show more".
    await seedProfiles(Array.from({ length: 14 }, (_, index) => makeProfile(index)));
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(12);
    await expect(profilesTotal(page)).toContainText('14');
    await expect(page.getByText(/Showing\s+12\s+of/)).toBeVisible();
    // No page numbers or page-size select any more.
    await expect(page.locator('nav[aria-label="pagination"]')).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: 'Profiles per page' })).toHaveCount(0);

    await showMoreButton(page).click();

    await expect(profileRows(page)).toHaveCount(14);
    await expect(profilesTotal(page)).toContainText('14');
    await expect(showMoreButton(page)).toHaveCount(0);
  });
});
