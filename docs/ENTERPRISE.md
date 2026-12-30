# AgentLemon Enterprise

The /enterprise route uses existing Firebase Authentication. A verified employee registers a domain or requests access to an existing organization. The first administrator must prove control of the organization's DNS, which a scheduled job checks. An administrator approves subsequent verified employees and can disable or promote accounts. An admin cannot change their own membership; disabled users cannot request a new membership.

## How a company joins

1. Someone chooses "Register your company" (`/enterprise?setup`), signs in with a verified work email and enters the company's name. Personal email providers are turned away, with a button to sign out and use a work email.
2. The page shows a DNS TXT record: name `_agentlemon-enterprise`, value `agentlemon-enterprise=<code>`. They, or whoever manages the company's DNS, add it. The code stays the same when they come back.
3. `.github/workflows/enterprise-verification.yml` runs `scripts/enterpriseRegistrations.ts`, which looks for the record. The connector Worker starts it every 30 minutes; GitHub's own timer is the backup. When the code is found it creates the workspace, makes that person its administrator and removes the registration. The open page updates by itself.
4. Colleagues sign in with the same email domain and choose "Request workspace access". The administrator approves them under Employee access.

If a colleague registers a company that already has a workspace, the registration becomes an access request. Nobody but the first proven person becomes an administrator without an existing administrator's approval.

The job needs the `FIREBASE_SERVICE_ACCOUNT` repository secret that the other jobs use. It checks the verified Firebase email, that the account is neither disabled nor frozen, the DNS proof, and that the registration did not change meanwhile. The repository's logs are public, so it prints counts only: never a company, domain, email or account id. Records under the earlier name, `_agentforce-enterprise` with `agentforce-enterprise=<code>`, still count.

DNS proof replaces the operator's manual check. An operator can still check one registration by hand, from a trusted environment with Firebase Admin application default credentials:

```sh
npx tsx scripts/verify-enterprise-domain.ts PROJECT_ID REGISTRATION_UID
```

Never expose admin credentials to the browser.

## The workspace

`/enterprise?workspace` is the administrator's home screen, with a door to each part: `?workspace=library` (Company library) and `?workspace=access` (Employee access, with requests to join at the top). Members only have the library, so the page takes them straight there. The landing page has a sign-in line that leads to it for signed-out visitors, which opens the sign-in window. Signed out, the page asks for a work email; someone with no membership can request access or register their company, and a personal email is asked to switch. These screens decide what is shown; `firestore.rules` decides what is allowed.

The library shows items as cards grouped by team. The team is the item's `category` field, which the form labels "Team". Upper and lower case count as the same team, and items without one are listed last under "No team".

## Data and access

Enterprise data resides in enterprise_orgs/{domain}/items, never in public agent or skill collections. Firestore stores file bytes privately with a 256 KiB per-file limit. Files are downloaded through authenticated Firestore reads, never public URLs. Members can edit/delete their own items; admins can manage all items and employee access. Firebase rules enforce access on all operations and require a verified email matching the tenant domain. Downloads are inert attachments: files are not executed or rendered.

The dashboard reads the library and employee lists in bounded pages of 50. Larger packages require private object storage with equivalent tenant checks. Previously downloaded files cannot be recalled. As with the existing Firebase architecture, trusted project operators have privileged access; this is not end-to-end encryption. Review security, retention, audit logging, domain ownership renewal, quotas, and organizational offboarding policies before production use.

## Verification

Run npm run typecheck, npm run lint, npm test and npm run test:firestore. Verify registration with a real DNS domain in a staging project before deployment.

## Enterprise tour

`/enterprise?tour` is a walkthrough anyone can open without an account. Its four screens (`?tour`, `?tour=library`, `?tour=access`, `?tour=finish`) use made-up data from `src/components/enterprise/EnterpriseTour.tsx` and share their look with the real workspace through `workspaceParts.tsx`. Approvals and access changes last until the page is reloaded. It never calls Firestore, and adding and downloading files are turned off.

## Enterprise Demo

The Enterprise Demo at `/enterprise?demo` opens an independent, owner-scoped workspace after corporate email verification. No page links to it since 2026-12-29; the address and invitation codes still work. It does not claim ownership of a domain or provide production Enterprise access. Common consumer email domains are blocked; email-only verification cannot prove company ownership or authorization. Use sample data unless your organization authorizes confidential uploads.

The demo owner can invite an exact coworker email on the same domain and share the workspace code. The coworker verifies their email, enters the code, and requests access. The owner must approve before access is granted. Matching domains alone confer no repository access. Demo members can be disabled by the owner.

Demo data is stored exclusively under `enterprise_demos/{ownerUid}`, with separate rules and no public export integration. The same 256 KiB package limit applies. Demo registration does not change production DNS verification.
