# the-itty-bitty-wordle

## Local development

Serve the repository root over HTTP so the browser can load the ES modules:

```sh
python3 -m http.server 8000
```

The daily generator is `scripts/generate_daily.py`. It validates that the word pools contain at least 365 entries (and that Links has at least 365 unique words) before generating an edition. `GEMINI_API_KEY` is optional; the curated Links pool is used when Gemini is unavailable.

## Firebase sign-in

Enable **Email/Password**, **Google**, and **Anonymous** under Firebase Authentication → Sign-in method. Anonymous sign-in is used for guest leaderboard entries. Add the deployed host (including `soocle101.github.io` for GitHub Pages) to Authentication → Settings → Authorized domains. Google sign-in also requires a valid OAuth client and Firebase redirect domain.

If the Firebase SDK cannot load, puzzle play and local scores remain available, but sign-in, cloud leaderboard sync, and globally shared maintenance mode are unavailable. The UI reports this rather than blocking all games.

## Maintenance access

Maintenance state is stored in Firestore at `config/maintenance`. The admin panel requires the configured owner account to be signed in, and `firestore.rules` restricts maintenance writes to that account's UID while allowing visitors to read the status. The same rules limit leaderboard writes to each authenticated user's own entry.

Review the rules and deploy them to the intended Firebase project with `firebase deploy --only firestore:rules --project the-itty-bitty-wordle` (requires the Firebase CLI and an authorized Firebase session). Until these rules are published, the owner check in browser code is not a security boundary. GitHub Pages serves static files publicly, so the maintenance screen is an application lock, not access control for the underlying files.