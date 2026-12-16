import type { Page } from '@playwright/test';
import { makeProfile, readStoredProfiles, seedProfiles } from './support/emulator';
import { expect, profileRows, selectStatusFilter, test } from './support/fixtures';

// One-click contact actions on the profile cards (mockups/ux-decisions.md, decisions 10-13): copy
// the ID or the number, call / WhatsApp (which count as contact) and "Move to <next status>".

const SEEDED = makeProfile(0, { name: 'Contact Subject', matrimonyId: 'KM-20431' });
const SEEDED_NUMBER = SEEDED.mobileNumber; // canonical "+91..." form
const SHOWN_NUMBER = `${SEEDED_NUMBER.slice(3, 8)} ${SEEDED_NUMBER.slice(8)}`;
const LONG_AGO = new Date('2020-01-01T00:00:00Z');

const statusPill = (scope: Page | ReturnType<Page['locator']>, current: string) =>
  scope.getByRole('button', { name: `Change status, currently ${current}` });

/** Stops tel: / WhatsApp taps from navigating or opening tabs, so the click itself is all that runs. */
async function neutraliseContactLinks(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.addEventListener('click', (event) => {
      if ((event.target as Element).closest('a[href^="tel:"], a[href^="https://wa.me/"]')) {
        event.preventDefault();
      }
    });
  });
}

for (const [viewportName, viewport] of [
  ['desktop', { width: 1280, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test.describe(`card contact actions (${viewportName})`, () => {
    test.use({ viewport });

    test('Copy ID and Copy number copy the right value, show a tick and toast', async ({
      page,
      context,
      loginAsAdmin,
    }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await seedProfiles([SEEDED]);
      await loginAsAdmin();
      const card = profileRows(page).first();
      await expect(card).toContainText('Contact Subject');

      const copyId = card.getByRole('button', {
        name: 'Copy ID of Contact Subject, KM-20431',
        exact: true,
      });
      await expect(copyId).toBeVisible();
      await expect(copyId.locator('ng-icon.text-success')).toHaveCount(0);
      await copyId.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('KM-20431');
      await expect(copyId.locator('ng-icon.text-success')).toHaveCount(1);
      await expect(page.getByText('ID copied')).toBeVisible();
      await expect(page.getByText('KM-20431', { exact: true }).last()).toBeVisible();
      // The tick goes back to the copy icon after a moment.
      await expect(copyId.locator('ng-icon.text-success')).toHaveCount(0);

      // The number is shown as "98765 43200" but copied as the stored "+91..." value.
      const copyNumber = card.getByRole('button', {
        name: `Copy number of Contact Subject, ${SHOWN_NUMBER}`,
        exact: true,
      });
      await expect(copyNumber).toContainText(SHOWN_NUMBER);
      await copyNumber.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(SEEDED_NUMBER);
      await expect(copyNumber.locator('ng-icon.text-success')).toHaveCount(1);
      await expect(page.getByText('Number copied')).toBeVisible();
    });

    test('Move to Contacted changes the status, toasts with Undo, and Undo restores it', async ({
      page,
      loginAsAdmin,
    }) => {
      await seedProfiles([makeProfile(0, { name: 'Mover', profileStatusId: 'NEW' })]);
      await loginAsAdmin();
      const card = profileRows(page).first();
      await expect(statusPill(card, 'New')).toBeVisible();

      await card.getByRole('button', { name: /^Move to Contacted/ }).click();
      await expect(statusPill(card, 'Contacted')).toBeVisible();
      await expect(page.getByText('Moved to Contacted')).toBeVisible();
      await expect
        .poll(async () => (await readStoredProfiles())[0]['profileStatusId'])
        .toEqual({ stringValue: 'CONTACTED' });

      await page.getByRole('button', { name: 'Undo' }).click();
      await expect(statusPill(card, 'New')).toBeVisible();
      await expect
        .poll(async () => (await readStoredProfiles())[0]['profileStatusId'])
        .toEqual({ stringValue: 'NEW' });
    });

    test('there is no Move to button on an Accepted card', async ({ page, loginAsAdmin }) => {
      await seedProfiles([
        makeProfile(0, { name: 'Done Deal', profileStatusId: 'ACCEPTED' }),
        makeProfile(1, { name: 'Still New', profileStatusId: 'NEW' }),
      ]);
      await loginAsAdmin();
      await selectStatusFilter(page, 'All');
      await expect(profileRows(page)).toHaveCount(2);

      const accepted = profileRows(page).filter({ hasText: 'Done Deal' });
      await expect(statusPill(accepted, 'Accepted')).toBeVisible();
      await expect(accepted.getByRole('button', { name: /^Move to / })).toHaveCount(0);
      await expect(
        profileRows(page)
          .filter({ hasText: 'Still New' })
          .getByRole('button', { name: /^Move to / }),
      ).toHaveCount(1);
    });

    test('tapping Call stamps lastContactedAt', async ({ page, loginAsAdmin }) => {
      // Seeded as contacted long ago, so any stamp from the tap is clearly newer.
      await seedProfiles([
        makeProfile(0, {
          name: 'Caller Subject',
          lastContactedAt: LONG_AGO,
          updatedAt: LONG_AGO,
        }),
      ]);
      await loginAsAdmin();
      const card = profileRows(page).first();
      await expect(card).toContainText('Caller Subject');
      await neutraliseContactLinks(page);

      const before = (await readStoredProfiles())[0]['lastContactedAt'] as {
        timestampValue: string;
      };
      const call = card.getByRole('link', { name: 'Call Caller Subject' });
      await expect(call).toHaveAttribute('href', 'tel:+919876543200');
      await call.click();

      await expect
        .poll(async () => {
          const stored = (await readStoredProfiles())[0]['lastContactedAt'] as {
            timestampValue: string;
          };
          return Date.parse(stored.timestampValue) > Date.parse(before.timestampValue);
        })
        .toBe(true);
    });

    test('the WhatsApp link carries the editable greeting', async ({ page, loginAsAdmin }) => {
      await seedProfiles([makeProfile(0, { name: 'Chat Subject' })]);
      await loginAsAdmin();
      const whatsapp = profileRows(page)
        .first()
        .getByRole('link', { name: 'WhatsApp Chat Subject' });
      await expect(whatsapp).toHaveAttribute(
        'href',
        'https://wa.me/919876543200?text=Hello%2C%20this%20is%20Jeevan.',
      );
      await expect(whatsapp).toHaveAttribute('target', '_blank');
    });
  });
}
