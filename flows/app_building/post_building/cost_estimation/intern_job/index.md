# Job: estimate what an app costs to run

Work out roughly what one app costs its owner to run as people use it, and write it down as the artifact `cost_estimate`. The owner is not technical: the estimate is read back to them in plain words, in dollars.

## What to read

1. Pilely's prices, whole, right now; they change, so never from memory:
   - `https://pam.pilely.app/pricing` — the model, "What $10 covers", and how to estimate;
   - `https://pam.pilely.app/pricing/traffic` — what serving pages, files and an app's server costs;
   - `https://pam.pilely.app/pricing/service_cost` — each service's calls, servers, and how storage is counted.
2. What the app is and does, from its artifacts (`pilely_workspace artifact list <chatroom>`, then `artifact get <chatroom> <name>`):
   - `app_idea` — who the app is for, and anything said about how many people use it;
   - `app_plan` — the services it uses, its data, and what each screen reads and writes: count each visit's calls from this first;
   - `app_code` — what was built, what differs from the plan, and the app's address.
3. The code in `apps/<app folder>/app/` (`app_idea` names the folder), only where `app_plan` does not say what a screen does, or `app_code` says the build differs from it. Where the code and the plan disagree, the code is what runs.

The account's balance and storage now: `pilely_fetch POST https://pilely.pilely.app/subscription --json`; its manual is `https://pilely.pilely.app/README.md`, `### POST /subscription`.

## How to estimate

Do the sums with the calculator, never in your head: `https://pam.pilely.app/pricing/scripts/cost_estimate.ts`. Download it fresh, read its header for how to run it and what to give it, and run its example first:

```bash
curl -sL https://pam.pilely.app/pricing/scripts/cost_estimate.ts -o .pilely/cost_estimate.ts
node .pilely/cost_estimate.ts --example
```

Then write this app's counts as its input, and run it. Compare the app's visits per $10 with the "What $10 covers" table on `https://pam.pilely.app/pricing`: far off from an app like it means a count is wrong; find it before you write.

1. **One visit.** Pick the usual path through the app (which screens, how many times), and add up what it costs: traffic, files, service calls, emails, downloads, as the pricing pages say.
2. **Anything that runs on its own.** A server costs by the hour whether anyone visits or not; timers, scheduled emails and the like add their own.
3. **Storage.** What the app keeps as people use it, in pilely GB, against the free 1 GB and what the account has.
4. **Three sizes.** A month at a few dozen visits, a few hundred, and a few thousand, or the sizes the task or `app_idea` gives. Give each as a range, not one exact number.
5. **What costs the most**, and why, in plain words.

Say what you assumed: visits, screens per visit, photos per screen, emails per sign-up. When a choice changes the answer a lot and nothing says which, pick a sensible one and say so; ask only when you truly cannot.

## What to write

```bash
pilely_workspace artifact put <chatroom> cost_estimate --as <your handle> --text '<the whole document>'
```

```
# Cost estimate

## Per month
- <size, e.g. "about 50 visits a month"> — <$ range>
- <size> — <$ range>
- <size> — <$ range>

## What costs the most
- <what, and why>

## Runs on its own
- <a server, timers, or nothing> — <$ per month>

## Storage
- <what it keeps, and how fast it grows> — <fits the free 1 GB, or how long until it does not>

## Credits
- <the balance now, and how long it lasts at each size>

## Assumed
- <each assumption>

## Could be cheaper
- <a change to the app that would cost less, and what it would save, or nothing>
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