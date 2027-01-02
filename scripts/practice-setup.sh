#!/usr/bin/env bash
set -euo pipefail
set +x

# Standalone for Cloud Shell. Keep authentication material out of command-line
# arguments, environment bindings, temporary files, and exception messages.
exec python3 - "$@" <<'PY'
import hashlib
import json
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request

project = "agentlemon-practice"
repository = "AgentLemon-dev/AgentLemon"
repository_id = "1454546329"
pool = "agentlemon-practice"
provider = "github"
account = f"practice-publisher@{project}.iam.gserviceaccount.com"
# The same six people as src/practice/people.ts.
people = {
    "practiceMemberOne": ("practice-member-one@example.com", "Member one"),
    "practiceMemberTwo": ("practice-member-two@example.com", "Member two"),
    "practiceSiteAdmin": ("practice-site-admin@example.com", "Site admin"),
    "practiceCompanyAdmin": ("practice-company-admin@example.com", "Company admin"),
    "practiceCompanyMember": ("practice-company-member@example.com", "Company member"),
    "practiceBrandNew": ("practice-brand-new@example.com", "Brand new person"),
}

# Newly enabled services and new identities can take a minute to become visible.
WAITS = (5, 10, 15, 30)

def gcloud(*args, settle=False):
    for wait in (*(WAITS if settle else ()), None):
        result = subprocess.run(
            ["gcloud", "--quiet", f"--project={project}", *args],
            text=True, capture_output=True, check=False, stdin=subprocess.DEVNULL,
        )
        if not result.returncode or wait is None:
            break
        time.sleep(wait)
    if result.returncode:
        raise SystemExit(f"Cloud setup stopped at gcloud {' '.join(args[:3])}. Check owner access and retry.")
    return result.stdout.strip()

def api(method, url, body=None, missing_ok=False):
    request = urllib.request.Request(
        url, method=method,
        data=None if body is None else json.dumps(body).encode(),
        # Google refuses a person's token here unless it names the project to count against.
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json",
                 "X-Goog-User-Project": project},
    )
    for wait in (*WAITS, None):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            if error.code == 404 and missing_ok:
                return None
            # A refused call changed nothing, so it is safe to send again.
            if error.code == 403 and wait is not None:
                time.sleep(wait)
                continue
            # The response may echo account data. Print only the service and status.
            raise SystemExit(f"Setup stopped at {request.host} (HTTP {error.code}).") from None
        except urllib.error.URLError:
            raise SystemExit(f"Could not reach {request.host}. Retry from Cloud Shell.") from None

if sys.argv[1:] not in ([project], [project, "--new-link"]):
    raise SystemExit("Usage: bash practice-setup.sh agentlemon-practice [--new-link]")
rotate = "--new-link" in sys.argv[1:]
print("Setting up the practice project. This can take a few minutes.", flush=True)
billing = json.loads(gcloud("billing", "projects", "describe", project, "--format=json"))
if billing.get("name") != f"projects/{project}/billingInfo":
    raise SystemExit("Could not verify the practice project's billing status.")
if billing.get("billingEnabled") or billing.get("billingAccountName"):
    raise SystemExit("The practice project must have no linked billing account.")

number = gcloud("projects", "describe", project, "--format=value(projectNumber)")
if not number.isdigit():
    raise SystemExit("Could not verify the practice project number.")

gcloud("services", "enable", "firebase.googleapis.com", "firebasehosting.googleapis.com",
       "firestore.googleapis.com", "firebaserules.googleapis.com", "identitytoolkit.googleapis.com",
       "iam.googleapis.com", "iamcredentials.googleapis.com", "sts.googleapis.com",
       "cloudresourcemanager.googleapis.com", "serviceusage.googleapis.com")

token = gcloud("auth", "print-access-token")
firebase = f"https://firebase.googleapis.com/v1beta1/projects/{project}"
firestore = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)"
auth = f"https://identitytoolkit.googleapis.com/v1/projects/{project}"
hosting = f"https://firebasehosting.googleapis.com/v1beta1/projects/{project}"
api("GET", firebase)
database = api("GET", firestore)
if database.get("type") != "FIRESTORE_NATIVE" or database.get("databaseEdition", "STANDARD") != "STANDARD":
    raise SystemExit("Create the default Standard Firestore database in Native mode first.")

apps = api("GET", f"{firebase}/webApps").get("apps", [])
if len(apps) > 1 or (apps and apps[0].get("displayName") != "AgentLemon Practice"):
    raise SystemExit("Use a practice project with only the AgentLemon Practice web app.")
