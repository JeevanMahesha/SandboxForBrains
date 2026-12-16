import { ARIES_LABEL } from './support/constants';
import type { Page } from '@playwright/test';
import { PROFILE_STATUS } from '../src/app/constant/common.const';
import { makeProfile, readStoredProfiles, seedProfiles } from './support/emulator';
import {
  expect,
  fillWizardProfile,
  openNewProfileWizard,
  pickOption,
  profileRows,
  profilesTotal,
  selectStatusFilter,
  showMoreButton,
  test,
} from './support/fixtures';

/** How long a confirmed delete stays undoable (ProfilesService.DELETE_UNDO_MS). */
const UNDO_WINDOW_MS = 6000;

/**
 * Counts the Firestore requests the app sends. Firestore Lite talks REST, so a page of results is
 * one `:runQuery` and a total is one `:runAggregationQuery`. `docs` is the number of documents the
 * `:runQuery` responses carried, i.e. what the app actually downloaded and was billed to read.
 */
function trackFirestore(page: Page) {
  const stats = { queries: 0, aggregations: 0, docs: 0 };
  page.on('request', (request) => {
    if (request.method() !== 'POST') return;
    if (/:runAggregationQuery/.test(request.url())) stats.aggregations++;
    else if (/:runQuery/.test(request.url())) stats.queries++;
  });
  page.on('response', async (response) => {
    if (!/:runQuery/.test(response.url())) return;
    try {
      const body = (await response.json()) as { document?: unknown }[];
      stats.docs += body.filter((entry) => entry.document).length;
    } catch {
      // A response that is not JSON is not a result page.
    }
  });
  return {
    stats,
    reset() {
      stats.queries = 0;
      stats.aggregations = 0;
      stats.docs = 0;
    },
    /** Waits until the page has gone quiet, so the counters are final. */
    async settle() {
      await page.waitForLoadState('networkidle');
    },
  };
}

const searchBox = (page: Page) => page.getByPlaceholder('Search name, full ID or phone');

/**
 * The status chips show one count per status. They are read on the first load, when the star-match
 * filter changes and after a write that can move a profile between statuses (see ProfilesService),
 * but NOT when the search, status or sort changes: those do not change the counts.
 */
const STATUS_COUNTS = 9;

const seedMany = (count: number) =>
  seedProfiles(Array.from({ length: count }, (_, index) => makeProfile(index)));

