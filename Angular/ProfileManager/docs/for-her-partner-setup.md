# "For Her": setting up and managing the partner account

This guide explains how to give the partner ("her") an account in production, load her content, check it, and change it later. Follow it yourself, or give it to an AI assistant (Gemini, ChatGPT, Claude) together with the prompt in [§10](#10-prompt-for-an-ai-assistant).

Nothing in this guide is secret. Passwords, her email address and your personal content are never written in the repository. You keep them yourself.

---

## 1. How it works (the short version)

| Thing | Where it lives | Who can change it |
|---|---|---|
| Her login (email + password) | Firebase **Authentication** | You, in the Firebase console |
| The tag that makes her account a partner: custom claim `partner: true` | On her Authentication account | Only server-side tools (Cloud Shell, Admin SDK, Firebase MCP). **Not the console UI.** |
| Everything she reads (name, letter, promises, reasons, open-when letters, dates, balloon sentence, profile count) | Firestore document **`forHer/content`** | You (admin). She can only read it. |
| Her progress (which scene she reached, when she finished, which letters she opened) | Firestore document **`forHer/progress`** | She writes it while using the app. You can read and delete it. |

What the app does with these:

- **When she signs in**, the app reads her custom claim:
  - `admin: true` → profile manager (you).
  - `partner: true` → the `/for-you` area (her). She can never open the profile list. `/` sends her to `/for-you`.
  - neither → treated as an unknown account. The app shows the profile list, but `firestore.rules` blocks every profile read, so it stays empty.
- **`firestore.rules` protects the data:**
  - `profiles`: admin only. The partner can never read them.
  - `forHer/content`: the admin writes it, and the admin and the partner can read it.
  - `forHer/progress`: the partner writes only these fields: `lastScene`, `journeyCompletedAt`, `promisesAcceptedAt`, `openedLetters`, `lastReasonIndex`. The admin can read it, and nobody can delete it from the app.
- **Her pages are always light mode**, whatever her phone or the theme setting says.
- **Her first visit** plays the whole journey: intro (≈18 s) → envelope → the search → stars game → letter → find our pairs → promises → pop the balloons → **Our space**. Every later sign-in opens straight on Our space. "Replay" on Our space plays the journey again.
- **You (admin) can preview everything** at `/for-you`. A Preview bar at the top jumps to any scene, and nothing is saved while you preview.

---

## 2. Project facts

| Item | Value |
|---|---|
| Firebase project id | `profilearc-36174` |
| Hosting site | `profilearc` (usually `https://profilearc.web.app`) |
| Her area | `https://<your site>/for-you` |
| Partner claim | `partner` = `true` (boolean) |
| Admin claim (yours only) | `admin` = `true` |
| Content document | Firestore: collection `forHer`, document `content` |
| Progress document | Firestore: collection `forHer`, document `progress` |
| Content template | `scripts/for-her-content.example.json` |
| Your filled-in content | `scripts/for-her-content.json` (git-ignored, never commit it) |
| Upload script | `scripts/seed-for-her.mjs` |
| Firebase console | https://console.firebase.google.com/project/profilearc-36174 |
| Cloud Shell | https://shell.cloud.google.com/?show=terminal |

---

## 3. What you need before you start

- [ ] **Her email** and a **password** for her (at least 6 characters).
- [ ] **Her name** as it should appear on screen. This is `displayName`.
- [ ] **Your "yes" date** and **wedding date** as `YYYY-MM-DD`.
- [ ] **Your admin login** (email + password). The upload script signs in as you.
- [ ] **The web API key** from `src/environments/environment.ts` (`firebase.apiKey`). It is not secret, but it is not committed either.
- [ ] Access to the Google account that **owns** the Firebase project. You need it for Cloud Shell.

---

## 4. Step 1: create her account (Firebase console UI)

1. Open **Firebase console → Authentication → Users**: https://console.firebase.google.com/project/profilearc-36174/authentication/users
2. Click **Add user**, enter her **email** and **password**, then click **Add user**.
3. In the users table, copy her **User UID**, the long ID in the last column. You need it in Step 2.
4. **Do not give her the login yet.** Set the partner tag first (Step 2). If she signs in before the tag is set, the app treats her account as unknown and shows the empty profile list.

---

## 5. Step 2: set the partner tag (custom claim)

> **There is no button for this in the Firebase console.** Custom claims can only be set server-side. Use option A. Use B or C only if A is not possible.

### Option A: Cloud Shell (recommended: browser only, nothing to install)

1. Open Cloud Shell: https://shell.cloud.google.com/?show=terminal (signed in with the project owner's Google account).
2. Paste the following, replacing `HER_UID` with the UID from Step 1:

```bash
gcloud config set project profilearc-36174

curl -s -X POST "https://identitytoolkit.googleapis.com/v1/projects/profilearc-36174/accounts:update" \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H "x-goog-user-project: profilearc-36174" \
  -H "Content-Type: application/json" \
  -d '{"localId":"HER_UID","customAttributes":"{\"partner\":true}"}'
```

3. If Cloud Shell asks to **Authorize**, click it. A successful reply contains `"localId": "HER_UID"`.
4. **Check it** (see also [§8](#8-how-to-see-what-is-set)):

```bash
curl -s -X POST "https://identitytoolkit.googleapis.com/v1/projects/profilearc-36174/accounts:lookup" \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H "x-goog-user-project: profilearc-36174" \
  -H "Content-Type: application/json" \
  -d '{"localId":["HER_UID"]}' | grep customAttributes
```

Expected output: `"customAttributes": "{\"partner\":true}"`

> `customAttributes` **replaces** all custom claims on that account. Her account must have only `{"partner":true}`. **Never** put `admin` on her account.

### Option B: Node script with the Admin SDK (on your computer)

Use this if Cloud Shell is not available. It needs a service-account key. That key is a real secret: delete it afterwards and never commit it.

1. Firebase console → **Project settings → Service accounts → Generate new private key**. Save it outside the repository, e.g. `~/keys/profilearc-admin.json`.
2. In an empty folder **outside** the repository:

```bash
npm init -y && npm install firebase-admin
cat > set-partner.mjs <<'EOF'
import { readFileSync } from 'node:fs';
import admin from 'firebase-admin';
const [keyFile, uid] = process.argv.slice(2);
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(readFileSync(keyFile, 'utf8'))) });
await admin.auth().setCustomUserClaims(uid, { partner: true });
const user = await admin.auth().getUser(uid);
console.log(user.email, user.customClaims);
EOF
node set-partner.mjs ~/keys/profilearc-admin.json HER_UID
```

3. Expected output: `her@email { partner: true }`. Then **delete the key file**. You can also revoke the key in the console (Service accounts → Manage service account permissions → Keys).

### Option C: an AI assistant with the Firebase MCP server

Claude Code in this repository has the Firebase MCP server configured (`.mcp.json`). Ask: *"Look up the Firebase Auth user with email X and set the custom claim `partner` to `true`. Show me the account before you change it."* It uses `auth_get_users` and then `auth_update_user`.

### If she already signed in before the tag was set

Claims are loaded at sign-in. Ask her to **sign out and sign in again**. Session sign-in ends when the browser is closed anyway.

---

## 6. Step 3: load her content (`forHer/content`)

Without this document, her page shows **"Something is not ready yet"**.

### Option A: the upload script (recommended)

1. Copy the template (the copy is git-ignored):

```bash
cd Angular/ProfileManager
cp scripts/for-her-content.example.json scripts/for-her-content.json
```

2. Edit `scripts/for-her-content.json`. At minimum set `displayName`, `yesDate` and `weddingDate`. See the field reference below. The letter, promises, reasons, open-when letters, pass lines and balloon sentence are already written.
3. Upload it. This signs in as **you** (the admin), counts your real profiles into `searchedCount` and writes the document:

```bash
FIREBASE_API_KEY=<apiKey from src/environments/environment.ts> \
FIREBASE_PROJECT_ID=profilearc-36174 \
ADMIN_EMAIL=<your admin email> \
ADMIN_PASSWORD=<your admin password> \
  node scripts/seed-for-her.mjs scripts/for-her-content.json
```

Expected output: `Wrote forHer/content (searchedCount = N).`

- Run the same command again whenever you change the content or want the profile count refreshed. It replaces the whole document.
- The command puts your password in your shell history. To avoid that, start it with a space (zsh/bash ignore such lines if `HIST_IGNORE_SPACE` / `HISTCONTROL=ignorespace` is set), or `export` the variables in a session you close afterwards.

### Option B: by hand in the Firebase console UI

Firestore Database → **Start collection** `forHer` → **Document ID** `content` → add each field from the table below with the right type. This works, but it is slow for the long lists, and `searchedCount` must be typed in yourself (count the documents in `profiles`).

### Field reference for `forHer/content`

| Field | Type | Required | Where it shows | If missing |
|---|---|---|---|---|
| `displayName` | string | **yes** | "Hi {name}", intro "Getting things ready for {name}", her card in the search, "Welcome home, {name}" | her name shows as "undefined" |
| `searchedCount` | number (integer) | **yes** | Counter in "This is where I looked." (falls to 1) | counter shows "NaN" (the upload script always sets it) |
| `greeting` | string | no | Second line of the welcome | "This place was built for you." |
| `searchLine` | string | no | Handwritten line under her card ("Forever ♥") | "…it was always going to be you." |
| `letter` | array of strings (one per paragraph; `\n` = line break) | recommended | The letter scene, written out by hand | empty letter |
| `promises` | array of strings | recommended | Promise card stack (scene 6) and "My promises to you" on Our space | scene skips to "It's a match" |
| `passQuips` | array of strings | no | Shown when she tries to swipe a promise away | three built-in lines |
| `balloonLine` | string (max 10 words) | no | The sentence the balloons spell, one word per balloon | "You are my favourite person, today and always" |
| `reasons` | array of strings | recommended | Reasons jar on Our space (random, never twice in a row) | tile hidden |
| `openWhen` | array of maps `{ id: string, title: string, body: string }` | recommended | "Open when…" letters on Our space, opened as a popup. `id` must be unique and never change (it marks letters as read). `body` may contain `\n`. | tile hidden |
| `yesDate` | string `YYYY-MM-DD` | recommended | "Since you said yes … days" | tile hidden |
| `weddingDate` | string `YYYY-MM-DD` | recommended | "Until our wedding … days to go", or after the date "Since our wedding … days married" | tile hidden |

Current text (letter signed "Jeevan", 7 promises, 6 pass lines, 22 reasons, 6 open-when letters, the balloon sentence) is in `scripts/for-her-content.example.json`.

---

## 7. Step 4: test, then reset her progress

1. Open your site in a **private / incognito window** and sign in with **her** email and password.
2. Check:
   - you land on `/for-you`, with the intro (≈18 s) and then the envelope;
   - opening `/` sends you back to `/for-you`, and no profile is ever visible;
   - pages stay light even if the device is in dark mode;
   - her name, the letter, the promises, the balloon sentence and Our space look right.
3. Testing as her **saves progress**. Before you send her the link, reset it:
   - Firebase console → **Firestore Database → `forHer` → `progress` → ⋮ → Delete document**.
   - Without this she would skip the journey and land on Our space.
4. You can also check everything without touching her progress: sign in as **yourself** and open `/for-you`. The Preview bar jumps to every scene and nothing is saved.
5. Send her the link and her password.

---

## 8. How to see what is set

| What | Where / how |
|---|---|
| Her account exists, last sign-in | Firebase console → Authentication → Users |
| Her claims (`partner: true`) | Not visible in the console UI. Use the `accounts:lookup` command in [§5](#5-step-2-set-the-partner-tag-custom-claim) (Cloud Shell), the Admin SDK script (it prints `customClaims`), or ask an AI assistant with Firebase MCP to "get the auth user with email X". |
| Her content | Firestore Database → `forHer` → `content` |
| Her progress | Firestore Database → `forHer` → `progress`. `lastScene` (0 welcome · 1 search · 2 stars · 3 letter · 4 pairs · 5 promises · 6 balloons · 7 Our space), `journeyCompletedAt`, `promisesAcceptedAt`, `openedLetters` (ids of opened open-when letters), `lastReasonIndex` |
| What she sees | Sign in as yourself → `/for-you` → Preview bar |

---

## 9. Common tasks later

| Task | How |
|---|---|
| Change the letter, promises, reasons, open-when letters, balloon sentence, dates or name | Edit `scripts/for-her-content.json` and run the upload command again ([§6](#6-step-3-load-her-content-forhercontent)). Or edit the field in Firestore → `forHer/content`. |
| Refresh the profile count | Run the upload command again (it recounts `profiles`). |
| Add a new open-when letter | Add `{ "id": "new-unique-id", "title": "…", "body": "…" }` to `openWhen` and upload. Never reuse or rename an existing `id`. |
| Let her see the journey again as new | Delete `forHer/progress`. Or she taps **Replay** on Our space, which keeps her progress. |
| Change her password | Authentication → Users → ⋮ on her row → **Reset password** (sends her an email), or delete and recreate the account (then set the claim again). |
| Temporarily block her account | Authentication → Users → ⋮ → **Disable account** (Enable to undo). |
| Remove the partner tag | Same `accounts:update` command as §5, with `"customAttributes":"{}"`. |
| New/different partner account | Create the account (§4) and set the claim (§5). There is only one content and one progress document, shared by every partner account. |

---

## 10. Prompt for an AI assistant

Copy this, fill in the parts in angle brackets, and paste it to Gemini, ChatGPT or Claude together with this file:

```text
I have an Angular + Firebase app (project id profilearc-36174). It has a "For Her" area for a
partner account. Read the attached guide (docs/for-her-partner-setup.md) first and follow it
exactly. Do not change anything that the guide does not mention.

What I want to do: <e.g. "create the partner account and set the partner claim" /
"update the reasons jar" / "check that her account has the partner claim">.

Details:
- Her email: <her email>            (never put this in a file in the repository)
- Her name on screen: <name>
- Yes date: <YYYY-MM-DD>, wedding date: <YYYY-MM-DD>

Rules:
- Her account gets ONLY the custom claim {"partner": true}. Never "admin".
- Custom claims cannot be set in the Firebase console UI; use Cloud Shell (§5 option A).
- Content goes to Firestore document forHer/content (field reference in §6).
- After testing as her, delete Firestore document forHer/progress.
- Give me each command to run and tell me what output to expect; ask before anything that
  deletes data.
```

---

## 11. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| She sees the (empty) profile list, or errors | Her account has no `partner` claim, or she signed in before it was set | Set the claim (§5), then she signs out and in again |
| "Something is not ready yet" on her page | `forHer/content` does not exist | Upload the content (§6) |
| She lands on Our space instead of the journey | `forHer/progress` exists from a test | Delete `forHer/progress` (§7) |
| Cloud Shell: `PERMISSION_DENIED` or "requires a quota project" | Wrong Google account, or header missing | `gcloud auth list` should show the project owner; keep the `x-goog-user-project` header |
| Upload script: `auth/invalid-credential` | Wrong admin email/password, or wrong API key | Check `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `FIREBASE_API_KEY` |
| Upload script: `permission-denied` | The signed-in account is not admin | Use your own admin account (the one with `admin: true`) |
| A tile is missing on Our space | That field is missing or empty in `forHer/content` | Add the field (§6 table) |
| Day counters look wrong | Dates not in `YYYY-MM-DD` | Fix `yesDate` / `weddingDate` |

---

## 12. Security checklist

- Her account: only `{"partner": true}`. Never `admin`.
- Never commit `scripts/for-her-content.json`, `src/environments/environment.ts`, or any service-account key. The first two are git-ignored.
- Never put her email address or any password in a file in the repository.
- The partner can never read `profiles`. `firestore.rules` enforces it, and `e2e/rules/firestore.rules.spec.ts` tests it.
- To see what she sees, preview as admin at `/for-you`. It saves nothing.
