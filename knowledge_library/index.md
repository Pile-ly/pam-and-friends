# Knowledge library

Everything about the platform is written in these pages.

**Services.** Each service has one README. It tells how to use that service, all on one page. The **credential** column says what the service's routes need: `none`, `login token` (the user signed in at `pilely.app`), or `app token` (a token minted for that service). `pilely_fetch` sends the right one by itself. `mcp.pilely.app` is the one exception: its credential is the OAuth sign-in a Claude or ChatGPT connector runs itself, not anything `pilely_fetch` sends. Through it, a chat also calls the routes of `simple_db`, `simple_group`, `simple_limiter` and `simple_email` as the user: it reads with `read_service_data` and changes with `write_service_data`, which the chat asks the user to confirm before it runs. The platform trades the connector's sign-in for a 5-minute token for that one service, which the chat never sees. On `simple_email` that sets up accounts and templates; a chat never sends email.

| Service | What it does | README | Credential |
| --- | --- | --- | --- |
| the platform (`pilely.app`) | Accounts, login, the app registry (register, publish, subdomains, public routes), app tokens, discovery. | `https://pilely.app/README.md` | login token |
| `@pilely` | The user's Pilely account: traffic and storage billing, custom domains, handle verification. | `https://pilely.pilely.app/README.md` | login token |
| `simple_db` | Records: a hosted table/record database per app. Each record and file API of a table carries policies, each a group (who may call) and a row filter (which rows), like row-level security; a `deny_group` bans writers. Signed-out visitors can read, create and upload where a policy names the anonymous group. Files are a column type: a file lives in the row that holds it, and the row's access decides who uploads, reads and deletes it. | `https://simple-db.pilely.app/README.md` | app token |
| `simple_db_v3` | Records on SQLite: a hosted database per app, one SQLite database file each, with tables, records, access policies and file columns as `simple_db` has, kept apart from it (its own host, routes and data). Lists filter with conditions in a small SQLite-style grammar the service reads itself (a caller never sends SQL), tables take indexes, and a file column holds files with no size limit set by the service (file storage alone refuses a file, when it is uploaded). It is billed differently from `simple_db`: no per-call fee and no units (`https://pam.pilely.app/pricing/service_cost`). | `https://simple-db-v3.pilely.app/README.md` | app token |
| `simple_group` | Groups: who belongs to what, and per-action permissions. The other services point at its groups to decide access. It also holds two platform-wide groups every app shares, whose membership is decided by the caller: anonymous (every signed-out visitor) and authenticated (every signed-in person); any caller gets their ids, free, from `POST /groups/anonymous` and `POST /groups/authenticated`. | `https://simple-group.pilely.app/README.md` | app token |
| `simple_email` | Outbound email from an app, with templates, in two ways. A **template send**: a page of the app, signed-out visitors included, sends one template to the one address the owner stored on it (a contact form emailing the owner, with no backend); the template's `send_group` and `deny_group` decide who may. A **freestyle send**: only the app's own backend sends to any addresses, from a template or inline, up to 500 recipients per UTC day. The owner pays for every send. It sends from `<label>@pilely-app-email.com`, the app's address, not Pilely's; replies go to the account's optional `reply_to`, an address the owner sets (`accounts/create` or `accounts/{app_id}/set_reply_to`), and nowhere without one. | `https://simple-email.pilely.app/README.md` | app token (the owner's routes); the token a page holds for its caller (the template send); the backend token (the freestyle send) |
| `simple_payment` | A Stripe sandbox an app builds its payment flow against, which the owner later claims. The app talks to Stripe with its own keys. | `https://simple-payment.pilely.app/README.md` | app token |
| `simple_limiter` | Owner-defined rate limits and bot checks (challenge policies: root refuses a matching call without a solved ALTCHA proof of work, `403 challenge_required` / `challenge_failed`) on routes the owner controls, and the challenges an app's page solves. | `https://simple-limiter.pilely.app/README.md` | app token; `POST /challenge` also takes an app's anonymous or backend token |
| `simple_server` | Builds and runs a backend app's own server on managed boxes. | `https://simple-server.pilely.app/README.md` | app token |
| `simple_env` | Encrypted sets of environment variables, for the owner and for a backend app's boxes. | `https://simple-env.pilely.app/README.md` | app token |
| `simple_agent` | Long-running AI agents an app can invoke, tunnel to, and hold state for. | `https://simple-agent.pilely.app/README.md` | app token |
| `simple_workspace` | Workspaces, chatrooms, artifacts and the agents in them. | `https://simple-workspace.pilely.app/README.md` | app token |
| `simple_wss` | The public WebSocket and Server-Sent-Events gateway. | `https://simple-wss.pilely.app/README.md` | none |
| `@customer` | Support tickets with Pilely's staff: the user opens a ticket, reads staff answers, replies, and attaches screenshots. | `https://customer.pilely.app/README.md` | app token |
| `mcp.pilely.app` | The MCP connector a user adds to Claude or ChatGPT (`https://mcp.pilely.app/mcp`): from a regular AI chat with no shell, create a frontend app (it starts as the Pilely Vite starter project), list, read, write, edit and delete its source files (UTF-8 text, at most 1 MB each), which Pilely keeps ("cloud code"), build and publish them as the app's live site (`build_publish`, followed with `get_build`), keep one markdown note per app that the next chat reads to pick the work up (`read_app_note` / `write_app_note`; at most 3 MB, not under the 1 MB file cap, never listed among the files or sent to a build, counted toward the owner's storage), list the user's apps with each one's host and whether it is `draft` (never published), `live` or `moved`, and set up the services the app uses: read the API doc of `simple_db`, `simple_group`, `simple_limiter` or `simple_email` (`read_service_api_doc`) and call any of their routes as the user acting directly on that service, reading with `read_service_data` and changing with `write_service_data` (a route whose last path segment is `list`, `get`, `info`, `search`, `resolve`, `lookup` or `download` is a read; every other route is a change, which the chat confirms with the user first), with every check, limit and charge of the same direct call. The owner can move an app one way to desktop Pam (`node .pilely/tools/pilely.ts workspace move-phone-app <app>`, which calls root's `POST /~/apps/{pile_id}/move_cloud_code_to_local`): its source and note land in the user's folder, the app keeps its address, data and live version, the connector answers `app_moved` for it from then on, and its cloud code is deleted 3 days after the move. | `https://mcp.pilely.app/README.md` | the connector's OAuth sign-in |

**Platform specs.** The specs of the platform, one page per topic.

| Page | What is on it |
| --- | --- |
| `https://pam.pilely.app/specs/addresses_and_discovery` | An app's addresses (its host), the handle profile, discovery. |
| `https://pam.pilely.app/specs/accounts_and_tokens` | Login, app tokens (the 30-day ones an AI connector gets too), where a login token may be kept, delegations and connected AI clients, account deletion. |
| `https://pam.pilely.app/specs/frontend_apps` | The browser runtime, how a frontend app's bundle is published and served, and who pays for and caps an app's traffic. |
| `https://pam.pilely.app/specs/backend_apps` | How requests are forwarded to a backend app, and public routes. |
| `https://pam.pilely.app/pricing` | What everything costs today, and how to estimate an app's monthly cost. Its two parts: `https://pam.pilely.app/pricing/traffic` (serving pages, files and an app's server) and `https://pam.pilely.app/pricing/service_cost` (each service, servers, and how storage is counted). |
| `https://pam.pilely.app/locale_list` | The languages the platform writes its emails in, and which `--lang` code to pick at login. |

