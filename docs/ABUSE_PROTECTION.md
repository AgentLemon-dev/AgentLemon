# Abuse protection (Firebase App Check)

Draft. Merging it changes nothing for visitors and the connector. The review bot is the one exception (see the table). Enforcement, the part that actually blocks bots, only happens when the owner does the steps under "Switching it on".

## What it does

Firestore gets a second check on every request. Besides the rules ("is this person allowed?"), it asks "did this come from the real AgentLemon site, the review bot or the connector?". A script or a copy of the site on someone else's domain cannot answer yes, so Firestore refuses it.

[Unproven] Google says enforcement rejects those requests before the rules run. No Google page says refused requests are not billed as reads. Compare the Firestore usage graph before and after enforcing; do not count on a saving.

| Who calls Firestore                                                                                                                              | How it proves itself                                                 | Changes in this draft                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The site in a browser (agentlemon.web.app, agentlemon.dev, agentforge-b10db.firebaseapp.com)                                                     | reCAPTCHA Enterprise token from the real page                        | `src/lib/appCheck.ts`, started in `src/lib/firebaseApp.ts`, only when `VITE_APPCHECK_SITE_KEY` is set                                                                                |
| The remote connector (Cloudflare Worker, acts with the user's own sign-in)                                                                       | One secret debug token in Cloudflare, traded for a short-lived token | `packages/connector/src/appCheck.ts`, `firebase.ts`, `connector.ts`; only when the secret `APPCHECK_DEBUG_TOKEN` is set                                                              |
| The safety review bot (browser SDK with a custom sign-in token)                                                                                  | Token minted by the service account                                  | `scripts/safetyReview.ts`. **Not switched off:** from the first run after merge it asks Google for a token (up to twice a run). If refused it logs a warning and carries on as today |
| Jobs using the service account (hourly export, search naming through the same job, account deletion, backups, spending limiter, catalog rebuild) | Not needed. Service account requests bypass App Check [Likely]       | None                                                                                                                                                                                 |
| Public browsing (`catalog.json`, `skills.json`, pages)                                                                                           | Not Firestore, not affected                                          | None                                                                                                                                                                                 |

## What it does not block

- A real browser on our own page, including someone using their own rules-allowed access through our page.
- Requests carrying a leaked debug token. It only skips the bot check; the rules and sign-in still apply. Delete the token in the console to stop it (tokens already issued run until they expire).
- Anything the security rules already allow. App Check is on top of the rules, never instead of them.
- Firebase Auth sign-up and sign-in calls. Enforcement for Authentication needs Identity Platform, which is not part of this draft. Bots can still create accounts, so the email verification rule stays the guard there.
- Hosting downloads (the catalog JSON files).

## If Google's script is blocked

Strict ad blockers, some company networks and countries that block google.com stop the reCAPTCHA script from loading. Firebase's own code then waits forever, and sign-in and the database wait behind it. This draft gives up after 5 seconds and sends the request without a token, then skips the wait for a minute. While Firestore is not enforcing, nothing is lost beyond about 5 seconds on the first request. Once it is enforcing, those people are refused; that is the real cost of enforcing, so count them in step 5. A blocked visitor waits about 5 seconds on every full page load that needs sign-in, because the one-minute memory is lost on reload. A slow connection is treated like a blocked one: if the script arrives after 5 seconds, those requests go out without a token until a retry or reload. Tested at 375 and 1440 px: `tests/e2e/app-check-blocked.mjs` (sign-in and signed-in Stacks finish in about 6 seconds with the script blocked, 1 second with it working).

## Switching it on, in this order

Each step needs the owner's yes. Steps 1 to 4 are in Google, Firebase and Cloudflare; 5 to 8 are a PR and the console.

1. **Firebase console, Build, App Check, Apps, the web app, "reCAPTCHA Enterprise".** Firebase creates the key, or paste one from Google Cloud (enable the reCAPTCHA Enterprise API first). Allowed domains: `agentlemon.web.app`, `agentlemon.dev`, `agentforge-b10db.web.app` and `agentforge-b10db.firebaseapp.com` (the website's own key accepts the last one today). Set the token lifetime to **1 day**. The default of 1 hour makes about 14 checks for a tab left open 8 hours and ends the free allowance at roughly 25 such people a day. Copy the public site key.
2. **Same page, "Manage debug tokens", add one.** It must be a **UUID4** (for example from `uuidgen`). A "long random string" is refused by Google. It is the connector's secret: keep it out of chat and the repo.
3. **Google Cloud, APIs and Services, Credentials, the connector's key (the one stored as `FIREBASE_TOKEN_API_KEY`).** `docs/CONNECTOR_AUTH.md` step 1 limits it to the Token Service API. Add **Firebase App Check API** to its allowed APIs, and enable that API in the project. Do the same check on the website's key if it has an API list.
4. **Cloudflare, the connector Worker, Variables and Secrets:** add secret `APPCHECK_DEBUG_TOKEN` with the UUID4, then deploy the Worker (this PR's merge does that). Nothing about the connector is logged until it makes a call, so the next step is how to check.
5. **Prove the connector gets a token before going on.** In the Cloudflare dashboard open the Worker, Logs, live (nothing runs on anyone's computer). Use an AI app on the connector, for example search your stack. You must see the line `App Check token obtained for the connector (valid 3600s).` (the number is the token's life in seconds). Two other lines mean stop: `App Check is off for the connector. Not set: ...` (the secret is missing or misspelled) and `App Check exchange failed (HTTP 403)` (Google refused it; recheck steps 2 and 3). Do not rely on the "verified" count in the Firebase console for this: the review bot raises it too. The lines never contain the token.
6. **PR: add `VITE_APPCHECK_SITE_KEY=<site key>` to `.env.production`.** The site now sends tokens. Nothing is enforced. Tabs and Home Screen apps opened before this deploy have no tokens (a tab that has everything loaded stays old until reloaded).
7. **Wait 3 to 7 days.** Enforce only when "unverified" is near zero apart from known bots, and the review bot's runs show no App Check warning. **Do not enforce while billing is off and use is near 10,000 checks a month**: see Cost.
8. **Firebase console, App Check, APIs, Cloud Firestore, "Enforce".** Takes up to 15 minutes to apply. Do it at a quiet hour with the site open on another tab.

## Undo and rollback

- **Enforcement:** press "Unenforce" in the same place. Up to 15 minutes, nothing is lost.
- **The site key (step 6)** is not undone by Unenforce. Remove the key line and deploy.
- **After enforcing, never roll the site back past this change, and never remove the key, before pressing Unenforce and waiting 15 minutes.** An older site sends no tokens and would be refused.
- **Turn enforcement off first** before restoring a backup (the restore uses a person's own Google login, not a service account, so it may be refused; unproven) and after the $25 shutoff (below).

## What breaks if enforced too early

| Thing                                                                     | What happens                                                                | Protection in this draft                                                       |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Connector                                                                 | Every Firestore call from AI apps fails (stacks, My items, saving)          | Steps 3 to 5 come before 8. Public search still works, it reads `catalog.json` |
| Safety review bot                                                         | Review runs fail, items stay waiting                                        | It mints its own token. Check one run's log before step 8                      |
| Hourly export, search naming, account deletion, backups, spending limiter | Not affected [Likely] (service account)                                     | n/a                                                                            |
| People with a tab or Home Screen app open since before step 6             | Their page has no tokens: reads and writes fail until they reload           | Steps 6 and 8 are days apart                                                   |
| Strict blockers, networks that block Google                               | Signed-in features fail                                                     | Count them in the step 7 numbers                                               |
| Tor, some VPNs, privacy browsers                                          | May score as bots; after a refusal that tab waits a day before trying again | Reload tries sooner                                                            |
| Practice mode and the local connector package                             | Not affected                                                                | n/a                                                                            |
| A backup restore                                                          | Unknown                                                                     | Unenforce before a restore                                                     |

## Cost

- App Check itself is free. Each token a browser renews is one reCAPTCHA Enterprise assessment: free for the first 10,000 a month, then a flat $8 up to 100,000, then $1 per 1,000 (search summaries of Google's pages; names and prices have changed before, check at step 1). The paid tier needs billing on.
- **$8 is not small against our limits.** Alone it trips the $5 alert and leaves $2 before the $10 AI pause.
- With a 1 day lifetime a browser makes 1 to 2 checks a day (Firebase renews at about half the lifetime). Each open tab renews separately, and the phone Home Screen app and each web address count separately. Free lasts to roughly **165 to 330 people a day** using signed-in features. Most public pages make no check; sign-in does, and so does opening Stacks signed out. Someone Google scores as a bot is checked again on every page load.
- **Without billing, including after the $25 shutoff, check 10,001 is refused until next month.** With enforcement on, signed-in features then fail for everyone as their tokens run out. The shutoff plan needs an "Unenforce" step.
- On Spark only four reCAPTCHA score levels exist; Blaze unlocks all.
- The connector's token trade is a call to the App Check API, not a Firestore read. That API has a small quota, so the connector remembers a refused exchange for a minute instead of retrying.

## Files changed

`src/lib/appCheck.ts`, `src/lib/firebaseApp.ts`, `scripts/safetyReview.ts`, `packages/connector/src/appCheck.ts`, `firebase.ts`, `connector.ts`, `wrangler.toml` (public `FIREBASE_APP_ID`), `tests/app-check.test.ts`, `tests/e2e/app-check-blocked.mjs`, `tests/connector-trigger.test.ts`, this file, `.env.example`, the README section 4 row. No security rules, indexes or workflow files change. No field is added to any stored record.