if not apps:
    op = api("POST", f"{firebase}/webApps", {"displayName": "AgentLemon Practice"})
    for _ in range(30):
        if op.get("done"):
            break
        time.sleep(2)
        op = api("GET", f"https://firebase.googleapis.com/v1beta1/{op['name']}")
    if not op.get("done") or "error" in op:
        raise SystemExit("The web app is not ready. Rerun setup in a minute.")
    apps = [op["response"]]
if not api("GET", f"{hosting}/sites/{project}", missing_ok=True):
    api("POST", f"{hosting}/sites?siteId={project}", {"appId": apps[0]["appId"]})

accounts = gcloud("iam", "service-accounts", "list", f"--filter=email={account}", "--format=value(email)",
                  settle=True)
if account not in accounts.splitlines():
    gcloud("iam", "service-accounts", "create", "practice-publisher", "--display-name=Practice site publisher")

auth_role = "practiceAccountCleanup"
roles = gcloud("iam", "roles", "list", "--format=value(name)")
role_command = "update" if f"projects/{project}/roles/{auth_role}" in roles.splitlines() else "create"
gcloud("iam", "roles", role_command, auth_role, "--title=Practice account cleanup",
       "--permissions=firebaseauth.users.get,firebaseauth.users.delete", "--stage=GA")

for role in (
    "roles/firebase.viewer", "roles/firebasehosting.admin", "roles/firebaserules.admin",
    "roles/datastore.indexAdmin", "roles/datastore.user",
    # The Firebase command line names this project for quota and reads its public web key.
    "roles/serviceusage.serviceUsageConsumer", "roles/serviceusage.apiKeysViewer",
    f"projects/{project}/roles/{auth_role}",
):
    gcloud("projects", "add-iam-policy-binding", project, f"--member=serviceAccount:{account}",
           f"--role={role}", "--condition=None", settle=True)

location = "--location=global"
pools = json.loads(gcloud("iam", "workload-identity-pools", "list", location, "--format=json"))
if not any(p["name"].endswith(f"/{pool}") for p in pools):
    gcloud("iam", "workload-identity-pools", "create", pool, location, "--display-name=AgentLemon practice")
providers = json.loads(gcloud("iam", "workload-identity-pools", "providers", "list",
                             location, f"--workload-identity-pool={pool}", "--format=json"))
provider_command = "update-oidc" if any(p["name"].endswith(f"/{provider}") for p in providers) else "create-oidc"
if any(not p["name"].endswith(f"/{provider}") for p in providers):
    raise SystemExit("The practice identity pool must only contain the GitHub provider.")
workflow = f"{repository}/.github/workflows/practice-site.yml@refs/heads/main"
condition = (
    f"assertion.repository_id == '{repository_id}' && "
    f"assertion.ref == 'refs/heads/main' && assertion.workflow_ref == '{workflow}' && "
    "assertion.event_name == 'workflow_run'"
)
gcloud("iam", "workload-identity-pools", "providers", provider_command, provider, location,
       f"--workload-identity-pool={pool}", "--display-name=GitHub practice publisher",
       "--issuer-uri=https://token.actions.githubusercontent.com",
       "--attribute-mapping=google.subject=assertion.sub,attribute.repository_id=assertion.repository_id",
       f"--attribute-condition={condition}")
pool_path = f"projects/{number}/locations/global/workloadIdentityPools/{pool}"
gcloud("iam", "service-accounts", "add-iam-policy-binding", account,
       f"--member=principalSet://iam.googleapis.com/{pool_path}/attribute.repository_id/{repository_id}",
       "--role=roles/iam.workloadIdentityUser", "--condition=None", settle=True)

users = api("POST", f"{auth}/accounts:lookup", {"localId": list(people)}).get("users", [])
existing = {user["localId"]: user for user in users}
for uid, user in existing.items():
    if user.get("email") != people[uid][0] or not user.get("emailVerified") or user.get("disabled"):
        raise SystemExit("An existing practice identity does not match. Check Authentication in the practice console.")
if existing and len(existing) != len(people) and not rotate:
    raise SystemExit("Practice accounts are partly set up. Rerun with --new-link to give all six the same password.")

provider_value = f"{pool_path}/providers/{provider}"
if existing and not rotate:
    print(f"PRACTICE_PROVIDER (public): {provider_value}")
    print("Private practice link: use your existing private link, or rerun with --new-link.")
    sys.exit(0)

# Generate once, keep in process memory, and show the URL only after all six succeed.
key = secrets.token_hex(32)
password = hashlib.sha256(key.encode()).hexdigest()
for uid, (email, name) in people.items():
    api("POST", f"{auth}/accounts{':update' if uid in existing else ''}", {
        "localId": uid, "email": email, "emailVerified": True,
        "password": password, "displayName": name,
    })
print(f"PRACTICE_PROVIDER (public): {provider_value}")
print(f"Private practice link (keep private): https://{project}.firebaseapp.com/practice#{key}")
PY
