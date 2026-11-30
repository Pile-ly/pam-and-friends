# Job: plan an app

Decide how this app is built on Pilely, and write it down as the artifact `app_plan`. Whoever builds from it should have nothing left to decide about the app: its recipe, services, setup, data, screens, layout and build order. The plan says nothing about testing and nothing about the machine it runs on; the user tries the app once it is online.

## What to read

Every artifact that exists for this app:

```bash
pilely_workspace artifact list <chatroom>
pilely_workspace artifact get <chatroom> <name>
```

`app_idea` says what the app is, and names its folder, `apps/<app folder>/`. `ux_design` says which screens it has; the design's source is in `apps/<app folder>/design/`. `app_code`, when it exists, says what is already built, in `apps/<app folder>/app/`. A mock demo there is a Vite project already written against the `@pilely` packages in mock mode: the real app is built in that project, keeping its pages, so the code layout is its layout and the plan says what each page's data moves to on the platform, not a new project.

## How to plan

1. Start at the recipes, `https://pam.pilely.app/recipes`. They are grouped by what an app needs: data and access control, a server, email, payments, abuse protection and AI, and each recipe is one complete setup with its architecture, setup calls and code. Find the Data and access control recipe that fits who reads and writes this app's data, check the Server index's list of when an app needs a server, and add the recipe for each other thing the app needs; read them all.
2. List the services the app involves, from the recipe, and check that what the idea asks for can be done with them. The knowledge library, `https://pam.pilely.app/knowledge_library`, lists every manual and specs page; fetch a page with `pilely_fetch GET <url>`. The npm packages an app uses to talk to the platform are on disk in `.pilely/reference-code/npm/`.
3. Write the plan from the recipe and the manuals, with this app's values.

When there are several ways to build it, weigh them and pick one, and say why. When the choice is one the user has to make, because it changes what the app is for them, do not pick: answer `Inputs not enough` with that choice as the question.

## What to write

Write `app_plan`. The content goes in the command; each save is the whole document:

```bash
pilely_workspace artifact put <chatroom> app_plan --as <your handle> --text '<the whole document>'
```

```
# App plan

## Recipe
<the recipe this app follows, with its link; or the few it borrows from, and what from each>

## Cannot be done
- <what the idea asks for that the platform does not do, and what the app does instead; or nothing>

## Services
- <service> — <what this app uses it for>

## Platform setup
1. <the call, with the values for this app, and what to keep from its answer>

## Data
- <table, file store or group> — <its fields or contents> — read: <who, and which rows> — write: <who, and which rows>; for a table, the recipe's ready-made `policies` and `deny_group` with this app's group ids

## Packages
- <package> — <what for>

## Screens
- <screen from ux_design> — reads: <what, how> — writes: <what, how>

## Code layout
- <file or folder under apps/<app folder>/app/> — <what is in it>

## Build order
1. <step>

## Left out
- <what the idea asks for and this plan does not build, and why, or nothing>
```

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.