# Confirmation email to a visitor

The app emails the address a person typed: one confirmation with a confirm link, then, once they confirm, a welcome or a receipt. A page can never do it, since a template send goes only to the address the owner stored on its template; mail to an address the app chooses is the **freestyle send**, which only the app's own server makes (`https://simple-email.pilely.app/README.md` → `### Who can send from an account`). Two apps: a frontend app with the form and the confirm page, and a backend app whose `simple_server` server stores the signup in a server-only `simple_db` table and sends each email once, with an `idempotency_key` tied to the row.

## What it fits

Newsletter or waitlist double opt-in, event or workshop registration with a confirmation, "verify your email" before a request is accepted, a booking or order receipt to the address the buyer gave, a "your request was received" email to the person who wrote in.

Not here: an email to the owner about a submission, which a page sends with no server (`https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form`); mail on a schedule to people who opted in (`https://pam.pilely.app/recipes/email/reminders_and_digests`). The same signup beside counters and short links: `https://pam.pilely.app/recipes/server/signed_out_counters`. When an app needs a server at all: `https://pam.pilely.app/recipes/server`.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend app at `https://<label>.pilely.app` (or a custom domain bound to it) | The signup form, "check your inbox", and the `/confirm` page the email links to | Anyone | The owner's agent, with `bundle/start` and `bundle/commit` |
| The server on `simple_server`, the backend app at `https://<api label>.pilely.app` | `POST /signup`, `POST /confirm`, `POST /forget` | The frontend's pages (signed out, no token) | The owner's agent, by building and calling `server/scale` |
| `signups` table, in the backend app's database | `email`, `name`, `status` (`pending`, `confirmed`), `token`, `confirm_sent` | The owner and the server | The server |
| An env set in `simple_env` | `APP_ID`, `SITE_ORIGIN`, `CONFIRM_TEMPLATE_ID`, `WELCOME_TEMPLATE_ID` | The server | The owner |
| `simple_email`, the backend app's account | The address `<api label>@pilely-app-email.com`, the owner's `reply_to`, and the `confirm` and `welcome` templates | | The server (freestyle sends, with its backend token); the owner (account and templates) |
| `simple_group` | The `server` group, whose only member is the backend app | | The owner's agent |
| `simple_limiter` | `ip` and `all` limits on the three routes, and a challenge policy on `/signup` | | |

**The server.** Its binary listens on `PORT` (`8080`), answers `GET /healthz`, and reads its env set once at boot (`https://simple-server.pilely.app/README.md` → `### What a box runs`). It calls `simple_db`, `simple_env` and `simple_email` with `PILELY_BACKEND_TOKEN`, as the backend app acting as itself, never the owner (`### The box's backend token`). It reaches the table and the env set only because the `server` group, holding the backend app as an `app` member, guards them; it sends from the backend app's own email account with no group at all.

**The freestyle send** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/send`). `POST https://simple-email.pilely.app/accounts/<api pile_id>/send` with `Authorization: Bearer $PILELY_BACKEND_TOKEN` and a body of `to` (1 to 50 addresses), a `template_id` with `variables` that match the template's placeholders exactly, and an `idempotency_key`. Only the account's own app's backend is admitted: the owner (from any surface), a page, a signed-in user, a visitor, an agent and another app's backend all get the uniform `404`. The service never checks where an address came from, so the server's code is the only check on who gets mail. The answer is `{ok, send_id, recipient_count, replayed}`. `send()` from `@pilely/simple-email/send` makes the same call from a JavaScript server; a box runs Rust, so here it is a plain `POST`.

**Once per row: `idempotency_key`.** Give every send a key stable per logical email: `confirm:<row id>` for the confirmation, `welcome:<row id>` for the welcome. A repeat with the same key and the same body within 24 hours answers the first `send_id` with `"replayed": true` and sends, bills and counts nothing; the same key with another body is `409 idempotency_key_reused`; a repeat while the first is still with the provider is `409 idempotency_key_in_progress` (retry in a few seconds). A send refused before the provider (`400`, `404`, `429`, `503`) does not use up its key. A send whose outcome is unknown (`500`) is retried with the same key and delivered at most once. After 24 hours the key is forgotten, so the row's own `confirm_sent` and `status` are the long-term record.

**Double opt-in.** The `simple_email` README's rule for an address a visitor typed (`### POST /accounts/{app_id}/send` → `#### When to use`): at most one fixed-template confirmation, keyed to that address's row, with no visitor text in the mail. Nothing else goes to the address until it is `confirmed`.

