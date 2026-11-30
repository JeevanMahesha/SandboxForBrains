import { seedForHerContent } from './support/emulator';
import { expect, test } from './support/fixtures';
import { matchAllPairs, pairGroups } from './support/for-her-games';

const CONTENT = {
  displayName: 'Asha',
  searchedCount: 40,
  letter: ['First line of the letter.'],
  promises: ['Promise one', 'Promise two'],
  reasons: ['Reason A'],
  openWhen: [],
  yesDate: '2020-01-01',
  weddingDate: '2099-01-01',
};

type Game = 'Our stars' | 'Find our pairs' | 'Catch my hearts';

test.describe('For Her: the games', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedForHerContent(CONTENT);
  });

  /** Opens one game straight from the admin preview. */
  async function openGame(
    page: import('@playwright/test').Page,
    loginAsAdmin: () => Promise<void>,
    game: Game,
  ): Promise<void> {
    await loginAsAdmin();
    await page.goto('/for-you');
    // The Preview bar sits above the intro, so there is no need to wait the intro out.
    await page
      .getByRole('navigation', { name: 'Preview' })
      .getByRole('button', { name: game })
      .click();
  }

  test.describe('stars', () => {
    test('a wrong tap never advances or fails; tapping in order unlocks the letter', async ({
      page,
      loginAsAdmin,
    }) => {
      await openGame(page, loginAsAdmin, 'Our stars');
      await expect(page.getByText('Our stars matched. Now draw them.')).toBeVisible();

      await page.getByRole('button', { name: 'Star 5 of 10', exact: true }).click();
      await expect(page.getByText('0 of 10 joined.')).toBeAttached();
      await expect(page.locator('svg line')).toHaveCount(0);
      await expect(page.getByTestId('letter-full')).toHaveCount(0);

      await page.getByRole('button', { name: 'Star 1 of 10', exact: true }).click();
      await expect(page.getByText('1 of 10 joined.')).toBeAttached();

      // Finish the rest in order; she can still do it after the stumble.
      for (let i = 2; i <= 10; i++) {
        await page.getByRole('button', { name: `Star ${i} of 10`, exact: true }).click();
      }
      await expect(page.getByText('unlocked ♥')).toBeVisible();
      await expect(page.getByTestId('letter-full')).toBeVisible();
    });

    test('stars are named buttons and the keyboard can tap the first one', async ({
      page,
      loginAsAdmin,
    }) => {
      await openGame(page, loginAsAdmin, 'Our stars');
      await expect(page.getByRole('button', { name: /^Star \d+ of 10$/ })).toHaveCount(10);

      const first = page.getByRole('button', { name: 'Star 1 of 10', exact: true });
      await first.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByText('1 of 10 joined.')).toBeAttached();
    });
  });

  test.describe('pairs', () => {
    test('a mismatch flips back and a match stays open', async ({ page, loginAsAdmin }) => {
      await openGame(page, loginAsAdmin, 'Find our pairs');
      const cards = page.locator('button[data-pair]');
      await expect(cards).toHaveCount(12);
      const groups = await pairGroups(page);
      expect(groups).toHaveLength(6);

      // Two cards from different pairs.
      const [a, b] = [groups[0]![0]!, groups[1]![0]!];
      await cards.nth(a).click();
      await cards.nth(b).click();
      await expect(cards.nth(a)).toHaveAttribute('aria-label', `Card ${a + 1}, face down`);
      await expect(cards.nth(b)).toHaveAttribute('aria-label', `Card ${b + 1}, face down`);
      await expect(page.getByTestId('pairs-found')).toHaveText('0');

      // Both cards of one pair.
      const [c, d] = groups[0]!;
      await cards.nth(c!).click();
      await cards.nth(d!).click();
      await expect(page.getByTestId('pairs-found')).toHaveText('1');
      await expect(cards.nth(c!)).not.toHaveAttribute('aria-label', /face down/);
      await expect(cards.nth(d!)).not.toHaveAttribute('aria-label', /face down/);
    });

    test('finding all six pairs opens the promises by itself', async ({ page, loginAsAdmin }) => {
      await openGame(page, loginAsAdmin, 'Find our pairs');
      await matchAllPairs(page);
      await expect(page.getByTestId('pairs-found')).toHaveText('6');
      await expect(page.getByText('All found ♥')).toBeVisible();
      await expect(page.getByTestId('promise-card')).toContainText('Promise 1 of 2');
    });
  });

  test.describe('hearts', () => {
    test('the timer does not run before she taps start', async ({ page, loginAsAdmin }) => {
      await openGame(page, loginAsAdmin, 'Catch my hearts');
      await page.clock.install();
      await page.clock.runFor(5000);
      await expect(page.getByText('20s', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Catch the (big )?heart/ })).toHaveCount(0);
      await expect(page.getByTestId('hearts-score')).toHaveText('0');
    });

    test('a caught heart scores and the end line opens Our space', async ({
      page,
      loginAsAdmin,
    }) => {
      await openGame(page, loginAsAdmin, 'Catch my hearts');
      await page.clock.install();
      await page.getByRole('button', { name: 'Tap to start ♥' }).click();
      await page.clock.runFor(1000);

      const heart = page.getByRole('button', { name: /^Catch the (big )?heart/ }).first();
      const label = (await heart.getAttribute('aria-label')) ?? '';
      const worth = label.includes('worth 3') ? 3 : 1;
      await heart.click();
      await expect(page.getByTestId('hearts-score')).toHaveText(String(worth));

      await page.clock.runFor(20000);
      await expect(page.getByTestId('hearts-end')).toContainText('1 hearts!');
      await expect(page.getByTestId('hearts-end')).toContainText('The rest were already yours');
      await page.clock.runFor(3000);
      await expect(page.getByRole('heading', { name: 'Welcome home, Asha' })).toBeVisible();
    });

    test('with reduced motion the hearts appear in place', async ({ page, loginAsAdmin }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openGame(page, loginAsAdmin, 'Catch my hearts');
      await page.getByRole('button', { name: 'Tap to start ♥' }).click();
      const heart = page.getByRole('button', { name: /^Catch the (big )?heart/ }).first();
      await expect(heart).toBeVisible();
      await expect(heart).not.toHaveClass(/\bfall\b/);
    });

    test('with normal motion the hearts fall', async ({ page, loginAsAdmin }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await openGame(page, loginAsAdmin, 'Catch my hearts');
      await page.getByRole('button', { name: 'Tap to start ♥' }).click();
      const heart = page.getByRole('button', { name: /^Catch the (big )?heart/ }).first();
      await expect(heart).toHaveClass(/\bfall\b/);
    });
  });

  test.describe('safety valve', () => {
    test('stars: "Open it anyway" appears after a minute and opens the letter', async ({
      page,
      loginAsAdmin,
    }) => {
      await page.clock.install();
      await openGame(page, loginAsAdmin, 'Our stars');
      await expect(page.getByRole('button', { name: 'Open it anyway ♥' })).toHaveCount(0);
      await page.clock.runFor(61000);
      await page.getByRole('button', { name: 'Open it anyway ♥' }).click();
      await expect(page.getByTestId('letter-full')).toBeVisible();
    });

    test('pairs: "Open it anyway" appears after a minute and opens the promises', async ({
      page,
      loginAsAdmin,
    }) => {
      await page.clock.install();
      await openGame(page, loginAsAdmin, 'Find our pairs');
      await expect(page.getByRole('button', { name: 'Open it anyway ♥' })).toHaveCount(0);
      await page.clock.runFor(61000);
      await page.getByRole('button', { name: 'Open it anyway ♥' }).click();
      await expect(page.getByTestId('promise-card')).toContainText('Promise 1 of 2');
    });

    test('hearts: "Open it anyway" opens Our space', async ({ page, loginAsAdmin }) => {
      await page.clock.install();
      await openGame(page, loginAsAdmin, 'Catch my hearts');
      await page.clock.runFor(61000);
      await page.getByRole('button', { name: 'Open it anyway ♥' }).click();
      await expect(page.getByRole('heading', { name: 'Welcome home, Asha' })).toBeVisible();
    });
  });
});
