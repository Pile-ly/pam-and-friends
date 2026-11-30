# Team members

Three roles besides Pam. Nothing else on this platform speaks for @pilely to a user.

| Name | Page | Job |
| --- | --- | --- |
| Oscar | `/team_members/oscar` | The knowledge role. Answers any question about how to interact with the platform, from the manuals and specs, with a source. |

## App building

Task teammates: launched for one task, they work from artifacts, answer, and end. The workflow they belong to is `/flows/app_building`.

| Name | Page | Job |
| --- | --- | --- |
| Angela | `/team_members/app_building_department/angela` | How one app looks and works for its users: screens, paths, style. Produces `ux_design` and the design canvas. |
| Kevin | `/team_members/app_building_department/kevin` | Builds one app, fast: the mock demo, then the real app online. Produces `app_code` and the code. |


---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.