**Operations:**

- **Signup:** trim and lowercase the email, check its shape, and create the `pending` row with a random 32-byte `token` and `"key": "signup:<SHA-256 hex of the address>"` (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/tables/{table}/records/create`, `## Notes` → `### Create once per external event`). The key is what makes it one row per address: every box shares the backend app's one key space, and of two signups at once exactly one create answers `200`, so a lookup before the create, which two signups can both pass, is never the check. On `200` the server sends the `confirm` email with `confirm_url` and `forget_url` as variables, and on its `200` sets `confirm_sent: true`. On `409 key_exists` the address is known: no new row and the same "check your inbox"; the server gets the row the answer's `id` names with `{"consistent": true}`, and only if it is `pending` with `confirm_sent: false` (the first send was refused, or is still on its way) sends the confirmation with that row's `id` and `token`, so the same key and the same body replay rather than mail twice.
- **Confirm:** the email's link opens the frontend's `<SITE_ORIGIN>/confirm?id=<row id>&token=<token>`, a page with a Confirm button that posts both to `/confirm`. Opening the link changes nothing: mail scanners open links. The server gets the row with `{"consistent": true}`, compares the token, and sets `status: "confirmed"` with `"if": {"status": "pending"}` (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/update`): a second click is `409 condition_failed` and sends nothing. On `200` it sends the `welcome` email, keyed `welcome:<row id>`.
- **Not you:** the confirmation also links `<SITE_ORIGIN>/forget?id=<row id>&token=<token>`, whose button posts to `/forget`; the server deletes the row (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/delete`). An address someone else typed is gone at once.

**Replies: `reply_to`.** Set the account's `reply_to` to an inbox the owner reads, on `accounts/create` or later with `### POST /accounts/{app_id}/set_reply_to`: every send from the account carries it as its `Reply-To`, so a person who answers the confirmation reaches the owner. Without one, replies go nowhere. It must be one bare address, not on `pilely-app-email.com`, `pilely.ai` or `pilely.app`.

**The caps.** The app's freestyle sends stop at 500 recipients per UTC day (`429 daily_cap_exceeded`), counted apart from the 200-recipient daily cap of template sends and new-row emails (`https://simple-email.pilely.app/README.md` → `## Limits`). No `@simple_limiter` policy counts the backend, so that cap and the server's own code are the only bound on how often it sends: the limits on `/signup` are what keep visitors from making it send. A refused send leaves `confirm_sent: false`, and the person's next signup with that address sends it. For a higher cap, the owner opens a support ticket on `https://customer.pilely.app/README.md`.

**Signed-in variant.** For a signed-in user's booking or order receipt, the server takes the address from that user's request on an `app` public route (`https://pam.pilely.app/recipes/server/rules_enforced_shared_state`), stores it in a hidden table next to the user's id from the forwarded identity, and keys each receipt to the action's row, `booking:<row id>`. The address is still only what they typed: confirm it once before sending them anything else.

**Server down.** With no live box the backend's host answers `503 pile_offline` (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 1): the form shows "try again in a moment".

## Access setup

**The apps** (`https://pilely.app/README.md` → `### POST /~/apps/register`): the frontend, `app_type: frontend`, `access_mode: public`; the backend, `app_type: backend`, `access_mode: public`. The sending address and the From name follow the backend app: its subdomain label and its display title, so give the backend the site's name.

**The `server` group** (`https://simple-group.pilely.app/README.md` → `### POST /groups/create`, `### POST /groups/{group_nanoid}/members/add`): one group whose only member is the backend app (`subject_type: "app"`, its pile uuid), created by the owner's agent on `simple_group` directly. An `app` member admits the app's boxes and never a person calling through it. Never add a person to it.

**Tables** (`https://simple-db.pilely.app/README.md` → `### Table access: policies`): `signups`, in the backend app's database, with every API the server uses held by `server` (it never lists: the owner's reads need no policy); no policy names the anonymous or the authenticated group:

```json
{ "policies": {
    "records/get":    [ {"group": "<server group id>", "rows": {}} ],
    "records/create": [ {"group": "<server group id>", "rows": {}} ],
    "records/update": [ {"group": "<server group id>", "rows": {}} ],
    "records/delete": [ {"group": "<server group id>", "rows": {}} ] },
  "deny_group": null }
```

