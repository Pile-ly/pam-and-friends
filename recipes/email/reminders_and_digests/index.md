# Reminders and digests

The app emails people on a schedule, with nobody present: a reminder at the time each person chose, and a weekly digest to everyone who opted in. There is no scheduler or cron on the platform, so the schedule is the server's own loop (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 6). Two apps: a frontend app where people sign in, confirm their address and set reminders, and a backend app whose `simple_server` server holds every row in server-only `simple_db` tables, claims each run with a keyed claim row so it runs once however many servers run, and sends with the `simple_email` freestyle send and a stable `idempotency_key` per email.

## What it fits

Habit, medication, bill, renewal or birthday reminders; appointment or class reminders a day before; a daily or weekly digest of what changed; a "your trial ends in 3 days" notice; a weekly summary of a person's own data; recurring check-in prompts.

Not here: the owner hearing about new rows (`https://pam.pilely.app/recipes/email/notify_owner_on_new_row`); a one-off email right after an action, such as a confirmation or a receipt (`https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`); webhooks and other timed work that sends no mail (`https://pam.pilely.app/recipes/server/timers_and_inbound_hooks`). Work the owner's own AI agent does on a schedule needs no server: `https://pam.pilely.app/recipes/ai_capability/agent_refreshed_content`.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend app at `https://<label>.pilely.app` | Sign-in, the email and reminder settings, and the `/confirm` page the confirmation links to | Anyone (`public`) | The owner's agent, with `bundle/start` and `bundle/commit` |
| The server on `simple_server`, the backend app at `https://<api label>.pilely.app` | The routes under `/api` and the background loop | The frontend's pages | The owner's agent, by building and calling `server/scale` |
| `subscribers` | One row per user, keyed on the user's id: `user_id`, `email`, `status` (`pending`, `confirmed`), `token` | The server | The server, from that user's own requests |
| `reminders` | `user_id`, `title`, `due_at_ms`, `repeat_days`, `claimed_until_ms` | The server | The server |
| `job_runs` | One claim row per digest run, keyed `digest:week<N>`: `job`, `period`, `server_id`, `status`, `expires_at_ms` | The server | The server |
| `deliveries` | One row per digest email sent, keyed and sorted on `item`, `digest:week<N>:<user id>` | The server | The server |
| An env set in `simple_env` | `APP_ID`, `FRONTEND_APP_ID`, `OWNER_ID`, `SITE_ORIGIN` and the three template ids | The server | The owner |
| `simple_email`, the backend app's account | The address `<api label>@pilely-app-email.com`, the owner's `reply_to`, and the `confirm`, `reminder` and `digest` templates | | The server (freestyle sends); the owner (account and templates) |
| `simple_group` | `api_callers` (one `app` member: the frontend app) and `server` (one `app` member: the backend app) | | The owner's agent |
| `simple_limiter` | A per-user limit on `/api` | | |

**The server.** Its binary listens on `PORT` (`8080`), answers `GET /healthz`, and reads its env set once at boot; `PILELY_BACKEND_TOKEN`, `SIMPLE_SERVER_ID` and `SIMPLE_ENV_ID` are in its environment (`https://simple-server.pilely.app/README.md` → `### What a box runs`). With its backend token it is the backend app acting as itself, never the owner (`### The box's backend token`): it reaches the tables and the env set because the `server` group guards them, and it sends from the backend app's own email account with no group.

**How the pages call the server.** The pages call the backend's host with `window.pilely.fetch`, which carries the signed-in person's token for the frontend app (`https://pam.pilely.app/specs/frontend_apps` → `### The browser runtime`). Root admits that token on the backend's host only on a path an `app` public route covers whose group holds the frontend app: `/api`, admitting `api_callers` (`https://pam.pilely.app/specs/backend_apps` → `### What a backend app is for`, item 2). The server takes the user's id only from `X-Pile-Requester-Entity: user:<id>`, and acts only when `X-Pile-Requester-App` is the frontend app's id or its own (`### Forwarding to backend apps`, item 3); a signed-out caller, `anonymous`, gets `401`.

**Who gets mail.** Only `confirmed` rows of `subscribers`, written by the server from that user's own request. The address a person types is only what they typed: the server sends it one fixed-template confirmation, keyed `confirm:<row id>:<token prefix>`, with a link to the frontend's `/confirm` page, whose button posts the token back while the same person is signed in (the `simple_email` double opt-in rule, `https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/send` → `#### When to use`; the whole pattern: `https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`). A changed address starts over at `pending`. The same address sent again while still `pending` resends that confirmation with the row's own token, under the same key and the same body: one that went out replays, and one that was refused (the cap, the balance) goes out now. Unsubscribing deletes the row, and no mail goes to them after.

**The loop.** Started with the process, beside the HTTP listener. Every minute it works out what is due from the clock and the tables, never from timers held in memory. Every running server runs it: an app runs up to three servers, and up to four side by side during a roll (`simple_server` → `### POST /{app_uuid}/server/scale`). A box can restart with empty memory at any time, so every run is claimed in a table, and every email carries a key that makes a repeat a replay.

**Reminders: one claim per occurrence.** `reminders` declares `due_at_ms` as a sort, so the loop lists `{"due_at_ms": {"lte": <now>}}` in that sort and reads only what is due (`https://simple-db.pilely.app/README.md` → `### Filter`). For each due row whose `claimed_until_ms` has passed, it claims the row with an update carrying `"if_version"` set to the `_version` it listed and a new `claimed_until_ms`: exactly one server's update wins, the others get `409 version_conflict` and leave it (`### Compare-and-set loop`). The winner sends the reminder keyed `reminder:<row id>:<due_at_ms>`, one key per occurrence, then moves a repeating reminder to its next `due_at_ms` or deletes a one-off one, each with `"if_version"` from its claim. A crash between the send and that write leaves the claim to lapse; the next server repeats the same key, which within 24 hours answers `"replayed": true` and sends nothing.

