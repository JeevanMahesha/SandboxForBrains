import { PROFILE_STATUS } from '../src/app/constant/common.const';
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
test.describe('"Show more"', () => {
  test.describe('with 8 NEW and 6 ACCEPTED profiles', () => {
    test.beforeEach(async () => {
      // 14 profiles: 8 NEW and 6 ACCEPTED. Page size is 12; the default Active filter shows the 8 NEW.
      await seedProfiles(
        Array.from({ length: 14 }, (_, index) =>
          makeProfile(index, { profileStatusId: index < 8 ? 'NEW' : 'ACCEPTED' }),
        ),
      );
    });

    test('"Show more" appends the rest of the list below the first 12', async ({
      page,
      loginAsAdmin,
    }) => {
      await loginAsAdmin();
      await selectStatusFilter(page, 'All');

      await expect(profileRows(page)).toHaveCount(12);
      await expect(page.getByText(/Showing 12 of/)).toBeVisible();
      await expect(profilesTotal(page)).toHaveText(/^14 profiles$/);
      await expect(showMoreButton(page)).toHaveText('Show 2 more');

      await showMoreButton(page).click();

      // The 2 new rows are appended; the first 12 stay where they were.
      await expect(profileRows(page)).toHaveCount(14);
      await expect(profileRows(page).first()).toContainText('Seed Profile 01');
      await expect(profileRows(page).last()).toContainText('Seed Profile 14');
      await expect(profilesTotal(page)).toHaveText(/^14 profiles$/);
      await expect(page.getByText(/Showing/)).toHaveCount(0);
      await expect(showMoreButton(page)).toHaveCount(0);
    });

    test('"Show more" works using only the keyboard', async ({ page, loginAsAdmin }) => {
      await loginAsAdmin();
      await selectStatusFilter(page, 'All');
      await expect(profileRows(page)).toHaveCount(12);

      // Focus directly rather than tabbing through the whole toolbar first: that would make this
      // test break on any unrelated toolbar change. What matters is that the control itself is
      // reachable by keyboard and responds to Enter, not the page's full tab order.
      const more = showMoreButton(page);
      await more.focus();
      await expect(more).toBeFocused();
      await page.keyboard.press('Enter');

      await expect(profileRows(page)).toHaveCount(14);
      await expect(showMoreButton(page)).toHaveCount(0);
    });

    test('keeps Show more going when a status filter has more than one page', async ({
      page,
      loginAsAdmin,
    }) => {
      // Needs its own data: 8 NEW is too few. Replace the seeds with 30 ACCEPTED profiles.
      await seedProfiles(
        Array.from({ length: 30 }, (_, index) =>
          makeProfile(index + 100, { profileStatusId: 'ACCEPTED' }),
        ),
      );
      await loginAsAdmin();
      await selectStatusFilter(page, PROFILE_STATUS.ACCEPTED);

      await expect(profileRows(page)).toHaveCount(12);
      await expect(profilesTotal(page)).toHaveText(/^36 profiles$/);
      await showMoreButton(page).click();
      await expect(profileRows(page)).toHaveCount(24);
      await expect(showMoreButton(page)).toHaveText('Show 12 more');
      await showMoreButton(page).click();
      await expect(profileRows(page)).toHaveCount(36);
      await expect(showMoreButton(page)).toHaveCount(0);
    });
  });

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