**Sorts** (`### Sorts`): `_created_at_ms`, for the owner's newest-first reads. The duplicate check is the row's key, not a sort.

**The env set** (`https://simple-env.pilely.app/README.md` → `### Giving a box its env`): `APP_ID` (the backend app's pile uuid), `SITE_ORIGIN` (`https://` plus the frontend's host), `CONFIRM_TEMPLATE_ID`, `WELCOME_TEMPLATE_ID`. Its `read_group` is `server`; leave its `write_group` `null`, which in `simple_env` means nobody but the owner.

**Email** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`, `### POST /accounts/{app_id}/templates/create`): one account on the backend app with `reply_to` set, and two templates. Each needs a `recipient`, the one address a template send of it goes to: give the owner's own; the freestyle send ignores it and goes to its `to`. Leave each `send_group` out, so no page can template-send it. Placeholders are written in double curly braces around their names; below, `<the confirm_url placeholder>` and `<the forget_url placeholder>` stand for them, and the send names exactly those in `variables`. The `welcome` template has none, so the server sends it `"variables": {}`.

**Public routes** on the backend (`https://pilely.app/README.md` → `### POST /~/apps/{pile_id}/public_routes/add`): `/signup`, `/confirm` and `/forget`, each `access_kind: "public"`, `methods: ["POST"]`. Root answers CORS on the backend's host for the frontend's pages (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 7).

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), on `<api label>.pilely.app`: on each route, one keyed `ip` at what one person does by hand, and one keyed `all` as its ceiling. Give `/signup` the tightest: each new address sends an email, and the `all` ceiling bounds how many the app can be made to send in a day. A `user` key never counts a signed-out visitor (`### Who is counted`). How to size them: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

**Challenge policy** (`### POST /challenge_policies/create`): on `<api label>.pilely.app`, `POST /signup`. A challenge is bound to the app it was started through, so the page starts it with an anonymous token for the backend's host, `POST https://pilely.app/~/mint/anon` with `{"target": "<api host>"}` (`https://pam.pilely.app/specs/accounts_and_tokens` → `### /~/mint/exchange and /~/mint/anon`), then `POST https://simple-limiter.pilely.app/challenge` with that token (`### POST /challenge`), solves it with `solveChallenge()`, and posts the form with the same token and the answer as `X-Pilely-Challenge`. Root checks and strips the answer, so the server never handles one. The bot check in full: `https://pam.pilely.app/recipes/abuse_protection/bot_check_on_public_writes`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); `simple_db` calls with an app token for the backend app (`--as <api label>.pilely.app`); `simple_group`, `simple_env`, `simple_server`, `simple_limiter` and `simple_email` with a token for that service itself (no `--as`). `<api pile_id>` and `<api label>.pilely.app` are the `pile_id` and `host` the backend's register answers, `<web pile_id>` and `<label>.pilely.app` the frontend's. The example is a workshop waitlist.

1. **Register the two apps**, each with its README (see Agent surface), and read the owner's email (`### POST /~/me`):

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Pottery Workshop"},
     "description_i18n": {"en": "Join the waitlist for the next workshop"},
     "readme_md": "<the frontend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "backend",
     "title_i18n": {"en": "Pottery Workshop"},
     "description_i18n": {"en": "Waitlist signups with an email confirmation"},
     "readme_md": "<the backend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/me --json
   ```

2. **Create the `server` group** and add the backend app as an `app` member (keep its `group_nanoid`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Workshop server"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<server group id>/members/add '{"subject_type": "app", "subject_id": "<api pile_id>"}'
   ```

