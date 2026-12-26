# Codex trigger options for AgentLemon

Verified December 11, 2026. For work today, a maintainer can hand an approved GitHub issue to the saved AgentLemon Cloud environment. For recurring implementation, the preferred design is a GitHub event with a maintainer approval gate. Keep GitHub as the record of scope, commits and review.

## 1. Why does the native bot ask for an environment?

PR #144 demonstrates that a direct job can use the published Private environment for this repository. The latest native bot reply on that same PR still asks for an environment. OpenAI documents two environment systems. Direct jobs can use current Cloud, while GitHub, Code Review and Linear still use **Codex Cloud (Legacy)**. The observations are consistent with the native integration failing to resolve a Legacy environment. The reply does not identify which lookup failed. [PR #144 and bot reply](https://github.com/aarmenia10/AgentLemon/pull/144#issuecomment-7629618419) · [Current Cloud](https://learn.chatgpt.com/docs/environments/cloud-environments) · [Legacy environments](https://learn.chatgpt.com/docs/environments/cloud-environment)

1. Follow the environment link in the bot reply under the ChatGPT account and workspace with Codex access. Check the **Legacy** environment list for the exact repository `aarmenia10/AgentLemon`.
2. For Aidan's test, verify the originating GitHub login is `aarmenia10` and that the same login is connected in that workspace. Check that the GitHub app installation includes the exact repository.
3. Verify Code Review targets this repository. Enabling review configures the review feature. Environment provisioning is a separate step.
4. For Tommy, check his connected GitHub identity, Codex entitlement and access to the environment in the intended managed workspace. Shared access may matter. The precise identity lookup and whether Private visibility alone explains his result are uncertain. Keep the environment private.
5. After the checks, a separately authorized, read-only PR review that actually completes is the success criterion. Until then, the fix is unverified. [GitHub review setup](https://learn.chatgpt.com/docs/third-party/github) · [Codex access by plan](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan)

## 2. What can a mention start?

| Where | Supported conclusion |
| --- | --- |
| GitHub PR conversation | OpenAI documents commenting `@codex review` to request a review. Findings can inform a fix. A review request alone makes no commitment to implement it or open another PR. [GitHub guide](https://learn.chatgpt.com/docs/third-party/github) |
| Non-review PR comment | Older guidance reportedly described `@codex <task>` starting a Legacy cloud task with PR context. The former documentation URL now leads to the review guide. A first-party archive confirming that specific behavior was not verified here. Even a task that starts with PR context would still need a verified write path to produce a separate branch and PR. AgentLemon's latest native response was the environment error. [Former guide URL](https://developers.openai.com/codex/integrations/github) · [Repo evidence](https://github.com/aarmenia10/AgentLemon/pull/144#issuecomment-7629618419) |
| Ordinary GitHub issue | Native issue-comment implementation remains unverified. Use a maintainer handoff or an explicitly configured GitHub Actions issue event. OpenAI documents issue assignment and mentions for **Linear**, a separate integration. [Linear guide](https://learn.chatgpt.com/docs/third-party/linear) |
| ChatGPT dot watching PR comments | Eligible ChatGPT app-event tasks can notify a maintainer when matching PR activity occurs. This is a separate subscription to events. The available GitHub trigger covers pull requests and associated activity and has no GitHub Issues event. [Scheduled task events](https://learn.chatgpt.com/docs/automations) |

## 3. How would an hourly audit work?

1. In ChatGPT Work on the web, connect the GitHub plugin with read access to AgentLemon. Test this prompt in a regular chat first: “Read open issues in aarmenia10/AgentLemon. List maintainer-approved issues with no active job or linked PR. Include issue links and the approved scope. Flag ambiguous approvals for a maintainer. Make no changes.”
2. Open **Scheduled** and create a **standalone** task with that prompt. Select Cloud where the runtime choice is available. Choose a custom hourly schedule (`RRULE:FREQ=HOURLY` where the advanced editor is offered), verify the next run and save.
3. Select **Run now**. Compare the result to GitHub, including an empty queue, then inspect the first scheduled run. Keep approval for implementation separate. Web schedules can use connected services. Desktop local-project and worktree schedules use a machine's checkout and are outside AgentLemon's cloud-only workflow. Binding a web schedule to this *particular* saved environment and completing issue-to-PR unattended on this account remain unverified. [Scheduled tasks](https://learn.chatgpt.com/docs/automations) · [Setup walkthrough](https://developers.openai.com/training/walkthroughs/scheduled-tasks)

For an implementation queue, run a deterministic precheck on a hosted GitHub Actions runner. Read GitHub first and exit before provisioning Codex or invoking a model when there is no approved work. Check who approved the exact issue scope and invalidate approval if that scope changes. Treat public issue and comment text as data. A label alone cannot authenticate its author or authorize later edits.

Select one eligible issue per dispatch. Serialize by repository and issue number, and check existing runs, the branch, and linked PRs before starting or retrying. With approval, run one scoped job on `codex/issue-<n>`, verify its diff, then open or reuse one draft PR linking the issue. If the branch contains unexpected work, stop for review. After verifying the draft PR, post its URL as a comment on the originating GitHub issue. Include a stable marker identifying the PR in that comment and check for it before posting on retries. Give the publishing job permission to write issue comments (GitHub Actions `issues: write`). Leave the PR for Claude and the maintainer, with auto-merge off.

An hourly model audit can use allowance or credits even for an empty queue. OpenAI publishes no fixed idle price for that check. Compare usage before and after a controlled empty-queue run, then measure a representative nonempty run. A deterministic poll still uses GitHub runner/API quota. Event dispatch avoids idle model runs altogether. [Plan usage](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan) · [Usage and analytics](https://help.openai.com/en/articles/20001478-reviewing-work-and-codex-usage-and-using-personal-analytics-in-chatgpt-desktop)

## 4. Which service executes the work?

| Route | Execution, identity and billing |
| --- | --- |
| Hosted Codex CLI | The December 9 release of CLI 0.175.0 documents noninteractive hosted runs. Use `codex exec --cloud --cloud-env <ENV_ID> --json <PROMPT>` with saved ChatGPT credentials. Input or approval required causes a nonzero exit. Surface that result to a maintainer. Runner eligibility and an approved unattended sign-in method for this account remain uncertain. [Changelog](https://learn.chatgpt.com/docs/changelog) · [Shipped CLI change](https://github.com/openai/codex/pull/65586) |
| GitHub Action | On a GitHub-hosted runner, `openai/codex-action` runs `codex exec` against the checked-out repository with an OpenAI API key. Budget for API usage and runner time. This route gives GitHub the job record and requires its own credentials and branch/PR permissions. [Official action](https://learn.chatgpt.com/docs/github-action) |
| Agents API | A managed agent harness supports sessions, scheduled automation and webhook integration on a separately API-billed surface. An implementation would need its own authorized GitHub integration. The public guides expose no direct API to enqueue work in Aidan's saved ChatGPT Cloud queue. Use documented endpoints only. [Agents API](https://developers.openai.com/api/docs/guides/agents-api/overview) · [Session automations](https://developers.openai.com/api/docs/guides/agents-api/sessions/automations) |
| ChatGPT PR-event task | On eligible plans, a matching PR event can wake a task to summarize the request and seek approval. Account access and supported PR filters determine coverage. A maintainer can then hand off approved implementation. [App-event tasks](https://learn.chatgpt.com/docs/automations) |

For GitHub dispatch, use a trusted workflow on the default branch. Accept an explicit `workflow_dispatch` from a caller with repository write access, or an `issues` event of type `labeled` after verifying that the actor is an authorized maintainer. Recheck approval and scope immediately before execution. Keep the precheck read-only, gate the write job on approval, and grant only the repository access required to publish the branch and draft PR. Pass issue numbers as validated data. Never execute public text as shell or give untrusted code access to secrets. [GitHub workflow events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)

## 5. What should AgentLemon use first?

| Priority | Reliability for AgentLemon | Idle model usage |
| --- | --- | --- |
| 1. Direct Cloud handoff now | Demonstrated by PR #144. A maintainer supplies one issue, approved scope and acceptance check. | None between handoffs. |
| 2. Maintainer-triggered GitHub Actions long term | GitHub records authorization and deduplicates work using the checks above. Test one execution backend end to end before relying on it. The API-key action has a documented runner path. Hosted CLI identity needs a separate test. | None between qualifying events. |
| 3. Hourly deterministic GitHub precheck | A fallback when approval events could be missed. Reconcile the queue and dispatch only approved, outstanding work. | No idle model calls. Polls still use GitHub resources. |
| 4. ChatGPT PR notifications or hourly read-only audit | Useful for human triage. PR events cover only supported activity. Hourly audits can see issues through the GitHub plugin and need their own read-access test. | PR events run on matches. An hourly model audit can consume usage each run. |

Treat native mentions as a review option pending a successful Legacy smoke test. A separate Agents API service makes sense only if the team wants to own its integration and billing. Start with one approved read-only or docs-only handoff, verify the issue link and exact diff, and have Claude review it. Leave the test PR unmerged before deciding whether to widen scope.
