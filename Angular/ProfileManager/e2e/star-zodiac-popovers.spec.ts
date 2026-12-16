import { STAR_SCORES, ZODIAC_LIST } from '../src/app/constant/common.const';
import { expect, test } from './support/fixtures';

// These are the toolbar's reference popovers (`app-zodiac-signs` / `app-star-match`). They open
// from the header buttons "Zodiac" (named "Zodiac signs") and "Star match" next to "Add Profile"
// (mockups/ux-decisions.md, decision 9); on phones the same two buttons are icons and open
// bottom sheets. They are
// read-only lookups — not form controls — so there is nothing here to "select": the Zodiac
// Signs popover lists every sign with its stars and their match scores, and the Star match popover lists
// the stars grouped by score, highest score first. Neither is wired to the profile drawer's own
// (unrelated) `hlm-select#zodiac_sign`/`#star` fields, which are covered in the create/view specs.

/** The signs a star falls in, as the app labels them ("Mesham (Aries)"), in zodiac order. */
function expectedSignLabels(star: string): string[] {
  return Object.values(ZODIAC_LIST)
    .filter((sign) => (sign.stars as readonly string[]).includes(star))
    .sort((a, b) => a.order - b.order)
    .map((sign) => `${sign.tanglish} (${sign.english})`);
}

/** Stars grouped by score, highest first, derived from STAR_SCORES the way the popover does. */
function expectedStarGroups(): { score: number; stars: string[] }[] {
  const groups = new Map<number, string[]>();
  for (const [star, score] of Object.entries(STAR_SCORES)) {
    groups.set(score, [...(groups.get(score) ?? []), star]);
  }
  return [...groups.entries()]
    .map(([score, stars]) => ({ score, stars }))
    .sort((a, b) => b.score - a.score);
}

test.describe('star match / zodiac signs popovers', () => {
  test('Zodiac Signs popover lists every sign with its compatible stars, and Escape dismisses it', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();

    await page.locator('app-toolbar').getByRole('button', { name: 'Zodiac signs' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Zodiac Signs' })).toBeVisible();

    // Every sign in ZODIAC_LIST renders as one tile labelled "Tanglish (English)", each showing
    // its own compatible stars.
    const tiles = dialog.getByRole('listitem');
    await expect(tiles).toHaveCount(Object.keys(ZODIAC_LIST).length);
    for (const sign of Object.values(ZODIAC_LIST)) {
      const tile = tiles.filter({ hasText: `${sign.tanglish} (${sign.english})` });
      await expect(tile).toHaveCount(1);
      for (const star of sign.stars) {
        await expect(tile.getByText(star, { exact: true })).toBeVisible();
      }
      // Each star badge also shows its match score.
      for (const star of sign.stars) {
        const badge = tile.locator('[data-slot="badge"]', {
          has: page.getByText(star, { exact: true }),
        });
        await expect(badge).toContainText(String(STAR_SCORES[star as keyof typeof STAR_SCORES]));
      }
      await expect(tile).toContainText('Stars in this sign');
    }

    // Dismiss without "selecting" anything (there is nothing to select) and confirm the rest of
    // the toolbar is unaffected.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(
      page.locator('app-toolbar').getByRole('button', { name: 'Add Profile' }),
    ).toBeVisible();
  });

  test('Star match popover groups stars by score, highest first, and closes on outside click', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();

    await page.locator('app-toolbar').getByRole('button', { name: 'Star match' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Star match' })).toBeVisible();

    const expected = expectedStarGroups();
    const groups = dialog.getByRole('listitem');
    await expect(groups).toHaveCount(expected.length);

    // Group order is score descending, and every group lists exactly its own stars.
    for (const [index, { score, stars }] of expected.entries()) {
      const group = groups.nth(index);
      await expect(group).toContainText(String(score));
      await expect(group).toContainText(`${stars.length} ${stars.length === 1 ? 'star' : 'stars'}`);
      for (const star of stars) {
        await expect(group.getByText(star, { exact: true })).toBeVisible();
      }
    }
    // Every star appears exactly once across all groups.
    for (const star of Object.keys(STAR_SCORES)) {
      await expect(dialog.getByText(star, { exact: true })).toHaveCount(1);
    }

    // Each star's line names the sign(s) it falls in, and only those.
    for (const star of Object.keys(STAR_SCORES)) {
      const line = dialog
        .locator('dl > div')
        .filter({ has: page.getByText(star, { exact: true }) });
      await expect(line).toHaveCount(1);
      const signs = expectedSignLabels(star);
      await expect(line.locator('dd > span')).toHaveText(signs);
    }

    // Dismiss via an outside click (the popover has no backdrop) instead of Escape, covering the
    // other dismissal path, and confirm the toolbar underneath is still interactive.
    await page.mouse.click(5, 5);
    await expect(dialog).toHaveCount(0);
    await expect(
      page.locator('app-toolbar').getByRole('button', { name: 'Add Profile' }),
    ).toBeVisible();
  });

  test('a star in two signs lists both, a star in one sign lists one', async ({
    page,
    loginAsAdmin,
  }) => {
    await loginAsAdmin();
    await page.locator('app-toolbar').getByRole('button', { name: 'Star match' }).click();
    const dialog = page.getByRole('dialog');
    const line = (star: string) =>
      dialog.locator('dl > div').filter({ has: page.getByText(star, { exact: true }) });

    await expect(line('Krittika')).toContainText('Mesham (Aries)');
    await expect(line('Krittika')).toContainText('Rishabam (Taurus)');
    await expect(line('Ashwini')).toContainText('Mesham (Aries)');
    await expect(line('Ashwini')).not.toContainText('Rishabam');
  });

  test('on a phone both open as sheets from the header icon buttons', async ({
    page,
    loginAsAdmin,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAsAdmin();
    const toolbar = page.locator('app-toolbar');

    // No menu in between: the two icons sit next to the account button and are 44px targets.
    for (const name of ['Zodiac signs', 'Star match']) {
      const box = await toolbar.getByRole('button', { name }).boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }

    await toolbar.getByRole('button', { name: 'Star match' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Star match' })).toBeVisible();
    await expect(dialog.getByRole('listitem')).toHaveCount(expectedStarGroups().length);
    // The sign names fit on the phone sheet: nothing overflows sideways.
    const line = dialog
      .locator('dl > div')
      .filter({ has: page.getByText('Krittika', { exact: true }) });
    await expect(line).toContainText('Rishabam (Taurus)');
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    await toolbar.getByRole('button', { name: 'Zodiac signs' }).click();
    await expect(dialog.getByRole('heading', { name: 'Zodiac Signs' })).toBeVisible();
    await expect(dialog.getByRole('listitem')).toHaveCount(Object.keys(ZODIAC_LIST).length);
  });
});