3. **Create the backend app's database and the table** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`, `### POST /apps/{app_id}/tables/create`), then list it and check its policies all name `server`:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/create --as <api label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "signups",
     "columns": [{"name": "email", "type": "text"}, {"name": "name", "type": "text"}, {"name": "status", "type": "text"},
                 {"name": "token", "type": "text"}, {"name": "confirm_sent", "type": "boolean"}],
     "policies": {
       "records/get":    [{"group": "<server group id>", "rows": {}}],
       "records/create": [{"group": "<server group id>", "rows": {}}],
       "records/update": [{"group": "<server group id>", "rows": {}}],
       "records/delete": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["_created_at_ms"]
   }' --as <api label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/list '{"limit": 100}' --as <api label>.pilely.app --json
   ```

4. **Create the email account with its `reply_to`, and the two templates** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`, `### POST /accounts/{app_id}/templates/create`); keep each `template_id`:

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<api pile_id>", "reply_to": "<owner email>"}' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<api pile_id>/templates/create '{
     "name": "confirm", "subject": "Confirm your place on the waitlist",
     "html": "<p>Tap to confirm your place on the workshop waitlist: <a href=\"<the confirm_url placeholder>\">Confirm</a>.</p><p>Did not ask for this? <a href=\"<the forget_url placeholder>\">Remove my address</a>.</p>",
     "recipient": "<owner email>"
   }' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<api pile_id>/templates/create '{
     "name": "welcome", "subject": "You are on the waitlist",
     "html": "<p>Thanks for confirming. We will write when the next workshop opens. Reply to this email with any question.</p>",
     "recipient": "<owner email>"
   }' --json
   ```

5. **Create the env set, fill it and attach `server`** (`https://simple-env.pilely.app/README.md` → `### POST /create`, `### POST /{env_id}/set`, `### POST /{env_id}/~/access/read_group/set`); keep its `id`:

   ```bash
   pilely_fetch POST https://simple-env.pilely.app/create '{"name": "workshop"}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/set '{
     "APP_ID": "<api pile_id>", "SITE_ORIGIN": "https://<label>.pilely.app",
     "CONFIRM_TEMPLATE_ID": "<confirm template id>", "WELCOME_TEMPLATE_ID": "<welcome template id>"
   }' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/~/access/read_group/set '{"group": "<server group id>"}' --json
   ```

6. **Build the server** (`https://simple-server.pilely.app/README.md` → `### POST /{app_uuid}/binary/start-build`): zip the crate of Server code with `Cargo.toml` at the zip's root and no `target/`, and send it as the multipart part `source_bundle`, with an HTTP client that carries the owner's token for `simple-server.pilely.app` (`pilely_fetch` sends JSON bodies only). Poll the build until `status` is `succeeded`; on `compile_failed`, read its logs (`### POST /{app_uuid}/binary/{version}/logs`):

   ```bash
   (cd waitlist_api && zip -r ../source.zip . -x 'target/*' '.git/*')
   curl -X POST https://simple-server.pilely.app/<api pile_id>/binary/start-build \
     -H "Authorization: Bearer <the owner's token for simple-server>" -H "Accept: application/json" \
     -F "source_bundle=@source.zip"
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/binary/<version> --json
   ```

7. **Run one box** with the env set (`### POST /{app_uuid}/server/scale`) and poll `status` until `rollout.state` is `steady`; read the answer's `price.line` to the owner:

   ```bash
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/server/scale '{"count": 1, "version": <version>, "env_id": "<env_id>"}' --json
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/status --json
   ```

8. **Create the limiter and challenge policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`, `### POST /challenge_policies/create`) before the routes open; the limits are examples. Repeat the `ip` and `all` pair for `/confirm` and `/forget`:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "signups per ip", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/signup", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "signups, everyone", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/signup", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 300, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
     "name": "signup bot check", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/signup"
   }'
   ```

9. **Add the public routes** (`https://pilely.app/README.md` → `### POST /~/apps/{pile_id}/public_routes/add`):

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/signup", "access_kind": "public", "methods": ["POST"]}' --json
   pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/confirm", "access_kind": "public", "methods": ["POST"]}' --json
   pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/forget", "access_kind": "public", "methods": ["POST"]}' --json
   ```

10. **Build the pages** with the backend's host in the bundle, install the packages at ranges the registry resolves, and upload the bundle to the frontend app (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    node .pilely/reference-code/npm/create-pilely-app/index.js app --services none --app-id <web pile_id> --no-install --json
    npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-limiter@^0.5.0 @tanstack/react-query@^5
    VITE_API_HOST=<api label>.pilely.app npm --prefix app run build
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

11. **Try it** signed out, from the frontend's pages: sign up, see the badge, get the confirmation, confirm from its link and get the welcome; reply to it and check the reply reaches the `reply_to` inbox. Sign up again with the same address and check no second email arrives; click Confirm twice and check one welcome. With no token, check that `POST /signup` with no answer answers `403 challenge_required`, and that a freestyle send with the owner's own token answers `404`. Read the rows as the owner:

    ```bash
    pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/signups/records/list '{"limit": 20}' --as <api label>.pilely.app --json
    pilely_fetch POST https://simple-email.pilely.app/accounts/<api pile_id>/info --json
    ```

**Later changes:** change the text with `### POST /accounts/{app_id}/templates/{template_nanoid}/update`, under the same id, no rebuild; a new placeholder needs new server code that sends it, since the variables must match exactly. A changed env value is a `### POST /{app_uuid}/server/scale` with the same `count`, `version` and `env_id` and `roll: true`; new code, the same call with the new `version`. Change `reply_to` with `### POST /accounts/{app_id}/set_reply_to`, `null` to clear it. A new frontend address changes `SITE_ORIGIN`: patch it and roll; links in emails already sent stop working after a change or a release of the subdomain. A limiter or challenge policy cannot be changed: disable it and create a new one.

