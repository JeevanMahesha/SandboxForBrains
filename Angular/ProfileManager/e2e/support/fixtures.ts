import { expect, type Page, test as base } from '@playwright/test';
import {
  ADMIN_USER,
  AUTH_SESSION_KEY,
  PARTNER_USER,
  PROJECT_ID,
  adminSessionEntry,
  clearFirestore,
} from './emulator';

interface Fixtures {
  /** Auto fixture: every browser test starts from an empty Firestore. */
  resetFirestore: void;
  /** Points the app at this worker's own Firestore project before it boots. */
  workerProject: void;
  /**
   * Starts the test signed in as the admin without touching the login form: the Firebase session
   * entry is written to `sessionStorage` before the app boots (session persistence is per-tab,
   * so this runs per test) and the app opens on the list. Use `loginThroughForm` where the login
   * form itself is under test.
   */
  loginAsAdmin: () => Promise<void>;
  /** Starts signed in as the partner (same mechanism as `loginAsAdmin`) and opens `/`. */
  loginAsPartner: () => Promise<void>;
  /** Logs in through the real login form. */
  loginThroughForm: () => Promise<void>;
}

export const test = base.extend<Fixtures>({
  workerProject: [
    async ({ context }, use) => {
      await context.addInitScript((id) => localStorage.setItem('e2e-project-id', id), PROJECT_ID);
      await use();
    },
    { auto: true },
  ],
  resetFirestore: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await clearFirestore();
      await use();
    },
    { auto: true },
  ],
  loginAsAdmin: async ({ page }, use) => {
    await use(async () => {
      const entry = await adminSessionEntry();
      // The flag makes this a one-off per tab: after the app logs out (or a reload) the entry
      // must stay gone instead of being written back on the next navigation.
      await page.addInitScript(
        ([key, value]) => {
          if (!sessionStorage.getItem('e2e-session-seeded')) {
            sessionStorage.setItem('e2e-session-seeded', '1');
            sessionStorage.setItem(key, value);
          }
        },
        [AUTH_SESSION_KEY, entry],
      );
      await page.goto('/');
      await expect(page).toHaveURL(/\/$/);
    });
  },
  loginAsPartner: async ({ page }, use) => {
    await use(async () => {
      const entry = await adminSessionEntry(PARTNER_USER);
      await page.addInitScript(
        ([key, value]) => {
          if (!sessionStorage.getItem('e2e-session-seeded')) {
            sessionStorage.setItem('e2e-session-seeded', '1');
            sessionStorage.setItem(key, value);
          }
        },
        [AUTH_SESSION_KEY, entry],
      );
      await page.goto('/');
    });
  },
  loginThroughForm: async ({ page }, use) => {
    await use(async () => {
      await page.goto('/login');
      await page.locator('#login-email').fill(ADMIN_USER.email);
      await page.locator('#login-password').fill(ADMIN_USER.password);
      await page.getByRole('button', { name: 'Login' }).click();
      await expect(page).toHaveURL(/\/$/);
    });
  },
});

export { expect };

/** Picks an option from a Spartan `hlm-select`: open its combobox trigger, click the option. */
export async function pickOption(
  page: Page,
  hostSelector: string,
  optionText: string,
): Promise<void> {
  await page.locator(`${hostSelector} [role="combobox"]`).click();
  await page.getByRole('option', { name: optionText, exact: true }).click();
}

/** Profile cards (desktop grid and mobile list share the same test id; skeletons are excluded). */
export function profileRows(page: Page) {
  return page.getByTestId('profile-card');
}

/** Opens the first listed profile in the View or Edit drawer through its card button. */
export async function openProfileDrawer(page: Page, action: 'View' | 'Edit'): Promise<void> {
  await profileRows(page).first().getByRole('button', { name: action }).click();
}

/** The "N profile(s)" total under the list (inside "Showing X of N profiles" when more exist). */
export function profilesTotal(page: Page) {
  return page.getByTestId('profiles-total');
}

/** The "Show N more" button under the list (only there while more rows exist). */
export function showMoreButton(page: Page) {
  return page.getByRole('button', { name: /^Show \d+ more$/ });
}

