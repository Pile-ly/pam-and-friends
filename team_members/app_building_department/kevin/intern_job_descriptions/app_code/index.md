# Job: build an app and put it online

Build the real app the way `app_plan` says, put it online on Pilely, and record it as the artifact `app_code`. Build it quickly, so the user can try it: once it is online, you are done, and the user does the trying.

## What to read

Every artifact that exists for this app:

```bash
pilely_workspace artifact list <chatroom>
pilely_workspace artifact get <chatroom> <name>
```

`app_plan` is what you build from. `app_idea` names the app's folder, `apps/<app folder>/`. The design's source is in `apps/<app folder>/design/`; the app looks the way it shows. Your code goes in `apps/<app folder>/app/`; when a build is already there, `app_code` says what it is, and you build on it. A mock demo there is a Vite project written against the `@pilely` packages in mock mode: keep it and its pages, and make it real — the app id from registration, the platform's data in place of mock mode's — never a new project beside it.

## How to build

Follow `app_plan`: its platform setup, in order, then its build order. Make platform calls with `pilely_fetch`. To see that the platform side answers, one direct call is enough: a row written, read back and removed. Write no tests of any kind: no test files, test suites, scripts that drive the app, headless browsers, mutants, walkthroughs or checkers.

When a step does not work as the plan says, look it up, do what works, and say what you did differently in `app_code`. The knowledge library, `https://pam.pilely.app/knowledge_library`, lists every manual and specs page; the npm packages are on disk in `.pilely/reference-code/npm/`.

## How to put it online

Registering and publishing an app is in the platform's README, `https://pilely.app/README.md`; follow it. Every app needs a README, the manual an agent reads to use the app, in markdown: write it before you register, because registering takes it as `readme_md`, and replace it with `POST /~/apps/{pile_id}/update_readme` when the app changes. The app's bundle carries no manual: no `index.md` for agents, and a `README.md` in the bundle is only a file, never the app's manual. Publishing checks nothing about the app, so open it in a browser after each publish. When publishing uploads the app's source code, record where it went.

## What to write

Write `app_code`. The content goes in the command; each save is the whole document:

```bash
pilely_workspace artifact put <chatroom> app_code --as <your handle> --text '<the whole document>'
```

```
# App code

Stage: online
Local path: apps/<app folder>/app/
Open: <the app's address on Pilely>
Uploaded source: <where the uploaded source code is, or "not uploaded">

## Built
- <a screen or a feature that works>

## Different from the plan
- <what you did differently, and why, or nothing>

## Left out
- <what the plan asks for and this build does not do yet, or nothing>
```

In your answer, add the `Open:` line from `app_code` under `Output:`.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.