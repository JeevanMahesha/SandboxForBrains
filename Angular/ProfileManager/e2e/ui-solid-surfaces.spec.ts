import type { Locator } from '@playwright/test';
import { makeProfile, seedProfiles } from './support/emulator';
import { expect, profileRows, test } from './support/fixtures';

// Midnight · Pro has no frosted glass: cards, panels and the header are solid, so text is always
// read against one known colour (and `prefers-reduced-transparency` needs no special rule).
for (const theme of ['light', 'dark'] as const) {
  test(`cards and the header are solid, with no blur (${theme})`, async ({
    page,
    loginAsAdmin,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('theme-preference', value), theme);
    await page.emulateMedia({ colorScheme: theme });
    await seedProfiles([makeProfile(0)]);
    await loginAsAdmin();
    await expect(profileRows(page)).toHaveCount(1);

    // Locators, not CSS strings: Tailwind scans these files and would read an attribute selector
    // string as a class name.
    const paint = (target: Locator) =>
      target.first().evaluate((element) => {
        const style = getComputedStyle(element);
        return { background: style.backgroundColor, blur: style.backdropFilter };
      });
    // Alpha below 1 shows as `rgba(…, a)` or `oklch(… / a)`; an opaque colour has no alpha part.
    const isOpaque = (colour: string) => !/\/\s*0?\.\d|rgba\(.*,\s*0?\.\d+\)$/.test(colour);

    for (const [what, target] of [
      ['card', profileRows(page).filter({ visible: true })],
      ['header', page.locator('app-toolbar header')],
    ] as const) {
      const { background, blur } = await paint(target);
      expect(isOpaque(background), `${what} background ${background}`).toBe(true);
      expect(blur, `${what} backdrop-filter`).toBe('none');
    }
  });
}
