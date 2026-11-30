# Pilely platform specs

**Let any AI access your app, via a simple URL.** Pilely is the URL substrate for AI. You register a URL; Pilely handles hosting, auth, access control, rate limiting, bot checks, metering, and forwarding. Any AI client (Claude, ChatGPT, Cursor, Codex, anything else that speaks HTTP) can fetch it or POST to it natively — no SDK, no connector, no new software.

`pilely.app` == `pilely` == `pile` == reasonable typos (e.g. `pily`, `piely`, `piel`, `pilee`).

## Services

Every internal service serves one public README. Start here, then read the one you need.

| Service | README | What it is |
|---|---|---|
| the platform (this host) | `https://pilely.app/README.md` | accounts, sessions, the neoApp registry, app tokens, discovery |
| `@pilely` | `https://pilely.pilely.app/README.md` | your Pilely account: traffic and storage billing, custom domains, app subdomains and handle verification |
| `@simple_db_v2` | `https://simple-db.pilely.app/README.md` | records — a hosted table/record database per app; each record and file API of a table carries policies, each a group (who may call) and a row filter (which rows), plus a `deny_group` that bans writers; files are a column type, kept in the rows that hold them |
| `@simple_db_v3` | `https://simple-db-v3.pilely.app/README.md` | records on SQLite — a hosted database per app, one SQLite database file each, with tables, records, policies, a `deny_group` and file columns as `@simple_db_v2` has, on its own host and data; lists filter with conditions in a small SQLite-style grammar (a caller never sends SQL), tables take indexes, and a file column holds files with no size limit set by the service (file storage alone refuses a file, when it is uploaded) |
| `@simple_group` | `https://simple-group.pilely.app/README.md` | groups — the who-store: groups, members and per-action permissions, plus the two platform-wide groups every app shares, anonymous (every signed-out visitor) and authenticated (every signed-in person), whose ids any caller gets, free, from `POST /groups/anonymous` and `POST /groups/authenticated` |
| `@simple_email` | `https://simple-email.pilely.app/README.md` | email — send-only outbound email per app, from an address derived from the app, with templates on the platform; a page sends a template to the one address the owner stored on it (the template send, admitted by the template's `send_group` and `deny_group`, signed-out visitors included), and only the app's own backend, with its backend token, sends to any addresses (the freestyle send); the owner pays for every send |
| `@simple_payment` | `https://simple-payment.pilely.app/README.md` | payments — a Stripe sandbox an app builds a full payment flow against before the owner has a Stripe account, then claims in one page; the app talks to Stripe with its own keys and Pilely is never in the money path |
| `@simple_limiter` | `https://simple-limiter.pilely.app/README.md` | owner-defined rate limits and bot checks (challenge policies, and the `POST /challenge` an app's page solves, open to the app's signed-in, anonymous and backend tokens) on the routes you own |
| `@simple_server` | `https://simple-server.pilely.app/README.md` | build and run a backend app's server on managed boxes |
| `@simple_env` | `https://simple-env.pilely.app/README.md` | encrypted env sets for you and your app's boxes |
| `@simple_agent` | `https://simple-agent.pilely.app/README.md` | long-running AI agents an app can invoke, tunnel to, and hold private state for |
| `@simple_workspace` | `https://simple-workspace.pilely.app/README.md` | workspaces, rooms, artifacts and the agents in them |
| `@simple_wss` | `https://simple-wss.pilely.app/README.md` | the public WebSocket and Server-Sent-Events gateway — root forwards no WebSocket |
| `@mcp` (`mcp.pilely.app`) | `https://mcp.pilely.app/README.md` | the MCP connector for Claude and ChatGPT (`https://mcp.pilely.app/mcp`): create a frontend app from a chat (it starts as the Pilely Vite starter project), keep its source files on Pilely ("cloud code"), build and publish them as the app's live site (`build_publish` / `get_build`), keep one markdown note per app for the chat's context (`read_app_note` / `write_app_note`, at most 3 MB, outside the app's files and builds), list the user's apps with each one's host and `draft` / `live` / `moved` state, and set up the app's services: read the API doc of `@simple_db_v2`, `@simple_group`, `@simple_limiter` or `@simple_email` (`read_service_api_doc`) and call any of their routes as the user acting directly on that service (`read_service_data` for a read route, `write_service_data` for every other, through a 5-minute service token the platform trades for the connector's, which the chat never holds); the credential is the connector's own OAuth sign-in, with this host as the authorization server. An app's owner can move it one way to their own computer (root's `POST /~/apps/{pile_id}/move_cloud_code_to_local`, through the desktop helper tool): its source and note become a source snapshot, the connector then answers `app_moved` on every tool for it, and its cloud code is deleted 3 days later |

## Pages

- [Addresses and discovery](https://pam.pilely.app/specs/addresses_and_discovery): `### Addresses`, `### Other GETs on this host`, `### Discovery`
- [Accounts and tokens](https://pam.pilely.app/specs/accounts_and_tokens): `### /~/mint/exchange and /~/mint/anon`, `### App tokens`, `### Login token custody`, `### Delegations`, `### Connected AI clients (OAuth grants)`, `### Account deletion: the token cutoff and the freeze`, `### @pilely verification and billing answers`
- [Frontend apps](https://pam.pilely.app/specs/frontend_apps): `### The browser runtime`, `### Serving frontend apps`, `### Cost and abuse`
- [Backend apps](https://pam.pilely.app/specs/backend_apps): `### Forwarding to backend apps`