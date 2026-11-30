# Server

Apps whose rules, secrets or timed work need the app's own server: a backend app, a `simple_server` server that answers API calls (`https://pam.pilely.app/specs/backend_apps` → `### What a backend app is for`), beside a frontend app that holds the pages and calls it. The server reaches `simple_db`, `simple_env` and `simple_email` with its own backend token, as the backend app acting as itself (`https://simple-server.pilely.app/README.md` → `### The box's backend token`).

## When an app needs a server

An app needs a server when it needs at least one of these:

1. **A rule the pages cannot be trusted with:** a capacity or stock limit, one per user across a shared row, a deadline on the server's clock, a hidden answer key or sealed bid, turn order, a validated score, or a count many people add to. A page runs in the visitor's browser, and a policy can only say who may write which row, so a rule decided from what other rows hold is the server's.
2. **A secret key:** a third-party API key, or a Stripe secret key, that must never ship in the bundle. The server reads it from a `simple_env` set at boot (`https://simple-env.pilely.app/README.md` → `### Giving a box its env`).
3. **Work with nobody present:** reminders, digests, monitors, syncs, scheduled posts. There is no scheduler or cron on the platform, and a frontend app's code runs only in a visitor's browser; a server runs its own loop (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 6).
4. **A third party calling in:** a webhook from Stripe, GitHub or a form tool. A frontend app takes no writes (`405 static_read_only`) and has no public routes; a backend app opens a path to senders with a `public` public route (`https://pilely.app/README.md` → `### POST /~/apps/{pile_id}/public_routes/add`).
5. **Email to anyone but the owner:** a confirmation to an address a visitor typed, a receipt, a reminder or a digest to users. A page can email only the address the owner stored on a template (the template send), and the new-row email goes only to the owner; mail to an address the app chooses is the backend's freestyle send, which admits the app's own server and no one else (`https://simple-email.pilely.app/README.md` → `### Who can send from an account`).
6. **Paying that unlocks something:** a subscription, paid content, an order the app fulfils. A frontend app sells only through Stripe Payment Links or the Buy Button, and nothing in it changes when someone pays (`https://simple-payment.pilely.app/README.md` → `### What a frontend app can sell`).
7. **Private data beyond own rows:** rows shared between users, organizations that each see only their own records, roles, threads with several members, or any read the server filters by caller.
8. **Signed-out actions beyond storing a row:** counters a visitor adds to, short links, confirm and unsubscribe links, dropping a duplicate or checking a field before it is stored, or a plain HTML form posting from another site. A signed-out visitor can only create rows and upload files where a table's policies name the anonymous group.
9. **One set of data behind two apps:** a public shop and a private dashboard, each its own app. A `simple_db` table answers only calls made through its own app (`https://simple-db.pilely.app/README.md` → `## Auth`), so a backend app holds the data and both frontends call it.

An app that meets none of them stays frontend-only, with no server: tables with access policies, groups, files in `file` columns, signed-out forms, email to the owner, limits and bot checks all work from the pages alone (`https://pam.pilely.app/recipes/data_and_access_control`). A server is charged every hour it runs, and starting one needs a balance of at least 10 server-hours (`https://pam.pilely.app/pricing`, The balance; `https://pam.pilely.app/pricing/service_cost`, Servers).

## Recipes

| Recipe | When to use it |
| --- | --- |
| [Rules-enforced shared state](https://pam.pilely.app/recipes/server/rules_enforced_shared_state) | Users act through the server, the only writer, so hard rules hold: booking with real capacity, limited stock, one per user, sealed bids, hidden answers, turn order. |
| [Secret-key proxy](https://pam.pilely.app/recipes/server/secret_key_proxy) | The server holds a third-party API key and calls that API for the user: an AI generator, translation, maps or weather, an SMS sender. |
| [Timers and inbound hooks](https://pam.pilely.app/recipes/server/timers_and_inbound_hooks) | Work that runs with nobody present, on a schedule or when a third party calls in: reminders, digests, monitors, syncs, bots and webhook receivers. |
| [Two frontends, one backend](https://pam.pilely.app/recipes/server/two_frontends_one_backend) | One product with a public frontend for customers and a private frontend for the owner, both calling one backend that holds the data: a shop with a back office. |
| [Per-user private API](https://pam.pilely.app/recipes/server/per_user_private_api) | Many users, each seeing only their own data or data shared with them, beyond what table policies give: organizations, shared threads, roles. |
| [Signed-out counters](https://pam.pilely.app/recipes/server/signed_out_counters) | Visitors who are not signed in add to a count or get a link back: view and like counters, short links, newsletter signup with a confirmation email. |

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.