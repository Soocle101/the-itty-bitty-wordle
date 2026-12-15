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

Enable **Email/Password**, **Google**, and **Anonymous** under Firebase Authentication → Sign-in method. Anonymous sign-in is used for guest leaderboard entries. A signed-in email/password user can choose **Link Google to this account** in Profile; a Google credential already belonging to another account cannot be merged automatically. Add the deployed host (including `soocle101.github.io` for GitHub Pages) to Authentication → Settings → Authorized domains. Google sign-in also requires a valid OAuth client and Firebase redirect domain.

After signing in, players choose a display name. It is saved in Firebase Authentication and in `players/{uid}/profile/settings` in Firestore, and restored for that account on other devices. The Firestore rules in this repository must be deployed for account-name reads and writes to succeed. Guest names remain on the device.

Puzzle saves and results are separated on each device into a guest profile and one profile per signed-in account. Existing unscoped saves are preserved but not automatically assigned to any player. In Settings, **Import older device saves** copies those saves into the active profile; **Import guest saves into account** copies guest saves after signing in. Each game is skipped if the destination already has a save or result for that game; other games from the same edition can still be imported. The source remains untouched. Old shared-device saves may belong to another person, so import deliberately.

In Profile, signed-in players can manually back up, restore, or delete a cloud backup for the selected edition. Back up again after playing: this is not automatic. Restoring is allowed only if that edition has no local progress. Replacing a cloud backup requires confirmation, and a concurrent change is rejected. Backups are stored at `players/{uid}/progress/{date}` under the existing owner-only player rules. Each operation uses Firestore reads or writes and may incur costs. Backups do not include other dates automatically, account credentials, or leaderboard entries.

The scoreboard reads `dailyLeaderboard/{YYYY-MM-DD}/entries/{uid}`. The date document is a parent path and may not itself contain fields. If the cloud cannot be read, the scoreboard displays cached entries marked **device only**; saving or seeing a local score does not confirm cloud submission. Submissions use a Firestore transaction to preserve already-solved cloud results when combining results from different devices, but this does not automatically sync playable puzzle progress or prevent fabricated scores.

New game results include spoiler-free emoji grids in leaderboard entries so their scorecards can be shared. When an older solved cloud result has no grid, a later sync can add one from the same result on this device without changing its score. Older results may lack guess history and cannot reconstruct it. Atlas colors represent approximate distances between country reference points; crossword grids show their shape rather than letters.

After finishing a game, **Share My Scores** shares the current edition's results saved on this device, including available emoji grids. The same button is available in the leaderboard; select a row and use **Share Selected** to share the scorecard shown for that player, including cloud results. Device results and cloud standings may differ.

If the Firebase SDK cannot load, puzzle play and local scores remain available, but sign-in, cloud leaderboard sync, and globally shared maintenance mode are unavailable. The UI reports this rather than blocking all games.

Settings offers a game-report email draft addressed to `soocledevcorp@googlegroups.com`, prefilled with the selected game and edition. The player must have an email app and send the draft; the website does not send email automatically. Configure the Google Group to accept messages from players and test delivery from an outside account.

## Maintenance access

Maintenance state is stored in Firestore at `config/maintenance`. The admin panel requires the configured owner account to be signed in, and `firestore.rules` restricts maintenance writes to that account's UID while allowing visitors to read the status. The same rules limit leaderboard writes to each authenticated user's own entry.

The owner can delete individual or all submitted leaderboard entries for the selected edition from the admin panel after deploying the updated Firestore rules. This does not erase players' device-local puzzle saves or cached entries, which may be submitted again. The header's Firestore status tests database connectivity; it does not verify the separate sign-in providers.

The rules reject invalid date formats, empty names, and extreme scores or multipliers. Scores are still computed by each player's browser, so these checks do not prevent cheating; trusted score verification would require a backend.

The public edition files include puzzle answers. A trusted leaderboard would need server-owned game sessions, server-validated moves and timings, abuse controls, and a plan for costs; merely recalculating the final score on a server would still allow fabricated wins. Even with server verification, players can inspect the published answers, so it cannot guarantee fair play without changing puzzle delivery.

Account deletion must also account for possible legacy `players/{uid}/days/{date}` and `leaderboards/{date}/entries/{uid}` records, as well as `players/{uid}/profile`, `players/{uid}/progress`, and `dailyLeaderboard/{date}/entries/{uid}`. Older versions could write leaderboard entries without a `uid` field, so a query on that field alone cannot establish complete deletion. Parent date documents may not exist even when their subcollections contain entries. Retained backups require their own deletion policy.

On the maintenance screen, select **Admin Override** and sign in with the owner account if prompted. Enter the admin passcode, switch off **Maintenance Mode**, and select **Apply Maintenance State**. If Firebase is unavailable, the global setting cannot be changed from the site.

If the site cannot initialize or authenticate, a Firebase project administrator can open the Firebase console, select **Firestore Database → Data → config → maintenance**, and edit the Boolean `enabled` field to `false`. Keep the other fields unchanged. This disables maintenance globally.

Review the rules and deploy them to the intended Firebase project with `firebase deploy --only firestore:rules --project the-itty-bitty-wordle` (requires the Firebase CLI and an authorized Firebase session). Until these rules are published, the owner check in browser code is not a security boundary. GitHub Pages serves static files publicly, so the maintenance screen is an application lock, not access control for the underlying files.

## Launch operations

The nightly workflow runs twice after midnight Pacific time, checks the generated edition against its archive, pushes changes, and requests a Pages rebuild. Its manual trigger defaults to preserving an existing edition; use **force regenerate** only when replacing today's puzzles is intentional because it can invalidate player progress. If today's archive exists but the daily file is missing, invalid JSON, or stale, the generator restores the archived edition. It refuses to overwrite a future edition.

