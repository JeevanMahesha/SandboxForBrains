import type { Locator, Page } from '@playwright/test';
import { makeProfile, seedProfiles } from './support/emulator';
import {
  expect,
  expectToolbarControlsUnclipped,
  openNewProfileWizard,
  selectStatusFilter,
  statusChip,
  statusChips,
  test,
} from './support/fixtures';

// Every other spec runs at the default Desktop Chrome viewport, where `md:` classes keep the
// mobile card layout (`profiles-list-mobile-view`) hidden entirely. Narrowing just this file
// below the `md` breakpoint (768px) is what actually renders it, so this is the only coverage
// the mobile view gets at all.
test.use({ viewport: { width: 390, height: 844 } });

test.describe('mobile view', () => {
  test('renders the mobile cards instead of the desktop grid, and both open the profile drawer', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'Mobile Card Profile' })]);
    await loginAsAdmin();

    const card = page.getByTestId('profile-card').first();
    await expect(card).toBeVisible();
    await expect(card).toContainText('Mobile Card Profile');
    // The desktop card grid must not also be in the DOM at this width (cards share one test id).
    await expect(page.getByTestId('profile-card')).toHaveCount(1);
    await expect(page.locator('app-profiles-list-desktop-view')).toHaveCount(0);

    // Tapping the card itself, away from its controls, opens the read-only drawer.
    await card.click({ position: { x: 8, y: 8 } });
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'View Profile' })).toBeVisible();
    // The sheet has both a footer "Close" button and an icon-only close control sharing the
    // same accessible name — scope to the footer one to avoid a strict-mode violation.
    await dialog.getByRole('button', { name: 'Close' }).first().click();

    // The card's own Edit button opens Edit (not View) without the card's tap-to-view also firing.
    await card.getByRole('button', { name: 'Edit Mobile Card Profile', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Edit Profile' })).toBeVisible();
  });

  test('shows "No profiles found." when a search matches nothing', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'Mobile Present' })]);
    await loginAsAdmin();
    await expect(page.getByTestId('profile-card')).toHaveCount(1);

    // On mobile the search box sits on the toolbar itself, no need to open the sheet first.
    const search = page.getByPlaceholder('Search name, full ID or phone');
    await search.click();
    await search.pressSequentially('+91 99999 99999');
    await expect(page.getByText('No profiles found.')).toBeVisible();
    await expect(page.getByTestId('profile-card')).toHaveCount(0);
  });

  test('Add Profile is a 56px floating button that opens the wizard and clears the list', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles(Array.from({ length: 3 }, (_, i) => makeProfile(i)));
    await loginAsAdmin();
    await expect(page.getByTestId('profile-card')).toHaveCount(3);

    const fab = page.locator('app-toolbar').getByRole('button', { name: 'Add Profile' });
    await expect(fab).toBeVisible();
    const box = (await fab.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(56);
    expect(box.height).toBeGreaterThanOrEqual(56);
    const viewport = page.viewportSize()!;
    expect(box.x + box.width).toBeGreaterThan(viewport.width - 32);
    expect(box.y + box.height).toBeGreaterThan(viewport.height - 32);

    // Scrolled to the bottom, the profile count under the list must be fully visible above the
    // floating button.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const total = page.getByTestId('profiles-total');
    await expect(total).toBeVisible();
    const totalBox = (await total.boundingBox())!;
    expect(totalBox.y + totalBox.height).toBeLessThanOrEqual(box.y);

    await openNewProfileWizard(page);
  });

  test('other toolbar tap targets are at least 44px tall', async ({ page, loginAsAdmin }) => {
    await seedProfiles([makeProfile(0)]);
    await loginAsAdmin();
    for (const name of ['Filters', 'Zodiac signs', 'Star match', 'Account menu']) {
      const box = (await page.locator('app-toolbar').getByRole('button', { name }).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });
});

