// One-off: fills in the two fields the UX redesign added to every profile.
//
//   nameLower        name lower-cased, for name search
//   lastContactedAt  copied from updatedAt (or createdAt), for the "waiting longest" sort
//
// Only documents missing a field are touched, and only that field is written, so running it again
// is harmless. It signs in as the admin and goes through the security rules, which allow exactly
// this write (see lastContactedIsValid in firestore.rules), so deploy the rules first. The API key
// and project id come from src/environments/environment.ts; it asks for the admin email and
// password (the password is not shown as you type). Dry run by default:
//
//   node scripts/backfill-profile-fields.mjs            # report only
//   node scripts/backfill-profile-fields.mjs --apply    # write
//
// FIREBASE_API_KEY, FIREBASE_PROJECT_ID, ADMIN_EMAIL and ADMIN_PASSWORD override those, if set.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { collection, getDocs, getFirestore, updateDoc } from 'firebase/firestore/lite';

const apply = process.argv.includes('--apply');

/** Reads `key: '...'` from the (gitignored) environment.ts, so nothing has to be copied by hand. */
function fromEnvironmentFile(key) {
  let text;
  try {
    text = readFileSync(new URL('../src/environments/environment.ts', import.meta.url), 'utf8');
  } catch {
    return undefined;
  }
  return text.match(new RegExp(`\\b${key}\\s*:\\s*['"\`]([^'"\`]+)['"\`]`))?.[1];
}

/** Asks on the terminal; with `hidden`, what is typed is not shown. */
async function ask(question, { hidden = false } = {}) {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) {
    // Write the prompt itself, but none of the typed characters.
    rl._writeToOutput = (text) => {
      if (text.includes(question)) process.stdout.write(question);
    };
  }
  const answer = await rl.question(question);
  rl.close();
  if (hidden) process.stdout.write('\n');
  return answer.trim();
}

const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY ?? fromEnvironmentFile('apiKey');
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID ?? fromEnvironmentFile('projectId');
if (!FIREBASE_API_KEY || !FIREBASE_PROJECT_ID) {
  console.error('No apiKey/projectId: create src/environments/environment.ts, or set');
  console.error('FIREBASE_API_KEY and FIREBASE_PROJECT_ID.');
  process.exit(1);
}
if (FIREBASE_PROJECT_ID.startsWith('demo-')) {
  console.error(`${FIREBASE_PROJECT_ID} is an emulator project; there is nothing to backfill.`);
  process.exit(1);
}
console.log(`Project: ${FIREBASE_PROJECT_ID}${apply ? '' : ' (dry run)'}`);
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? (await ask('Admin email: '));
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? (await ask('Password: ', { hidden: true }));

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