**Digests: one claim row per run.** The digest's period is the UTC week. On every tick from Monday 08:00 UTC on, each server creates the run's `job_runs` row with `"key": "digest:week<N>"` (`### Create once per external event`): `200` means the run is this server's; `409 key_exists` means another server claimed it first, and the server reads the row it names with `{"consistent": true}`: `done` means it ran, `claimed` with `expires_at_ms` ahead means it is running elsewhere, and `claimed` and expired means its server died, so it takes the run over with an update carrying the row's `_version` (`### Lease`). The run renews its lease well before `expires_at_ms`. Before each subscriber it looks for a `deliveries` row with that subscriber's `item` (an exact match in the `item` sort) and skips them if there is one; it sends keyed `<item>:n<count>`, the count being the only variable that changes, so a retry after an unknown outcome (`500`) with the same count repeats the same key and body and is delivered at most once, and a recomputed count is a new key rather than a `409 idempotency_key_reused` stall for the key's 24 hours; after a `200` send it creates the `deliveries` row with `"key"` set to the `item`. When every subscriber is done, it sets the run `done`. A server that finds the run `done` remembers it until the next week, so it makes no claim call on later ticks. Only the latest week runs: a digest missed while no server ran is not sent late.

**Email.** Every send is the freestyle send, `POST https://simple-email.pilely.app/accounts/<api pile_id>/send` with the backend token, `to` the subscriber's address, a `template_id` and `variables` matching its placeholders exactly, and the `idempotency_key` above (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/send`). The same key and body within 24 hours replays; a key is forgotten after 24 hours, so the `deliveries` rows and the reminder's next `due_at_ms` are the long-term record of what went out. On `409 idempotency_key_in_progress`, or a failure, the item goes on a later tick. On `429 daily_cap_exceeded` the run stops unfinished and goes on after the UTC day rolls over. Each email carries `<SITE_ORIGIN>/settings`, where the person stops it. A reminder's `title` is the person's own text, capped at 100 characters, going only to their own confirmed address; its value is HTML-escaped in the body. The digest carries only a count the server computed.

**Replies: `reply_to`.** Set the account's `reply_to` to an inbox the owner reads (`### POST /accounts/create`, `### POST /accounts/{app_id}/set_reply_to`): every send carries it as its `Reply-To`. Without one, replies to a reminder go nowhere.

**The caps.** The app's freestyle sends stop at 500 recipients per UTC day, counted apart from the 200-recipient daily cap of template sends and new-row emails (`## Limits`). No `@simple_limiter` policy counts the backend, so that cap and the loop's own code are the only bound: a digest to more than 500 people spreads over several days (the claim stays unfinished and the run goes on the next day), and the day's reminders share the same 500. For a higher cap, the owner opens a support ticket on `https://customer.pilely.app/README.md` naming the app, the cap and what the mail is (for example, a weekly digest to opted-in subscribers).

**When servers stop.** A crashed box is replaced, but after 3 replacements within one hour `status` shows `rollout.state: "degraded"` and no job runs. Reminders that came due meanwhile go out late on the next tick of a running server; the week's digest goes out if the week is not over.

## Access setup

**The apps** (`https://pilely.app/README.md` → `### POST /~/apps/register`): the frontend, `app_type: frontend`, `access_mode: public` (people sign in with "Login with Pilely"); the backend, `app_type: backend`, `access_mode: public` or `private`, since the `app` route on `/api` admits the frontend's tokens whatever its mode. The sending address and the From name follow the backend app's label and display title.

**Groups** (`https://simple-group.pilely.app/README.md` → `### POST /groups/create`, `### POST /groups/{group_nanoid}/members/add`), created by the owner's agent on `simple_group` directly: `api_callers`, holding the frontend app with `subject_type: "app"`; `server`, holding the backend app the same way. Never add a user to either.

**Tables** (`https://simple-db.pilely.app/README.md` → `### Table access: policies`), in the backend app's database, every one with the same policy set; no policy names the anonymous or the authenticated group:

```json
{ "policies": {
    "records/list":   [ {"group": "<server group id>", "rows": {}} ],
    "records/get":    [ {"group": "<server group id>", "rows": {}} ],
    "records/create": [ {"group": "<server group id>", "rows": {}} ],
    "records/update": [ {"group": "<server group id>", "rows": {}} ],
    "records/delete": [ {"group": "<server group id>", "rows": {}} ] },
  "deny_group": null }
```

**Sorts** (`### Sorts`), one per order the server reads in and no more, since each adds write units to every write and a copy of every row to storage:

| Table | Sorts | Read |
| --- | --- | --- |
| `subscribers` | `user_id` | One user's row, by exact match; the digest walks them all |
| `reminders` | `due_at_ms`, `user_id` | The loop reads what is due; a user's own reminders |
| `job_runs` | none (the default) | Claimed by key, read by id |
| `deliveries` | `item` | One delivery, by exact match |

**The env set** (`https://simple-env.pilely.app/README.md` → `### Giving a box its env`): `APP_ID` (the backend's pile uuid), `FRONTEND_APP_ID`, `OWNER_ID` (the owner's user id, from `### POST /~/me`), `SITE_ORIGIN`, `CONFIRM_TEMPLATE_ID`, `REMINDER_TEMPLATE_ID`, `DIGEST_TEMPLATE_ID`. `read_group` is `server`; `write_group` stays `null`, which in `simple_env` means nobody but the owner.

**Email** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`, `### POST /accounts/{app_id}/templates/create`): one account on the backend app with its `reply_to`, and three templates, each with the owner's own address as its required `recipient` (the freestyle send ignores it) and no `send_group`, so no page can template-send them. Placeholders are written in double curly braces around their names; below, `<the confirm_url placeholder>`, `<the title placeholder>`, `<the count placeholder>` and `<the settings_url placeholder>` stand for them:

| Template | Variables |
| --- | --- |
| `confirm` | `confirm_url` |
| `reminder` | `title`, `settings_url` |
| `digest` | `count`, `settings_url` |