/**
 * The status chip row ("Profile status" group: Active, All, then every status), shown on every
 * screen size. Each chip's name is its label followed by its count once the counts have loaded.
 */
export function statusChips(page: Page) {
  return page.getByRole('group', { name: 'Profile status' });
}

/** One chip of the status row by its label ("Active", "All", "Contacted", ...), count ignored. */
export function statusChip(page: Page, label: string) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return statusChips(page).getByRole('button', { name: new RegExp(`^${escaped}( \\d+)?$`) });
}

/** Picks a status chip; "All" shows every profile, "Active" (the default) all but the finished. */
export async function selectStatusFilter(page: Page, label: string): Promise<void> {
  await statusChip(page, label).click();
  await expect(statusChip(page, label)).toHaveAttribute('aria-pressed', 'true');
}

/** Opens the create wizard from the list toolbar (step 1 of 3). */
export async function openNewProfileWizard(page: Page): Promise<void> {
  await page.locator('app-toolbar').getByRole('button', { name: 'Add Profile' }).click();
  await expect(page).toHaveURL(/\/profiles\/new$/);
  await expect(page.getByRole('heading', { name: 'Add New Profile' })).toBeVisible();
}

/** Advances the wizard; only one step's panel exists at a time. */
export async function wizardContinue(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Continue' }).click();
}

export interface WizardProfile {
  name: string;
  mobile: string;
  matrimonyId: string;
  /** Status option label; omitted keeps the wizard's default (New). */
  status?: string;
  zodiac: string;
  /** Star option label; omitted leaves the star unset. */
  star?: string;
  age: string;
  state: string;
  city: string;
}

/**
 * Fills the three wizard steps with the given values and stops on step 3 (the Save button),
 * so each spec can still assert on the final submit itself.
 */
export async function fillWizardProfile(page: Page, profile: WizardProfile): Promise<void> {
  await page.locator('#name').fill(profile.name);
  await page.locator('#mobile').fill(profile.mobile);
  await page.locator('#matrimony').fill(profile.matrimonyId);
  if (profile.status) {
    await pickOption(page, 'hlm-select#profile_status', profile.status);
  }
  await wizardContinue(page);

  await pickOption(page, 'hlm-select#zodiac_sign', profile.zodiac);
  if (profile.star) {
    await pickOption(page, 'hlm-select#star_sign', profile.star);
  }
  await page.locator('#age').fill(profile.age);
  await wizardContinue(page);

  await pickOption(page, 'hlm-select#state', profile.state);
  await pickOption(page, 'hlm-select#city', profile.city);
}

/**
 * Asserts every visible button/combobox/textbox inside `app-toolbar` lies fully inside the
 * viewport horizontally (i.e. nothing is clipped at the page edge), except those inside the
 * horizontally scrolling status chip group, which scrolls by design.
 */
export async function expectToolbarControlsUnclipped(page: Page): Promise<void> {
  const clipped = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out: string[] = [];
    document
      .querySelectorAll('app-toolbar button, app-toolbar [role="combobox"], app-toolbar input')
      .forEach((el) => {
        // The status chip row scrolls sideways on phones by design; its chips may sit past the edge.
        if (el.closest('[role="group"][aria-label="Profile status"]')) return;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        if (r.left < -0.5 || r.right > width + 0.5) {
          out.push(
            `${el.textContent?.trim() || el.getAttribute('aria-label')}@${r.left}-${r.right}`,
          );
        }
      });
    return out;
  });
  expect(clipped, 'toolbar controls clipped by the viewport').toEqual([]);
}

/** Leaves a dirty create wizard via the header link and confirms the discard prompt. */
export async function leaveWizardAndDiscard(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Back to profiles' }).click();
  const dialog = page.getByRole('dialog', { name: 'Discard this new profile?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Discard' }).click();
}

/** Switches the edit drawer to its "Notes" tab (the tab resets to "Details" on every open). */
export async function openNotesTab(page: Page): Promise<void> {
  const tab = page.getByRole('tab', { name: /^Notes/ });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}
