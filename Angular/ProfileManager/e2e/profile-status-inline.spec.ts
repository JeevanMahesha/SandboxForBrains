import { PROFILE_STATUS_COUNT } from './support/constants';
import type { Page } from '@playwright/test';
import { PROFILE_STATUS } from '../src/app/constant/common.const';
import {
  deleteAllProfileDocs,
  makeProfile,
  seedProfiles,
  storedProfileStatus,
} from './support/emulator';
import {
  expect,
  openProfileDrawer,
  profileRows,
  selectStatusFilter,
  test,
} from './support/fixtures';

const trigger = (scope: Page | ReturnType<Page['locator']>, current: string) =>
  scope.getByRole('button', { name: `Change status, currently ${current}` });

test.describe('inline status change (desktop)', () => {
  test('picks a status from the pill menu, persists it and offers Undo', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'Status Subject', profileStatusId: 'NEW' })]);
    await loginAsAdmin();

    const row = profileRows(page).first();
    await expect(trigger(row, 'New')).toHaveAttribute('aria-haspopup', 'menu');
    await trigger(row, 'New').click();

    // Every status is listed, the current one is marked.
    await expect(page.getByRole('menuitem')).toHaveCount(PROFILE_STATUS_COUNT);
    await expect(page.getByRole('menuitem', { name: 'New' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await page.getByRole('menuitem', { name: 'Accepted' }).click();

    await expect(trigger(row, 'Accepted')).toBeVisible();
    await expect(page.getByText('Status changed to Accepted')).toBeVisible();
    // Picking a status must not have opened the view drawer.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => storedProfileStatus('Status Subject')).toBe('ACCEPTED');
    // Focus goes back to the trigger when the menu closes.
    await expect(trigger(row, 'Accepted')).toBeFocused();

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(trigger(row, 'New')).toBeVisible();
    await expect.poll(() => storedProfileStatus('Status Subject')).toBe('NEW');

    await page.reload();
    await expect(trigger(profileRows(page).first(), 'New')).toBeVisible();
  });

  test('picking the current status writes nothing and shows no toast', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { profileStatusId: 'NEW' })]);
    await loginAsAdmin();

    await trigger(profileRows(page).first(), 'New').click();
    await page.getByRole('menuitem', { name: 'New' }).click();
    await expect(page.getByRole('menuitem')).toHaveCount(0);
    await expect(page.getByText(/Status changed to/)).toHaveCount(0);
  });

  test('works with the keyboard only', async ({ page, loginAsAdmin }) => {
    await seedProfiles([makeProfile(0, { name: 'Keyboard Subject', profileStatusId: 'NEW' })]);
    await loginAsAdmin();

    const row = profileRows(page).first();
    await trigger(row, 'New').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    // Esc closes without a change and returns focus to the trigger.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(trigger(row, 'New')).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    // The menu lists the statuses in PROFILE_STATUS order and focuses the first one (New), so two
    // arrow-downs land on the third status. Assert exactly that one, not just "something else".
    const [, , thirdId] = Object.keys(PROFILE_STATUS) as (keyof typeof PROFILE_STATUS)[];
    const thirdLabel = PROFILE_STATUS[thirdId];
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByText(`Status changed to ${thirdLabel}`)).toBeVisible();
    await expect(trigger(row, thirdLabel)).toBeVisible();
    await expect.poll(() => storedProfileStatus('Keyboard Subject')).toBe(thirdId);
    // Keyboard activation on the pill must not open the drawer either.
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('rejected card stays in place until reload, then leaves the Active list (D5)', async ({
    page,
    loginAsAdmin,
  }) => {
    // Waiting longest first: index 0 (contacted least recently) is on top.
    await seedProfiles([
      makeProfile(0, { name: 'Oldest' }),
      makeProfile(1, { name: 'Middle' }),
      makeProfile(2, { name: 'Newest' }),
    ]);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(3);
    await expect(profileRows(page).first()).toContainText('Oldest');

    await trigger(profileRows(page).first(), 'New').click();
    await page.getByRole('menuitem', { name: 'Rejected' }).click();
    await expect(trigger(profileRows(page).first(), 'Rejected')).toBeVisible();
    await expect(profileRows(page).first()).toContainText('Oldest');
    await expect.poll(() => storedProfileStatus('Oldest')).toBe('REJECTED');

    // After a reload the default Active list no longer holds it...
    await page.reload();
    await expect(profileRows(page)).toHaveCount(2);
    await expect(profileRows(page).filter({ hasText: 'Oldest' })).toHaveCount(0);

    // ...and under "All" rejected profiles always sort to the end.
    await selectStatusFilter(page, 'All');
    await expect(profileRows(page)).toHaveCount(3);
    await expect(profileRows(page).last()).toContainText('Oldest');
    await expect(trigger(profileRows(page).last(), 'Rejected')).toBeVisible();
  });

  test('a card hidden by the active status filter stays visible until the filter changes', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([
      makeProfile(0, { name: 'Accepted One', profileStatusId: 'ACCEPTED' }),
      makeProfile(1, { name: 'Other New', profileStatusId: 'NEW' }),
    ]);
    await loginAsAdmin();

    await selectStatusFilter(page, 'Accepted');
    await expect(profileRows(page)).toHaveCount(1);

    await trigger(profileRows(page).first(), 'Accepted').click();
    await page.getByRole('menuitem', { name: 'New' }).click();
    await expect(trigger(profileRows(page).first(), 'New')).toBeVisible();
    await expect(profileRows(page)).toHaveCount(1);
    await expect(profileRows(page).first()).toContainText('Accepted One');
  });

  test('rolls the pill back and shows an error toast when the write fails', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'Doomed', profileStatusId: 'NEW' })]);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(1);

    // The row stays on screen but its document is gone, so the server rejects the update (NOT_FOUND).
    await deleteAllProfileDocs();

    await trigger(profileRows(page).first(), 'New').click();
    await page.getByRole('menuitem', { name: 'Accepted' }).click();

    await expect(page.getByText('Failed to update status')).toBeVisible();
    await expect(trigger(profileRows(page).first(), 'New')).toBeVisible();
    await expect(trigger(profileRows(page).first(), 'New')).toBeEnabled();
    await expect(page.getByText(/Status changed to/)).toHaveCount(0);
  });

  test('the view drawer header has the same menu and keeps the list in sync', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'Drawer Subject', profileStatusId: 'NEW' })]);
    await loginAsAdmin();

    await openProfileDrawer(page, 'View');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'View Profile' })).toBeVisible();

    await trigger(dialog, 'New').click();
    await page.getByRole('menuitem', { name: 'Contacted' }).click();
    await expect(trigger(dialog, 'Contacted')).toBeVisible();
    await expect.poll(() => storedProfileStatus('Drawer Subject')).toBe('CONTACTED');

    // Edit mode keeps the plain badge: its status is part of the form being edited.
    await dialog.getByRole('button', { name: 'Edit' }).first().click();
    await expect(dialog.getByRole('heading', { name: 'Edit Profile' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Change status/ })).toHaveCount(0);
  });
});

