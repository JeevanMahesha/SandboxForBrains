import { makeProfile, seedProfiles } from './support/emulator';
import { expect, openProfileDrawer, profileRows, test } from './support/fixtures';

test.describe('star match score (card badge and drawer ring)', () => {
  test('a scored card exposes the score as a named image with its explanation', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'Scored Profile', starMatchScore: 8 })]);
    await loginAsAdmin();

    const badge = profileRows(page).first().getByRole('img', { name: 'Star match score 8 of 10' });
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText('8/10');
    // The tooltip's explanation must not be hover-only: it is the badge's accessible description.
    await expect(badge).toHaveAccessibleDescription(/Compatibility score between/);
  });

  test('an unscored card keeps the not-specified name', async ({ page, loginAsAdmin }) => {
    await seedProfiles([makeProfile(0, { name: 'Unscored Profile', starMatchScore: null })]);
    await loginAsAdmin();

    await expect(
      profileRows(page).first().getByRole('img', { name: 'Star match score not specified' }),
    ).toBeVisible();
  });

  test('the view drawer names its read-only score ring', async ({ page, loginAsAdmin }) => {
    await seedProfiles([makeProfile(0, { name: 'Drawer Profile', starMatchScore: 8 })]);
    await loginAsAdmin();

    await openProfileDrawer(page, 'View');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'View Profile' })).toBeVisible();
    await expect(dialog.getByRole('img', { name: 'Star match score 8 of 10' })).toBeVisible();
  });
});
