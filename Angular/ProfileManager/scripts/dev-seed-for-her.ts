// Fills the LOCAL Firebase emulators with the two accounts and demo content so the "For Her"
// screens can be looked at in a browser. Emulator only (project id demo-profilemanager).
//
//   pnpm emulators            (terminal 1, keep running)
//   pnpm dev:for-her          (terminal 2: this script)
//   pnpm start:e2e            (terminal 3, app on http://127.0.0.1:4300)
import {
  ADMIN_USER,
  PARTNER_USER,
  clearAuth,
  createAdminUser,
  createPartnerUser,
  makeProfile,
  seedForHerContent,
  seedProfiles,
} from '../e2e/support/emulator.ts';

await clearAuth();
await createAdminUser();
await createPartnerUser();
await seedProfiles(Array.from({ length: 12 }, (_, i) => makeProfile(i)));
await seedForHerContent({
  displayName: 'Partner name',
  searchedCount: 128,
  searchLine: '…it was always going to be you.',
  letter: [
    'DEMO TEXT: the real letter is written from your own memories.',
    'This is only here so you can see how the letter writes itself out, paragraph by paragraph.',
    'Yours, always.',
  ],
  promises: [
    'I will always save you the last bite.',
    'DEMO promise two.',
    'DEMO promise three.',
  ],
  reasons: ['DEMO reason one', 'DEMO reason two', 'DEMO reason three'],
  openWhen: [
    { id: 'miss', title: '💌 you miss me', body: 'DEMO: read this and know I am thinking of you.' },
    { id: 'bad-day', title: '🌧️ it\'s a bad day', body: 'DEMO: this too will pass, and I am here.' },
  ],
  yesDate: '2026-01-01',
  weddingDate: '2027-06-01',
});

console.log(`
Ready. Open http://127.0.0.1:4300/login and sign in as:
  her:   ${PARTNER_USER.email} / ${PARTNER_USER.password}   -> the journey
  you:   ${ADMIN_USER.email} / ${ADMIN_USER.password}   -> profile list; then open /for-you to preview
`);
