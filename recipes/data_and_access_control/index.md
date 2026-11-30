# Data and access control

Tables with the common access patterns, built from the frontend only: `simple_db` tables whose policies decide who lists, reads, creates, changes and uploads, `simple_group` groups named in those policies, and `simple_limiter` limits on what the pages call. No server: an app that needs one is under `https://pam.pilely.app/recipes/server`.

| Recipe | When to use it |
| --- | --- |
| [Only me](https://pam.pilely.app/recipes/data_and_access_control/only_me) | Only the owner ever reads or writes the app: a habit tracker, journal, budget or personal inventory. |
| [Owner publishes, world reads](https://pam.pilely.app/recipes/data_and_access_control/owner_publishes_world_reads) | The owner writes the content and anyone reads it, signed out included: a portfolio, blog, menu, docs or gallery. |
| [Members-only shared space](https://pam.pilely.app/recipes/data_and_access_control/members_only_shared_space) | A known group reads and adds, members edit their own items, editors and the owner curate: a family list, team board or club roster. |
| [Open board](https://pam.pilely.app/recipes/data_and_access_control/open_board) | Any signed-in user posts, everyone reads, authors edit their own posts and the owner moderates: a forum, guestbook, poll or sign-up sheet. |
| [Public face, private inbox](https://pam.pilely.app/recipes/data_and_access_control/public_face_private_inbox) | Signed-in people submit and see only their own submissions, and only the owner or staff read them all: a contact form, booking request or support intake. |
| [Private line per person](https://pam.pilely.app/recipes/data_and_access_control/private_line_per_person) | The owner and each person share a private thread and files nobody else sees: a client portal, coach or tutor check-ins. |
| [Submit, owner reviews, world reads](https://pam.pilely.app/recipes/data_and_access_control/submit_owner_reviews_world_reads) | Signed-in users submit into a private queue and the owner approves entries into a public table: a directory, job board or testimonials wall. |
| [Signed-out forms](https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms) | Visitors who are not signed in send a row in, with an optional file, and only the owner reads it: a public contact form or waitlist. |
| [My own rows](https://pam.pilely.app/recipes/data_and_access_control/my_own_rows) | Many users, each seeing and editing only their own rows plus rows the owner addresses to them, with no server: multi-user notes, saved items, course progress. |
| [Files and media](https://pam.pilely.app/recipes/data_and_access_control/files_and_media) | Any app that uploads, shows, downloads, replaces or deletes images and files: `simple_db` `file` columns, galleries and signed-out uploads. |
| [Local dev and testing](https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing) | Running and trying an app's pages with no account and no network, against the `@pilely/core` mock mode. |
| [Sign-in and access modes](https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes) | Choosing public, protected or private, the allow list, signing people in, and which token reaches which service. |

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.