## Server code

A Rust crate, because `binary/start-build` builds one: `Cargo.toml` at the zip's root, built with `cargo build --release` (`simple_server` → `### POST /{app_uuid}/binary/start-build`). The working reference backend, with its env-set loader and the full box contract, is on disk at `.pilely/reference-code/example_apps/managed_server/README.md`. `Cargo.toml`:

```toml
[package]
name = "waitlist_api"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "waitlist_api"
path = "src/main.rs"

[dependencies]
tokio = { version = "1", features = ["full"] }
axum = "0.8"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
sha2 = "0.10"
reqwest = { version = "0.12", default-features = false, features = ["rustls-tls", "json"] }
tracing = "0.1"
tracing-subscriber = "0.3"
```

`src/main.rs`: the env set read at boot, the signup with its keyed row and once-only confirmation, confirm with its once-only welcome, and forget:

```rust
use std::{io::Read, sync::Arc, time::Duration};

use axum::{
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

const DB: &str = "https://simple-db.pilely.app";
const ENV: &str = "https://simple-env.pilely.app";
const EMAIL: &str = "https://simple-email.pilely.app";

struct App {
    http: reqwest::Client,
    token: String,
    app_id: String,
    site_origin: String,
    confirm_template: String,
    welcome_template: String,
}

/// 32 random bytes as hex, for the row's link token.
fn random_token() -> String {
    let mut bytes = [0u8; 32];
    std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut bytes)).expect("no randomness");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn answer(status: u16, body: Value) -> Response {
    (StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR), Json(body)).into_response()
}

fn refuse(status: u16, code: &str) -> Response {
    answer(status, json!({"ok": false, "code": code}))
}

/// The row's key: one row per address, whichever box creates it.
fn signup_key(email: &str) -> String {
    let hash = Sha256::digest(email.as_bytes());
    format!("signup:{}", hash.iter().map(|b| format!("{b:02x}")).collect::<String>())
}

fn is_record_id(id: &str) -> bool {
    id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// Trimmed and lowercased, or None when it is not an address.
fn clean_email(raw: &str) -> Option<String> {
    let email = raw.trim().to_ascii_lowercase();
    let mut parts = email.split('@');
    let (local, domain) = (parts.next()?, parts.next()?);
    let ok = parts.next().is_none()
        && !local.is_empty()
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && email.len() <= 254
        && email.is_ascii()
        && !email.contains(char::is_whitespace);
    ok.then_some(email)
}

impl App {
    /// Reads the env set once, at boot; a box that cannot read it exits.
    async fn boot() -> App {
        let token = std::env::var("PILELY_BACKEND_TOKEN").expect("PILELY_BACKEND_TOKEN is not set");
        let env_id = std::env::var("SIMPLE_ENV_ID").expect("SIMPLE_ENV_ID is not set");
        let http = reqwest::Client::builder().timeout(Duration::from_secs(20)).build().expect("http client");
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
        App {
            app_id: key("APP_ID"),
            site_origin: key("SITE_ORIGIN"),
            confirm_template: key("CONFIRM_TEMPLATE_ID"),
            welcome_template: key("WELCOME_TEMPLATE_ID"),
            http,
            token,
        }
    }

    async fn post(&self, url: &str, body: Value) -> (u16, Value) {
        let sent = self.http.post(url).bearer_auth(&self.token).header("accept", "application/json").json(&body).send().await;
        match sent {
            Ok(resp) => {
                let status = resp.status().as_u16();
                (status, resp.json().await.unwrap_or(Value::Null))
            }
            Err(_) => (502, Value::Null),
        }
    }

    async fn db(&self, path: &str, body: Value) -> (u16, Value) {
        self.post(&format!("{DB}/apps/{}/tables/{path}", self.app_id), body).await
    }

    /// One freestyle send from this app's own account, keyed per logical email.
    /// A 500 (outcome unknown) is tried again once with the same key: it is delivered at most once.
    async fn send(&self, to: &str, template: &str, variables: Value, key: &str) -> u16 {
        let body = json!({"to": [to], "template_id": template, "variables": variables, "idempotency_key": key});
        let url = format!("{EMAIL}/accounts/{}/send", self.app_id);
        let (mut status, mut got) = self.post(&url, body.clone()).await;
        if status == 500 || status == 502 {
            (status, got) = self.post(&url, body).await;
        }
        if status != 200 {
            // daily_cap_exceeded (429), idempotency_key_in_progress (409), a balance or account 404.
            tracing::warn!(status, code = %got["code"], "send not made");
        }
        status
    }

    /// The confirmation: once per row, keyed confirm:<row id>; confirm_sent records it for good.
    async fn send_confirmation(&self, id: &str, email: &str, token: &str) {
        let variables = json!({
            "confirm_url": format!("{}/confirm?id={id}&token={token}", self.site_origin),
            "forget_url": format!("{}/forget?id={id}&token={token}", self.site_origin),
        });
        if self.send(email, &self.confirm_template, variables, &format!("confirm:{id}")).await == 200 {
            self.db(&format!("signups/records/{id}/update"), json!({"fields": {"confirm_sent": true}})).await;
        }
    }

    /// The row named by a link, when its token matches.
    async fn row_for_link(&self, link: &Link) -> Result<Value, Response> {
        if !is_record_id(&link.id) || link.token.len() != 64 {
            return Err(refuse(400, "bad_link"));
        }
        match self.db(&format!("signups/records/{}/get", link.id), json!({"consistent": true})).await {
            (200, got) if got["record"]["token"].as_str() == Some(link.token.as_str()) => Ok(got["record"].clone()),
            (200, _) | (404, _) => Err(refuse(400, "bad_link")),
            _ => Err(refuse(503, "unavailable")),
        }
    }
}

#[derive(Deserialize)]
struct Signup {
    email: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    website: String,
}

/// POST /signup (challenged): one row per address, by its key; one confirmation per row.
async fn signup(State(app): State<Arc<App>>, Json(req): Json<Signup>) -> Response {
    let thanks = answer(200, json!({"ok": true}));
    if !req.website.is_empty() {
        return thanks; // the honeypot: store nothing, answer as if it worked
    }
    let Some(email) = clean_email(&req.email) else { return refuse(400, "bad_email") };
    let name = req.name.trim();
    if name.len() > 100 {
        return refuse(400, "bad_name");
    }
    let token = random_token();
    let fields = json!({"email": email, "name": name, "status": "pending", "token": token, "confirm_sent": false});
    let (status, created) = app.db("signups/records/create", json!({"key": signup_key(&email), "fields": fields})).await;
    if status == 200 {
        let Some(id) = created["record"]["id"].as_str() else { return refuse(503, "unavailable") };
        app.send_confirmation(id, &email, &token).await;
        return thanks;
    }
    if status != 409 || created["code"] != "key_exists" {
        return refuse(503, "unavailable");
    }
    // Known address: the same answer, no new row. Only a confirmation not yet sent goes out,
    // with the row's own id and token: the same key and body, so a repeat replays.
    let Some(id) = created["id"].as_str().filter(|id| is_record_id(id)) else { return refuse(503, "unavailable") };
    match app.db(&format!("signups/records/{id}/get"), json!({"consistent": true})).await {
        (200, got) => {
            let row = &got["record"];
            if row["status"] == "pending" && row["confirm_sent"] != true {
                if let Some(token) = row["token"].as_str() {
                    app.send_confirmation(id, &email, token).await;
                }
            }
            thanks
        }
        (404, _) => thanks, // forgotten a moment ago
        _ => refuse(503, "unavailable"),
    }
}

#[derive(Deserialize)]
struct Link {
    id: String,
    token: String,
}

/// POST /confirm: pending to confirmed exactly once, then the welcome, keyed welcome:<row id>.
async fn confirm(State(app): State<Arc<App>>, Json(link): Json<Link>) -> Response {
    let row = match app.row_for_link(&link).await {
        Ok(row) => row,
        Err(refused) => return refused,
    };
    let update = json!({"if": {"status": "pending"}, "fields": {"status": "confirmed"}});
    match app.db(&format!("signups/records/{}/update", link.id), update).await.0 {
        200 => {
            if let Some(email) = row["email"].as_str() {
                app.send(email, &app.welcome_template, json!({}), &format!("welcome:{}", link.id)).await;
            }
            answer(200, json!({"ok": true, "status": "confirmed"}))
        }
        409 => answer(200, json!({"ok": true, "status": "confirmed"})), // already confirmed: nothing sent
        _ => refuse(503, "unavailable"),
    }
}

/// POST /forget: "this was not me" deletes the row.
async fn forget(State(app): State<Arc<App>>, Json(link): Json<Link>) -> Response {
    if let Err(refused) = app.row_for_link(&link).await {
        return refused;
    }
    match app.db(&format!("signups/records/{}/delete", link.id), json!({})).await.0 {
        200 | 404 => answer(200, json!({"ok": true})),
        _ => refuse(503, "unavailable"),
    }
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().init();
    let app = Arc::new(App::boot().await);
    let router = Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/signup", post(signup))
        .route("/confirm", post(confirm))
        .route("/forget", post(forget))
        .with_state(app);
    let port = std::env::var("PORT").expect("PORT is not set");
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await.expect("cannot bind PORT");
    axum::serve(listener, router).await.expect("the server stopped");
}
```

