// One-off: fills in the two fields the UX redesign added to every profile.
//
//   nameLower        name lower-cased, for name search
//   lastContactedAt  copied from updatedAt (or createdAt), for the "waiting longest" sort
//
// Only documents missing a field are touched, and only that field is written, so running it again
// is harmless. It signs in as the admin and goes through the security rules, which allow exactly
// this write (see lastContactedIsValid in firestore.rules). Dry run by default:
//
//   FIREBASE_API_KEY=... FIREBASE_PROJECT_ID=... ADMIN_EMAIL=... ADMIN_PASSWORD=... \
//     node scripts/backfill-profile-fields.mjs            # report only
//   ... node scripts/backfill-profile-fields.mjs --apply  # write
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { collection, getDocs, getFirestore, updateDoc } from 'firebase/firestore/lite';

const apply = process.argv.includes('--apply');
const { FIREBASE_API_KEY, FIREBASE_PROJECT_ID, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!FIREBASE_API_KEY || !FIREBASE_PROJECT_ID || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error('Usage: set FIREBASE_API_KEY, FIREBASE_PROJECT_ID, ADMIN_EMAIL, ADMIN_PASSWORD.');
  process.exit(1);
}

const app = initializeApp({
  apiKey: FIREBASE_API_KEY,
  projectId: FIREBASE_PROJECT_ID,
  authDomain: `${FIREBASE_PROJECT_ID}.firebaseapp.com`,
});
await signInWithEmailAndPassword(getAuth(app), ADMIN_EMAIL, ADMIN_PASSWORD);
const db = getFirestore(app);

const snapshot = await getDocs(collection(db, 'profiles'));
const updates = [];
for (const docSnap of snapshot.docs) {
  const data = docSnap.data();
  const patch = {};
  // Must equal the rules' name.lower(), so the same plain lower-casing as toNameSearchKey.
  if (typeof data.name === 'string' && data.nameLower !== data.name.toLowerCase()) {
    patch.nameLower = data.name.toLowerCase();
  }
  if (!('lastContactedAt' in data)) {
    const since = data.updatedAt ?? data.createdAt;
    if (since) patch.lastContactedAt = since;
  }
  if (Object.keys(patch).length) updates.push({ ref: docSnap.ref, patch });
}

console.log(`${snapshot.size} profiles, ${updates.length} need fields filled in.`);
if (!apply) {
  console.log('Dry run: nothing written. Re-run with --apply to write.');
  process.exit(0);
}

// One write per document, so a legacy document the rules refuse (say, one without a matrimonyId)
// is reported and skipped instead of failing everything with it.
let written = 0;
const failed = [];
for (const { ref, patch } of updates) {
  try {
    await updateDoc(ref, patch);
    written++;
  } catch (error) {
    failed.push(`${ref.id}: ${error.code ?? error.message}`);
  }
}
console.log(`Wrote ${written} / ${updates.length}.`);
if (failed.length) console.log(`Failed (${failed.length}):\n  ${failed.join('\n  ')}`);
process.exit(failed.length ? 1 : 0);
