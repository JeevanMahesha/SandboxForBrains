import { readForHerProgress, seedForHerContent } from './support/emulator';
import { expect, test } from './support/fixtures';
import { matchAllPairs, tapAllStars } from './support/for-her-games';

const CONTENT = {
  displayName: 'Asha',
  searchedCount: 40,
  searchLine: 'It was always going to be you.',
  letter: ['First line of the letter.', 'Second line.'],
  promises: ['Promise one', 'Promise two'],
  reasons: ['Reason A', 'Reason B', 'Reason C'],
  openWhen: [{ id: 'miss', title: 'You miss me', body: 'Close your eyes.' }],
  yesDate: '2020-01-01',
  weddingDate: '2099-01-01',
};

test.describe('For Her: the first-visit journey', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedForHerContent(CONTENT);
  });

  test('welcome → search → games → letter → promises → Our space, saved and resumable', async ({
    page,
    loginAsPartner,
  }) => {
    await loginAsPartner();
    await expect(page.getByRole('heading', { name: /Hi Asha\./ })).toBeVisible();

    // Sign out only shows on Our space, never during the journey.
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Open the envelope' }).click();

    // The search ends on her card and plays out by itself: nothing for her to tap.
    await expect(page.getByTestId('search-count')).toHaveText('1');
    await expect(page.getByTestId('her-status')).toHaveText('Forever ♥');
    await expect(page.getByRole('button', { name: /Accept/ })).toHaveCount(0);
    await expect(page.getByText('It was always going to be you.')).toBeVisible();
    await page.getByRole('button', { name: "There's more →" }).click();

    // The stars game opens the letter by itself.
    await tapAllStars(page);
    await expect(page.getByTestId('letter-full')).toHaveText(
      /First line of the letter\.\s+Second line\./,
    );
    await page.getByRole('button', { name: 'Continue →' }).click();

    // The pairs game opens the promises by itself.
    await matchAllPairs(page);

    // Passing never works; accepting does.
    await page.getByRole('button', { name: 'Pass' }).click();
    await expect(page.getByTestId('promise-card')).toContainText('Promise 1 of 2');
    await page.getByRole('button', { name: 'Accept' }).click();
    await expect(page.getByTestId('promise-card')).toContainText('Promise 2 of 2');
    await page.getByRole('button', { name: 'Accept' }).click();
    await expect(page.getByRole('heading', { name: "It's a match." })).toBeVisible();
    await page.getByRole('button', { name: 'One last game →' }).click();

    // Hearts: a fake clock makes the 20 seconds instant.
    await page.clock.install();
    await page.getByRole('button', { name: 'Tap to start ♥' }).click();
    await page.clock.runFor(1000);
    await page
      .getByRole('button', { name: /^Catch the (big )?heart/ })
      .first()
      .click();
    await expect(page.getByTestId('hearts-score')).not.toHaveText('0');
    await page.clock.runFor(20000);
    await expect(page.getByTestId('hearts-end')).toContainText('The rest were already yours');
    await page.clock.runFor(3000);

    await expect(page.getByRole('heading', { name: 'Welcome home, Asha' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await expect(page.getByTestId('days-since')).not.toHaveText('0');
    await expect(page.getByTestId('days-wedding')).toBeVisible();
    await expect
      .poll(async () => (await readForHerProgress())?.['journeyCompletedAt'])
      .toBeTruthy();

    // Every later visit opens on Our space, not on the journey.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Welcome home, Asha' })).toBeVisible();

    // The jar never gives the same reason twice in a row.
    let previous = '';
    for (let i = 0; i < 6; i++) {
      await page.getByRole('button', { name: 'Pull a reason from the jar' }).click();
      const text = (await page.getByTestId('reason').textContent())?.trim() ?? '';
      expect(text).not.toBe(previous);
      previous = text;
    }

    await page.getByRole('button', { name: 'You miss me' }).click();
    await expect(page.getByTestId('open-when-body')).toHaveText('Close your eyes.');
    await expect
      .poll(async () => JSON.stringify((await readForHerProgress())?.['openedLetters']))
      .toContain('miss');

    // Watch it again restarts at the welcome.
    await page.getByRole('button', { name: 'Replay ↺' }).click();
    await expect(page.getByRole('heading', { name: /Hi Asha\./ })).toBeVisible();
  });

  test('leaving mid-journey resumes on the last reached scene', async ({
    page,
    loginAsPartner,
  }) => {
    await loginAsPartner();
    await page.getByRole('button', { name: 'Open the envelope' }).click();
    await page.getByRole('button', { name: "There's more →" }).click();
    await expect(page.getByText('Our stars matched. Now draw them.')).toBeVisible();
    await expect.poll(async () => (await readForHerProgress())?.['lastScene']).toBeTruthy();

    await page.reload();
    await expect(page.getByText('Our stars matched. Now draw them.')).toBeVisible();
  });

  test('the admin preview saves nothing', async ({ page, loginAsAdmin }) => {
    await loginAsAdmin();
    await page.goto('/for-you');
    await page.getByRole('button', { name: 'Open the envelope' }).click();
    await page.getByRole('button', { name: "There's more →" }).click();
    await expect(page.getByText('Our stars matched. Now draw them.')).toBeVisible();
    await tapAllStars(page);
    await expect(page.getByTestId('letter-full')).toBeVisible();
    expect(await readForHerProgress()).toBeNull();
  });

  test('the search plays Shortlisted → Accepted → Forever ♥ on its own, like the mock', async ({
    page,
    loginAsAdmin,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.clock.install();
    await loginAsAdmin();
    await page.goto('/for-you');
    await page
      .getByRole('navigation', { name: 'Preview' })
      .getByRole('button', { name: 'The search' })
      .click();
    await expect(page.getByRole('heading', { name: 'This is where I looked.' })).toBeVisible();

    // 12 cards at about 320 ms each, then her card.
    await page.clock.runFor(6_000);
    await expect(page.getByRole('heading', { name: 'Out of all of them…' })).toBeVisible();
    await expect(page.getByTestId('search-count')).toHaveText('1');
    await expect(page.getByTestId('her-status')).toHaveText('Shortlisted');

    await page.clock.runFor(2_200);
    await expect(page.getByTestId('her-status')).toHaveText('Accepted');
    await page.clock.runFor(1_200);
    await expect(page.getByTestId('her-status')).toHaveText('Forever ♥');
    await expect(page.getByText('∞')).toBeVisible();
    await expect(page.getByRole('button', { name: "There's more →" })).toBeVisible();
    await expect(page.getByRole('button', { name: /Accept/ })).toHaveCount(0);
  });

  test('accepting a promise stamps it first, then the card glides away', async ({
    page,
    loginAsAdmin,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.clock.install();
    await loginAsAdmin();
    await page.goto('/for-you');
    await page
      .getByRole('navigation', { name: 'Preview' })
      .getByRole('button', { name: 'Promises' })
      .click();
    const card = page.getByTestId('promise-card');
    await expect(card).toContainText('Promise 1 of 2');

    await page.getByRole('button', { name: 'Accept', exact: true }).click();
    // The stamp shows on the same card for a moment before it leaves.
    await page.clock.runFor(500);
    await expect(card).toContainText('Promise 1 of 2');
    await expect(card).toHaveClass(/\bstamped\b/);
    await expect(card).not.toHaveClass(/\bout\b/);

    await page.clock.runFor(500);
    await expect(card).toHaveClass(/\bout\b/);

    await page.clock.runFor(800);
    await expect(card).toContainText('Promise 2 of 2');
    await expect(card).not.toHaveClass(/\bstamped\b/);
  });
});
