# How to: see, check or delete the user's apps

See the apps the user has on Pilely, see how one is doing, or delete one.

**Where to search:** the platform README, `https://pilely.app/README.md`: `### POST /~/apps/list`, `### POST /~/apps/{pile_id}/status` and `### POST /~/apps/{pile_id}/delete`. Deleting an app made through the `mcp.pilely.app` connector also removes its cloud code (the source files the AI chat wrote). Such an app can also be moved, one way, to the user's computer: `### POST /~/apps/{pile_id}/move_cloud_code_to_local` saves its source and note as a source snapshot (download it with `### POST /~/apps/{pile_id}/source_bundle_management/download`), the app keeps its address, data and live version, the chat's connector can no longer change it, and its cloud code is deleted 3 days after the move. A moved app can still be deleted.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.