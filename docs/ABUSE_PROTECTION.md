# Abuse protection (Firebase App Check)

Draft, not switched on. Nothing here changes the live site until the owner does the steps under "Switching it on".

## What it does

Firestore gets a second check on every request. Besides the rules ("is this person allowed?"), it asks "did this come from the real AgentLemon site, the review bot or the connector?". A script or a copy of the site on someone else's domain cannot answer yes, so Firestore turns it away before any read or write is billed.

| Who calls Firestore                                                                                                                              | How it proves itself                                                 | Changes in this draft                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| The site in a browser (agentlemon.web.app and agentlemon.dev)                                                                                    | reCAPTCHA Enterprise token from the real page                        | `src/lib/appCheck.ts`, started in `src/lib/firebaseApp.ts`, only when `VITE_APPCHECK_SITE_KEY` is set                   |
| The remote connector (Cloudflare Worker, acts with the user's own sign-in)                                                                       | One secret debug token in Cloudflare, traded for a short-lived token | `packages/connector/src/appCheck.ts`, `firebase.ts`, `connector.ts`; only when the secret `APPCHECK_DEBUG_TOKEN` is set |
| The safety review bot (browser SDK with a custom sign-in token)                                                                                  | Token minted by the service account                                  | `scripts/safetyReview.ts`; if minting fails the run carries on without one                                              |
| Jobs using the service account (hourly export, search naming through the same job, account deletion, backups, spending limiter, catalog rebuild) | Not needed. Service account requests bypass App Check                | None                                                                                                                    |
| Public browsing (`catalog.json`, `skills.json`, pages)                                                                                           | Not Firestore, not affected                                          | None                                                                                                                    |

## What it does not block

- Anyone running our own site's real page in a real browser, including a person who writes their own rules-allowed requests with their own sign-in through our page.
- Requests that carry a stolen debug token (keep it secret, rotate it by deleting it in the console).
- Anything signed in that the security rules already allow. App Check is on top of the rules, never instead of them.
- Firebase Auth sign-up and sign-in calls. App Check enforcement for Authentication needs Identity Platform, which is not part of this draft. Bots can still create accounts, so the email verification rule stays the guard there.
- Hosting downloads (the catalog JSON files). Cloudflare or Firebase Hosting limits would be a separate piece.

## Switching it on, in this order

Each step needs the owner's yes. Steps 1 to 3 are in Google and Firebase; 4 to 6 are small PRs or secrets.

1. **Firebase console, Build, App Check, Apps, the web app, "reCAPTCHA Enterprise".** Firebase creates the key, or paste a reCAPTCHA Enterprise key from Google Cloud (enable the reCAPTCHA Enterprise API first). Allowed domains: `agentlemon.web.app`, `agentlemon.dev`, `agentforge-b10db.web.app`. Set the token lifetime to 1 day (fewer paid checks than the 1 hour default). Copy the public site key.
2. **Same page, "Manage debug tokens", add one.** Make it a long random string (a UUID is fine). It is the connector's secret, keep it out of chat and the repo.
3. **Cloudflare, the connector Worker, Settings, Variables and Secrets:** add secret `APPCHECK_DEBUG_TOKEN` with that string. (Check first that `FIREBASE_TOKEN_API_KEY` is already set; the connector needs it for sign-in anyway.)
4. **PR: add `VITE_APPCHECK_SITE_KEY=<site key>` to `.env.production`.** The site now sends tokens. Still nothing is enforced.
5. **Wait 3 to 7 days.** App Check, Cloud Firestore, shows "verified" and "unverified" request counts. Enforce only when unverified is near zero apart from known bots. Check the connector (open an AI app, search your stack), the next review run and an old-tab reload.
6. **Firebase console, App Check, APIs, Cloud Firestore, "Enforce".** Takes about 15 minutes to apply. Do it at a quiet hour with the site open on another tab.

## Undo

Press "Unenforce" in the same place. It applies within about 15 minutes and loses nothing. To remove the pieces, delete the `APPCHECK_DEBUG_TOKEN` secret and the site key line; the code does nothing without them.

## What breaks if enforced too early

| Thing                                                                     | What happens                                                          | Why it is safe in this draft                                                                         |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Connector                                                                 | Every Firestore call from AI apps fails (stacks, My items, saving)    | Step 3 and a Worker deploy come before step 6. Public search still works, it reads `catalog.json`    |
| Safety review bot                                                         | Review runs fail, items stay waiting                                  | The bot mints its own token. Check one run's log before step 6                                       |
| Hourly export, search naming, account deletion, backups, spending limiter | Not affected (service account)                                        | n/a                                                                                                  |
| People with a tab open since before step 4                                | Their page has no tokens: reads and writes fail until they reload     | Steps 4 and 6 are days apart. The site already reloads stale pages after a deploy (`chunkReload.ts`) |
| Local practice mode and emulators                                         | Not affected: practice mode skips App Check and emulators never check | n/a                                                                                                  |
| Someone whose browser blocks reCAPTCHA (strict blockers)                  | Signed-in features fail for them                                      | Real cost of enforcing. Count them in the step 5 numbers                                             |

## Cost

- App Check itself is free. The reCAPTCHA Enterprise check behind it is free up to 10,000 assessments a month, then about $8 a month flat up to 100,000, then $0.001 each (Google's pricing page, rates have changed names before, check it at step 1). One assessment happens each time a browser renews its token, so with a 1 day lifetime one person on the site for a day is about one assessment. Cost today: $0. It would take roughly 300 different people a day to pass the free limit.
- On Spark, only four reCAPTCHA score levels exist. Moving to Blaze (planned) unlocks all of them.
- Under the $5, $10 and $25 spending limits: this adds at most the reCAPTCHA line above, and enforcement lowers the Firestore line by dropping junk traffic.
- The connector's token trade is a call to the App Check API, not a Firestore read, so it adds no reads.

## Files changed

`src/lib/appCheck.ts`, `src/lib/firebaseApp.ts`, `scripts/safetyReview.ts`, `packages/connector/src/appCheck.ts`, `firebase.ts`, `connector.ts`, `wrangler.toml` (public `FIREBASE_APP_ID`), `tests/app-check.test.ts`, this file, the README section 4 row. No security rules, indexes or workflow files change. No field is added to any stored record.