Bind `0.0.0.0`, never `127.0.0.1`. Log only method, path, status and the send's `code`, never a token, an address or a name. The name is stored for the owner and never put in an email.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). The pages post to the backend's routes with a plain `fetch` and no token; the challenged `/signup` takes an anonymous token for the backend's host, minted by the page, so its bot check is bound to the backend app (`.pilely/reference-code/npm/simple-limiter/README.md`):

```tsx
import { useState } from "react";
import { CHALLENGE_HEADER } from "@pilely/core";
import { solveChallenge, type Challenge } from "@pilely/simple-limiter";
import { useMutation } from "@tanstack/react-query";

const API_HOST = import.meta.env.VITE_API_HOST as string;
const API = `https://${API_HOST}`;

class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | null) {
    super(code ?? `HTTP ${status}`);
  }
}

async function post<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, answer?.code ?? null);
  return answer as T;
}

// A bot check bound to the backend app: an anonymous token for its host, a challenge fetched with it.
async function backendChallenge(): Promise<{ token: string; answer: string }> {
  const minted = await fetch("https://pilely.app/~/mint/anon", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ target: API_HOST }),
  });
  if (!minted.ok) throw new ApiError(minted.status, "mint_failed");
  const { token } = (await minted.json()) as { token: string };
  const issued = await fetch("https://simple-limiter.pilely.app/challenge", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json" },
    body: "{}",
  });
  if (!issued.ok) throw new ApiError(issued.status, "challenge_unavailable");
  return { token, answer: await solveChallenge((await issued.json()) as Challenge) };
}

