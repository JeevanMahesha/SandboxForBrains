import { expect, type Page } from '@playwright/test';

/** Taps the ten stars in order. */
export async function tapAllStars(page: Page): Promise<void> {
  for (let i = 1; i <= 10; i++) {
    await page.getByRole('button', { name: `Star ${i} of 10`, exact: true }).click();
  }
}

/** Returns the card indexes of each pair (index = position in the grid, 0-based). */
export async function pairGroups(page: Page): Promise<number[][]> {
  // evaluateAll does not wait: make sure the scene has rendered all twelve cards first.
  await expect(page.locator('button[data-pair]')).toHaveCount(12);
  const pairs = await page
    .locator('button[data-pair]')
    .evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset['pair'] ?? ''));
  const groups = new Map<string, number[]>();
  pairs.forEach((pair, index) => groups.set(pair, [...(groups.get(pair) ?? []), index]));
  return [...groups.values()];
}

/** Clicks both cards of every pair. */
export async function matchAllPairs(page: Page): Promise<void> {
  const cards = page.locator('button[data-pair]');
  for (const [a, b] of await pairGroups(page)) {
    await cards.nth(a!).click();
    await cards.nth(b!).click();
  }
}

/** Pops every balloon (each carries one word of the sentence). */
export async function popAllBalloons(page: Page): Promise<void> {
  const balloons = page.getByRole('button', { name: /^Balloon \d+ of \d+$/ });
  await expect(balloons.first()).toBeVisible();
  const count = await balloons.count();
  for (let i = 0; i < count; i++) await balloons.nth(i).click({ force: true });
}
