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
  balloonLine: 'You are my favourite person, today and always',
  reasons: [
    "The way your eyes light up when you talk about something you love.",
    "You make ordinary days feel like something worth remembering.",
    "Your laugh. Especially the one you try to hide.",
    "You care about people even when nobody is watching.",
    "You remember the little things I say.",
    "With you, I never have to pretend.",
    "You make me want to be a better man.",
    "The way you say my name.",
    "You are kind, even on the days the world isn't kind to you.",
    "You make silence feel comfortable.",
    "You believe in me, sometimes more than I do.",
    "Your stubbornness. Yes, even that.",
    "The way you make a long day disappear with one message.",
    "You are brave in quiet ways most people never notice.",
    "You turn small moments into memories.",
    "You love with your whole heart.",
    "Talking to you never feels like enough time.",
    "You are beautiful, and somehow you still don't know it.",
    "You make me laugh at myself.",
    "Your patience with me.",
    "You feel like home.",
    "You said yes.",
  ],
  openWhen: [
    {"id": "miss", "title": "💌 you miss me", "body": "Close your eyes for a second. Wherever I am right now, I am thinking about you. Distance only means there is more to hug when I see you.\n\nCall me. I'll pick up.\n\nJeevan"},
    {"id": "bad-day", "title": "🌧️ it's a bad day", "body": "Bad days don't last. You do.\n\nYou don't have to be strong right now. Get some water, take a deep breath, and let me carry some of it. Tell me everything. I am on your side, always.\n\nJeevan"},
    {"id": "argued", "title": "😤 we just argued", "body": "I'm probably already sorry. Even when we disagree, we are still on the same team.\n\nI would rather be with you and wrong than right and without you. Come here. Let's find each other again.\n\nJeevan"},
    {"id": "sleep", "title": "🌙 you can't sleep", "body": "Somewhere, I'm wishing you a quiet mind.\n\nThink of the warm side of the bed (it's yours, I promised). Breathe slowly. Tomorrow will be kind to you, and I'll be there for it.\n\nGoodnight, my love.\nJeevan"},
    {"id": "laugh", "title": "😄 you need a laugh", "body": "Reminder: you tried to reject one of my promises, and the app said no.\n\nAlso, I am still practising my dance moves for the wedding. You have been warned.\n\nJeevan"},
    {"id": "proud", "title": "🌟 you did something great", "body": "I knew you could. I always know you can.\n\nI am so proud of you, and I want to hear every detail. Tonight we celebrate. Your choice of dessert.\n\nJeevan"},
  ],
  yesDate: '2026-01-01',
  weddingDate: '2027-06-01',
});

console.log(`
Ready. Open http://127.0.0.1:4300/login and sign in as:
  her:   ${PARTNER_USER.email} / ${PARTNER_USER.password}   -> the journey
  you:   ${ADMIN_USER.email} / ${ADMIN_USER.password}   -> profile list; then open /for-you to preview
`);
