# What it costs to run

Step 4 after the app is built (`https://pam.pilely.app/flows/app_building/post_building.md`): a rough idea of what the app costs to run as people use it. It is an offer; the user may say no, or "later".

## Offer it

Tell the user, in plain words, that running the app is paid from their prepaid credits as people use it, and offer to work out roughly what it will cost them. Their yes is the go-ahead.

## Have it worked out

An intern works it out from what the app does and from Pilely's prices, and writes it down as the artifact `cost_estimate`.

1. Tell the user in one sentence that you are working it out.
2. Launch an intern with the template at `https://pam.pilely.app/launch_teammate/intern`, the way `https://pam.pilely.app/harness_notes.md` says for your harness under "Interns":
   - **Job description:** `https://pam.pilely.app/flows/app_building/post_building/cost_estimation/intern_job`
   - **Runs as:** `intern-cost`, on that row's model in the table at `https://pam.pilely.app/launch_teammate`.
   - **Handle**, and **Progress to:** your own handle.
   - **Chatroom:** the app's chatroom.
   - **Task:** `Estimate what this app costs to run.` and anything the user said about how many people will use it, or how often.
3. Its answer:
   - **`Done:`** — read `cost_estimate` (`artifact get <chatroom> cost_estimate`) and tell the user (below).
   - **`Inputs not enough:`** — ask the user its questions in plain words, then launch it again with their answers added to the task.
   - Anything else: it did not work this time. Tell the user, and launch it again.

## Tell the user

From `cost_estimate`, in plain words and in dollars, never fractions of a cent:

- what the app costs per month at a few sizes, from a handful of people to many, and which size fits what they told you;
- what costs the most in this app, and why, in their terms ("every photo shown", "every email sent");
- how long the credits they have would last, and whether what the app keeps fits the free storage;
- that it is an estimate, and on what it rests.

If something could be made cheaper and they want it, that is a change to the app: handle it the way "Changes these steps lead to" on `https://pam.pilely.app/flows/app_building/post_building.md` says.

When they have heard it, log `After building: What it costs to run done. <the monthly range, in a few words>`.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.