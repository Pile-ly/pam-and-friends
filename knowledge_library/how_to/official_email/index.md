# How to: tell whether an email really came from Pilely

The user got an email that says it is from Pilely, or from an app, and asks whether it is real.

**The rule is the sender's domain**, the part after `@` in the From address, never the display name:

- **Pilely itself only sends from `@pilely.ai`.** Login codes, the alert that wrong login codes were entered for the address, billing, credits, storage notices, account deletion and staff replies on a support ticket (`ticket-no-reply@pilely.ai`) all come from an `@pilely.ai` address.
- **Mail from `@pilely-app-email.com` was sent by an app someone built on Pilely, not by Pilely**, whatever its display name says, even "Pilely" or "Pilely Support".
- **Replying to such an email never reaches Pilely.** `@pilely-app-email.com` receives no mail. A reply goes to the email's `Reply-To`, the address the app's owner set as the account's `reply_to` (`POST /accounts/create` or `POST /accounts/{app_id}/set_reply_to`); without one, the email has no `Reply-To` and the reply reaches nobody. Answering reaches the app's owner, never Pilely, and a `reply_to` can never be a `pilely.ai`, `pilely.app` or `pilely-app-email.com` address.
- **Pilely never asks for a login code, a card or a payment through such an email.** An email from `@pilely-app-email.com` that asks for one is not from Pilely: tell the user not to answer it, since the answer goes to whoever runs the app.
- Real Pilely mail is sent from `@pilely.ai` and still links to `pilely.app` URLs. A `pilely.app` link alone does not make an email real, and an `@pilely.ai` sender with `pilely.app` links is not suspicious.

**Where to search:** what an app's email account sends, from which address, and where replies go (`reply_to`): the `@simple_email` README, `https://simple-email.pilely.app/README.md`. To report an email that tried to get the user's sign-in: `https://pam.pilely.app/knowledge_library/how_to/report_abuse`.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.