for (const width of [768, 820, 1024, 1280]) {
  test.describe(`toolbar at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('no control is clipped and the status chip row is a named group', async ({
      page,
      loginAsAdmin,
    }) => {
      await seedProfiles([makeProfile(0)]);
      await loginAsAdmin();
      await expect(page.getByTestId('profile-card')).toHaveCount(1);

      await expect(statusChips(page)).toBeVisible();
      await expect(statusChip(page, 'Active')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('combobox', { name: 'Sort order' })).toBeVisible();
      await expectToolbarControlsUnclipped(page);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        'no horizontal page scroll',
      ).toBe(true);
    });
  });
}

test.describe('phone status chip row', () => {
  test('is a named group of aria-pressed chips on the toolbar, Active by default, and filters the list', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([
      makeProfile(0, { name: 'Acc One', profileStatusId: 'ACCEPTED' }),
      makeProfile(1, { name: 'New One', profileStatusId: 'NEW' }),
    ]);
    await loginAsAdmin();
    // Active (the default) hides the Accepted profile.
    await expect(page.getByTestId('profile-card')).toHaveCount(1);
    await expect(page.getByTestId('profile-card').first()).toContainText('New One');

    // The chips are on the toolbar itself: no need to open the Filters sheet.
    await expect(statusChips(page)).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Filters' })).toHaveCount(0);
    await expect(statusChip(page, 'Active')).toHaveAttribute('aria-pressed', 'true');
    await expect(statusChip(page, 'All')).toHaveAttribute('aria-pressed', 'false');

    await selectStatusFilter(page, 'Accepted');
    await expect(statusChip(page, 'Active')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('profile-card')).toHaveCount(1);
    await expect(page.getByTestId('profile-card').first()).toContainText('Acc One');

    await selectStatusFilter(page, 'All');
    await expect(page.getByTestId('profile-card')).toHaveCount(2);
  });

  test('scrolls sideways inside itself without widening the page or clipping other controls', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0)]);
    await loginAsAdmin();
    await expect(page.getByTestId('profile-card')).toHaveCount(1);

    const metrics = await statusChips(page).evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      overflowX: getComputedStyle(el).overflowX,
      flexWrap: getComputedStyle(el).flexWrap,
      pageScrolls: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }));
    // Eleven chips do not fit in 390px: the row scrolls (no wrap) and the page does not.
    expect(metrics.flexWrap).toBe('nowrap');
    expect(metrics.overflowX).toBe('auto');
    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
    expect(metrics.pageScrolls, 'no horizontal page scroll').toBe(false);

    // Every toolbar control other than the chips stays inside the viewport.
    const clipped = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      return Array.from(
        document.querySelectorAll(
          'app-toolbar button:not([role="group"] button), app-toolbar input',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.left < -0.5 || r.right > width + 0.5);
        })
        .map((el) => el.getAttribute('aria-label') ?? el.textContent?.trim());
    });
    expect(clipped, 'toolbar controls clipped by the viewport').toEqual([]);

    // A chip past the right edge can be reached and picked by scrolling the row.
    const rejected = statusChip(page, 'Rejected');
    await rejected.scrollIntoViewIfNeeded();
    await rejected.click();
    await expect(rejected).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('mobile tap targets', () => {
  /**
   * The tappable size of a control: its own box, or the box of an absolutely positioned `::after`
   * hit area when it enlarges one.
   */
  const tapSize = (control: Locator) =>
    control.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const after = getComputedStyle(element, '::after');
      const afterWidth = after.position === 'absolute' ? parseFloat(after.width) || 0 : 0;
      const afterHeight = after.position === 'absolute' ? parseFloat(after.height) || 0 : 0;
      return {
        width: Math.max(box.width, afterWidth),
        height: Math.max(box.height, afterHeight),
      };
    });

  test('card and drawer copy/call/WhatsApp/move controls are big enough to tap (44px)', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'Tap Target Profile' })]);
    await loginAsAdmin();
    const card = page.getByTestId('profile-card').first();
    await expect(card).toBeVisible();

    const who = 'Tap Target Profile';
    // Icon controls are 44px squares; the full-width `lg` buttons are raised to 44px below `md`
    // (`max-md:h-11`) and are far wider than that.
    const ICON = 44;
    const LG = 44;
    const cardControls: [Locator, number][] = [
      [card.getByRole('link', { name: `Call ${who}` }), ICON],
      [card.getByRole('link', { name: `WhatsApp ${who}` }), ICON],
      [card.getByRole('button', { name: `Delete ${who}`, exact: true }), ICON],
      [card.getByRole('button', { name: `Copy ID of ${who}, M1000` }), LG],
      [card.getByRole('button', { name: `Copy number of ${who}, 98765 43200` }), LG],
      [card.getByRole('button', { name: /^Move to Contacted/ }), LG],
      [card.getByRole('button', { name: `View ${who}`, exact: true }), LG],
      [card.getByRole('button', { name: `Edit ${who}`, exact: true }), LG],
    ];
    for (const [control, min] of cardControls) {
      const size = await tapSize(control);
      const label = `card: ${(await control.getAttribute('aria-label')) ?? (await control.textContent())}`;
      expect(size.width, label).toBeGreaterThanOrEqual(min);
      expect(size.height, label).toBeGreaterThanOrEqual(min);
    }

    await card.getByRole('button', { name: `View ${who}`, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'View Profile' })).toBeVisible();
    const drawerControls = [
      dialog.getByRole('link', { name: 'Call', exact: true }),
      dialog.getByRole('link', { name: 'WhatsApp', exact: true }),
      dialog.getByRole('button', { name: `Copy ID of ${who}, M1000` }),
      dialog.getByRole('button', { name: `Copy number of ${who}, 98765 43200` }),
    ];
    for (const control of drawerControls) {
      const size = await tapSize(control);
      const label = `drawer: ${(await control.getAttribute('aria-label')) ?? (await control.textContent())}`;
      expect(size.width, label).toBeGreaterThanOrEqual(LG);
      expect(size.height, label).toBeGreaterThanOrEqual(LG);
    }
  });
});

test.describe('phone card keyboard and semantics', () => {
  const viewHeading = (page: Page) =>
    page.getByRole('dialog').getByRole('heading', { name: 'View Profile' });

  test('the card is not a button wrapping other buttons', async ({ page, loginAsAdmin }) => {
    await seedProfiles([makeProfile(0, { name: 'Semantics Profile' })]);
    await loginAsAdmin();
    const card = page.getByTestId('profile-card').first();
    await expect(card).toBeVisible();

    // A role=button container with buttons and links inside is invalid nested-interactive markup.
    await expect(card).not.toHaveAttribute('role', 'button');
    await expect(card).not.toHaveAttribute('tabindex', /.*/);
  });

  test('Enter on the controls inside the card does not open the profile', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'Keyboard Profile' })]);
    await loginAsAdmin();
    const card = page.getByTestId('profile-card').first();
    await expect(card).toBeVisible();

    // Dispatched keydowns (not real key presses) so the WhatsApp link does not open a new tab.
    const controls: [string, Locator][] = [
      ['Copy ID', card.getByRole('button', { name: /^Copy ID of/ })],
      ['Copy number', card.getByRole('button', { name: /^Copy number of/ })],
      ['Call', card.getByRole('link', { name: /^Call / })],
      ['WhatsApp', card.getByRole('link', { name: /^WhatsApp / })],
      ['Move to', card.getByRole('button', { name: /^Move to / })],
      ['Edit', card.getByRole('button', { name: /^Edit / })],
      ['Delete', card.getByRole('button', { name: /^Delete / })],
    ];
    for (const [name, control] of controls) {
      await control.dispatchEvent('keydown', { key: 'Enter' });
      await expect(page.getByRole('dialog'), `Enter on ${name}`).toHaveCount(0);
    }
  });

  test('the View control opens the profile with Enter and with Space', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'View Key Profile' })]);
    await loginAsAdmin();
    const card = page.getByTestId('profile-card').first();
    const view = card.getByRole('button', { name: 'View View Key Profile', exact: true });

    for (const key of ['Enter', 'Space']) {
      await view.focus();
      await page.keyboard.press(key);
      await expect(viewHeading(page), `${key} opens View`).toBeVisible();
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
      await expect(viewHeading(page)).toBeHidden();
    }
  });

  test('tapping the card body, away from its controls, still opens the profile', async ({
    page,
    loginAsAdmin,
  }) => {
    await seedProfiles([makeProfile(0, { name: 'Body Tap Profile' })]);
    await loginAsAdmin();
    const card = page.getByTestId('profile-card').first();

    // The padding at the card's top-left corner holds no control.
    await card.click({ position: { x: 8, y: 8 } });
    await expect(viewHeading(page)).toBeVisible();
  });
});

test.describe('phone filters toolbar', () => {
  const search = (page: Page) => page.getByPlaceholder('Search name, full ID or phone');
  const filtersButton = (page: Page) =>
    page.locator('app-toolbar').getByRole('button', { name: /^Filters/ });
  const sheet = (page: Page) => page.getByRole('dialog', { name: 'Filters' });
  const cards = (page: Page) => page.getByTestId('profile-card');

  test.beforeEach(async () => {
    await seedProfiles([
      makeProfile(0, { name: 'Acc Six', profileStatusId: 'ACCEPTED', starMatchScore: 6 }),
      makeProfile(1, { name: 'Acc Eight', profileStatusId: 'ACCEPTED', starMatchScore: 8 }),
      makeProfile(2, { name: 'New Six', profileStatusId: 'NEW', starMatchScore: 6 }),
    ]);
  });

  async function pickScore(page: Page, score: string) {
    await sheet(page).getByRole('combobox', { name: 'Star match score' }).click();
    await page.getByRole('option', { name: score, exact: true }).click();
  }

  test('search is on the toolbar without opening the sheet, and works', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();
    // Active (the default) hides the two Accepted profiles; "All" brings them back.
    await expect(cards(page)).toHaveCount(1);
    await selectStatusFilter(page, 'All');
    await expect(cards(page)).toHaveCount(3);

    await expect(search(page)).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
    await search(page).fill('M1001');
    await search(page).press('Enter');
    await expect(cards(page)).toHaveCount(1);
    await expect(cards(page).first()).toContainText('Acc Eight');
  });

  test('the Filters button counts the star-match filter only and hides the count at zero', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();
    await expect(cards(page)).toHaveCount(1);
    await expect(filtersButton(page)).toHaveAccessibleName('Filters');

    // The status chip lives on the toolbar and never counts toward the badge.
    await selectStatusFilter(page, 'All');
    await expect(cards(page)).toHaveCount(3);
    await expect(filtersButton(page)).toHaveAccessibleName('Filters');

    await filtersButton(page).click();
    await pickScore(page, '6');
    await expect(cards(page)).toHaveCount(2);
    await sheet(page)
      .getByRole('button', { name: /^Show \d+ profile/ })
      .click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(filtersButton(page)).toHaveAccessibleName('Filters, 1 active');

    await page.getByRole('button', { name: 'Remove filter Score 6' }).click();
    await expect(filtersButton(page)).toHaveAccessibleName('Filters');
  });

  test('the star-match filter shows as a removable chip; the status chip stays on the row', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();
    await expect(cards(page)).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Remove filter/ })).toHaveCount(0);

    await selectStatusFilter(page, 'Accepted');
    await expect(cards(page)).toHaveCount(2);
    await filtersButton(page).click();
    await pickScore(page, '6');
    await sheet(page)
      .getByRole('button', { name: /^Show \d+ profile/ })
      .click();

    // Only the score is a sheet filter: no "Accepted" removable chip.
    await expect(page.getByRole('button', { name: 'Remove filter Score 6' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Remove filter/ })).toHaveCount(1);
    await expect(cards(page)).toHaveCount(1);

    // Removing the score chip keeps the status chip: both Accepted profiles show again.
    await page.getByRole('button', { name: 'Remove filter Score 6' }).click();
    await expect(page.getByRole('button', { name: /^Remove filter/ })).toHaveCount(0);
    await expect(statusChip(page, 'Accepted')).toHaveAttribute('aria-pressed', 'true');
    await expect(cards(page)).toHaveCount(2);
    await expect(filtersButton(page)).toHaveAccessibleName('Filters');
  });

  test('"Show N profiles" follows the live total and closes the sheet', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();
    await selectStatusFilter(page, 'All');
    await expect(cards(page)).toHaveCount(3);

    await filtersButton(page).click();
    await expect(sheet(page).getByRole('button', { name: 'Show 3 profiles' })).toBeVisible();
    await pickScore(page, '6');
    await expect(sheet(page).getByRole('button', { name: 'Show 2 profiles' })).toBeVisible();
    await pickScore(page, '8');
    const show = sheet(page).getByRole('button', { name: 'Show 1 profile' });
    await expect(show).toBeVisible();

    await show.click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(cards(page)).toHaveCount(1);
  });

  test('Clear resets the sheet filters but keeps the typed search and the status chip', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();
    await selectStatusFilter(page, 'All');
    await expect(cards(page)).toHaveCount(3);
    await search(page).fill('M1000');
    await search(page).press('Enter');
    await expect(cards(page)).toHaveCount(1);

    await filtersButton(page).click();
    await pickScore(page, '6');
    await sheet(page).getByRole('button', { name: 'Clear' }).click();

    await expect(sheet(page).getByRole('combobox', { name: 'Star match score' })).toHaveText(
      'Star match score',
    );
    await sheet(page)
      .getByRole('button', { name: /^Show \d+ profile/ })
      .click();
    await expect(page.getByRole('button', { name: /^Remove filter/ })).toHaveCount(0);
    await expect(statusChip(page, 'All')).toHaveAttribute('aria-pressed', 'true');
    await expect(search(page)).toHaveValue('M1000');
    await expect(cards(page)).toHaveCount(1);
  });
});