The separate **Published puzzle check** workflow checks the live daily JSON at 12:00 UTC and can also be run manually. It checks the date, basic puzzle structure, crossword answer placement, and Atlas target; it is not an end-to-end browser or Firebase test. **Cloud service check** checks the Firebase SDK and the public Firestore maintenance endpoint at 12:15 UTC. A missing maintenance document is accepted; neither check tests sign-in, cloud writes, client-side errors, or all Firebase rules.

These workflows and nightly generation attempt to open a public GitHub issue when a job fails, unless an issue with the same title is already open. The issue contains a run link, not private account data. Check the run and close the issue manually only after resolving it. Issue reporting itself can fail (for example if Actions cannot write issues). Actions schedules can be delayed or disabled, so these checks cannot detect a run that never starts and do not guarantee notification delivery. Watch the repository and configure Actions and issue notifications, then check the Actions tab daily until delivery is verified.

If a puzzle is missing: inspect the nightly and Pages runs, fix the failure, then run **Nightly Daily Puzzles** manually without force regeneration. Check the published-puzzle workflow after deployment. If the archive for the day is corrupt, investigate and restore it from an appropriate trusted Git revision before retrying; do not overwrite a playable edition casually. If deployment is broken, restore the affected files from a known-good commit in a new commit and check the Pages deployment. Keep a project administrator's independent recovery access available.

For player support, Settings links to the public bug report form. Issues are public: never request passwords or personal details there. A private contact channel still needs to be established by the owner for account and data deletion requests. The current app does not provide complete cloud-account deletion or an automatic retention period; a project administrator must locate and delete the user's profile, all matching leaderboard entries, and their Firebase Authentication account, verify the result, and follow the project's backup retention procedure. Do not promise deletion from retained backups until that procedure has been established.

Before a broad launch, a project administrator should configure and test Firestore backups/exports and restoration in a separate project, set Firebase/Google Cloud billing budget alerts and review quotas, enable appropriate account protection and recovery methods, publish and test the Firestore rules, and establish a private support and deletion channel. Budget alerts are notifications, not a spending cap. Review the privacy notice and applicable legal obligations with an appropriate advisor. GitHub Actions health checks do not replace runtime error monitoring; choose and configure a privacy-reviewed monitoring service if automatic browser error reporting is required.

The app does not initialize Firebase Analytics. Players may clear browser-local game data in Settings; this does not remove Firebase Authentication, cloud backups, or cloud leaderboard data. Cloud backups are manual, not automatic sync. Test keyboard and screen-reader access, color contrast, and actual devices and browsers before launch; the automated checks do not establish accessibility conformance.

### Owner setup checklist

1. **Get notifications:** Watch this repository for Actions and issue notifications. In [GitHub notification settings](https://github.com/settings/notifications), enable email for Actions, optionally failures only, and enable issue notifications. Verify delivery yourself; creating a workflow issue alone does not ensure an email is sent.
2. **Publish and test rules:** Open [Firestore Rules](https://console.firebase.google.com/project/the-itty-bitty-wordle/firestore/rules), compare with `firestore.rules`, then publish. Use the rules playground to check anonymous maintenance reads, own-profile access, denied access to another player's profile, and denied maintenance writes by a non-owner. Test in a separate project first where possible; use Firebase's [rules testing guide](https://firebase.google.com/docs/firestore/security/test-rules-emulator). Publishing affects live users.
3. **Test sign-in and sync:** In [Firebase Authentication](https://console.firebase.google.com/project/the-itty-bitty-wordle/authentication), enable Email/Password, Google, and Anonymous providers under **Sign-in method**; configure the Google consent details if prompted. Under **Settings → Authorized domains**, ensure `soocle101.github.io` is authorized. With a disposable account, test sign-up, sign-out, email sign-in, Google sign-in, display-name restoration, leaderboard submission and maintenance owner access. Never share passwords or authentication tokens in an issue or chat.
4. **Backups and recovery:** In the [Firestore databases console](https://console.cloud.google.com/firestore/databases?project=the-itty-bitty-wordle), open the database's **Scheduled backups** settings and configure a daily backup and a retention period appropriate for the project. Verify a backup is created and restore a test copy to a separate database, then document access and deletion/retention handling. Backups and restores can incur charges; see [Firestore backups](https://firebase.google.com/docs/firestore/backups). Firestore backups do not automatically back up Firebase Authentication accounts.
5. **Budget and access:** In [Cloud Billing](https://console.cloud.google.com/billing), select the billing account → **Budgets & alerts**, create a project-scoped budget, choose a monthly amount and notification recipients, and set thresholds. Budget alerts do **not** cap spending. Enable multi-factor authentication on owner accounts, review project roles, and keep a separate trusted administrator for recovery. See [budget setup](https://docs.cloud.google.com/billing/docs/how-to/budgets).
6. **Support and runtime errors:** Confirm that the published support group's posting and privacy settings accept player messages before accepting account-deletion requests. Choose a privacy-reviewed browser error-monitoring provider and configure its project and approved data collection; no automatic browser-error telemetry is currently installed. Test deletion of the Firebase account, profile and every leaderboard entry as an administrator, accounting separately for backups. The site's local-clear button does not delete cloud data.
7. **Human checks:** On actual iOS and Android devices and major desktop browsers, test every game, sign-in, keyboard and screen-reader navigation, zoom, contrast, maintenance, and recovery. Confirm a rollback and backup restore before broad release.

To configure Firebase or billing directly, an operator needs authorized project and billing access and a private way to complete authentication. Do not send credentials, service-account keys, or recovery codes to the repository or chat.