import type { Page } from '@playwright/test';
import { makeProfile, seedProfiles } from './support/emulator';
import { expect, openNotesTab, profileRows, test } from './support/fixtures';

// WCAG 2.4.6: a screen-reader user listing the page's buttons must be able to tell the controls of
// one card from another's, so every card control's accessible name carries the profile's name.

async function seedTwoProfiles(): Promise<void> {
  await seedProfiles([
    makeProfile(0, { name: 'Ravi Kumar' }),
    makeProfile(1, { name: 'Meena Priya' }),
  ]);
}

// makeProfile(index) gives each profile the matrimony ID and the number ("98765 4320N", stored as
// +91...) shown on its copy buttons.
const PEOPLE = [
  { who: 'Ravi Kumar', id: 'M1000', shown: '98765 43200' },
  { who: 'Meena Priya', id: 'M1001', shown: '98765 43201' },
];

/**
 * WCAG 2.5.3 (Label in Name): the copy buttons show the ID and the number as their text, so their
 * accessible names must contain that text or a voice-control user saying "click M1000" cannot
 * target them.
 */
async function expectCopyIdNameHasVisibleText(page: Page): Promise<void> {
  for (const { who, id, shown } of PEOPLE) {
    const card = profileRows(page).filter({ hasText: who });
    const idButton = card.getByRole('button', { name: /^Copy ID of/ });
    await expect(idButton).toHaveText(new RegExp(id));
    await expect(idButton).toHaveAccessibleName(`Copy ID of ${who}, ${id}`);
    const numberButton = card.getByRole('button', { name: /^Copy number of/ });
    await expect(numberButton).toHaveText(new RegExp(shown));
    await expect(numberButton).toHaveAccessibleName(`Copy number of ${who}, ${shown}`);
  }
}

/** Every name below must exist exactly once on the page, i.e. be unique across the two cards. */
async function expectUniqueNames(
  page: Page,
  role: 'button' | 'link',
  names: string[],
): Promise<void> {
  for (const name of names) {
    await expect(page.getByRole(role, { name, exact: true }), `${role} "${name}"`).toHaveCount(1);
  }
}

test.describe('desktop card control names', () => {
  test('every card control is named with its own profile', async ({ page, loginAsAdmin }) => {
    await seedTwoProfiles();
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(2);

    await expectCopyIdNameHasVisibleText(page);
    for (const { who, id, shown } of PEOPLE) {
      await expectUniqueNames(page, 'button', [
        `View ${who}`,
        `Edit ${who}`,
        `Delete ${who}`,
        `Copy ID of ${who}, ${id}`,
        `Copy number of ${who}, ${shown}`,
      ]);
      await expectUniqueNames(page, 'link', [`Call ${who}`, `WhatsApp ${who}`]);
    }
  });
});

test.describe('phone card control names', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('every card control is named with its own profile', async ({ page, loginAsAdmin }) => {
    await seedTwoProfiles();
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(2);

    await expectCopyIdNameHasVisibleText(page);
    for (const { who, id, shown } of PEOPLE) {
      await expectUniqueNames(page, 'button', [
        `View ${who}`,
        `Edit ${who}`,
        `Delete ${who}`,
        `Copy ID of ${who}, ${id}`,
        `Copy number of ${who}, ${shown}`,
      ]);
      await expectUniqueNames(page, 'link', [`Call ${who}`, `WhatsApp ${who}`]);
    }
  });
});

test.describe('note delete buttons', () => {
  test('each delete button says which note it deletes', async ({ page, loginAsAdmin }) => {
    await seedProfiles([makeProfile(0, { name: 'Ravi Kumar' })]);
    await loginAsAdmin();

    await page.getByRole('button', { name: 'Edit Ravi Kumar', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Edit Profile' });
    await openNotesTab(page);
    for (const note of ['First note', 'Second note']) {
      await drawer.locator('#comment').fill(note);
      await drawer.getByRole('button', { name: 'Add note' }).click();
    }

    // Two notes added in the same minute carry the same time, so the note text tells them apart.
    for (const note of ['First note', 'Second note']) {
      await expect(
        drawer.getByRole('button', {
          name: new RegExp(`^Delete note from \\d{2}/\\w{3}/\\d{2} \\d{2}:\\d{2}: ${note}$`),
        }),
        `delete button for "${note}"`,
      ).toHaveCount(1);
    }
  });
});
