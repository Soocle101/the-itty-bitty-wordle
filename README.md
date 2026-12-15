# the-itty-bitty-wordle

## Local development

Serve the repository root over HTTP so the browser can load the ES modules:

```sh
python3 -m http.server 8000
```

The daily generator is `scripts/generate_daily.py`. It validates that the word pools contain at least 365 entries (and that Links has at least 365 unique words) before generating an edition. `GEMINI_API_KEY` is optional; the curated Links pool is used when Gemini is unavailable.

## Firebase sign-in

Enable **Email/Password** and **Google** under Firebase Authentication → Sign-in method. Add the deployed host (including `soocle101.github.io` for GitHub Pages) to Authentication → Settings → Authorized domains. Google sign-in also requires a valid OAuth client and Firebase redirect domain.

If the Firebase SDK cannot load, puzzle play and local scores remain available, but sign-in, cloud leaderboard sync, and globally shared maintenance mode are unavailable. The UI reports this rather than blocking all games.

## Maintenance access

Maintenance state is stored in Firestore at `config/maintenance`. Configure Firestore rules so everyone can read the maintenance document and only the owner can change it. The current admin passcode is checked in browser code, so it is only a convenience gate—not a secure owner-only authorization boundary. Enforcing owner-only access requires Firebase-side authorization (for example an owner UID/custom claim and matching Firestore rules).