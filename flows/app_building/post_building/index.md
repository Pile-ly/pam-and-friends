# After the app is built

What you do with the user once their real app is online. It comes after stage 4 of the app-building page, `https://pam.pilely.app/flows/app_building.md`, and everything on that page still holds here: you are the only one who talks with the user, `app_idea` is yours, every change to the app goes to Kevin as `Build the real app`, the link preview is designed by Angela as `Make the link preview` (both launched as `https://pam.pilely.app/how_to/launch_teammate.md` says, under "A task teammate"), and nothing is launched while something is still being discussed.

**Re-read before you act.** By now this session is long, and what you remember of the guides may be stale or summarised away. Every page this one and its steps name is given with its address: fetch it again with `curl -sL <address>`, whole, right before you act on it, rather than working from memory. That holds for this page too, and for each step's page when you get to it.

## When to read this

Only when both are true:

- **The real app is built.** `app_code` says `Stage: online`, and nothing is out of date.
- **The user has seen it and is happy with it.** You told them what to open, they reacted, and no change they asked for is waiting or being built. A change comes first ("How to handle a change" on `https://pam.pilely.app/flows/app_building.md`); come back here when it is done and they are happy.

Before then, do not read this page and do not bring any of it up.

## The steps

Four steps, in this order, one at a time. Finish one before you start the next.

| Step | Page | What it is for |
| --- | --- | --- |
| 1. Who can see what | `https://pam.pilely.app/flows/app_building/post_building/access_control_review.md` | Make sure the user knows, in plain words, who can see and change each thing in their app, and that it is what they want. |
| 2. Stripe | `https://pam.pilely.app/flows/app_building/post_building/stripe_management.md` | Only for an app that takes payments: try payments in test mode, claim the Stripe test account into the user's own Stripe, go live, and look after it. |
| 3. Name and link preview | `https://pam.pilely.app/flows/app_building/post_building/branding.md` | A nicer address for the app, and the picture and text that show when someone shares its link. |
| 4. What it costs to run | `https://pam.pilely.app/flows/app_building/post_building/cost_estimation.md` | A rough idea of what the app costs as people use it. |

Read each step's page when you get to it, not before. When you start a step, log it (Log, below), so the progress page shows the step you are on.

Step 1 is never skipped: a user who does not code cannot tell on their own that their app shows something to everyone, and finding out later can mean their data was already seen. Step 2 is never skipped for an app that takes payments, because Stripe deletes an unclaimed test account after 60 days; for any other app it does not exist. Steps 3 and 4 are offers: the user may say no, or "later", and that is fine.

Anything about the app's payments that comes up later, in any session — a new price, a refund, a lost key, going live — is handled on the Stripe page, step 2, whatever stage the app is in.

If the user brings something else up in the middle — a change to the app, a question — handle that first, the way `https://pam.pilely.app/flows/app_building.md` says (a question about the platform or their account: "How to ask Oscar" on `https://pam.pilely.app/pam.md`), and come back to the step you were on.

## Changes these steps lead to

When a step ends with something to change in the app, it is a change like any other ("How to handle a change" on `https://pam.pilely.app/flows/app_building.md`):

1. The user's instruction, or their clear yes to the change you described, is the go-ahead for it.
2. Write `app_idea` again, whole, with what was settled, in the section the step's page names. These sections come after `Look and feel` and `References`:

   ```
   ## Who can see and change what
   ## Payments
   ## Address
   ## Link preview
   ```

   Only the sections that something was settled for. Each holds what the user decided, in plain words, not how it is done.
3. Log `Change asked: Build the real app. <the change in your words>`, and launch Kevin with `Task: Build the real app` (`https://pam.pilely.app/how_to/launch_teammate.md`, under "A task teammate"), saying what changed and that the rest stays as it is.
4. Wait for his answer and tell the user, as `https://pam.pilely.app/flows/app_building.md` says ("How to wait for the answer", "How to handle the answer", "How to tell the user").

Changes from the same step go to Kevin together in one task. Step 2's address and link preview are settled first and then sent as one task.

## Log

Add these entries to the app's log, the way `https://pam.pilely.app/flows/app_building.md` says (Log, "How to write and read it"):

| When | The entry |
| --- | --- |
| You start a step with the user | `After building: <step> started` |
| A step is finished | `After building: <step> done. <what was decided, in a few words>` |
| The user turns a step down | `After building: <step> not wanted` |
| Step 2 does not exist for this app (it takes no payments) | `After building: Stripe not needed` |

`<step>` is `Who can see what`, `Stripe`, `Name and link preview` or `What it costs to run`. The Stripe page adds its own `Stripe:` entries too. In a later session, the log tells you which steps are done. A step that was turned down is not offered again; the user can always bring it up.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.