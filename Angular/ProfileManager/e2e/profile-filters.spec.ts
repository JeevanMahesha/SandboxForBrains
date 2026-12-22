import { PROFILE_STATUS } from '../src/app/constant/common.const';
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

test.describe('filtering by status', () => {
  test.beforeEach(async () => {
    // 14 profiles: 8 NEW and 6 ACCEPTED. Page size is 12; the default Active filter shows the 8 NEW.
    await seedProfiles(
      Array.from({ length: 14 }, (_, index) =>
        makeProfile(index, { profileStatusId: index < 8 ? 'NEW' : 'ACCEPTED' }),
      ),
    );
  });

  test('shows only active profiles by default and "All" reveals the rest', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();

    // Default "Active": the 8 NEW profiles; the 6 ACCEPTED ones are hidden.
    await expect(statusChip(page, 'Active')).toHaveAttribute('aria-pressed', 'true');
    await expect(profileRows(page)).toHaveCount(8);
    await expect(profilesTotal(page)).toHaveText(/^8 profiles$/);
    await expect(showMoreButton(page)).toHaveCount(0);

    await selectStatusFilter(page, 'All');
    await expect(profileRows(page)).toHaveCount(12);
    await expect(profilesTotal(page)).toHaveText(/^14 profiles$/);
  });

  test('filters by profile status', async ({ page, loginAsAdmin }) => {
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(8);

    await selectStatusFilter(page, PROFILE_STATUS.ACCEPTED);

    await expect(profileRows(page)).toHaveCount(6);
    await expect(profilesTotal(page)).toHaveText(/^6 profiles$/);
    for (const row of await profileRows(page).all()) {
      await expect(row).toContainText(PROFILE_STATUS.ACCEPTED);
    }
  });

  test('a slow response for an earlier filter does not overwrite the newer filter results', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();
    await expect(profilesTotal(page)).toHaveText(/^8 profiles$/);

    // Hold back the page query made for the "New" filter so its response arrives after the user
    // has already moved on to "Accepted". Only that page query contains "NEW": the status-count
    // aggregations are left alone.
    const isNewPageQuery = (url: string, body: string | null) =>
      /:runQuery/.test(url) && (body ?? '').includes('"NEW"');
    await page.route(/:runQuery/, async (route) => {
      const request = route.request();
      if (isNewPageQuery(request.url(), request.postData())) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
      }
      await route.continue();
    });
    const slowQueryDone = page.waitForResponse((response) =>
      isNewPageQuery(response.url(), response.request().postData()),
    );

    await selectStatusFilter(page, PROFILE_STATUS.NEW);
    await selectStatusFilter(page, PROFILE_STATUS.ACCEPTED);
    await expect(profilesTotal(page)).toHaveText(/^6 profiles$/);
    await expect(profileRows(page)).toHaveCount(6);

    // Let the superseded "New" page land, then give the app a moment to (wrongly) apply it.
    await slowQueryDone;
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
    await expect(profilesTotal(page)).toHaveText(/^6 profiles$/);
    await expect(profileRows(page)).toHaveCount(6);
    for (const row of await profileRows(page).all()) {
      await expect(row).toContainText(PROFILE_STATUS.ACCEPTED);
    }
  });
});

test.describe('profile list ordering', () => {
  test('always sorts rejected profiles to the end, regardless of date', async ({
    page,
    loginAsAdmin,
  }) => {
    // Rejected is seeded as the profile that has waited longest, so the default "Waiting longest"
    // sort would put it first; the app's sortWithRejectedLast rule must push it to the end.
    await seedProfiles([
      makeProfile(0, { name: 'Oldest Rejected', profileStatusId: 'REJECTED' }),
      makeProfile(1, { name: 'Middle New' }),
      makeProfile(2, { name: 'Newest Accepted', profileStatusId: 'ACCEPTED' }),
    ]);
    await loginAsAdmin();

    // The default Active filter hides both finished profiles.
    await expect(profileRows(page)).toHaveCount(1);
    await expect(profileRows(page).first()).toContainText('Middle New');

    await selectStatusFilter(page, 'All');
    const rows = profileRows(page);
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('Middle New');
    await expect(rows.nth(1)).toContainText('Newest Accepted');
    await expect(rows.nth(2)).toContainText('Oldest Rejected');
  });
});
