import type { Locator, Page } from '@playwright/test';
import { makeProfile, readStoredProfiles, seedProfiles } from './support/emulator';
import {
  expect,
  profileRows,
  profilesTotal,
  selectStatusFilter,
  showMoreButton,
  test,
} from './support/fixtures';

/** How long a delete stays undoable (ProfilesService.DELETE_UNDO_MS). */
const UNDO_WINDOW_MS = 6000;
/** How long a deleted card plays its collapse animation (ProfilesService.DELETE_COLLAPSE_MS). */
const COLLAPSE_MS = 300;

const storedCount = async () => (await readStoredProfiles()).length;

/** The strip a card shows while its delete is waiting for the undo window to end. */
const pendingStrip = (card: Locator) => card.locator('[data-pending-delete]');

/** Presses Delete on a card: the button on desktop, the "More actions" menu on a phone. */
async function pressDelete(page: Page, card: Locator, name: string, phone = false): Promise<void> {
  if (phone) {
    await card.getByRole('button', { name: `More actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
  } else {
    await card.getByRole('button', { name: `Delete ${name}`, exact: true }).click();
  }
}

/**
 * The real delete runs after the undo window, and the card then plays its collapse animation. Both
 * wait on the (fake) page clock: move it past the window, wait for the stored document to go, then
 * move it past the collapse.
 */
async function letDeleteFinish(page: Page, expectedStored: number): Promise<void> {
  await page.clock.fastForward(UNDO_WINDOW_MS + 500);
  await expect.poll(storedCount).toBe(expectedStored);
  await page.clock.fastForward(COLLAPSE_MS + 500);
}

test.describe('delete profile', () => {
  test('there is no confirmation dialog: the card goes pending at once and is really deleted after the undo window', async ({
    page,
    loginAsAdmin,
  }) => {
    await page.clock.install();
    await seedProfiles([makeProfile(0)]);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(1);

    await pressDelete(page, profileRows(page).first(), 'Seed Profile 01');

    // No dialog. The card stays, dimmed, with a countdown and its own Undo; nothing is deleted yet.
    await expect(page.locator('app-confirm-dialog')).toHaveCount(0);
    const card = profileRows(page).first();
    const strip = pendingStrip(card);
    await expect(strip).toContainText(/Deleting in [1-6]s/);
    await expect(
      strip.getByRole('button', { name: 'Undo delete of Seed Profile 01' }),
    ).toBeVisible();
    await expect(card).toHaveClass(/(^|\s)pending(\s|$)/);
    await expect(card.getByRole('heading', { name: 'Seed Profile 01' })).toHaveClass(
      /line-through/,
    );
    // The rest of the card cannot be used while it waits.
    await expect(card.locator('div.contents')).toHaveAttribute('inert', '');
    await expect(profilesTotal(page)).toHaveText(/^1 profile$/);
    // No toast: the card itself is the notice, announced to screen readers by its live region.
    await expect(page.getByText('Deleted Seed Profile 01 (M1000)')).toHaveCount(0);
    await expect(strip.getByRole('status')).toHaveText(/Deleting Seed Profile 01 in 6 seconds/);
    expect(await storedCount()).toBe(1);

    // The seconds count down with the (fake) clock.
    await page.clock.fastForward(3000);
    await expect(strip).toContainText(/Deleting in [1-3]s/);

    await letDeleteFinish(page, 0);
    await expect(profileRows(page)).toHaveCount(0);
    await expect(profilesTotal(page)).toHaveText(/^0 profiles$/);
  });

  test('on a phone the card keeps the same pending strip', async ({ page, loginAsAdmin }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.install();
    await seedProfiles([makeProfile(0)]);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(1);

    await pressDelete(page, profileRows(page).first(), 'Seed Profile 01', true);

    const strip = pendingStrip(profileRows(page).first());
    await expect(strip).toContainText(/Deleting in [1-6]s/);
    await expect(
      strip.getByRole('button', { name: 'Undo delete of Seed Profile 01' }),
    ).toBeVisible();
    expect(await storedCount()).toBe(1);

    await letDeleteFinish(page, 0);
    await expect(profileRows(page)).toHaveCount(0);
  });

  test('Undo on the card brings the profile back and it is never deleted', async ({
    page,
    loginAsAdmin,
  }) => {
    await page.clock.install();
    await seedProfiles([makeProfile(0)]);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(1);

    await pressDelete(page, profileRows(page).first(), 'Seed Profile 01');
    await pendingStrip(profileRows(page).first())
      .getByRole('button', { name: 'Undo delete of Seed Profile 01' })
      .click();

    // Back to a normal card, with the "restored" message.
    await expect(pendingStrip(profileRows(page).first())).toHaveCount(0);
    await expect(profileRows(page).first()).not.toHaveClass(/(^|\s)pending(\s|$)/);
    await expect(
      profileRows(page).first().getByRole('button', { name: 'View Seed Profile 01' }),
    ).toBeVisible();
    await expect(page.getByText('Profile restored')).toBeVisible();
    await expect(page.getByText('Deleted Seed Profile 01 (M1000)')).toHaveCount(0);
    await expect(profilesTotal(page)).toHaveText(/^1 profile$/);

    // Well past the window: the cancelled delete must not run.
    await page.clock.fastForward(UNDO_WINDOW_MS * 2);
    await expect(profileRows(page)).toHaveCount(1);
    expect(await storedCount()).toBe(1);
  });

  test('keyboard: pressing Delete moves focus to the card Undo button', async ({
    page,
    loginAsAdmin,
  }) => {
    await page.clock.install();
    await seedProfiles([makeProfile(0)]);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(1);

    const deleteButton = profileRows(page)
      .first()
      .getByRole('button', { name: 'Delete Seed Profile 01', exact: true });
    await deleteButton.focus();
    await page.keyboard.press('Enter');

    await expect(
      pendingStrip(profileRows(page).first()).getByRole('button', {
        name: 'Undo delete of Seed Profile 01',
      }),
    ).toBeFocused();
    // Enter on the focused Undo restores the card.
    await page.keyboard.press('Enter');
    await expect(pendingStrip(profileRows(page).first())).toHaveCount(0);
  });

  test('two pending deletes run on their own timers and one can be undone', async ({
    page,
    loginAsAdmin,
  }) => {
    await page.clock.install();
    await seedProfiles([makeProfile(0), makeProfile(1), makeProfile(2)]);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(3);

    // Waiting longest first, so the rows are 01, 02, 03. Delete 03, then 02.
    for (const name of ['Seed Profile 03', 'Seed Profile 02']) {
      await pressDelete(page, profileRows(page).filter({ hasText: name }), name);
      await expect(pendingStrip(profileRows(page).filter({ hasText: name }))).toHaveCount(1);
    }
    await expect(profilesTotal(page)).toHaveText(/^3 profiles$/);

    // Undo only 03 from its card.
    await pendingStrip(profileRows(page).filter({ hasText: 'Seed Profile 03' }))
      .getByRole('button', { name: 'Undo delete of Seed Profile 03' })
      .click();
    await letDeleteFinish(page, 2);

    await expect(profileRows(page)).toHaveCount(2);
    await expect(profileRows(page).filter({ hasText: 'Seed Profile 03' })).toHaveCount(1);
    await expect(profileRows(page).filter({ hasText: 'Seed Profile 01' })).toHaveCount(1);
    await expect(profileRows(page).filter({ hasText: 'Seed Profile 02' })).toHaveCount(0);
    await expect(profilesTotal(page)).toHaveText(/^2 profiles$/);
  });

  test('signing out inside the undo window does not delete the profile', async ({
    page,
    loginAsAdmin,
  }) => {
    await page.clock.install();
    await seedProfiles([makeProfile(0)]);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(1);

    await pressDelete(page, profileRows(page).first(), 'Seed Profile 01');
    await expect(pendingStrip(profileRows(page).first())).toHaveCount(1);

    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Log Out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    // The pending delete is dropped with the session: it must never run.
    await page.clock.fastForward(UNDO_WINDOW_MS * 2);
    expect(await storedCount()).toBe(1);
  });

  test('a pending delete follows the filter, still completes, and then disappears', async ({
    page,
    loginAsAdmin,
  }) => {
    await page.clock.install();
    await seedProfiles([
      makeProfile(0, { name: 'Keep Me', profileStatusId: 'ACCEPTED' }),
      makeProfile(1, { name: 'Delete Me', profileStatusId: 'NEW' }),
    ]);
    await loginAsAdmin();
    // The default Active filter hides the Accepted profile.
    await expect(profileRows(page)).toHaveCount(1);

    await pressDelete(page, profileRows(page).filter({ hasText: 'Delete Me' }), 'Delete Me');
    await expect(pendingStrip(profileRows(page).filter({ hasText: 'Delete Me' }))).toHaveCount(1);

    // It is still stored, so under the filter that matches it the card is still listed (pending).
    await selectStatusFilter(page, 'New');
    await expect(profileRows(page)).toHaveCount(1);
    await expect(pendingStrip(profileRows(page).first())).toHaveCount(1);

    await letDeleteFinish(page, 1);
    await expect(profileRows(page)).toHaveCount(0);
    await expect(profilesTotal(page)).toHaveText(/^0 profiles$/);

    await selectStatusFilter(page, 'All');
    await expect(profileRows(page)).toHaveCount(1);
    await expect(profileRows(page).first()).toContainText('Keep Me');
    await expect(profilesTotal(page)).toHaveText(/^1 profile$/);
  });

  test('deleting the last row after "Show more" keeps the list consistent once it is gone', async ({
    page,
    loginAsAdmin,
  }) => {
    await page.clock.install();
    // 13 profiles with 12 shown at first: "Show more" appends exactly one row.
    await seedProfiles(Array.from({ length: 13 }, (_, index) => makeProfile(index)));
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(12);

    await expect(showMoreButton(page)).toHaveText('Show 1 more');
    await showMoreButton(page).click();
    await expect(profileRows(page)).toHaveCount(13);
    await expect(showMoreButton(page)).toHaveCount(0);

    await pressDelete(page, profileRows(page).last(), 'Seed Profile 13');

    // The card stays, pending, and still counts in the total.
    await expect(pendingStrip(profileRows(page).last())).toHaveCount(1);
    await expect(profilesTotal(page)).toHaveText(/^13 profiles$/);
    await expect(profileRows(page)).toHaveCount(13);

    // Once the card has gone the other 12 remain, with nothing left to show.
    await letDeleteFinish(page, 12);
    await expect(profilesTotal(page)).toHaveText(/^12 profiles$/);
    await expect(profileRows(page)).toHaveCount(12);
    await expect(profileRows(page).last()).toContainText('Seed Profile 12');
    await expect(showMoreButton(page)).toHaveCount(0);
  });

  test('deleting a row from the first batch moves the rest up and Show more continues after the last shown row', async ({
    page,
    loginAsAdmin,
  }) => {
    await page.clock.install();
    // 14 profiles: 12 shown, 2 behind "Show more".
    await seedProfiles(Array.from({ length: 14 }, (_, index) => makeProfile(index)));
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(12);
    await expect(showMoreButton(page)).toHaveText('Show 2 more');

    await pressDelete(page, profileRows(page).first(), 'Seed Profile 01');
    await expect(profilesTotal(page)).toHaveText(/^14 profiles$/);

    await letDeleteFinish(page, 13);
    // The row is dropped locally (the list is not re-read): the 11 rows after it moved up, 2 are
    // still behind the button, and the total is 13.
    await expect(profilesTotal(page)).toHaveText(/^13 profiles$/);
    await expect(profileRows(page)).toHaveCount(11);
    await expect(profileRows(page).first()).toContainText('Seed Profile 02');
    await expect(showMoreButton(page)).toHaveText('Show 2 more');

    await showMoreButton(page).click();
    await expect(profileRows(page)).toHaveCount(13);
    await expect(profileRows(page).last()).toContainText('Seed Profile 14');
    await expect(showMoreButton(page)).toHaveCount(0);
  });
});