**Public routes** on the backend (`### POST /~/apps/{pile_id}/public_routes/add`): `/api`, `access_kind: "app"`, `group_nanoid` the `api_callers` group, `methods: ["GET", "POST"]`. Nothing else: no sender calls in, and the loop needs no route.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`): on `<api label>.pilely.app`, `POST /api/**` keyed `user`, a few dozen per hour: each `/api/subscribe` sends a confirmation. How to size it: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); `simple_db` calls with an app token for the backend app (`--as <api label>.pilely.app`); `simple_group`, `simple_env`, `simple_server`, `simple_limiter` and `simple_email` with a token for that service itself (no `--as`). `<api pile_id>` and `<api label>.pilely.app` are the `pile_id` and `host` the backend's register answers, `<web pile_id>` and `<label>.pilely.app` the frontend's.

1. **Register the two apps**, each with its README (see Agent surface), and read the owner's `user_id` and `email` (`### POST /~/me`):

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Nudge"},
     "description_i18n": {"en": "Email reminders, and a weekly summary"},
     "readme_md": "<the frontend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "backend",
     "title_i18n": {"en": "Nudge"},
     "description_i18n": {"en": "Sends the reminders and the weekly summary"},
     "readme_md": "<the backend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/me --json
   ```

2. **Create the two groups** and add each app as an `app` member:

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Nudge server"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Nudge API callers"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<server group id>/members/add '{"subject_type": "app", "subject_id": "<api pile_id>"}'
   pilely_fetch POST https://simple-group.pilely.app/groups/<api_callers group id>/members/add '{"subject_type": "app", "subject_id": "<web pile_id>"}'
   ```

3. **Create the database and the four tables** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`, `### POST /apps/{app_id}/tables/create`), each with the policy set and its sorts in the same call; every table gets the same policy set, sent whole in each call:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/create --as <api label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "subscribers",
     "columns": [{"name": "user_id", "type": "text"}, {"name": "email", "type": "text"}, {"name": "status", "type": "text"}, {"name": "token", "type": "text"}],
     "policies": {
       "records/list":   [{"group": "<server group id>", "rows": {}}],
       "records/get":    [{"group": "<server group id>", "rows": {}}],
       "records/create": [{"group": "<server group id>", "rows": {}}],
       "records/update": [{"group": "<server group id>", "rows": {}}],
       "records/delete": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["user_id"]
   }' --as <api label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "reminders",
     "columns": [{"name": "user_id", "type": "text"}, {"name": "title", "type": "text"}, {"name": "due_at_ms", "type": "integer"},
                 {"name": "repeat_days", "type": "integer"}, {"name": "claimed_until_ms", "type": "integer"}],
     "policies": {
       "records/list":   [{"group": "<server group id>", "rows": {}}],
       "records/get":    [{"group": "<server group id>", "rows": {}}],
       "records/create": [{"group": "<server group id>", "rows": {}}],
       "records/update": [{"group": "<server group id>", "rows": {}}],
       "records/delete": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["due_at_ms", "user_id"]
   }' --as <api label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "job_runs",
     "columns": [{"name": "job", "type": "text"}, {"name": "period", "type": "text"}, {"name": "server_id", "type": "text"},
                 {"name": "status", "type": "text"}, {"name": "expires_at_ms", "type": "integer"}],
     "policies": {
       "records/list":   [{"group": "<server group id>", "rows": {}}],
       "records/get":    [{"group": "<server group id>", "rows": {}}],
       "records/create": [{"group": "<server group id>", "rows": {}}],
       "records/update": [{"group": "<server group id>", "rows": {}}],
       "records/delete": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null
   }' --as <api label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "deliveries",
     "columns": [{"name": "item", "type": "text"}],
     "policies": {
       "records/list":   [{"group": "<server group id>", "rows": {}}],
       "records/get":    [{"group": "<server group id>", "rows": {}}],
       "records/create": [{"group": "<server group id>", "rows": {}}],
       "records/update": [{"group": "<server group id>", "rows": {}}],
       "records/delete": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["item"]
   }' --as <api label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/list '{"limit": 100}' --as <api label>.pilely.app --json
   ```

   Check in the list that every policy of every table names `server` with `{}`, and that each table's sorts are `ready`.

4. **Create the email account with its `reply_to`, and the three templates**; keep each `template_id`:

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<api pile_id>", "reply_to": "<owner email>"}' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<api pile_id>/templates/create '{
     "name": "confirm", "subject": "Confirm your email for Nudge",
     "html": "<p>Tap to get your reminders at this address: <a href=\"<the confirm_url placeholder>\">Confirm</a>. Did not ask for this? Ignore this email and nothing more is sent.</p>",
     "recipient": "<owner email>"
   }' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<api pile_id>/templates/create '{
     "name": "reminder", "subject": "Reminder: <the title placeholder>",
     "html": "<p>Your reminder: <the title placeholder>.</p><p><a href=\"<the settings_url placeholder>\">Change or stop your reminders</a></p>",
     "recipient": "<owner email>"
   }' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<api pile_id>/templates/create '{
     "name": "digest", "subject": "Your week ahead",
     "html": "<p>You have <the count placeholder> reminders coming up in the next 7 days.</p><p><a href=\"<the settings_url placeholder>\">Change or stop these emails</a></p>",
     "recipient": "<owner email>"
   }' --json
   ```

5. **Create the env set, fill it and attach `server`** (`https://simple-env.pilely.app/README.md` → `### POST /create`, `### POST /{env_id}/set`, `### POST /{env_id}/~/access/read_group/set`); keep its `id`:

   ```bash
   pilely_fetch POST https://simple-env.pilely.app/create '{"name": "nudge"}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/set '{
     "APP_ID": "<api pile_id>", "FRONTEND_APP_ID": "<web pile_id>", "OWNER_ID": "<user_id>",
     "SITE_ORIGIN": "https://<label>.pilely.app",
     "CONFIRM_TEMPLATE_ID": "<confirm template id>", "REMINDER_TEMPLATE_ID": "<reminder template id>", "DIGEST_TEMPLATE_ID": "<digest template id>"
   }' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/~/access/read_group/set '{"group": "<server group id>"}' --json
   ```

6. **Build the server** (`https://simple-server.pilely.app/README.md` → `### POST /{app_uuid}/binary/start-build`): zip the crate of Server code with `Cargo.toml` at the zip's root and no `target/`, and send it as the multipart part `source_bundle` with an HTTP client that carries the owner's token for `simple-server.pilely.app` (`pilely_fetch` sends JSON bodies only). Poll the build until `status` is `succeeded`:

   ```bash
   (cd nudge_api && zip -r ../source.zip . -x 'target/*' '.git/*')
   curl -X POST https://simple-server.pilely.app/<api pile_id>/binary/start-build \
     -H "Authorization: Bearer <the owner's token for simple-server>" -H "Accept: application/json" \
     -F "source_bundle=@source.zip"
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/binary/<version> --json
   ```

7. **Run one server** with the `env_id` (`### POST /{app_uuid}/server/scale`) and poll `status` until `rollout.state` is `steady`; read the answer's `price.line` to the owner:

   ```bash
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/server/scale '{"count": 1, "version": <version>, "env_id": "<env_id>"}' --json
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/status --json
   ```

8. **Create the limiter policy and the public route** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`; `https://pilely.app/README.md` → `### POST /~/apps/{pile_id}/public_routes/add`); the limit is an example:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "api per user", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/**", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 60, "window_secs": 3600}
   }'
   pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/api", "access_kind": "app", "group_nanoid": "<api_callers group id>", "methods": ["GET", "POST"]}' --json
   ```

9. **Build the pages** with the backend's host in the bundle, and upload the bundle to the frontend app (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

   ```bash
   node .pilely/reference-code/npm/create-pilely-app/index.js app --services none --sign-in --app-id <web pile_id> --no-install --json
   npm --prefix app install @pilely/core@^0.4.4 @tanstack/react-query@^5
   VITE_API_HOST=<api label>.pilely.app VITE_OWNER_ID=<user_id> npm --prefix app run build
   pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
   curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
   pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
   ```

10. **Try it:** sign in, give an address, confirm from the email, and add a reminder two minutes ahead; check it arrives once and that a one-off reminder is gone from the list. As the owner, run the digest now, check one email and one `deliveries` row per confirmed subscriber, and run it again to check nothing is sent twice. With a token for another app, call `/api/reminders` and check `404`:

    ```bash
    pilely_fetch POST https://<api label>.pilely.app/api/jobs/digest/run --as <api label>.pilely.app
    pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/deliveries/records/list '{"limit": 20}' --as <api label>.pilely.app --json
    pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/job_runs/records/list '{"limit": 5}' --as <api label>.pilely.app --json
    ```

**Later changes:** templates change in place (`### POST /accounts/{app_id}/templates/{template_nanoid}/update`), under the same id; a new placeholder needs server code that sends it. Env keys change one at a time with `simple_env` → `### POST /{env_id}/patch`, then `### POST /{app_uuid}/server/scale` with the same `count`, `version` and `env_id` and `roll: true`: a running server read its env at boot. New code is the same call with the new `version`; the platform starts the new server before it removes the old one, and both run the loop meanwhile, which the claims make safe. A different digest day or hour is a code change. Tables only gain columns (`### POST /apps/{app_id}/tables/{table}/columns/add`). Watch `rollout.state` on `### POST /{app_uuid}/status` after every rollout.

## Server code

A Rust crate, because `binary/start-build` builds one: `Cargo.toml` at the zip's root, built with `cargo build --release` (`simple_server` → `### POST /{app_uuid}/binary/start-build`). The working reference backend, with its env-set loader and the full box contract, is on disk at `.pilely/reference-code/example_apps/managed_server/README.md`. `Cargo.toml`:

```toml
[package]
name = "nudge_api"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "nudge_api"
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

`src/main.rs`: the loop beside the listener, the reminders with their per-occurrence claim, the weekly digest with its claim row, lease and deliveries, and the user and owner routes:

```rust
use std::{
    io::Read,
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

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
const EMAIL: &str = "https://simple-email.pilely.app";
const TICK: Duration = Duration::from_secs(60);
const LEASE_MS: i64 = 10 * 60 * 1000;
const HOUR_MS: i64 = 3_600_000;
const DAY_MS: i64 = 86_400_000;
const WEEK_MS: i64 = 7 * DAY_MS;
/// 1970-01-05, the first Monday: weeks run Monday 00:00 to Sunday 23:59 UTC.
const FIRST_MONDAY_MS: i64 = 4 * DAY_MS;
const DIGEST_HOUR_UTC: i64 = 8;

struct App {
    http: reqwest::Client,
    token: String,
    server_id: String,
    app_id: String,
    frontend_id: String,
    owner_id: String,
    site_origin: String,
    confirm_template: String,
    reminder_template: String,
    digest_template: String,
    /// Only spares this server a claim call per tick once the week's run is done. job_runs is the guard.
    digest_done: Mutex<Option<String>>,
}

/// A claimed digest run: its job_runs row, the _version of our last write, and when the lease ends.
struct Run {
    id: String,
    version: i64,
    expires_at_ms: i64,
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn week(ms: i64) -> String {
    format!("week{}", (ms - FIRST_MONDAY_MS).div_euclid(WEEK_MS))
}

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
    async fn boot() -> App {
        let token = std::env::var("PILELY_BACKEND_TOKEN").expect("PILELY_BACKEND_TOKEN is not set");
        let env_id = std::env::var("SIMPLE_ENV_ID").expect("SIMPLE_ENV_ID is not set");
        let server_id = std::env::var("SIMPLE_SERVER_ID").unwrap_or_else(|_| "local".to_owned());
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
            frontend_id: key("FRONTEND_APP_ID"),
            owner_id: key("OWNER_ID"),
            site_origin: key("SITE_ORIGIN"),
            confirm_template: key("CONFIRM_TEMPLATE_ID"),
            reminder_template: key("REMINDER_TEMPLATE_ID"),
            digest_template: key("DIGEST_TEMPLATE_ID"),
            digest_done: Mutex::new(None),
            server_id,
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

    /// Every row a list returns, following the cursor through short and empty pages.
    async fn list_all(&self, table: &str, filter: Value) -> Option<Vec<Value>> {
        let mut rows = Vec::new();
        let mut cursor = Value::Null;
        loop {
            let mut list = filter.clone();
            list["limit"] = json!(100);
            if !cursor.is_null() {
                list["cursor"] = cursor.clone();
            }
            let (status, body) = self.db(&format!("{table}/records/list"), list).await;
            if status != 200 {
                return None;
            }
            rows.extend(body["records"].as_array().cloned().unwrap_or_default());
            cursor = body["next_cursor"].clone();
            if cursor.is_null() {
                return Some(rows);
            }
        }
    }

    /// The first row of an exact match in a sort, or None.
    async fn find_one(&self, table: &str, sort: &str, value: &str) -> Result<Option<Value>, ()> {
        let filter = json!({"sort": {"by": sort, "dir": "asc"}, "where": {sort: value}});
        self.list_all(table, filter).await.map(|rows| rows.into_iter().next()).ok_or(())
    }

    /// One freestyle send from this app's own account, with a key stable per logical email.
    async fn send(&self, to: &str, template: &str, variables: Value, key: &str) -> u16 {
        let body = json!({"to": [to], "template_id": template, "variables": variables, "idempotency_key": key});
        let (status, got) = self.post(&format!("{EMAIL}/accounts/{}/send", self.app_id), body).await;
        if status != 200 {
            tracing::warn!(status, code = %got["code"], "send not made");
        }
        status
    }

    /// The caller's user id from the forwarded identity, or the answer to refuse them with.
    fn signed_in(&self, headers: &HeaderMap) -> Result<String, Response> {
        let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
        let (entity, app) = (header("x-pile-requester-entity"), header("x-pile-requester-app"));
        if app != self.app_id && app != self.frontend_id {
            return Err(StatusCode::NOT_FOUND.into_response());
        }
        match entity.strip_prefix("user:") {
            Some(id) if !id.is_empty() => Ok(id.to_owned()),
            _ => Err(refuse(401, "sign_in_required")),
        }
    }

    // ── Reminders: one claim per occurrence ──────────────────────────────

    async fn run_reminders(&self) {
        let now = now_ms();
        let due = json!({"sort": {"by": "due_at_ms", "dir": "asc"}, "where": {"due_at_ms": {"lte": now}}});
        let Some(rows) = self.list_all("reminders", due).await else { return };
        for r in rows {
            if r["claimed_until_ms"].as_i64().unwrap_or(0) > now {
                continue; // another server holds it
            }
            let (Some(id), Some(user_id), Some(due_at)) = (r["id"].as_str(), r["user_id"].as_str(), r["due_at_ms"].as_i64()) else {
                continue;
            };
            let path = format!("reminders/records/{id}");
            // Exactly one update with the listed _version wins; the others get 409 and leave it.
            let claim = json!({"if_version": r["_version"], "fields": {"claimed_until_ms": now + LEASE_MS}});
            let (status, claimed) = self.db(&format!("{path}/update"), claim).await;
            let Some(version) = claimed["record"]["_version"].as_i64().filter(|_| status == 200) else { continue };

            // Only a confirmed address gets mail.
            let to = match self.find_one("subscribers", "user_id", user_id).await {
                Ok(Some(s)) if s["status"] == "confirmed" => s["email"].as_str().map(str::to_owned),
                Ok(_) => None,
                Err(()) => continue, // the claim lapses; a later tick tries again
            };
            if let Some(to) = to {
                let variables = json!({"title": r["title"].as_str().unwrap_or(""), "settings_url": format!("{}/settings", self.site_origin)});
                match self.send(&to, &self.reminder_template, variables, &format!("reminder:{id}:{due_at}")).await {
                    200 => {}
                    429 => return, // daily_cap_exceeded: the claims lapse and go out after the UTC day rolls over
                    _ => continue, // in progress or failed: the same key on a later tick
                }
            }
            // This occurrence is done: move a repeating reminder on, delete a one-off one.
            let every = r["repeat_days"].as_i64().unwrap_or(0) * DAY_MS;
            if every > 0 {
                let mut next = due_at + every;
                while next <= now {
                    next += every;
                }
                let moved = json!({"if_version": version, "fields": {"due_at_ms": next, "claimed_until_ms": 0}});
                self.db(&format!("{path}/update"), moved).await;
            } else {
                self.db(&format!("{path}/delete"), json!({"if_version": version})).await;
            }
        }
    }

    // ── The weekly digest: one claim row per run ─────────────────────────

    async fn claim(&self, job: &str, period: &str) -> Option<Run> {
        let expires_at_ms = now_ms() + LEASE_MS;
        let fields = json!({"job": job, "period": period, "server_id": self.server_id, "status": "claimed", "expires_at_ms": expires_at_ms});
        let (status, body) = self.db("job_runs/records/create", json!({"key": format!("{job}:{period}"), "fields": fields})).await;
        if status == 200 {
            let record = &body["record"];
            return Some(Run { id: record["id"].as_str()?.to_owned(), version: record["_version"].as_i64()?, expires_at_ms });
        }
        if status != 409 || body["code"] != "key_exists" {
            return None;
        }
        let id = body["id"].as_str()?.to_owned();
        let (status, got) = self.db(&format!("job_runs/records/{id}/get"), json!({"consistent": true})).await;
        let row = &got["record"];
        if status == 200 && row["status"] == "done" && job == "digest" {
            *self.digest_done.lock().unwrap() = Some(period.to_owned()); // no claim call on later ticks
            return None;
        }
        if status != 200 || row["status"] == "done" || row["expires_at_ms"].as_i64().unwrap_or(0) > now_ms() {
            return None; // it ran, or it is running on another server
        }
        let take = json!({"if_version": row["_version"], "fields": {"server_id": self.server_id, "expires_at_ms": expires_at_ms}});
        let (status, taken) = self.db(&format!("job_runs/records/{id}/update"), take).await;
        let version = taken["record"]["_version"].as_i64()?;
        (status == 200).then_some(Run { id, version, expires_at_ms })
    }

    /// False: another server took the run over, so stop.
    async fn renew(&self, run: &mut Run) -> bool {
        if run.expires_at_ms - now_ms() > LEASE_MS / 2 {
            return true;
        }
        let expires_at_ms = now_ms() + LEASE_MS;
        let renew = json!({"if_version": run.version, "fields": {"expires_at_ms": expires_at_ms}});
        let (status, body) = self.db(&format!("job_runs/records/{}/update", run.id), renew).await;
        match body["record"]["_version"].as_i64() {
            Some(version) if status == 200 => {
                run.version = version;
                run.expires_at_ms = expires_at_ms;
                true
            }
            _ => false,
        }
    }

    async fn run_digest(&self, period: String) {
        let done_here = self.digest_done.lock().unwrap().clone();
        if done_here.as_deref() == Some(period.as_str()) {
            return;
        }
        let Some(mut run) = self.claim("digest", &period).await else { return };
        let confirmed = json!({"where": {"status": "confirmed"}});
        let Some(subscribers) = self.list_all("subscribers", confirmed).await else { return };
        let now = now_ms();
        let mut finished = true;
        for s in subscribers {
            if !self.renew(&mut run).await {
                return;
            }
            let (Some(user_id), Some(email)) = (s["user_id"].as_str(), s["email"].as_str()) else { continue };
            let item = format!("digest:{period}:{user_id}");
            match self.find_one("deliveries", "item", &item).await {
                Ok(Some(_)) => continue, // sent before a crash or by a server that died
                Ok(None) => {}
                Err(()) => {
                    finished = false;
                    continue;
                }
            }
            let week_ahead = json!({"sort": {"by": "user_id", "dir": "asc"}, "where": {"user_id": user_id, "due_at_ms": {"between": [now, now + WEEK_MS]}}});
            let Some(coming) = self.list_all("reminders", week_ahead).await else {
                finished = false;
                continue;
            };
            if coming.is_empty() {
                continue; // nothing to say this week
            }
            let count = coming.len().to_string();
            let variables = json!({"count": count, "settings_url": format!("{}/settings", self.site_origin)});
            // The key changes with the only variable that can: a retry with another count is a new email, never a 409 stall.
            match self.send(email, &self.digest_template, variables, &format!("{item}:n{count}")).await {
                200 => {
                    self.db("deliveries/records/create", json!({"key": item, "fields": {"item": item}})).await;
                }
                429 => return, // daily_cap_exceeded: the run stays unfinished and goes on tomorrow
                _ => finished = false,
            }
        }
        if finished {
            let done = json!({"if_version": run.version, "fields": {"status": "done"}});
            self.db(&format!("job_runs/records/{}/update", run.id), done).await;
            *self.digest_done.lock().unwrap() = Some(period);
        }
    }
}

/// Started with the process. What is due comes from the clock and the tables on every tick.
async fn run_loop(app: Arc<App>) {
    let mut tick = tokio::time::interval(TICK);
    loop {
        tick.tick().await;
        app.run_reminders().await;
        let now = now_ms();
        if (now - FIRST_MONDAY_MS).rem_euclid(WEEK_MS) >= DIGEST_HOUR_UTC * HOUR_MS {
            app.run_digest(week(now)).await;
        }
    }
}

// ── Routes under /api, for signed-in users ───────────────────────────────

#[derive(Deserialize)]
struct Subscribe {
    email: String,
}

/// A new or changed address is pending until its owner confirms it.
async fn subscribe(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<Subscribe>) -> Response {
    let user_id = match app.signed_in(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let Some(email) = clean_email(&req.email) else { return refuse(400, "bad_email") };
    let existing = match app.find_one("subscribers", "user_id", &user_id).await {
        Ok(row) => row,
        Err(()) => return refuse(503, "unavailable"),
    };
    if let Some(row) = &existing {
        if row["email"] == email.as_str() {
            if let (true, Some(id), Some(token)) = (row["status"] == "pending", row["id"].as_str(), row["token"].as_str().filter(|t| t.len() == 64)) {
                // Still pending: the same key and body, so a sent confirmation replays and a refused one goes out now.
                let variables = json!({"confirm_url": format!("{}/confirm?token={token}", app.site_origin)});
                app.send(&email, &app.confirm_template, variables, &format!("confirm:{id}:{}", &token[..16])).await;
            }
            return answer(200, json!({"status": row["status"]})); // unchanged: no new row, no new token
        }
    }
    let token = random_token();
    let fields = json!({"user_id": user_id, "email": email, "status": "pending", "token": token});
    let (status, written) = match &existing {
        Some(row) => app.db(&format!("subscribers/records/{}/update", row["id"].as_str().unwrap_or_default()), json!({"fields": fields})).await,
        None => app.db("subscribers/records/create", json!({"key": user_id, "fields": fields})).await,
    };
    let Some(id) = written["record"]["id"].as_str().filter(|_| status == 200) else { return refuse(503, "unavailable") };
    // One confirmation per address: the key names the row and this token.
    let variables = json!({"confirm_url": format!("{}/confirm?token={token}", app.site_origin)});
    app.send(&email, &app.confirm_template, variables, &format!("confirm:{id}:{}", &token[..16])).await;
    answer(200, json!({"status": "pending"}))
}

#[derive(Deserialize)]
struct Confirm {
    token: String,
}

async fn confirm(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<Confirm>) -> Response {
    let user_id = match app.signed_in(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let row = match app.find_one("subscribers", "user_id", &user_id).await {
        Ok(Some(row)) if row["token"].as_str() == Some(req.token.as_str()) => row,
        Ok(_) => return refuse(400, "bad_link"),
        Err(()) => return refuse(503, "unavailable"),
    };
    let update = json!({"if": {"status": "pending"}, "fields": {"status": "confirmed"}});
    match app.db(&format!("subscribers/records/{}/update", row["id"].as_str().unwrap_or_default()), update).await.0 {
        200 | 409 => answer(200, json!({"status": "confirmed"})),
        _ => refuse(503, "unavailable"),
    }
}

/// Deletes the caller's address: no mail goes to them after.
async fn unsubscribe(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let user_id = match app.signed_in(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    if let Ok(Some(row)) = app.find_one("subscribers", "user_id", &user_id).await {
        app.db(&format!("subscribers/records/{}/delete", row["id"].as_str().unwrap_or_default()), json!({})).await;
    }
    answer(200, json!({"status": "none"}))
}

#[derive(Deserialize)]
struct NewReminder {
    title: String,
    due_at_ms: i64,
    #[serde(default)]
    repeat_days: i64,
}

async fn add_reminder(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<NewReminder>) -> Response {
    let user_id = match app.signed_in(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let title = req.title.trim();
    let now = now_ms();
    if title.is_empty() || title.chars().count() > 100 || req.due_at_ms <= now || req.due_at_ms > now + 366 * DAY_MS || !(0..=365).contains(&req.repeat_days) {
        return refuse(400, "bad_reminder");
    }
    let fields = json!({"user_id": user_id, "title": title, "due_at_ms": req.due_at_ms, "repeat_days": req.repeat_days, "claimed_until_ms": 0});
    match app.db("reminders/records/create", json!({"fields": fields})).await {
        (200, created) => answer(200, json!({"id": created["record"]["id"]})),
        _ => refuse(503, "unavailable"),
    }
}

/// The caller's own reminders and email status.
async fn my_settings(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let user_id = match app.signed_in(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let mine = json!({"sort": {"by": "user_id", "dir": "asc"}, "where": {"user_id": user_id}});
    let (Some(reminders), Ok(subscriber)) = (app.list_all("reminders", mine).await, app.find_one("subscribers", "user_id", &user_id).await) else {
        return refuse(503, "unavailable");
    };
    let reminders: Vec<Value> = reminders
        .iter()
        .map(|r| json!({"id": r["id"], "title": r["title"], "due_at_ms": r["due_at_ms"], "repeat_days": r["repeat_days"]}))
        .collect();
    let email = subscriber.map(|s| json!({"email": s["email"], "status": s["status"]}));
    answer(200, json!({"reminders": reminders, "email": email}))
}

/// The owner only: this week's digest now, through the same claim.
async fn run_digest_now(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    match app.signed_in(&headers) {
        Ok(id) if id == app.owner_id => {}
        Ok(_) => return StatusCode::NOT_FOUND.into_response(),
        Err(refused) => return refused,
    }
    let period = week(now_ms());
    tokio::spawn(async move { app.run_digest(period).await });
    answer(202, json!({"started": true}))
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().init();
    let app = Arc::new(App::boot().await);
    tokio::spawn(run_loop(app.clone()));
    let router = Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/api/subscribe", post(subscribe))
        .route("/api/confirm", post(confirm))
        .route("/api/unsubscribe", post(unsubscribe))
        .route("/api/reminders", post(add_reminder))
        .route("/api/settings", post(my_settings))
        .route("/api/jobs/digest/run", post(run_digest_now))
        .with_state(app);
    let port = std::env::var("PORT").expect("PORT is not set");
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await.expect("cannot bind PORT");
    axum::serve(listener, router).await.expect("the server stopped");
}
```

Bind `0.0.0.0`, never `127.0.0.1`. Log job names, statuses and send codes, never an address, a token or a title. A daily digest is the same run with `day<N>` periods (`now / DAY_MS`) in place of weeks.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). No `@pilely` hook covers a backend app's own routes, so the pages call `/api` with `window.pilely.fetch`, wrapped in TanStack queries and mutations, after `ready`:

```tsx
import { useState } from "react";
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const API = `https://${import.meta.env.VITE_API_HOST as string}`;
const OWNER_ID = import.meta.env.VITE_OWNER_ID as string;

interface Settings {
  reminders: { id: string; title: string; due_at_ms: number; repeat_days: number }[];
  email: { email: string; status: "pending" | "confirmed" } | null;
}

async function api<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await window.pilely!.fetch(`${API}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new Error(answer?.code ?? `HTTP ${res.status}`);
  return answer as T;
}

export function SettingsPage() {
  const { ready, user, signIn } = usePilelyAuth();
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: ["nudge", "settings", user?.id], queryFn: () => api<Settings>("/api/settings"), enabled: ready && !!user });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["nudge", "settings"] });
  const [email, setEmail] = useState("");
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [repeatDays, setRepeatDays] = useState(0);
  const subscribe = useMutation({ mutationFn: () => api("/api/subscribe", { email }), onSuccess: refresh });
  const unsubscribe = useMutation({ mutationFn: () => api("/api/unsubscribe"), onSuccess: refresh });
  const add = useMutation({
    mutationFn: () => api("/api/reminders", { title, due_at_ms: new Date(when).getTime(), repeat_days: repeatDays }),
    onSuccess: () => { setTitle(""); void refresh(); },
  });
  const runNow = useMutation({ mutationFn: () => api("/api/jobs/digest/run") });

  return (
    <main>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely to set reminders</button>
      </SignedOut>
      <SignedIn>
        <section>
          <h2>Where we email you</h2>
          {settings.data?.email && <p>{settings.data.email.email}: {settings.data.email.status === "confirmed" ? "confirmed" : "check your inbox to confirm"}</p>}
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <button disabled={subscribe.isPending} onClick={() => subscribe.mutate()}>Use this address</button>
          {settings.data?.email && <button disabled={unsubscribe.isPending} onClick={() => unsubscribe.mutate()}>Stop all emails</button>}
          {subscribe.error && <p role="alert">{subscribe.error.message === "bad_email" ? "That does not look like an email address." : "Try again in a minute."}</p>}
        </section>
        <section>
          <h2>Reminders</h2>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} placeholder="Water the plants" />
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          <select value={repeatDays} onChange={(e) => setRepeatDays(Number(e.target.value))}>
            <option value={0}>once</option>
            <option value={1}>every day</option>
            <option value={7}>every week</option>
          </select>
          <button disabled={!title || !when || add.isPending} onClick={() => add.mutate()}>Add</button>
          <ul>
            {settings.data?.reminders.map((r) => (
              <li key={r.id}>{r.title}, {new Date(r.due_at_ms).toLocaleString()}</li>
            ))}
          </ul>
        </section>
        {user?.id === OWNER_ID && <button disabled={runNow.isPending} onClick={() => runNow.mutate()}>Send this week's digest now</button>}
      </SignedIn>
    </main>
  );
}

// The page the confirmation links to: opening it changes nothing; the button posts while signed in.
export function ConfirmPage() {
  const { ready, signIn } = usePilelyAuth();
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const done = useMutation({ mutationFn: () => api<{ status: string }>("/api/confirm", { token }) });
  if (done.isSuccess) return <p>Confirmed. Your reminders will come to this address.</p>;
  return (
    <main>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely to confirm</button>
      </SignedOut>
      <SignedIn>
        <button disabled={!ready || done.isPending} onClick={() => done.mutate()}>Confirm my email</button>
        {done.error && <p>This link does not work any more. Enter your address again in the settings.</p>}
      </SignedIn>
    </main>
  );
}
```

The owner's button is a convenience: the server checks the owner's id itself. The query key carries the user's id, so another person signing in on the same browser never sees the last one's list. Mock mode (`https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`) has no fake of your server: a call to the backend's host throws `no mock for <host> <path>`. Try the loop with `PORT=8080 cargo run` against a test env set and a test account, and `curl` sending the two `X-Pile-Requester-*` headers yourself.

## Security pitfalls

- **Mail only `confirmed` rows, written from that user's own request.** Never an address from a body field that names another user, a query or a third party: the freestyle send mails any address the server names, and the server's code is the only check.
- **One confirmation per address, from a fixed template, keyed to its row.** Nothing else goes to an address until it is `confirmed`.
- **Every running server runs the loop.** Claim every reminder occurrence with `if_version` and every digest run with a keyed create; a server that skips the claim mails people twice.
- **Give every send a stable `idempotency_key`** built from the job, the occurrence or period, and the person. A new key per attempt mails twice after a crash. A key lasts 24 hours: the `deliveries` rows and the reminder's next `due_at_ms` are the lasting record.
- **Make the lease much longer than one item takes,** renew it well before it ends, and stop on a `409`: another server took the run over.
- **Never put a challenge policy on `/accounts/<pile_id>/send`.** Only the backend makes that call, so it would have to fetch and solve a puzzle for every send, and a solved puzzle proves nothing about a caller the owner already trusts (`https://pam.pilely.app/recipes/abuse_protection/bot_check_on_public_writes`).
- **Every email carries a way to stop it,** and stopping deletes the address at once.
- **Keep user text short and only in that user's own mail.** A reminder's title goes only to its owner's confirmed address; never put one user's text in another's email.
- **The 500-recipient freestyle cap is the app's whole day.** Reminders and the digest share it; on `429 daily_cap_exceeded` stop and go on the next UTC day, never loop.
- **Take the user id only from the forwarded identity,** never from a body. Open `/api` only to `api_callers`, and check the owner's id on the owner route.
- **The loop pays for what it reads on every tick.** List `reminders` in its `due_at_ms` sort with a range, delete one-off reminders once sent, and read `deliveries` by exact match in its sort.
- **When the last server stops, nothing is sent.** Watch `rollout.state` for `degraded`.
- **If the owner's balance runs out, every send answers `404`** and no crashed server is replaced until the owner tops up. Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Everything here is charged to the owner, whoever signed up (`https://pam.pilely.app/pricing`, What $10 covers: "Every email is billed to the app's owner, whoever caused it"). Quote the numbers from the pricing pages and the live `price` object, never from memory:

- **Email:** one email per recipient at the `@simple_email` row, for every confirmation, reminder and digest; a replayed send, and a send the cap or the balance refused, is not billed (`https://pam.pilely.app/pricing/service_cost`, Per service).
- **The server, always on:** every running server, every hour it runs, at the server-hour price, whether or not anything is due; builds by the minute; logs by the GB; its share of the server network's traffic record (`https://pam.pilely.app/pricing/service_cost`, Servers). The live price is the `price` object on `status`, `server/add` and `server/scale` (`simple_server` → `## Response format`, `### What it costs`). Starting a server or a build needs a balance of at least 10 server-hours.
- **The loop's reads and writes:** each tick's due-reminder list, and every claim, update, delivery and run row, at the `@simple_db` row plus its units; each sort adds write units to every write (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units). More servers means more ticks.
- **Pages:** each call the backend answers as app traffic, and the frontend's files from the public CDN (`https://pam.pilely.app/pricing/traffic`, Prices).
- **The env set:** each read at boot and each owner call, at the `@simple_env` row.
- **Storage:** the rows by their billed size (each sort stores every row once more), the source zips and built binaries, and the env set (`https://pam.pilely.app/pricing/service_cost`, Storage). Delete old `deliveries` and `job_runs` rows once their week is past.
- **Free:** the limiter policy and the calls it refuses (`https://pam.pilely.app/pricing/traffic`, What counts and what does not).

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

Each app has its own `README.md`, sent as `readme_md` with its registration and replaced with `update_readme` whenever it changes, and served at `https://<label>.pilely.app/README.md`. The frontend's says what the app is and that its API is the backend's `README.md`. The backend's covers:

- What the app is, and every job: reminders at the time each person set, and the weekly digest at Monday 08:00 UTC, and that only confirmed addresses get mail.
- The app's id and address.
- Every route under `/api`, called with an app token for the frontend app or for this app: `subscribe`, `confirm`, `unsubscribe`, `reminders`, `settings` with their fields and answers, and the owner-only `jobs/digest/run`. Env keys by name only.
- Every table: columns with types and meaning, its sorts, and the claim rules.
- Every email template: id, purpose and variables, and the `reply_to`.
- How the owner's agent operates it: run the digest now, read `job_runs` and `deliveries` with an app token for this app, and roll the servers with `server/scale`.

Update the backend's `README.md` whenever a route, job, table or template changes.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.