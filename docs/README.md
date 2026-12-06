# MEALVEST documentation

This folder is the written record of how MealVest works and what changed in each
release. It is written to be read by the whole team, not only by the people who
wrote the code.

## Start here

| If you are | Read |
|---|---|
| Presenting this release to the team | docs/releases/2026-12-security-and-support.md |
| Asking who can see what | docs/roles-and-access.md |
| New to the codebase and want the big picture | docs/codebase-review.md |
| Deploying or running it locally | README.md and DEPLOYMENT.md in the repository root |
| Testing the app | TESTING.md in the repository root |

## What is in each document

### docs/releases/2026-12-security-and-support.md

The December 2026 release: the security review, the student Help & support
feature, the support desk and the new support_agent role. It includes the demo
script, the findings that were fixed, the deployment order and the verification
evidence.

### docs/roles-and-access.md

Every role in the system, where it lands after login, what it can reach in the
API, and how staff accounts are created. Check this document before granting
anyone a login.

### docs/codebase-review.md

A read-through of the whole repository: what MealVest is, the money model, the
main user journeys and the risks that remain. It was written before the
December release and is kept as the architecture overview, so the release note
supersedes its security findings.

## Keeping documentation true

Documentation is part of the change, not an afterthought.

1. Every major change updates a document in this folder, normally the current
   release note, plus docs/roles-and-access.md if access changed and README.md
   if setup or features changed.
2. Every release gets a file in docs/releases, named year-month-topic, with the
   same section order: summary, what to demo, what changed, deployment,
   verification, open decisions.
3. No secrets, keys or real staff details go into these files.
4. If a screenshot or diagram would help a presentation, store it in
   docs/assets and link to it with a relative path.

The release note is the source of truth for what is in a release, and the
README is the source of truth for how to run the project.