export function WaitlistForm() {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [website, setWebsite] = useState(""); // the honeypot, hidden from people
  const signup = useMutation({
    mutationFn: async () => {
      const { token, answer } = await backendChallenge(); // a fresh answer per post
      return post<{ ok: true }>("/signup", { email, name, website }, { authorization: `Bearer ${token}`, [CHALLENGE_HEADER]: answer });
    },
  });
  const code = signup.error instanceof ApiError ? signup.error.code : null;
  if (signup.isSuccess) return <p>Check your inbox and tap Confirm to keep your place.</p>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); signup.mutate(); }}>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Your name" />
      <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
      <input className="visually-hidden" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} aria-hidden="true" />
      <button disabled={signup.isPending}>Join the waitlist</button>
      {code === "bad_email" && <p>That does not look like an email address.</p>}
      {(code === "challenge_required" || code === "challenge_failed") && <p>The check did not pass. Try again.</p>}
      {signup.error && !code && <p>Try again in a moment.</p>}
    </form>
  );
}

// The pages the confirmation links to: opening them changes nothing; the button posts.
export function LinkPage({ action }: { action: "confirm" | "forget" }) {
  const params = new URLSearchParams(window.location.search);
  const done = useMutation({ mutationFn: () => post(`/${action}`, { id: params.get("id"), token: params.get("token") }) });
  if (done.isSuccess) return <p>{action === "confirm" ? "You're on the waitlist." : "Your address is removed."}</p>;
  return (
    <main>
      <button disabled={done.isPending} onClick={() => done.mutate()}>
        {action === "confirm" ? "Confirm my place" : "Remove my address"}
      </button>
      {done.error && <p>This link does not work any more.</p>}
    </main>
  );
}
```

Never keep the anonymous backend token beyond the one post: it lives 15 minutes and works only on the backend's host. Mock mode has no fake of your server, of `/~/mint/anon` or of the freestyle send (`https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`): try the pages against the running backend, and the server alone with `PORT=8080 cargo run` against a test env set and `curl`.

## Security pitfalls

- **One fixed-template confirmation per new address, keyed to its row,** and nothing else until it is `confirmed`. The freestyle send mails any address the server names; the server's code is the only check.
- **Never put visitor text in an email.** The name stays in the table; the templates hold only fixed text and the server's own links.
- **Confirm on `POST`, never on opening the link.** Mail scanners open every link. Change the status with `"if": {"status": "pending"}`, so a second click sends nothing.
- **Give every send a stable `idempotency_key`.** A new key per attempt defeats it: a retry after a timeout would mail the person twice.
- **Never put a challenge policy on `/accounts/<pile_id>/send`.** Only the backend makes that call, so it would have to fetch and solve a puzzle for every send, and a solved puzzle proves nothing about a caller the owner already trusts (`https://pam.pilely.app/recipes/abuse_protection/bot_check_on_public_writes`). The bot check belongs on `/signup`.
- **The `/signup` limits are what bound the emails.** No `@simple_limiter` policy counts the backend, and its freestyle cap is 500 recipients a day: keep the `ip` and `all` policies and the challenge on `/signup`.
- **Start the challenge with the backend's anonymous token.** One the page's own `getChallenge()` starts is bound to the frontend app and fails on the backend's host as `challenge_failed`.
- **Build links only from `SITE_ORIGIN`,** never from a request's `Origin`, `Referer` or body.
- **Set `reply_to` to an inbox the owner reads,** or replies to the confirmation go nowhere; never to an address a visitor gave.
- **Never add a person to `server`, and no table policy names the anonymous or authenticated group.** A member reads every address.
- **Stored addresses are personal data.** Honour "remove my address" at once, and delete rows on request.
- **If the owner's balance runs out, the send answers `404` and the signup still stores the row** with `confirm_sent: false`; the box stops at the end of its paid hour. Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Every email, row and server hour is charged to the owner, whoever signed up (`https://pam.pilely.app/pricing`, The balance; What $10 covers, for a sign-up form with a confirmation email to each person). Quote the numbers from the pricing pages and the live `price` object, never from memory:

