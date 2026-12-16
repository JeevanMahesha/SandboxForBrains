import { ARIES_LABEL } from './support/constants';
import { PROFILE_STATUS } from '../src/app/constant/common.const';
import { makeProfile, readStoredProfiles, seedProfiles } from './support/emulator';
import {
  expect,
  fillWizardProfile,
  openNewProfileWizard,
  openProfileDrawer,
  profileRows,
  test,
} from './support/fixtures';

/**
 * The two server-maintained fields of the UX redesign (mockups/ux-decisions.md, decisions 5 and 8):
 * `lastContactedAt` moves on real contact only (status change, note), never on a plain edit, and
 * `nameLower` always follows the name.
 */

/** Seeded profiles were last contacted at their (2026) seed time, long before the test runs. */
const SEEDED_AT = makeProfile(0).updatedAt.getTime();

async function stored(name: string, field: string): Promise<Record<string, unknown> | undefined> {
  const docs = await readStoredProfiles();
  const doc = docs.find((d) => (d['name'] as { stringValue?: string })?.stringValue === name);
  return doc?.[field] as Record<string, unknown> | undefined;
}

const storedTime = async (name: string, field: string) => {
  const value = (await stored(name, field))?.['timestampValue'];
  return typeof value === 'string' ? Date.parse(value) : undefined;
};

test.describe('last contact and name search key', () => {
  test('a status change from the pill counts as contact', async ({ page, loginAsAdmin }) => {
    await seedProfiles([makeProfile(0, { name: 'Pill Subject', profileStatusId: 'NEW' })]);
    await loginAsAdmin();

    await profileRows(page)
      .first()
      .getByRole('button', { name: 'Change status, currently New' })
      .click();
    await page.getByRole('menuitem', { name: 'Contacted' }).click();

    await expect
      .poll(() => storedTime('Pill Subject', 'lastContactedAt'))
      .toBeGreaterThan(SEEDED_AT);
  });

  test('a quick note counts as contact', async ({ page, loginAsAdmin }) => {
    await seedProfiles([makeProfile(0, { name: 'Note Subject' })]);
    await loginAsAdmin();

    await openProfileDrawer(page, 'View');
    const input = page.getByRole('dialog').locator('#quick-note');
    await input.fill('Called, will call back');
    await input.press('Enter');
    await expect(page.getByText('Note added')).toBeVisible();

    await expect
      .poll(() => storedTime('Note Subject', 'lastContactedAt'))
      .toBeGreaterThan(SEEDED_AT);
  });

  test('a plain edit is not contact, but a rename updates the search key', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'Typo Subjekt' })]);
    await loginAsAdmin();

    await openProfileDrawer(page, 'Edit');
    await page.locator('#name').fill('Typo Subject');
    await page.getByRole('button', { name: 'Update Profile' }).click();
    await expect(page.getByText('Profile updated successfully')).toBeVisible();

    // The edit itself is saved (updatedAt moves) ...
    await expect.poll(() => storedTime('Typo Subject', 'updatedAt')).toBeGreaterThan(SEEDED_AT);
    // ... the search key follows the new name ...
    expect((await stored('Typo Subject', 'nameLower'))?.['stringValue']).toBe('typo subject');
    // ... and the profile has not been "contacted".
    expect(await storedTime('Typo Subject', 'lastContactedAt')).toBe(SEEDED_AT);
  });

  test('a new profile gets its search key and starts as never contacted', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();
    await openNewProfileWizard(page);
    await fillWizardProfile(page, {
      name: 'Anjali Kumar',
      mobile: '98765 43210',
      matrimonyId: 'M2026',
      status: PROFILE_STATUS.NEW,
      zodiac: ARIES_LABEL,
      age: '27',
      state: 'Tamil Nadu',
      city: 'Chennai',
    });
    await page.getByRole('button', { name: 'Create profile' }).click();
    await expect(page.getByText('Profile added successfully')).toBeVisible();

    expect((await stored('Anjali Kumar', 'nameLower'))?.['stringValue']).toBe('anjali kumar');
    // Never contacted yet: null, which "waiting longest" puts first.
    expect(await stored('Anjali Kumar', 'lastContactedAt')).toEqual({ nullValue: null });
  });
});