test.describe('inline status change (mobile bottom sheet)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('opens a bottom sheet, picks a status, keeps the drawer closed, and Undo restores', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'Mobile Status', profileStatusId: 'NEW' })]);
    await loginAsAdmin();

    const card = page.getByTestId('profile-card').first();
    const pill = trigger(card, 'New');
    await expect(pill).toHaveAttribute('aria-haspopup', 'dialog');

    await pill.click();
    const sheet = page.getByRole('dialog', { name: 'Change status' });
    await expect(sheet.getByRole('heading', { name: 'Change status' })).toBeVisible();
    // Rows are at least 44px tall.
    const rowBox = await sheet.getByRole('button', { name: 'Accepted' }).boundingBox();
    expect(rowBox!.height).toBeGreaterThanOrEqual(44);
    await sheet.getByRole('button', { name: 'Accepted' }).click();

    await expect(sheet).toHaveCount(0);
    await expect(trigger(card, 'Accepted')).toBeVisible();
    await expect(page.getByText('Status changed to Accepted')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => storedProfileStatus('Mobile Status')).toBe('ACCEPTED');

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(trigger(card, 'New')).toBeVisible();
    await expect.poll(() => storedProfileStatus('Mobile Status')).toBe('NEW');
  });

  test('View, Edit and Delete are visible, finger-sized buttons on the phone card', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'Tap Targets' })]);
    await loginAsAdmin();

    const card = page.getByTestId('profile-card').first();
    await expect(card.getByRole('button', { name: 'More actions' })).toHaveCount(0);
    // All three are at least 44px tall on a phone.
    for (const name of ['View Tap Targets', 'Edit Tap Targets', 'Delete Tap Targets']) {
      const control = card.getByRole('button', { name, exact: true });
      await expect(control).toBeVisible();
      const box = (await control.boundingBox())!;
      expect(box.width, name).toBeGreaterThanOrEqual(44);
      expect(box.height, name).toBeGreaterThanOrEqual(44);
    }

    const view = card.getByRole('button', { name: 'View Tap Targets', exact: true });
    await view.click();
    await expect(
      page.getByRole('dialog').getByRole('heading', { name: 'View Profile' }),
    ).toBeVisible();
  });
});
