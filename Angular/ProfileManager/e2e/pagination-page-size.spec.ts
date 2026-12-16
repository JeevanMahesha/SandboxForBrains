import { makeProfile, seedProfiles } from './support/emulator';
import {
  expect,
  profileRows,
  profilesTotal,
  selectStatusFilter,
  showMoreButton,
  test,
} from './support/fixtures';

// The list has no pages or page-size select any more: "Show more" appends the next 12 rows below
// the ones shown, continuing from the last document of the rows already loaded. These tests make
// sure the appended rows continue exactly where the list stopped, whatever the filter or sort.
test.describe('"Show more" continues the list from where it stopped', () => {
  test('appends 12 rows at a time with no row skipped or repeated', async ({
    page,
    loginAsAdmin,
  }) => {
    // 60 profiles. Default "Waiting longest": "Seed Profile 01" is first, "Seed Profile 60" last.
    await seedProfiles(Array.from({ length: 60 }, (_, index) => makeProfile(index)));
    await loginAsAdmin();
    await expect(profilesTotal(page)).toHaveText(/^60 profiles$/);
    await expect(profileRows(page)).toHaveCount(12);
    await expect(profileRows(page).last()).toContainText('Seed Profile 12');

    for (const shown of [24, 36, 48]) {
      await showMoreButton(page).click();
      await expect(profileRows(page)).toHaveCount(shown);
      await expect(page.getByText(`Showing ${shown} of`)).toBeVisible();
      await expect(profilesTotal(page)).toHaveText(/^60 profiles$/);
      await expect(profileRows(page).last()).toContainText(
        `Seed Profile ${String(shown).padStart(2, '0')}`,
      );
    }

    // The last click has only 12 left and the button goes away.
    await expect(showMoreButton(page)).toHaveText('Show 12 more');
    await showMoreButton(page).click();
    await expect(profileRows(page)).toHaveCount(60);
    await expect(profileRows(page).last()).toContainText('Seed Profile 60');
    await expect(showMoreButton(page)).toHaveCount(0);

    // Every name appears exactly once, in order.
    const names = await profileRows(page).getByRole('heading', { level: 2 }).allTextContents();
    const trimmed = names.map((name) => name.trim());
    expect(trimmed).toEqual(
      Array.from(
        { length: 60 },
        (_, index) => `Seed Profile ${String(index + 1).padStart(2, '0')}`,
      ),
    );
  });

  test('changing the sort order after "Show more" starts again from the top', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles(Array.from({ length: 30 }, (_, index) => makeProfile(index)));
    await loginAsAdmin();
    await selectStatusFilter(page, 'All');
    await showMoreButton(page).click();
    await expect(profileRows(page)).toHaveCount(24);

    await page.getByRole('combobox', { name: 'Sort order' }).click();
    await page.getByRole('option', { name: 'Newest First', exact: true }).click();

    // Back to one page of the new order; "Show more" must continue from ITS last row, not from
    // the position the old order had reached.
    await expect(profileRows(page)).toHaveCount(12);
    await expect(profileRows(page).first()).toContainText('Seed Profile 30');
    await expect(profileRows(page).last()).toContainText('Seed Profile 19');
    await showMoreButton(page).click();
    await expect(profileRows(page)).toHaveCount(24);
    await expect(profileRows(page).last()).toContainText('Seed Profile 07');
  });
});
