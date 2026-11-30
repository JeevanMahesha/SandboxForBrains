import { makeProfile, seedProfiles } from './support/emulator';
import { expect, pickOption, profileRows, profilesTotal, test } from './support/fixtures';

// The list keeps a cursor for every page it has visited (the last document of the page before it).
// Those cursors only mean something for the page size they were recorded with.
test.describe('page size and cached page cursors', () => {
  test('jumping to a page after changing the page size shows the right rows', async ({
    page,
    loginAsAdmin,
  }) => {
    // 60 profiles, newest first: "Seed Profile 60" is first and "Seed Profile 01" is last.
    await seedProfiles(Array.from({ length: 60 }, (_, index) => makeProfile(index)));
    await loginAsAdmin();
    await expect(profilesTotal(page)).toHaveText(/^60 profiles$/);

    const pagination = page.getByRole('navigation', { name: 'pagination' });
    // Visit pages 2 to 4 at 12 per page so the cursors for those pages are cached.
    for (const pageNumber of ['2', '3', '4']) {
      await pagination.getByText(pageNumber, { exact: true }).click();
      await expect(pagination.locator('[aria-current="page"]')).toHaveText(pageNumber);
    }

    // 24 per page starts again from page 1; 60 profiles are now 3 pages (24, 24, 12).
    await pickOption(page, 'hlm-numbered-pagination', '24');
    await expect(profileRows(page)).toHaveCount(24);
    await expect(pagination.locator('[aria-current="page"]')).toHaveText('1');

    // Page 3 must hold the last 12 profiles (12 down to 01). With the cursors left over from the
    // 12-per-page browsing it started after row 24 and showed rows 36 down to 13 instead.
    await pagination.getByText('3', { exact: true }).click();
    await expect(pagination.locator('[aria-current="page"]')).toHaveText('3');
    await expect(profileRows(page)).toHaveCount(12);
    await expect(profileRows(page).first()).toContainText('Seed Profile 12');
    await expect(profileRows(page).last()).toContainText('Seed Profile 01');
  });
});
