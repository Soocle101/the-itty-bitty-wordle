# the-itty-bitty-wordle

## Local development

Serve the repository root over HTTP so the browser can load the ES modules:

```sh
python3 -m http.server 8000
```

The daily generator is `scripts/generate_daily.py`. It validates that each answer pool has at least 365 entries, that Atlas and Links hints are present, and that Links has enough curated categories for a year's worth of unique puzzles. Links editions are selected from the reviewed pool so category hints and word groupings do not depend on unreviewed model output.

Wordsmith and Atlas can select at least 365 distinct answers; Links reuses categories in different combinations. Each crossword word-length bank contains at least 365 entries. New crossword editions use varied layouts, reject grids from the last 365 editions, and avoid answers from the same game's previous archived edition. Answers cannot repeat within a crossword, but can repeat later or across different games. Existing editions and saved progress are not regenerated.

Wordsmith answers come from `data/pools/wordsmith_pool.json`; accepted guesses use the separate `data/wordsmith/valid-guesses.txt` word list. The guess list is filtered to five-letter alphabetic words from `an-array-of-english-words` v2.0.0 (MIT-licensed; notice in `data/wordsmith/LICENSE`), supplemented with the game's pools and selected modern words from SCOWL's 2026-02-25 English dictionary (notice in `data/wordsmith/ESDB-LICENSE`). It is a broad English guess list, not an official Scrabble or Wordle lexicon.

Atlas uses Natural Earth 1:10m Admin 0 country boundaries (public domain) converted to Natural Earth 1 projected SVG paths in `data/atlas/country-boundaries.json`. Land neighbors are derived from shared boundary segments in this dataset; some regions have no boundary data. Other distances are approximate distances between reference locations, not between borders. To rebuild the file, download `ne_10m_admin_0_countries.geojson` from [Natural Earth](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/) and run:

```sh
python3 scripts/build_atlas_map.py /path/to/ne_10m_admin_0_countries.geojson
```

## Firebase sign-in

Enable **Email/Password**, **Google**, and **Anonymous** under Firebase Authentication → Sign-in method. Anonymous sign-in is used for guest leaderboard entries. Add the deployed host (including `soocle101.github.io` for GitHub Pages) to Authentication → Settings → Authorized domains. Google sign-in also requires a valid OAuth client and Firebase redirect domain.

After signing in, players choose a display name. It is saved in Firebase Authentication and in `players/{uid}/profile/settings` in Firestore, and restored for that account on other devices. The Firestore rules in this repository must be deployed for account-name reads and writes to succeed. Guest names remain on the device.

If the Firebase SDK cannot load, puzzle play and local scores remain available, but sign-in, cloud leaderboard sync, and globally shared maintenance mode are unavailable. The UI reports this rather than blocking all games.

## Maintenance access

Maintenance state is stored in Firestore at `config/maintenance`. The admin panel requires the configured owner account to be signed in, and `firestore.rules` restricts maintenance writes to that account's UID while allowing visitors to read the status. The same rules limit leaderboard writes to each authenticated user's own entry.

The owner can delete individual or all submitted leaderboard entries for the selected edition from the admin panel after deploying the updated Firestore rules. This does not erase players' device-local puzzle saves or cached entries, which may be submitted again. The header's Firestore status tests database connectivity; it does not verify the separate sign-in providers.

The rules reject invalid date formats, empty names, and extreme scores or multipliers. Scores are still computed by each player's browser, so these checks do not prevent cheating; trusted score verification would require a backend.

On the maintenance screen, select **Admin Override** and sign in with the owner account if prompted. Enter the admin passcode, switch off **Maintenance Mode**, and select **Apply Maintenance State**. If Firebase is unavailable, the global setting cannot be changed from the site.

If the site cannot initialize or authenticate, a Firebase project administrator can open the Firebase console, select **Firestore Database → Data → config → maintenance**, and edit the Boolean `enabled` field to `false`. Keep the other fields unchanged. This disables maintenance globally.

Review the rules and deploy them to the intended Firebase project with `firebase deploy --only firestore:rules --project the-itty-bitty-wordle` (requires the Firebase CLI and an authorized Firebase session). Until these rules are published, the owner check in browser code is not a security boundary. GitHub Pages serves static files publicly, so the maintenance screen is an application lock, not access control for the underlying files.

## Launch operations

The nightly workflow runs twice after midnight Pacific time, checks the generated edition against its archive, pushes changes, and requests a Pages rebuild. Its manual trigger defaults to preserving an existing edition; use **force regenerate** only when replacing today's puzzles is intentional because it can invalidate player progress. If today's archive exists but the daily file is missing, invalid JSON, or stale, the generator restores the archived edition. It refuses to overwrite a future edition.

The separate **Published puzzle check** workflow checks the live daily JSON at 12:00 UTC and can also be run manually. It checks the date, basic puzzle structure, crossword answer placement, and Atlas target; it is not an end-to-end browser or Firebase test. Actions checks can be delayed or disabled, and workflow failures do not themselves guarantee that anyone receives a notification. In GitHub notification settings, watch this repository's Actions failures and confirm an email or other notification arrives by testing the configuration. Check the Actions tab daily until alert delivery is verified.

If a puzzle is missing: inspect the nightly and Pages runs, fix the failure, then run **Nightly Daily Puzzles** manually without force regeneration. Check the published-puzzle workflow after deployment. If the archive for the day is corrupt, investigate and restore it from an appropriate trusted Git revision before retrying; do not overwrite a playable edition casually. If deployment is broken, restore the affected files from a known-good commit in a new commit and check the Pages deployment. Keep a project administrator's independent recovery access available.

For player support, Settings links to the public bug report form. Issues are public: never request passwords or personal details there. A private contact channel still needs to be established by the owner for account and data deletion requests. The current app does not provide complete cloud-account deletion or an automatic retention period; a project administrator must locate and delete the user's profile, all matching leaderboard entries, and their Firebase Authentication account, verify the result, and follow the project's backup retention procedure. Do not promise deletion from retained backups until that procedure has been established.

Before a broad launch, a project administrator should configure and test Firestore backups/exports and restoration in a separate project, set Firebase/Google Cloud billing budget alerts and review quotas, enable appropriate account protection and recovery methods, publish and test the Firestore rules, and establish a private support and deletion channel. Budget alerts are notifications, not a spending cap. Review the privacy notice and applicable legal obligations with an appropriate advisor. GitHub Actions health checks do not replace runtime error monitoring; choose and configure a privacy-reviewed monitoring service if automatic browser error reporting is required.

The app does not initialize Firebase Analytics. Players may clear browser-local game data in Settings; this does not remove Firebase Authentication or cloud leaderboard data. Local saves are not synced across devices. Test keyboard and screen-reader access, color contrast, and actual devices and browsers before launch; the automated checks do not establish accessibility conformance.