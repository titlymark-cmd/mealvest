# MEALVEST documentation

This folder is the written record of how MealVest works and what changed in each
release. It is written to be read by the whole team, not only by the people who
wrote the code.

## Start here

| If you are | Read |
|---|---|
| Presenting a release to the team | docs/releases/2026-12-plan-lifecycle.md, then 2026-12-security-and-support.md |
| Asking who can see what | docs/roles-and-access.md |
| New to the codebase and want the big picture | docs/codebase-review.md |
| Deploying or running it locally | README.md and DEPLOYMENT.md in the repository root |
| Testing the app | TESTING.md in the repository root |
| Chasing a specific bug or risk | docs/codebase-review.md, section 5 |

## What is in each document

| Document | Covers | Written for |
|---|---|---|
| docs/releases/2026-12-security-and-support.md | The security review, student Help & support, the support desk and the `support_agent` role: demo script, findings, deployment order, verification evidence | The whole team |
| docs/releases/2026-12-plan-lifecycle.md | Plan-period enforcement, the free-meal defect, ready-pass lifetimes and the migration guard | The whole team |
| docs/roles-and-access.md | Every role, where it lands after login, what it reaches in the API, how staff accounts are created | Anyone granting access |
| docs/codebase-review.md | The architecture overview: what MealVest is, the money model, the main journeys and the risks that remain | New joiners, reviewers |

Two rules of precedence, so a stale line is easy to place:

| Question | Source of truth |
|---|---|
| What shipped in a release? | The release note in docs/releases |
| How do I run the project? | README.md in the repository root |
| What can a role do today? | docs/roles-and-access.md |
| What is still risky? | docs/codebase-review.md, section 5 |

`docs/codebase-review.md` was written before the December release and is kept as
the architecture overview, so the release notes supersede its security findings.

## Keeping documentation true

| Rule | In practice |
|---|---|
| Documentation is part of the change | Every major change updates a document in this folder, normally the current release note |
| Access changes touch the access doc | `docs/roles-and-access.md` whenever a role, route or screen moves |
| Setup changes touch the root README | `README.md` when install, env or commands change |
| Every release gets its own file | `docs/releases/year-month-topic`, in the same order: summary, demo, what changed, deployment, verification, open decisions |
| No secrets in prose | No keys or real staff details in these files, in tests or in screenshots |
| Pictures go in one place | `docs/assets`, linked with a relative path |
