// Writes the "For Her" content to Firestore and fills in the profile count.
//
//   FIREBASE_API_KEY=... FIREBASE_PROJECT_ID=... ADMIN_EMAIL=... ADMIN_PASSWORD=... \
//     node scripts/seed-for-her.mjs scripts/for-her-content.json
//
// It signs in as the admin (the only account the security rules let write `forHer/content`).
// `searchedCount` is the number of documents in `profiles`, counted here because her own account
// is not allowed to read them.
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { collection, doc, getCount, getFirestore, setDoc } from 'firebase/firestore/lite';

const [file] = process.argv.slice(2);
const { FIREBASE_API_KEY, FIREBASE_PROJECT_ID, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!file || !FIREBASE_API_KEY || !FIREBASE_PROJECT_ID || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error('Usage: set FIREBASE_API_KEY, FIREBASE_PROJECT_ID, ADMIN_EMAIL, ADMIN_PASSWORD, then pass the content JSON file.');
  process.exit(1);
}

const app = initializeApp({ apiKey: FIREBASE_API_KEY, projectId: FIREBASE_PROJECT_ID, authDomain: `${FIREBASE_PROJECT_ID}.firebaseapp.com` });
await signInWithEmailAndPassword(getAuth(app), ADMIN_EMAIL, ADMIN_PASSWORD);

const db = getFirestore(app);
const content = JSON.parse(readFileSync(file, 'utf8'));
const { data } = await getCount(collection(db, 'profiles'));
content.searchedCount = data().count;
await setDoc(doc(db, 'forHer', 'content'), content);
console.log(`Wrote forHer/content (searchedCount = ${content.searchedCount}).`);
process.exit(0);