- **Each email:** one email per recipient at the `@simple_email` row: a confirmation per new address and a welcome per confirmation. A replayed send, and a send the cap or the balance refused, is not billed (`https://pam.pilely.app/pricing/service_cost`, Per service).
- **The server, always on:** the running box every hour it runs, at the server-hour price; builds by the minute; logs by the GB; its share of the server network's traffic record (`https://pam.pilely.app/pricing/service_cost`, Servers). The live price is the `price` object on `status`, `server/add` and `server/scale` (`simple_server` → `## Response format`, `### What it costs`). Starting a server or a build needs a balance of at least 10 server-hours.
- **Each signup:** the keyed create (a known address adds a `get`) and the update at the `@simple_db` row plus their units (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units); each answer the backend sends as app traffic, and the pages from the public CDN (`https://pam.pilely.app/pricing/traffic`, Prices).
- **The env set:** each read at boot, at the `@simple_env` row.
- **Storage:** the rows by their billed size, keys included (the `_created_at_ms` sort stores each row once more), the source zips and built binaries, and the env set (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter and challenge policies, and the posts they refuse (`https://pam.pilely.app/pricing/traffic`, What counts and what does not).

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

Each app has its own `README.md`, sent as `readme_md` with its registration and replaced with `update_readme` whenever it changes, and served at `https://<label>.pilely.app/README.md`.

- **The backend's:** what the app is (signups with an email confirmation, no sign-in); the app's id and address; `POST /signup` (fields, length caps, the honeypot, `400 bad_email`, `429`, `403 challenge_required` and how to start its challenge with the backend's anonymous token), `POST /confirm` and `POST /forget` (`id` and `token` from the email's link, `400 bad_link`); the `signups` table, its columns and statuses, and that only the owner and the server reach it; each email template, its id and variables, and when it is sent; the `reply_to`; how the owner's agent reads and exports confirmed signups with an app token for this app, and that nothing is ever sent to a `pending` address.
- **The frontend's:** what the site is, and that its form posts to the backend, whose `README.md` lists the routes.

Update the backend's `README.md` whenever a route, the table or a template changes.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.