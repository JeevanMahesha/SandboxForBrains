import { seedForHerContent } from './support/emulator';
import { expect, test } from './support/fixtures';
import { matchAllPairs, pairGroups, popAllBalloons } from './support/for-her-games';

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

type Game = 'Our stars' | 'Find our pairs' | 'Pop the balloons';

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
    const star = (page: import('@playwright/test').Page, n: number) =>
      page.getByRole('button', { name: `Star ${n} of 10`, exact: true });
    const stars = (page: import('@playwright/test').Page) =>
      page.getByRole('button', { name: /^Star \d+ of 10$/ });

    test('one star at a time, no outline until the last one, then the letter opens', async ({
      page,
      loginAsAdmin,
    }) => {
      await openGame(page, loginAsAdmin, 'Our stars');
      await expect(page.getByText('Our stars matched. Now draw them.')).toBeVisible();

      // Only the first star exists: no clue where the next ones are.
      await expect(stars(page)).toHaveCount(1);
      await expect(star(page, 1)).toBeVisible();

      await star(page, 1).click();
      await expect(stars(page)).toHaveCount(2);
      await expect(star(page, 2)).toBeVisible();
      await expect(star(page, 3)).toHaveCount(0);

      for (let n = 2; n <= 9; n++) {
        await star(page, n).click();
        await expect(stars(page)).toHaveCount(n + 1);
        // No lines while she is still tapping, so the shape stays a secret.
        await expect(page.locator('svg line')).toHaveCount(0);
      }
      await expect(page.getByTestId('letter-full')).toHaveCount(0);

      await star(page, 10).click();
      await expect(page.locator('svg line')).toHaveCount(10);
      await expect(page.getByText('unlocked ♥')).toBeVisible();
      await expect(page.getByTestId('letter-full')).toBeVisible();
    });

    test('a keyboard user can play with Enter: focus moves to each new star', async ({
      page,
      loginAsAdmin,
    }) => {
      await openGame(page, loginAsAdmin, 'Our stars');
      await star(page, 1).focus();
      await page.keyboard.press('Enter');
      await expect(star(page, 2)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(star(page, 3)).toBeFocused();
      await expect(page.getByText('Star 3 of 10 is twinkling.')).toBeAttached();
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

  test.describe('balloons', () => {
    const balloons = (page: import('@playwright/test').Page) =>
      page.getByRole('button', { name: /^Balloon \d+ of \d+$/ });

    test('one balloon per word; each pop reveals its word, then Our space opens', async ({
      page,
      loginAsAdmin,
    }) => {
      await openGame(page, loginAsAdmin, 'Pop the balloons');
      // "You are my favourite person, today and always" is eight words.
      await expect(balloons(page)).toHaveCount(8);

      await balloons(page).first().click();
      await expect(balloons(page).first()).toBeDisabled();
      await expect(page.getByRole('status').filter({ hasText: /^\S+$/ })).toBeAttached();

      await popAllBalloons(page);
      await expect(
        page
          .getByRole('status')
          .filter({ hasText: 'You are my favourite person, today and always' }),
      ).toBeAttached();
      await expect(page.getByRole('heading', { name: 'Welcome home, Asha' })).toBeVisible();
    });

    test('the sentence comes from the content when it sets one', async ({ page, loginAsAdmin }) => {
      await seedForHerContent({ ...CONTENT, balloonLine: 'Always you' });
      await openGame(page, loginAsAdmin, 'Pop the balloons');
      await expect(balloons(page)).toHaveCount(2);
      await popAllBalloons(page);
      await expect(page.getByRole('status').filter({ hasText: 'Always you' })).toBeAttached();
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

    test('balloons: "Open it anyway" opens Our space', async ({ page, loginAsAdmin }) => {
      await page.clock.install();
      await openGame(page, loginAsAdmin, 'Pop the balloons');
      await page.clock.runFor(61000);
      await page.getByRole('button', { name: 'Open it anyway ♥' }).click();
      await expect(page.getByRole('heading', { name: 'Welcome home, Asha' })).toBeVisible();
    });
  });
});
