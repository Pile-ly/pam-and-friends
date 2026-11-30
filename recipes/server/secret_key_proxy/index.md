# Secret-key proxy

The server holds a third-party API key and calls that API for the user. Two apps: a frontend app with the pages, and a backend app whose `simple_server` box answers a few fixed routes, with the key in a `simple_env` set the box reads at boot, `simple_limiter` policies on those routes, and `simple_db` for history.

## What it fits

AI post or caption generator, resume or cover-letter optimizer, AI trip planner, chat-with-a-model app, AI tutor or study buddy, image generation, translation, SEO or website analyzer, weather, maps or geocoding app, price dashboard on a paid data feed, and an SMS sender.

A key that may ship in a page (a publishable key, a maps key the provider locks to the app's address) needs no server. When an app needs a server at all: `https://pam.pilely.app/recipes/server`.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend app at `https://<label>.pilely.app` (or a custom domain bound to it) | The pages | Anyone | The owner's agent, with `bundle/start` and `bundle/commit` |
| The server: the backend app at `https://<api label>.pilely.app` (or a custom domain bound to it) | The routes that call the API, all under `/api`, and the key in memory | Each route decides who may call it | The owner's agent, by building and calling `server/scale` |
| The env set in `simple_env` | The API key, other third-party settings, the frontend app's id and the backend app's own id | The backend's boxes, at boot | The owner |
| History tables in `simple_db`, in the backend app's database (if the app keeps history) | One row per result, with the caller's user id | The server | The server |
| A `file` column on the history table (if the user keeps result files) | Result files, each held by its history row | The server, which hands a short-lived link only to the row's user | The server |
| `simple_group` | `api_callers` (one `app` member: the frontend app) and the `server` group (one `app` member: the backend app) | | The owner's agent |
| `simple_limiter` | Limits on the routes that call the API, and a bot check on routes open to signed-out visitors | | |

**The server.** Its binary listens on `PORT` (`8080`) and answers `GET /healthz` with a `2xx` (`https://simple-server.pilely.app/README.md` → `### What a box runs`).

**How the pages call the server.** The pages load `https://pilely.app/~/client.js` and call the backend's host, put in the bundle at build time, with `window.pilely.fetch` (`https://pam.pilely.app/specs/frontend_apps` → `### The browser runtime`). When a route needs a signed-in caller and `usePilelyAuth().user` is `null`, show "Login with Pilely" (`signIn()`): the user signs in to the frontend app. The token the page sends is another app's token on the backend's host, so root admits it only on a path covered by an `app` public route whose group holds the frontend app (`https://pam.pilely.app/specs/backend_apps` → `### What a backend app is for`, item 2). The backend has one, `/api`, admitting `api_callers`, and root answers the page's CORS preflight there (`### Forwarding to backend apps`, item 7). A signed-out visitor is admitted too, with the anonymous token `client.js` minted for the `public` frontend at boot (`### The browser runtime`, item 5). This is the shape of `https://pam.pilely.app/recipes/server/two_frontends_one_backend`, with one frontend.

**The key.** At boot the server reads its env set with `PILELY_BACKEND_TOKEN` (`https://simple-server.pilely.app/README.md` → ``### The box's env set — `SIMPLE_ENV_ID` ``) and keeps the key in memory. If the read fails, exit without serving.

**Routes.** One fixed `POST` route per job (`/api/generate`, `/api/translate`, `/api/forecast`). The server builds the third-party request itself: the API host, the model and the prompt template are in the server code. The caller sends only the user's input. Cap its size.

**Outbound.** A box reaches the internet on TCP 80 and 443 only, because box egress is locked to HTTP(S) (`simple_server` → `### What a box runs`). Call the API's HTTPS endpoint. For a service that offers no HTTPS endpoint (an SMTP gateway, a raw TCP feed), call a relay that listens on 443.

**Slow answers.** Root waits `request_timeout_secs` for the backend (default 30, at most 90), then answers `504 pile_timeout` (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 1). Register the backend with a timeout above the API's slowest answer, and give the server's own call to the API a shorter one, so the server answers an error before root gives up.

**Files.** Request and response bodies through root are capped at 5 MiB each (`### Forwarding to backend apps`, item 1): a bigger request is refused with `413 body_too_large`, and a bigger answer reaches the page as a bare `502`.

- **A file the user sends** (an image to caption, a document to translate): the page posts its bytes in the route's request, and refuses a file over 5 MiB before sending it. For a bigger file from a signed-in user, the bytes go straight to storage instead: a route such as `POST /api/uploads/start` has the server start an upload into a `file` column of its own table (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start`) and answer `upload_id` and `upload_url`; the page PUTs the file to `upload_url` and calls the job route with the `upload_id`; the server attaches it to the user's history row (`{"upload": "<upload_id>"}`), reads its link (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/files/{column}/download`) and fetches the bytes over HTTPS. A ticket works only for the caller who started it, the backend app for every user, so the server keeps each `upload_id` with the caller's `user_id` and attaches only one it handed to that same caller.
- **A file the API returns** (a generated image): without history, the server answers its bytes, so ask the API for a result under 5 MiB, and the page shows it at once. With history, the server keeps it in the history row's `file` column (`https://simple-db.pilely.app/README.md` → `### File columns`): it calls `upload/start` with its backend token, PUTs the bytes to `upload_url` itself, writes the row with `{"upload": "<upload_id>"}`, and answers the row read with `file_urls: true`, so the page shows the file from its `url` whatever its size. To show it again, the history route checks `user_id`, reads the row with `file_urls: true` and answers the fresh link; never store a link. Deleting the history row deletes its file, and so does writing `null` into the field. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.

**Who may call.** Read the caller from the two `X-Pile-Requester-*` headers root stamps (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 3): `X-Pile-Requester-Entity` is `user:<id>` for a signed-in person and `anonymous` for a signed-out one, and `X-Pile-Requester-App` is the pile uuid of the app the caller's token was issued for. Serve only when `X-Pile-Requester-App` is the backend app's own pile uuid (this app's own token, for example an agent's) or the frontend app's id, both from the env set; answer any other app `404`. Then, per route:

- **Signed-in only:** require `X-Pile-Requester-Entity: user:<id>`, and answer `401` otherwise. Use this for anything costly: generation, long translations, SMS.
- **Open to signed-out visitors:** also serve callers who arrive with `X-Pile-Requester-Entity: anonymous`. Keep this to cheap calls such as a forecast, a geocode or a short preview.

**History.** The server writes each result to a history table with a `user_id` column taken from the `user:<id>` entity. It lists a user's rows with an `eq` filter on `user_id` (`https://simple-db.pilely.app/README.md` → `### Filter`), and checks `user_id` before it returns or deletes one row by id. The box calls `simple_db` with `PILELY_BACKEND_TOKEN` (`simple_server` → `### The box's backend token`): there it is the backend app acting as itself, never the owner, and it reaches the table only because the `server` group, which holds the backend app as an `app` member, is named in every one of its policies. Its rows carry the backend app's own pile uuid as `_submitter_user_id`, so the `user_id` column, not the submitter, says whose row it is. Signed-out callers get no history.

**Agents** call the same routes with an app token for the backend app (`https://pilely.app/README.md` → `### POST /~/mint/app_id_token`).

**Server down.** With no live box the backend's host answers `503 pile_offline`. The pages still load: show "unavailable right now".

## Access setup

**The apps** (`https://pilely.app/README.md` → `### POST /~/apps/register`):

| App | `app_type` | `access_mode` | Why |
| --- | --- | --- | --- |
| The frontend | `frontend` | `public` | The pages open for anyone, and its anonymous token carries signed-out calls to `/api`. |
| The backend | `backend` | `public`, with `request_timeout_secs` above the API's slowest answer | Only a `public` app can be bound to a custom domain (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`). The routes, not the access mode, decide who is signed in. |

**The groups:** `api_callers` and the `server` group, whose only member is the backend app (`subject_type: "app"`, the backend app's pile uuid), both created and filled by the owner's agent acting on `simple_group` directly, with a token minted for `simple-group.pilely.app` itself (`pilely_fetch POST <url>` with no `--as`): no page, box or app token may change a group. In `server`, the `app` member admits the backend app's boxes and never a person calling through the app, so what it guards is the owner's and the server's alone.

**Settings:**

| Thing | Setting |
| --- | --- |
| `api_callers` | One member: `subject_type: "app"`, the frontend app's `pile_id`. Never add a user |
| The env set | `read_group`: `server`. `write_group`: `null` (in `simple_env`, `null` means only the owner) |
| The `server` group | One member: `subject_type: "app"`, the backend app's `pile_id`. Never add a user |
| Each history table (`simple_db` → `### Table access: policies`) | `server` with `{}` on every one of the seven policy keys, `deny_group: null`: the policy set below |
| Public route on the backend (`### POST /~/apps/{pile_id}/public_routes/add`) | `path_prefix: "/api"`, `access_kind: "app"`, `group_nanoid`: `api_callers`, `methods: ["GET", "POST"]`. No other route |

The ready-made policy set of each history table, the body of `access/set` and the access part of `tables/create` (`<server group id>` is the `server` group's id). It admits the server's boxes on every row and nobody else but the owner; no policy names the anonymous or the authenticated group, and a box is in neither:

```json
{ "policies": {
    "records/list":       [ {"group": "<server group id>", "rows": {}} ],
    "records/get":        [ {"group": "<server group id>", "rows": {}} ],
    "files/download":     [ {"group": "<server group id>", "rows": {}} ],
    "records/create":     [ {"group": "<server group id>", "rows": {}} ],
    "records/update":     [ {"group": "<server group id>", "rows": {}} ],
    "records/delete":     [ {"group": "<server group id>", "rows": {}} ],
    "files/upload/start": [ {"group": "<server group id>", "rows": {}} ] },
  "deny_group": null }
```

**Sorts** (`https://simple-db.pilely.app/README.md` → `### Sorts`): a history table keeps the default, creation order, which lists a user's results newest first, and needs no other sort unless a route answers in another order; each sort adds write units to every write and a copy of every row to storage.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`): on `<api label>.pilely.app`, `method: POST`, one set per route that calls the API:

- `key: user`, a short window and a daily window, set to what one person needs.
- `key: user`, a 30-day window (`window_secs: 2592000`) as each user's spending cap. It counts 30 days from the user's first counted call, not a calendar month (`### How a window counts`).
- `key: ip`, for routes open to signed-out visitors: `user` never counts them.
- `key: all`, one daily cap on the whole route, at what the owner is willing to spend on the API.

On a route open to signed-out visitors, a challenge policy on the same host, method and path (`https://simple-limiter.pilely.app/README.md` → `### POST /challenge_policies/create`) makes every call carry a solved bot check, so a script cannot spend the key's quota without solving a puzzle per call: the page gets and solves one with `getChallenge()` and `solveChallenge()` from `@pilely/simple-limiter` and sends the answer as `X-Pilely-Challenge` with that one call. A call without one is `403 challenge_required` and never reaches the server or a rate limit; root strips the header, so the server never sees it.

The owner is never counted on their own host. A refused call gets `429 rate_limited` with `Retry-After` (`### When a policy refuses a request`); show "try again later". How to size them: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`; the bot check in full: `https://pam.pilely.app/recipes/abuse_protection/bot_check_on_public_writes`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); `simple_db` calls with an app token for the backend app (`--as <api label>.pilely.app`); `simple_group`, `simple_env`, `simple_server` and `simple_limiter` with a token for that service itself (no `--as`). `<api pile_id>` and `<api label>.pilely.app` are the `pile_id` and `host` the backend's register answers, `<web pile_id>` and `<label>.pilely.app` the frontend's. The example is a post writer: `POST /api/generate` for signed-in users, with history, and a short `POST /api/preview` open to signed-out visitors.

1. **Register the two apps**, each with its README (see Agent surface); the backend waits up to 60 seconds for an answer. Keep each `pile_id` and `host`:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Post writer"},
     "description_i18n": {"en": "Turn a topic into a ready post"},
     "readme_md": "<the frontend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "backend",
     "title_i18n": {"en": "Post writer API"},
     "description_i18n": {"en": "Writes posts with a model API"},
     "readme_md": "<the backend README.md, see Agent surface>",
     "request_timeout_secs": 60
   }' --json
   ```

2. **Create the two groups** on `simple_group` directly and add each app as an `app` member (keep each `group_nanoid`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Post writer server"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Post writer API callers"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<server group id>/members/add '{"subject_type": "app", "subject_id": "<api pile_id>"}'
   pilely_fetch POST https://simple-group.pilely.app/groups/<api_callers group id>/members/add '{"subject_type": "app", "subject_id": "<web pile_id>"}'
   ```

3. **Create the env set**, put the ids in it, and attach `server` as its `read_group` (`https://simple-env.pilely.app/README.md` → `### POST /create`, `### POST /{env_id}/set`, `### POST /{env_id}/~/access/read_group/set`; the whole flow is `### Giving a box its env`):

   ```bash
   pilely_fetch POST https://simple-env.pilely.app/create '{"name": "post writer"}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/set '{"APP_ID": "<api pile_id>", "FRONTEND_APP_ID": "<web pile_id>"}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/~/access/read_group/set '{"group": "<server group id>"}' --json
   ```

4. **Put the key in the env set without seeing it.** Tell the owner a window will open where they paste the key, and that you never see it; save it to the keychain (`https://pam.pilely.app/helper_tool/pilely_secret_store`), then patch it in by name (`https://pam.pilely.app/helper_tool/pilely_fetch`, Secrets; `simple_env` → `### POST /{env_id}/patch`):

   ```bash
   node .pilely/tools/pilely.ts secret_store ask <api label>.pilely.app MODEL_API_KEY "Paste the API key from your model provider's dashboard."
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/patch '{"set": {"MODEL_API_KEY": "[[secret:<api label>.pilely.app/MODEL_API_KEY]]"}}' --json
   ```

5. **Create the backend app's database and the history table** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`, `### POST /apps/{app_id}/tables/create`), then list the tables (`### POST /apps/{app_id}/tables/list`) and check that every policy names `server` with `{}` and no policy names another group:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/create --as <api label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "generations",
     "columns": [{"name": "user_id", "type": "text"}, {"name": "input", "type": "text"}, {"name": "output", "type": "text"}],
     "policies": {
       "records/list":       [{"group": "<server group id>", "rows": {}}],
       "records/get":        [{"group": "<server group id>", "rows": {}}],
       "files/download":     [{"group": "<server group id>", "rows": {}}],
       "records/create":     [{"group": "<server group id>", "rows": {}}],
       "records/update":     [{"group": "<server group id>", "rows": {}}],
       "records/delete":     [{"group": "<server group id>", "rows": {}}],
       "files/upload/start": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null
   }' --as <api label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/list '{"limit": 100}' --as <api label>.pilely.app --json
   ```

6. **Build the server** (`https://simple-server.pilely.app/README.md` → `### POST /{app_uuid}/binary/start-build`): zip the crate of Server code with `Cargo.toml` at the zip's root and no `target/`, and send it as the multipart part `source_bundle`. `pilely_fetch` sends JSON bodies only, so send this one call with an HTTP client that carries the owner's token for `simple-server.pilely.app`, as the README's example does. Poll the build until `status` is `succeeded` (`### POST /{app_uuid}/binary/{version}`):

   ```bash
   (cd post_writer_api && zip -r ../source.zip . -x 'target/*' '.git/*')
   curl -X POST https://simple-server.pilely.app/<api pile_id>/binary/start-build \
     -H "Authorization: Bearer <the owner's token for simple-server>" -H "Accept: application/json" \
     -F "source_bundle=@source.zip"
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/binary/<version> --json
   ```

7. **Run one box** with the env set's id (`### POST /{app_uuid}/server/scale`) and poll `status` until `rollout.state` is `steady`; read the answer's `price.line` to the owner. If the box stops at boot, read `### POST /{app_uuid}/server/{server_id}/logs` (the id is in `### POST /{app_uuid}/server/list`) and recheck steps 2 to 4:

   ```bash
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/server/scale '{"count": 1, "version": <version>, "env_id": "<env_id>"}' --json
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/status --json
   ```

8. **Add the public route** (`### POST /~/apps/{pile_id}/public_routes/add`):

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/api", "access_kind": "app", "group_nanoid": "<api_callers group id>", "methods": ["GET", "POST"]}' --json
   ```

9. **Create the limiter and challenge policies**, one call per policy; the limits are examples, set to what one person needs and what the owner will spend:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "generate per minute", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/generate", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 60}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "generate per day", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/generate", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 50, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "generate per 30 days", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/generate", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 500, "window_secs": 2592000}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "generate, whole app, per day", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/generate", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 2000, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "preview per ip", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/preview", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 10, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "preview, whole app, per day", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/preview", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 1000, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
     "name": "preview bot check", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/preview"
   }'
   ```

10. **Build the pages** with the backend's host in the bundle, install the packages at ranges the registry resolves, and upload the bundle to the frontend app (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    node .pilely/reference-code/npm/create-pilely-app/index.js app --services none --sign-in --app-id <web pile_id> --no-install --json
    npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-limiter@^0.5.0 @tanstack/react-query@^5
    VITE_API_HOST=<api label>.pilely.app npm --prefix app run build
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

11. **Try it** from the frontend's pages: call each route signed in and signed out. Check that `/api/generate` refuses the signed-out call with `401`, that `/api/preview` without an answer is `403 challenge_required`, that one user's history never shows another's, and that a token for another app gets `404`.

**Later changes:**

- **New key:** save the new value to the keychain under the same name and patch only that key (step 4); every other key stays as it is. If the owner would rather send it themselves, hand them the ready one-key patch command with the value left blank. Then call `### POST /{app_uuid}/server/scale` with the same `count`, `version` and `env_id` and `roll: true`: the platform replaces every box once, one at a time, and the app keeps answering. A running box read its env at boot and keeps the old key until it is replaced. Wait until `status` shows `rollout.state: "steady"`.
- **New server version:** build, then call `server/scale` with the same `count` and `env_id` and the new `version`. The boxes are replaced the same way. If `status` shows `rollout.state: "degraded"`, the new build keeps crashing: fix it and call `server/scale` again.
- **New pages:** a new bundle (`bundle/start`, the `PUT`s, `bundle/commit`) on the frontend; the backend is untouched.
- **New limit:** policies cannot be edited. Create the new one, then disable the old one (`### POST /policies/{policy_id}/disable`).
- **New backend address:** claiming a custom subdomain turns the old nanoid host into a `301` to the new one, which a caller of the API gets instead of the app, and changing or releasing the subdomain kills the old subdomain host at once, with no redirect (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`): upload the bundle with the new host, or bind a custom domain to the backend for an address that never changes.

## Server code

A Rust crate, because `binary/start-build` builds one: `Cargo.toml` at the zip's root, built with `cargo build --release` (`simple_server` → `### POST /{app_uuid}/binary/start-build`). It needs nothing beyond the dependencies the platform's builder already holds. The working reference backend, with its env-set loader and the full box contract, is on disk at `.pilely/reference-code/example_apps/managed_server/README.md`. `Cargo.toml`:

```toml
[package]
name = "post_writer_api"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "post_writer_api"
path = "src/main.rs"

[dependencies]
tokio = { version = "1", features = ["full"] }
axum = "0.8"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
reqwest = { version = "0.12", default-features = false, features = ["rustls-tls", "json"] }
tracing = "0.1"
tracing-subscriber = "0.3"
```

`src/main.rs`. `UPSTREAM`, its request body and the answer's field stand for the API you call: replace them with that API's own, and keep them in the code, never taken from the caller:

```rust
use std::{sync::Arc, time::Duration};

use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};

const DB: &str = "https://simple-db.pilely.app";
const ENV: &str = "https://simple-env.pilely.app";
/// The third-party API. Its host, model and prompt are fixed here.
const UPSTREAM: &str = "https://api.example.com/v1/generate";
const PROMPT: &str = "Write a short, friendly social media post about this topic:\n\n";
const MAX_INPUT: usize = 2000;
const MAX_PREVIEW_INPUT: usize = 200;

struct App {
    http: reqwest::Client,
    token: String,
    api_key: String,
    app_id: String,
    frontend_id: String,
}

enum Caller {
    User(String),
    Anonymous,
}

impl App {
    /// Reads the env set once, at boot, and keeps the key in memory. A box
    /// that cannot read it exits instead of serving without the key.
    async fn boot() -> App {
        let token = std::env::var("PILELY_BACKEND_TOKEN").expect("PILELY_BACKEND_TOKEN is not set");
        let env_id = std::env::var("SIMPLE_ENV_ID").expect("SIMPLE_ENV_ID is not set");
        // Shorter than the backend's request_timeout_secs (60), so the server
        // answers an error before root answers 504.
        let http = reqwest::Client::builder().timeout(Duration::from_secs(50)).build().expect("http client");
        let resp = http
            .post(format!("{ENV}/{env_id}/get"))
            .bearer_auth(&token)
            .header("accept", "application/json")
            .send()
            .await
            .expect("simple-env is unreachable");
        assert!(resp.status().is_success(), "the env set answered {}", resp.status());
        let env: Value = resp.json().await.expect("the env set is not JSON");
        let key = |name: &str| env[name].as_str().map(str::to_owned).unwrap_or_else(|| panic!("env key {name} is missing"));
        tracing::info!("env set loaded");
        App { api_key: key("MODEL_API_KEY"), app_id: key("APP_ID"), frontend_id: key("FRONTEND_APP_ID"), http, token }
    }

    async fn db(&self, path: &str, body: Value) -> (u16, Value) {
        let url = format!("{DB}/apps/{}/tables/{path}", self.app_id);
        let sent = self.http.post(url).bearer_auth(&self.token).header("accept", "application/json").json(&body).send().await;
        match sent {
            Ok(resp) => {
                let status = resp.status().as_u16();
                (status, resp.json().await.unwrap_or(Value::Null))
            }
            Err(_) => (502, Value::Null),
        }
    }

    /// Only this app's own token and the frontend app's are served.
    fn caller(&self, headers: &HeaderMap) -> Result<Caller, Response> {
        let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
        let (entity, app) = (header("x-pile-requester-entity"), header("x-pile-requester-app"));
        if entity.is_empty() || app.is_empty() {
            return Err(refuse(401, "bad_forwarded_identity"));
        }
        if app != self.app_id && app != self.frontend_id {
            return Err(StatusCode::NOT_FOUND.into_response());
        }
        if entity == "anonymous" {
            return Ok(Caller::Anonymous);
        }
        match entity.strip_prefix("user:") {
            Some(id) if !id.is_empty() => Ok(Caller::User(id.to_owned())),
            _ => Err(StatusCode::NOT_FOUND.into_response()),
        }
    }

    fn signed_in(&self, headers: &HeaderMap) -> Result<String, Response> {
        match self.caller(headers)? {
            Caller::User(id) => Ok(id),
            Caller::Anonymous => Err(refuse(401, "sign_in_required")),
        }
    }

    /// The one outbound call. The key never leaves this function.
    async fn upstream(&self, input: &str, max_words: u32) -> Result<String, Response> {
        let request = json!({"model": "example-model", "prompt": format!("{PROMPT}{input}"), "max_words": max_words});
        let resp = self.http.post(UPSTREAM).bearer_auth(&self.api_key).json(&request).send().await;
        let Ok(resp) = resp else { return Err(refuse(502, "upstream_unreachable")) };
        if !resp.status().is_success() {
            tracing::warn!(status = resp.status().as_u16(), "upstream refused");
            return Err(refuse(502, "upstream_failed"));
        }
        let body: Value = resp.json().await.unwrap_or(Value::Null);
        body["output"].as_str().map(str::to_owned).ok_or_else(|| refuse(502, "upstream_failed"))
    }
}

fn answer(status: u16, body: Value) -> Response {
    (StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR), Json(body)).into_response()
}

fn refuse(status: u16, code: &str) -> Response {
    answer(status, json!({"ok": false, "code": code}))
}

#[derive(Deserialize)]
struct Input {
    text: String,
}

/// Signed in only: generate, then keep the result in the caller's history.
async fn generate(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<Input>) -> Response {
    let user_id = match app.signed_in(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    if req.text.trim().is_empty() || req.text.chars().count() > MAX_INPUT {
        return refuse(400, "bad_input");
    }
    let output = match app.upstream(&req.text, 120).await {
        Ok(output) => output,
        Err(refused) => return refused,
    };
    let row = json!({"fields": {"user_id": user_id, "input": req.text, "output": output}});
    let (status, created) = app.db("generations/records/create", row).await;
    let id = if status == 200 { created["record"]["id"].clone() } else { Value::Null };
    answer(200, json!({"id": id, "output": output}))
}

/// Open to signed-out visitors: a short preview, no history.
async fn preview(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<Input>) -> Response {
    if let Err(refused) = app.caller(&headers) {
        return refused;
    }
    if req.text.trim().is_empty() || req.text.chars().count() > MAX_PREVIEW_INPUT {
        return refuse(400, "bad_input");
    }
    match app.upstream(&req.text, 30).await {
        Ok(output) => answer(200, json!({"output": output})),
        Err(refused) => refused,
    }
}

/// The caller's newest 50 history rows; older rows are not returned.
async fn history(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let user_id = match app.signed_in(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let mut rows = Vec::new();
    let mut cursor = Value::Null;
    loop {
        let mut list = json!({"limit": 100, "eq": {"user_id": user_id}});
        if !cursor.is_null() {
            list["cursor"] = cursor.clone();
        }
        let (status, body) = app.db("generations/records/list", list).await;
        if status != 200 {
            return refuse(503, "unavailable");
        }
        for r in body["records"].as_array().cloned().unwrap_or_default() {
            rows.push(json!({"id": r["id"], "input": r["input"], "output": r["output"], "created_at_ms": r["_created_at_ms"]}));
        }
        cursor = body["next_cursor"].clone();
        if cursor.is_null() || rows.len() >= 50 {
            break;
        }
    }
    rows.truncate(50);
    answer(200, json!({"history": rows}))
}

#[derive(Deserialize)]
struct ById {
    id: String,
}

/// Deletes one history row, only the caller's own.
async fn delete_history(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<ById>) -> Response {
    let user_id = match app.signed_in(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    if req.id.len() != 36 || !req.id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return StatusCode::NOT_FOUND.into_response();
    }
    let path = format!("generations/records/{}", req.id);
    let (status, got) = app.db(&format!("{path}/get"), json!({})).await;
    if status != 200 || got["record"]["user_id"].as_str() != Some(user_id.as_str()) {
        return StatusCode::NOT_FOUND.into_response();
    }
    match app.db(&format!("{path}/delete"), json!({})).await.0 {
        200 => answer(200, json!({"deleted": req.id})),
        _ => refuse(503, "unavailable"),
    }
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().init();
    let app = Arc::new(App::boot().await);
    let router = Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/api/generate", post(generate))
        .route("/api/preview", post(preview))
        .route("/api/history", get(history))
        .route("/api/history/delete", post(delete_history))
        .with_state(app);
    let port = std::env::var("PORT").expect("PORT is not set");
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await.expect("cannot bind PORT");
    axum::serve(listener, router).await.expect("the server stopped");
}
```

Bind `0.0.0.0`, never `127.0.0.1`: root reaches the box over the private network. Log statuses, never the key, the env set, a prompt or an answer.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). No `@pilely` hook covers a backend app's own routes, so the pages call the backend with `window.pilely.fetch`, wrapped in TanStack's hooks with keys under `["pilely"]`, so a sign-in or sign-out clears them (`@pilely/core` README, `## A route no hook covers`), and wait for `ready` before the first call. The preview's bot check comes from `@pilely/simple-limiter` (`.pilely/reference-code/npm/simple-limiter/README.md`):

```tsx
import { useState } from "react";
import { CHALLENGE_HEADER, SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import { getChallenge, solveChallenge } from "@pilely/simple-limiter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const API = `https://${import.meta.env.VITE_API_HOST as string}`;

interface Generation {
  id: string;
  input: string;
  output: string;
  created_at_ms: number;
}

class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | null, readonly retryAfter: string | null) {
    super(code ?? `HTTP ${status}`);
  }
}

async function api<T>(path: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}): Promise<T> {
  const res = await window.pilely!.fetch(`${API}${path}`, {
    method: init.method ?? "GET",
    body: init.body,
    headers: { "content-type": "application/json", ...init.headers },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body?.code ?? null, res.headers.get("retry-after"));
  return body as T;
}

function message(error: unknown): string | null {
  if (!(error instanceof ApiError)) return error ? "Something went wrong." : null;
  if (error.status === 429) return "You have reached today's limit. Try again later.";
  if (error.status === 503 || error.status === 504) return "Unavailable right now. Try again in a minute.";
  return "That did not work. Try again.";
}

export function Writer() {
  const { ready, signIn } = usePilelyAuth();
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const history = useQuery({
    queryKey: ["pilely", "api", "history"],
    queryFn: () => api<{ history: Generation[] }>("/api/history"),
    enabled: ready,
    retry: false,
  });
  const generate = useMutation({
    mutationFn: () => api<{ id: string; output: string }>("/api/generate", { method: "POST", body: JSON.stringify({ text }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["pilely", "api", "history"] }),
  });
  const preview = useMutation({
    // The challenge policy on POST /api/preview: a fresh answer for this one call.
    mutationFn: async () =>
      api<{ output: string }>("/api/preview", {
        method: "POST",
        body: JSON.stringify({ text: text.slice(0, 200) }),
        headers: { [CHALLENGE_HEADER]: await solveChallenge(await getChallenge()) },
      }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api("/api/history/delete", { method: "POST", body: JSON.stringify({ id }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["pilely", "api", "history"] }),
  });

  return (
    <main>
      <textarea value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} />
      <SignedIn>
        <button disabled={generate.isPending || !text.trim()} onClick={() => generate.mutate()}>Write my post</button>
        {generate.data && <p>{generate.data.output}</p>}
        <p>{message(generate.error)}</p>
        <h2>Your posts</h2>
        {history.data?.history.map((g) => (
          <article key={g.id}>
            <p>{g.output}</p>
            <button onClick={() => remove.mutate(g.id)}>Delete</button>
          </article>
        ))}
      </SignedIn>
      <SignedOut>
        <button disabled={preview.isPending || !text.trim()} onClick={() => preview.mutate()}>Try a preview</button>
        {preview.data && <p>{preview.data.output}</p>}
        <p>{message(preview.error)}</p>
        <button onClick={() => void signIn()}>Login with Pilely for full posts and history</button>
      </SignedOut>
    </main>
  );
}
```

Model output is shown as text, as here, or sanitized markdown. A refused bot check is `403 challenge_required` or `challenge_failed`; the next click solves a new puzzle. Mock mode (`https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`) has no fake of your server: a call to the backend's host throws `no mock for <host> <path>`, so try these pages against the running backend, and the server alone with `PORT=8080 cargo run` and `curl` sending the two `X-Pile-Requester-*` headers yourself (with a local test env, never the real key in a shell history).

## Security pitfalls

- **The key lives only in the env set.** Never in the bundle, the source zip, a table, a file, `README.md`, a log line or an error body.
- **Fix the target in the server.** Never take a URL, host, model or prompt template from the caller, not even a download link for the user's file: take the bytes, or an `upload_id` the server itself handed to that caller.
- **Take identity only from `X-Pile-Requester-Entity` and `X-Pile-Requester-App`.** Never a user id from the body or the query, and never a `user:` entity on any app but the backend or the frontend.
- **Refuse callers through any app but the frontend.** The `/api` route keeps other apps' tokens out, but this app's own token is never decided by a route, and anyone signed in can mint one for a `public` app: the per-route rules must hold for it too.
- **Put every path the pages call under `/api`.** Elsewhere root drops the page's token, the server sees a signed-out caller and answers `401`, and `client.js` clears a signed-in user's token and runs the sign-in again.
- **Check `user_id` on every history read or delete by id.**
- **`user` limits skip signed-out callers.** Give every route open to signed-out visitors an `ip` and an `all` policy, and a bot check.
- **Treat user text as untrusted model input.** Give the model no tool that reaches other users' rows or the owner's data.
- **Render model output as text or sanitized markdown, never as raw HTML.**
- **In `simple_env`, a `null` group means only the owner; in `simple_db`, an API no policy names is the owner's alone,** and the authenticated group (its id from `POST https://simple-group.pilely.app/groups/authenticated`) is every signed-in user. Set each on purpose.
- **Keep history and counters in `simple_db`.** A box's disk and memory reset on restart, and each request may reach a different box.
- **Signing in takes only an email.** People sign in with "Login with Pilely" and a one-time code sent to their email, with no password. Routes open to signed-out visitors need no sign-in.
- **If the owner's balance runs out, the app stops answering,** and the servers stop at the end of their paid hour. Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`. The third-party API bills the owner's own account with that provider, outside the platform.

## What it costs the owner

Everything on the platform is charged to the owner, whoever calls (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages and the live `price` object, never from memory:

- **The server:** every running server, every hour it runs, at the server-hour price; builds by the minute; server and build logs by the GB; the server's share of the server network's traffic record; and the server's own internet traffic, which here is every request to the API and every answer from it (`https://pam.pilely.app/pricing/service_cost`, Servers). The live price and how many days the balance covers are the `price` object on `status`, `server/add` and `server/scale` (`simple_server` → `## Response format`, `### What it costs`). Starting a server or a build needs a balance of at least 10 server-hours (`https://pam.pilely.app/pricing`, The balance).
- **Each visit and each call:** the page shell and bundle files from the public CDN, and each answer the backend sends, as app traffic (`https://pam.pilely.app/pricing/traffic`, Prices).
- **History:** each write and read at the `@simple_db` row plus its units (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units), and the rows by their billed size in storage; result files at the `@simple_db` files row and by their size.
- **The env set:** each read at boot and each owner call, at the `@simple_env` row.
- **Free:** the limiter and challenge policies, and the calls they refuse (`https://pam.pilely.app/pricing/traffic`, What counts and what does not). The limits are what keep the API bill bounded.
- **Outside the platform:** the third-party API's own price, on the owner's account with that provider.

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

Each app has its own `README.md`, sent as `readme_md` with its registration and replaced with `update_readme` whenever it changes, and served at `https://<label>.pilely.app/README.md`. Anyone can read both.

- **The backend's:** what the app is, and which third-party API it calls for the user, never the key or the env set's contents; the app's id and address; every route: method, path, body fields, the answer, who may call it (signed-in or anyone), the `429` when a limit is hit, and that `POST /api/preview` needs a solved challenge in `X-Pilely-Challenge`; the history routes, and that each caller sees only their own rows; and that an agent calls with an app token for this app.
- **The frontend's:** what the app is, and that its API is the backend's `README.md`.

Update the backend's `README.md` whenever a route changes.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.