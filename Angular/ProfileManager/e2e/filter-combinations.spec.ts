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

test.describe('sort order, show more and clear filters', () => {
  test('toggles sort order and re-sorts the list', async ({ page, loginAsAdmin }) => {
    await seedProfiles([
      makeProfile(0, { name: 'Alice Oldest' }),
      makeProfile(1, { name: 'Bob Middle' }),
      makeProfile(2, { name: 'Carol Newest' }),
    ]);
    await loginAsAdmin();

    const rows = profileRows(page);
    const sortOrder = page.getByRole('combobox', { name: 'Sort order' });
    // Default order is "Waiting longest": never contacted / contacted longest ago first. The seeds
    // were all last contacted when they were created, so the lowest index waits longest.
    await expect(rows).toHaveCount(3);
    await expect(sortOrder).toHaveText('Waiting longest');
    await expect(rows.nth(0)).toContainText('Alice Oldest');
    await expect(rows.nth(1)).toContainText('Bob Middle');
    await expect(rows.nth(2)).toContainText('Carol Newest');

    await sortOrder.click();
    await page.getByRole('option', { name: 'Newest First', exact: true }).click();

    await expect(sortOrder).toHaveText('Newest First');
    await expect(rows.nth(0)).toContainText('Carol Newest');
    await expect(rows.nth(1)).toContainText('Bob Middle');
    await expect(rows.nth(2)).toContainText('Alice Oldest');

    await sortOrder.click();
    await page.getByRole('option', { name: 'Oldest First', exact: true }).click();

    await expect(sortOrder).toHaveText('Oldest First');
    await expect(rows.nth(0)).toContainText('Alice Oldest');
    await expect(rows.nth(1)).toContainText('Bob Middle');
    await expect(rows.nth(2)).toContainText('Carol Newest');
  });

  test('"Show more" appends the next rows and the button goes away at the end', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles(Array.from({ length: 15 }, (_, index) => makeProfile(index)));
    await loginAsAdmin();

    await expect(profileRows(page)).toHaveCount(12);
    await expect(profilesTotal(page)).toHaveText(/^15 profiles$/);
    await expect(page.getByText(/Showing 12 of/)).toBeVisible();

    await expect(showMoreButton(page)).toHaveText('Show 3 more');
    await showMoreButton(page).click();

    await expect(profileRows(page)).toHaveCount(15);
    await expect(profilesTotal(page)).toHaveText(/^15 profiles$/);
    await expect(page.getByText(/Showing/)).toHaveCount(0);
    await expect(showMoreButton(page)).toHaveCount(0);
  });

  test('"Clear" resets an active filter back to the default (Active) view', async ({
    page,
    loginAsAdmin,
  }) => {
    // 14 profiles: 8 NEW and 6 ACCEPTED. The default "Active" filter shows only the 8 NEW.
    await seedProfiles(
      Array.from({ length: 14 }, (_, index) =>
        makeProfile(index, { profileStatusId: index < 8 ? 'NEW' : 'ACCEPTED' }),
      ),
    );
    await loginAsAdmin();

    const clearButton = page.getByRole('button', { name: 'Clear', exact: true });
    await expect(profileRows(page)).toHaveCount(8);
    await expect(statusChip(page, 'Active')).toHaveAttribute('aria-pressed', 'true');
    await expect(clearButton).toBeDisabled();

    await selectStatusFilter(page, PROFILE_STATUS.ACCEPTED);
    await expect(statusChip(page, PROFILE_STATUS.ACCEPTED)).toHaveAttribute('aria-pressed', 'true');

    await expect(profileRows(page)).toHaveCount(6);
    await expect(clearButton).toBeEnabled();

    await clearButton.click();

    await expect(profileRows(page)).toHaveCount(8);
    await expect(profilesTotal(page)).toHaveText(/^8 profiles$/);
    await expect(clearButton).toBeDisabled();
    await expect(statusChip(page, 'Active')).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('combined filters', () => {
  test('narrows to the intersection of a status filter and a star-match filter', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([
      makeProfile(0, { name: 'New Six', profileStatusId: 'NEW', starMatchScore: 6 }),
      makeProfile(1, { name: 'New Eight', profileStatusId: 'NEW', starMatchScore: 8 }),
      makeProfile(2, { name: 'Accepted Six', profileStatusId: 'ACCEPTED', starMatchScore: 6 }),
      makeProfile(3, { name: 'Accepted Eight', profileStatusId: 'ACCEPTED', starMatchScore: 8 }),
    ]);
    await loginAsAdmin();
    // Default "Active" hides the two Accepted profiles.
    await expect(profileRows(page)).toHaveCount(2);

    await selectStatusFilter(page, PROFILE_STATUS.ACCEPTED);
    await expect(profileRows(page)).toHaveCount(2);

    const starMatch = page.getByRole('combobox', { name: 'Star match score' });
    await expect(starMatch).toHaveText('Star match score');
    await starMatch.click();
    await page.getByRole('option', { name: '6', exact: true }).click();

    await expect(profileRows(page)).toHaveCount(1);
    await expect(profileRows(page).first()).toContainText('Accepted Six');
    await expect(profilesTotal(page)).toHaveText(/^1 profile$/);

    // "Any score" clears only this filter: the status filter stays active.
    await starMatch.click();
    await page.getByRole('option', { name: 'Any score', exact: true }).click();
    await expect(profileRows(page)).toHaveCount(2);
    await expect(statusChip(page, PROFILE_STATUS.ACCEPTED)).toHaveAttribute('aria-pressed', 'true');
    await expect(starMatch).toHaveText('Star match score');
  });
});
