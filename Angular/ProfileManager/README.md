# ProfileManager

An Angular 22 single-page app for managing matrimony profiles. It talks straight to Firebase (Auth
and Firestore) from the browser; there is no backend server. UI is Spartan-ng and Tailwind CSS 4.

Architecture, conventions and the reasons behind them live in [CLAUDE.md](CLAUDE.md). This file
only covers getting the project running.

## Prerequisites

- **Node.js 24** (see `.node-version`; `package.json` requires `>=24.0.0` and `.npmrc` enforces it).
- **pnpm 12** (`pnpm --version`; the lockfile format needs it).
- **Java** for the Firestore emulator (see [Testing](#testing)).

## Setup

```bash
pnpm install --frozen-lockfile
cp src/environments/environment.template.ts src/environments/environment.ts
```

Then fill in your Firebase web config in `src/environments/environment.ts`. That file is
gitignored and the app will not build without it. It must keep `useEmulators: false`.

## Commands

Run everything from this folder (`Angular/ProfileManager`).

```bash
pnpm start            # dev server at http://localhost:4200
pnpm build            # production build into dist/ (size budgets are enforced)
pnpm watch            # development build, rebuilds on change
pnpm lint             # ESLint over src (pnpm lint:fix to fix)
pnpm format           # Prettier over src and e2e (pnpm format:check to only check)
pnpm emulators        # Firebase Auth and Firestore emulators (project demo-profilemanager)
pnpm start:e2e        # dev server wired to the emulators on http://127.0.0.1:4300
pnpm e2e              # end-to-end tests (see below)
```

A Husky pre-commit hook runs `lint-staged` (ESLint and Prettier on staged files).

## Deploying

```bash
pnpm run firebase:deploy
```

This runs `pnpm lint`, `pnpm format:check` and the full `pnpm e2e` suite, and only then
`firebase deploy --only hosting:profilearc,firestore` (hosting, Firestore rules and indexes).
`firebase deploy` builds the app itself (hosting deploys from source), so there is no separate
`pnpm build` step. If any step fails, nothing is deployed.

## Testing

There are no unit tests by design. The app is a thin UI over Firebase, so its risk lives at the
integration seams (Firestore queries and rules, auth timing, drawer state). Those are covered by
end-to-end tests that run against the **Firebase emulators**, never against the real project.

### Prerequisites

The Firestore emulator needs a Java runtime:

```bash
brew install openjdk
echo 'export PATH=/opt/homebrew/opt/openjdk/bin:$PATH' >> ~/.zshrc   # or add it to your shell profile
java -version
```

Playwright's browser is installed once with `pnpm exec playwright install chromium`.

### Running

```bash
pnpm e2e            # ng e2e: starts the emulators + dev server (e2e config), runs everything
pnpm e2e:ui         # same, in the Playwright UI
pnpm e2e:headed     # same, with a visible browser
pnpm e2e:rules      # only the Firestore security-rules tests (no browser)
```

To iterate without restarting servers, run `pnpm emulators` and `pnpm start:e2e` in two terminals
and then `pnpm exec playwright test` as often as you like.

Playwright normally uses its own Chromium (`pnpm exec playwright install chromium`). If that build
is not installed, for example because its CDN is unreachable on your network, the config falls back
to the installed Google Chrome automatically. `PLAYWRIGHT_BROWSER_CHANNEL=chrome` (or `msedge`)
forces a channel explicitly.

### How the real database is protected

- `ng e2e` serves the app with the `e2e` configuration, which swaps `environment.ts` for the
  committed `environment.e2e.ts` (project id `demo-profilemanager`, no secrets).
- Firebase treats `demo-*` project ids as emulator-only, and `provideFirebase` refuses to enable
  emulator mode for any other id.
- All emulator commands pass `--project demo-profilemanager`, so the default project in
  `.firebaserc` is never used.

## Further reading

- [CLAUDE.md](CLAUDE.md): architecture, data layer, forms, UI system and testing conventions.
- [docs/for-her-partner-setup.md](docs/for-her-partner-setup.md): setting up the partner ("For Her") account in production: creating it, the `partner` claim, loading and changing her content, checking and resetting.
- [Angular CLI reference](https://angular.dev/tools/cli).
