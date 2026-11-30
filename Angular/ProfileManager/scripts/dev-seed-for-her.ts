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
    "Hey you,",
    "I've rewritten this letter so many times, because no words feel big enough for what you mean to me. So I'll just say it simply.",
    "I love you. I love the way you care about the little things. I love how you listen, really listen. I love that when I'm with you, I don't feel like I'm waiting for anything else.",
    "There will be hard days. I can't promise they won't come. But I can promise that on every one of them, I'll choose you again. And on the good days, I'll choose you twice.",
    "You are my peace, my best friend, and the answer to every prayer I didn't know how to say out loud.",
    "Thank you for saying yes. I'll spend the rest of my life making you glad you did.",
    "Yours, today and every day,\nJeevan",
  ],
  promises: [
    "I promise to always save you the last bite. Even of the good stuff.",
    "I promise to let you have the warm side of the bed. And most of the blanket.",
    "I promise to laugh at your jokes, even the ones I've heard five times.",
    "I promise never to finish our show without you.",
    "I promise to listen, really listen, even when I'm tired.",
    "I promise to make you laugh on the days you don't feel like smiling.",
    "I promise to choose you, every single day, especially the hard ones.",
  ],
  passQuips: [
    "Nice try. That one is non-negotiable 😄",
    "Swipe right, my love. It's the only direction that works.",
    "That button is just for decoration 😄",
    "Error: rejecting Jeevan is not supported.",
    "Nice try. These promises are non-refundable.",
    "Are you sure? Asking again… no wait, you can't.",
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
