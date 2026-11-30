# Pricing

How Pilely charges for apps, and how to estimate what an app costs to run. These are the prices the platform charges today. Quote them from this page, never from memory, and re-read it before you estimate: prices can change.

## The model

An app's owner pays for three things, all out of their own account:

- **Traffic and service use**, from a **prepaid balance in US dollars.** Every request an app serves, and every call it makes to a Pilely service, takes a small amount from it. The balance never expires and never resets each month. Every new account gets **$5** of starter credit, paid out over time: **$1 at signup, then $1 for each day you use Pilely, up to $5**. The starter credit still to come never expires; the owner tops up in packs.
- **Storage**, as a **monthly allowance**, never by time. What the owner's apps keep (app files, database records and database files, uploaded files, …) counts against it. Every account has **1 GB free**; more comes as a subscription.
- **Extras the owner chooses**: a custom address for an app, their own domain, and servers for apps that need one.

There is no AI charge: the user's own AI plan does the thinking.

## What each part costs

| What | Price | Details |
| --- | --- | --- |
| Traffic: requests our servers answer, and the bytes they send | $1.33 per million responses, plus $0.30 per GB sent | `https://pam.pilely.app/pricing/traffic.md` |
| Service calls: database (`@simple_db` and `@simple_db_v3`), file storage, email, groups, settings | from $1.33 per million calls, plus what each service adds | `https://pam.pilely.app/pricing/service_cost.md` |
| Servers (for apps that need an always-running server) | about $0.0073 an hour, $0.175 a day, per server, plus its traffic and its share of the server network's traffic record | `https://pam.pilely.app/pricing/service_cost.md` |
| Building and publishing a frontend app from an AI chat (the `mcp.pilely.app` connector's `build_publish`) | a server build's price: $0.0049 a build minute, plus the build's traffic, logs and file operations; about $0.01 for a small app's build | `https://pam.pilely.app/pricing/service_cost.md` |
| Storage | 1 GB free; then $5 a month for each 100 GB, 1–10 packs | below |
| Traffic top-up | packs of $10, 1–20 per purchase | below |
| A name on Pilely (`<name>.pilely.app`) | a yearly subscription; read the live price | below |
| The owner's own domain | the domain's price plus a fee, plus tax; read the live price | below |

"GB" on these pages is 1,024 × 1,024 × 1,024 bytes.

## What $10 covers

One $10 traffic pack, for apps of a few common shapes (worked out from the prices on the next two pages; the apps that keep records keep them in `@simple_db`):

| App | One… | $10 covers about |
| --- | --- | --- |
| A public blog: the newest 3 posts with a photo each | visit | **460,000 visits** |
| A photo gallery: a page of 20 photos | page view | **92,000 page views** |
| A sign-up or RSVP form, no email | visit and sign-up | **900,000 sign-ups** |
| The same form, with a confirmation email to each person (sent by the app's backend), or an email to the owner per sign-up (a page's template send) | sign-up | **7,400 sign-ups** |
| Emails sent by an app, from its pages or its backend | email | **7,500 emails** |
| An app with its own always-running server | day | **57 days** of one server, before its traffic and its traffic-record share |

Every email is billed to the app's owner, whoever caused it: a signed-out visitor submitting a form, a signed-in user, or the app's own backend.

Most small apps run for months on one pack. What costs the most is what each visit makes the app do: every photo shown, every email sent, every hour a server runs. The number of visitors on its own matters much less. Tell the user in these terms ("about 460,000 visits for $10"), not in fractions of a cent.

## Live prices

The pack prices, the custom-name price and a domain's price are set by Pilely's payment provider and can change. Read them live; never quote them from memory:

- **Traffic and storage packs**: `pricing` in `POST https://pilely.pilely.app/subscription` (`traffic_unit_amount_usd`, `storage_unit_amount_usd`, `storage_gb_per_dollar`).
- **A name on Pilely**: `POST https://pilely.pilely.app/domain_management/subdomain/price`.
- **A domain**: `POST https://pilely.pilely.app/domain_management/search` gives each candidate's price.
- **A running server**: the `price` object on `@simple_server`'s `status` answer.

The manual for all of these is `https://pilely.pilely.app/README.md`.

## The balance

- Everything an app does is charged to the app's owner, whoever makes the request: a signed-out visitor, a signed-in user, the app's own server, or the owner.
- When the balance reaches $0, the owner's apps stop serving: pages and the app's server answer `503`, and the services answer the owner `503 out_of_traffic_credits` and everyone else a plain `404`. They serve again as soon as the owner tops up.
- The balance is not the only reason apps stop serving: once Pilely finds an account over its storage allowance, its apps are refused too (`503 storage_over_quota`) until it is back within it (Storage, below).
- Adding a server, raising the number of servers, or starting a build (a server's, or a frontend app's from an AI chat) needs a balance of at least **10 hours of one server** (10 × the hourly server price, about $0.07 today); below it they are refused (`402 balance_too_low`; the chat connector's `build_publish` answers `balance_too_low` as a tool error). The $1 every new account gets at signup is enough.
- The owner gets an email when the balance runs low (below $0.50) and when it reaches $0.
- The balance now: `POST https://pilely.pilely.app/subscription` (`traffic.balance_usd`).

## Storage

- The allowance is 1 GB free, or what the subscription grants (100 GB per $5 pack), whichever is larger: one pack gives 100 GB, not 101.
- The subscription's packs count only while its payment is up to date. If a payment fails, or the subscription ends, the account is back on the free 1 GB at once, whatever it had bought; it gets its packs back as soon as the subscription is paid again.
- Buying more packs charges the difference for the rest of the current month at once; the larger allowance applies only once that payment goes through. If it fails, the allowance stays as it was.
- Storage is counted in **pilely GB**, which is not file size: a byte counts for more or less depending on where it is kept (`https://pam.pilely.app/pricing/service_cost.md`, Storage).
- A write that would take the account over the allowance is refused (`402 storage_exceeded`).

### Over the allowance

An account can end up holding more than its allowance, for example when its subscription ends, is reduced, or is not paid. Pilely checks every account once a day. From the day it finds the account over:

- **Days 1 to 7**: the owner gets one email a day, saying how many days are left to download or delete data, or buy storage. These emails cannot be turned off. The owner's apps stop serving, to everyone, the owner included (`503 storage_over_quota`). The services refuse everyone but the owner (a plain `404`, or `503 storage_over_quota`). On every service that keeps the owner's data, the owner can only **list**, **download** (charged to the balance as usual) and **delete**; everything else answers `402 storage_over_quota`.
- **After day 7**: the owner can still **list** and **delete**, so they can get back within the allowance. Downloading and everything else are refused, for the owner and for everyone else.
- **Nothing is ever deleted** by this. As soon as the account is back within its allowance, because the owner deleted enough or bought storage, every block lifts and the emails stop.

A website app that is public may still have its files served from Pilely's public CDN while it is blocked.

## Estimating an app's cost

1. Estimate the **traffic** of one visit: `https://pam.pilely.app/pricing/traffic.md`.
2. Add the **service calls** that visit makes, and any server: `https://pam.pilely.app/pricing/service_cost.md`. For an app built from an AI chat, add its builds too (each about a cent), on the same page.
3. Multiply by visits a month, and check whether what the app stores fits the free 1 GB.

Say what you assumed (visits, pages per visit, files per page) and give a range, not one exact number. To do the sums by code, use the calculator `https://pam.pilely.app/pricing/scripts/cost_estimate.ts`, which holds these prices; its header says how to run it.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.