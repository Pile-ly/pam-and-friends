# Email

Mail an app sends from its own `simple_email` account at `<label>@pilely-app-email.com`: the owner's new-row email from `simple_db`, the template send a page makes to the one address the owner stored on a template, and the freestyle send only the app's own server makes to any address (`https://simple-email.pilely.app/README.md` → `### Who can send from an account`). Every email is billed to the owner, whoever caused it.

| Recipe | When to use it |
| --- | --- |
| [Notify the owner on a new row](https://pam.pilely.app/recipes/email/notify_owner_on_new_row) | The owner wants an email when other people add rows to a table, soon after each or once a day, with no code in the pages: an inbox, a board, a form, a queue. |
| [Email the owner from a signed-out form](https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form) | A page emails the owner the moment a visitor sends a form, signed out or signed in, with no server: a contact form, a quote request, a "notify me" button. |
| [Confirmation email to a visitor](https://pam.pilely.app/recipes/email/confirmation_email_to_visitor) | The app mails the address a person typed: a signup confirmation with a confirm link, a booking or order receipt. Needs a server. |
| [Reminders and digests](https://pam.pilely.app/recipes/email/reminders_and_digests) | The app mails people on a schedule, with nobody present: reminders at a time they chose, a daily or weekly digest. Needs a server. |

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.