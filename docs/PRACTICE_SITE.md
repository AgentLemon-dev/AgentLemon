# Practice site

Open [the practice site](https://agentlemon-practice.firebaseapp.com) on a computer or phone. The bar at the top identifies the pull request and the release time. Only one version is served at this address. The first release was made from a test pull request on 2027-01-02.

## Put a change there

Ask Claude to review the pull request before anyone adds the `practice` label. A person with repository access can add that label to an open pull request from a branch in this repository targeting `main`. The build uses GitHub’s proposed merge. Pushing another commit rebuilds the selected pull request. Label a different one to switch. Remove the label from a pull request you are done with so that another commit there cannot switch the site back.

When the **Practice site** check turns green, click **Details** on the pull request. If the build or release fails, the previous Hosting files stay up. Rules, indexes, sign-in accounts, and Firestore data are updated separately before Hosting, so a late failure can leave the old website using newly reset practice data or newer rules. Check the red run before retrying.

Only use made-up data. Anyone who finds the address can open it and create an account. A labelled change controls what runs in the browser at this address, so review the change before opening the private link on it.

## Set up once in Cloud Shell

1. In Firebase Console, create **agentlemon-practice** on Spark with no linked billing account. In that project, create the default Standard Firestore database in Native mode and enable **Email/Password** and **Google** sign-in. Confirm that `agentlemon-practice.firebaseapp.com` appears under Authentication’s authorized domains.
2. After this change is merged, open Google Cloud Shell as the practice project owner and run:

   ```bash
   curl -fsSLo /tmp/agentlemon-practice-setup.sh https://raw.githubusercontent.com/AgentLemon-dev/AgentLemon/main/scripts/practice-setup.sh && bash /tmp/agentlemon-practice-setup.sh agentlemon-practice
   ```

3. In the repository’s **Settings → Secrets and variables → Actions → Variables**, add `PRACTICE_PROVIDER` with the printed public value. Leave the private link out of GitHub, logs, screenshots, and messages. It unlocks all six ready-made practice accounts. The browser keeps the fragment locally, clears it from the address bar, and sends Firebase a password derived from it when you choose a practice person. The practice link grants access to the practice Site admin too.
4. Wait a few minutes for Google’s IAM permissions to settle before the first release. Add `practice` to a reviewed, open pull request. The publisher skips all work when the variable is absent.

## Start over or end the old link

- To reset the currently selected change without editing it, remove and add its `practice` label again. Keep that pull request open. The release restores the sample profiles, items, follows, stack, Room, review queue, and company, and removes extra sign-in accounts.
- The **Brand new person** button uses the existing always-reset test account. Sign in again to start its profile and owned items over. The normal welcome and terms flow can appear for that account.
- To replace the private link, run the Cloud Shell command again with `--new-link` after `agentlemon-practice`. It changes all six passwords. The old link can no longer sign in. Google can take up to an hour to expire an already issued ID token. Use **Forget the private link on this browser** to remove the local copy, then open the new link. A regular rerun keeps any existing passwords. If the initial setup was interrupted during account creation, the `--new-link` run brings all six accounts back to the same password.
- Remove `PRACTICE_PROVIDER` to pause future releases. The existing release stays available.

The release guard allows up to eight deployments reaching the rules and reset step in a rolling 24 hours. Each reset inventories at most 350 document paths and 200 accounts, and releases accept site artifacts up to 16 MiB. If the limit is reached, let the window pass or have the practice project owner remove extra made-up data in Firebase Console. Hosting transfer from visitors counts separately against Spark.

## What you can try

Browse the sample catalog as a visitor, sign up as yourself with email or Google, or choose one of the six made-up people. The practice site has no AI app connection, automated review or export jobs, analytics, or photo and banner uploads. It does not send test data to the live site. Normal production data and production-only settings are unavailable.

## First release checklist

The Google project and GitHub’s publishing workflow can only be verified end to end once this is merged and the owner turns it on.

1. Confirm in Firebase Console that the selected project says **agentlemon-practice**, uses Spark without billing, and contains the six verified practice identities.
2. Label a reviewed same-repository test pull request. Check that **Practice build** uploads the site and **Practice site** signs in as the practice publisher, applies rules and indexes, runs the reset, and publishes Hosting last. Open the green check on the pull request. If an index is still building in Firestore Console, wait for it to show **Enabled** before testing pages that use it.
3. On a computer and phone, open the fixed address and check the PR number and timestamp. Reload it and check that it identifies the same release. Inspect the response for `X-Robots-Tag: noindex` and `Cache-Control: no-store, max-age=0` on `/` and `/practice`.
4. Open `/practice` in a fresh browser without the private link and check that its six buttons are hidden. Open the private link, check that its fragment disappears, reload, and sign in as each person. Check the Site admin review queue and both company roles. Customize the Brand new person and sign in again to verify the reset. Sign up separately with email and with Google.
5. As one of the ready-made people, check the items, shared stack, follow, Room and messages. Create extra made-up data and another account, then push to the same pull request and confirm the deployed timestamp changes, the extra account and data disappear, and the fixtures return.
6. Label another reviewed pull request and confirm the bar switches. Check that an unlabelled change and a fork leave the site alone. If a release fails before the Hosting release step, check that the previous website is still served.