test.describe('Firestore requests', () => {
  test('a search sends one query per searched field and no total count', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMany(3);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(3);
    const requests = trackFirestore(page);
    await requests.settle();
    requests.reset();

    await searchBox(page).fill('M1001');
    await expect(profileRows(page)).toHaveCount(1);
    await expect(profilesTotal(page)).toHaveText(/^1 profile$/);
    await requests.settle();

    // The ID, phone and name-prefix queries, each once. The total is the number of hits, and the
    // chip counts do not depend on the search, so there is no aggregation at all.
    expect(requests.stats.queries).toBe(3);
    expect(requests.stats.aggregations).toBe(0);
  });

  test('the first load reads one page, one total and one count per status', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMany(30);
    const requests = trackFirestore(page);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(12);
    await expect(profilesTotal(page)).toHaveText(/^30 profiles$/);
    await requests.settle();

    expect(requests.stats.queries).toBe(1);
    expect(requests.stats.aggregations).toBe(1 + STATUS_COUNTS);
    // Only the 12 rows shown are downloaded, not the whole list.
    expect(requests.stats.docs).toBe(12);
  });

  test('changing the status filter sends one page query and one total, no status counts', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMany(30);
    await loginAsAdmin();
    await expect(profilesTotal(page)).toHaveText(/^30 profiles$/);
    const requests = trackFirestore(page);
    await requests.settle();
    requests.reset();

    await selectStatusFilter(page, PROFILE_STATUS.NEW);
    await expect(profilesTotal(page)).toHaveText(/^30 profiles$/);
    await requests.settle();

    expect(requests.stats.queries).toBe(1);
    expect(requests.stats.aggregations).toBe(1);
  });

  test('"Show more" sends one page query, no aggregation, and reads only the new rows', async ({
    page,
    loginAsAdmin,
  }) => {
    // 60 profiles; "Waiting longest" shows 01..12 first.
    await seedMany(60);
    const requests = trackFirestore(page);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(12);
    await expect(profilesTotal(page)).toHaveText(/^60 profiles$/);
    await requests.settle();

    for (const shown of [24, 36, 48, 60]) {
      requests.reset();
      await showMoreButton(page).click();
      await expect(profileRows(page)).toHaveCount(shown);
      await requests.settle();
      // The next 12 only, continuing after the last row shown: nothing is read twice, and the
      // totals are not recounted.
      expect(requests.stats.aggregations).toBe(0);
      expect(requests.stats.queries).toBe(1);
      expect(requests.stats.docs).toBe(12);
    }
    await expect(profileRows(page).last()).toContainText('Seed Profile 60');
    await expect(profilesTotal(page)).toHaveText(/^60 profiles$/);
  });

  test('a confirmed delete keeps the rows after it correct', async ({ page, loginAsAdmin }) => {
    await page.clock.install();
    // 30 profiles, "Waiting longest": 01..12 first, then 13..24 after one "Show more".
    await seedMany(30);
    const requests = trackFirestore(page);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(12);
    await showMoreButton(page).click();
    await expect(profileRows(page)).toHaveCount(24);

    await profileRows(page)
      .filter({ hasText: 'Seed Profile 10' })
      .getByRole('button', { name: 'Delete' })
      .click();
    // Nothing is removed while the card waits: the total still counts it.
    await expect(profilesTotal(page)).toHaveText(/^30 profiles$/);
    await requests.settle();

    requests.reset();
    await page.clock.fastForward(UNDO_WINDOW_MS + 500);
    await expect.poll(async () => (await readStoredProfiles()).length).toBe(29);
    await page.clock.fastForward(1000);
    await expect(profileRows(page).filter({ hasText: 'Seed Profile 10' })).toHaveCount(0);
    await expect(profilesTotal(page)).toHaveText(/^29 profiles$/);
    await requests.settle();
    // The deleted row is dropped locally: no page is re-read and the total is not recounted.
    // Only the per-status chip counts are refreshed (STATUS_COUNTS aggregations).
    expect(requests.stats.queries).toBe(0);
    expect(requests.stats.aggregations).toBe(STATUS_COUNTS);

    // The rows after the deleted one move up, so 23 of the 24 shown rows remain.
    await expect(profileRows(page)).toHaveCount(23);
    await expect(profileRows(page).last()).toContainText('Seed Profile 24');

    // Show more continues right after the last row shown: nothing skipped or repeated.
    await expect(showMoreButton(page)).toHaveText('Show 6 more');
    await showMoreButton(page).click();
    await expect(profileRows(page)).toHaveCount(29);
    await expect(profileRows(page).last()).toContainText('Seed Profile 30');
    await expect(showMoreButton(page)).toHaveCount(0);
  });

  test('undoing a delete restores the card without any request', async ({ page, loginAsAdmin }) => {
    await page.clock.install();
    await seedMany(30);
    const requests = trackFirestore(page);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(12);
    await expect(profilesTotal(page)).toHaveText(/^30 profiles$/);
    await requests.settle();

    await profileRows(page).first().getByRole('button', { name: 'Delete' }).click();
    await expect(profileRows(page).first().locator('[data-pending-delete]')).toBeVisible();
    await requests.settle();

    requests.reset();
    await profileRows(page)
      .first()
      .getByRole('button', { name: /^Undo delete of/ })
      .click();
    await expect(profileRows(page).first().locator('[data-pending-delete]')).toHaveCount(0);
    await expect(profilesTotal(page)).toHaveText(/^30 profiles$/);
    await expect(profileRows(page)).toHaveCount(12);
    await expect(profileRows(page).first()).toContainText('Seed Profile 01');
    await requests.settle();
    expect(requests.stats.aggregations).toBe(0);
    // Undo only clears the pending state: no request at all.
    expect(requests.stats.queries).toBe(0);
  });

  test('saving an edit that cannot change which profiles match does not recount', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMany(30);
    const requests = trackFirestore(page);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(12);
    await requests.settle();

    await profileRows(page)
      .filter({ hasText: 'Seed Profile 01' })
      .getByRole('button', { name: 'Edit' })
      .click();
    await expect(page.getByRole('heading', { name: 'Edit Profile' })).toBeVisible();
    await page.locator('#name').fill('Renamed One');
    requests.reset();
    await page.getByRole('button', { name: 'Update Profile' }).click();
    await expect(page.getByText('Profile updated successfully')).toBeVisible();
    await expect(profileRows(page).first()).toContainText('Renamed One');
    await requests.settle();

    expect(requests.stats.queries).toBe(1);
    await expect(profilesTotal(page)).toHaveText(/^30 profiles$/);
  });

  test('an edit that changes the status while filtering by status still recounts', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles(Array.from({ length: 3 }, (_, index) => makeProfile(index)));
    await loginAsAdmin();
    await expect(profilesTotal(page)).toHaveText(/^3 profiles$/);
    await selectStatusFilter(page, PROFILE_STATUS.NEW);
    await expect(profilesTotal(page)).toHaveText(/^3 profiles$/);

    await profileRows(page)
      .filter({ hasText: 'Seed Profile 03' })
      .getByRole('button', { name: 'Edit' })
      .click();
    await pickOption(page, 'hlm-select#profile_status', PROFILE_STATUS.ACCEPTED);
    await page.getByRole('button', { name: 'Update Profile' }).click();
    await expect(page.getByText('Profile updated successfully')).toBeVisible();

    // The profile no longer matches the New filter: it leaves the list and the total drops.
    await expect(profileRows(page)).toHaveCount(2);
    await expect(profilesTotal(page)).toHaveText(/^2 profiles$/);
  });

  test('a created profile shows first and the total includes it', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedMany(30);
    await loginAsAdmin();
    await expect(profilesTotal(page)).toHaveText(/^30 profiles$/);
    await showMoreButton(page).click();
    await expect(profileRows(page)).toHaveCount(24);

    await openNewProfileWizard(page);
    await fillWizardProfile(page, {
      name: 'Brand New Person',
      mobile: '98765 11111',
      matrimonyId: 'M-NEW-31',
      status: PROFILE_STATUS.NEW,
      zodiac: ARIES_LABEL,
      age: '27',
      state: 'Tamil Nadu',
      city: 'Chennai',
    });
    await page.getByRole('button', { name: 'Create profile' }).click();

    await expect(page.getByText('Profile added successfully')).toBeVisible();
    await expect(profilesTotal(page)).toHaveText(/^31 profiles$/);
    // Back to one batch with the never-contacted profile first (it has waited longest).
    await expect(profileRows(page)).toHaveCount(12);
    await expect(profileRows(page).first()).toContainText('Brand New Person');
    await expect(profileRows(page).last()).toContainText('Seed Profile 11');
    // 31 profiles: new + 01..11 shown, 12..30 behind "Show more" (12, then 7).
    await expect(showMoreButton(page)).toHaveText('Show 12 more');
    await showMoreButton(page).click();
    await showMoreButton(page).click();
    await expect(profileRows(page)).toHaveCount(31);
    await expect(profileRows(page).last()).toContainText('Seed Profile 30');
  });
});