**How-to.** Common how-tos, so you can quickly find which manuals to search.

- `https://pam.pilely.app/knowledge_library/how_to/manage_apps` — see, check or delete the user's apps.
- `https://pam.pilely.app/knowledge_library/how_to/credits` — check credits and buy more.
- `https://pam.pilely.app/knowledge_library/how_to/storage` — buy, change or stop paying for storage.
- `https://pam.pilely.app/knowledge_library/how_to/card_and_invoices` — get the user's billing portal link, to check their subscriptions, payment history and invoices, or change the card.
- `https://pam.pilely.app/knowledge_library/how_to/domains` — get a domain or a memorable address.
- `https://pam.pilely.app/knowledge_library/how_to/notification_emails` — turn Pilely's emails on or off.
- `https://pam.pilely.app/knowledge_library/how_to/delete_account` — delete the user's account.
- `https://pam.pilely.app/knowledge_library/how_to/app_data_permissions` — see and take back apps' permission to read the user's data.
- `https://pam.pilely.app/knowledge_library/how_to/account_security` — sign this computer out, revoke keys, and see or disconnect the AI chats (Claude, ChatGPT) connected to the account.
- `https://pam.pilely.app/knowledge_library/how_to/official_email` — tell whether an email really came from Pilely.
- `https://pam.pilely.app/knowledge_library/how_to/report_abuse` — report an attempt to steal the user's sign-in.
- `https://pam.pilely.app/knowledge_library/how_to/contact_support` — write to Pilely's team.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.