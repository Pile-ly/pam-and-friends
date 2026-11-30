# Timers and inbound hooks

Work that runs with nobody present: on a schedule, or when a third-party service calls in. A backend app does the work: its server's own background loop runs the schedule, a `public` public route lets senders reach `/hooks`, server-only `simple_db` tables record what ran, `simple_env` holds the secrets, and `simple_email` sends the mail. The pages, where people sign up or the owner watches, are a frontend app that calls the backend.

## What it fits

Habit, bill and birthday reminder emails, daily or weekly digest, price or uptime monitor, scheduled social posting, RSS or news aggregator, recurring invoices, data sync from a spreadsheet or another API, Slack, Discord or GitHub bot, and receivers for form-tool, calendar or repository webhooks feeding a dashboard.

There is no scheduler or cron on the platform, and a frontend app's code runs only in a visitor's browser (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 6): timed work is always a server's own loop. Work the owner's AI agent does on a schedule in the owner's harness needs no server: `https://pam.pilely.app/recipes/ai_capability/agent_refreshed_content`. When an app needs a server at all: `https://pam.pilely.app/recipes/server`.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend app at `https://<label>.pilely.app` (optional: a bot with no pages has none) | The pages: sign-up and settings for users, or the owner's dashboard | Anyone (`public`), or the owner only (`private`) | The owner's agent, with `bundle/start` and `bundle/commit` |
| The server on `simple_server`, the backend app at `https://<api label>.pilely.app` | The routes for signed-in users and the owner under `/api`, the `/hooks/<sender>` routes and the background loop | The frontend's pages and agents (`/api`); senders (`/hooks`) | The owner's agent, by building and calling `server/scale` |
| An env set in `simple_env` | Signing secrets, third-party API tokens, template ids, the owner's user id, the frontend app's id and the backend app's own id | The app's server | The owner |
| `job_runs` | One claim row per run, keyed `<job>:<period>`: `job`, `period`, `server_id`, `status`, `expires_at_ms` | The server | The server |
| `hook_events` | One row per received event, keyed `<sender>:<event id>`: `sender`, `event_id`, `payload`, `status`, `claimed_until_ms` | The server | The server |
| `deliveries` | One row per item a run finished, keyed `<job>:<period>:<item>`: `job`, `period`, `item`; sorted by `period` | The server | The server |
| Data tables (`subscribers`, `reminders`, `monitors`, `feeds`, ...) | What the jobs act on, with the user's id in the app's own `user_id` column | The server | The server |
| `simple_email` | The backend app's account at `<api label>@pilely-app-email.com` and its templates | | The server sends (freestyle sends, with its backend token); the owner edits templates |
| `simple_group` | `api_callers` (one `app` member: the frontend app) and the `server` group, whose only member is the backend app | | The owner's agent |
| `simple_limiter` | Limits on `/hooks` and on the user routes | | |

Every table, in the backend app's database, is the owner's and the server's alone. The server is the backend app acting as itself, never the owner (`https://simple-server.pilely.app/README.md` → `### The box's backend token`): it reaches the tables and the env set only because the `server` group, which holds the backend app as an `app` member, guards them, it sends from the app's email account with the freestyle send, which admits the backend app and no one else, with no group, and the rows it creates carry the backend app's own pile uuid as `_submitter_user_id`. The pages read and write only through the server's routes.

**The server.** Its binary listens on `PORT` (`8080`) and answers `GET /healthz` with a `2xx`; `PILELY_BACKEND_TOKEN`, `SIMPLE_SERVER_ID` and `SIMPLE_ENV_ID` are in its environment, and it reads its env set once at boot (`simple_server` → `### What a box runs`, ``### The box's env set — `SIMPLE_ENV_ID` ``).

**How the pages call the server.** The pages load `https://pilely.app/~/client.js` and call the backend's host, put in the bundle at build time, with `window.pilely.fetch` (`https://pam.pilely.app/specs/frontend_apps` → `### The browser runtime`); people sign in to the frontend app. The token the page sends is another app's token on the backend's host, so root admits it only on a path covered by an `app` public route whose group holds the frontend app (`https://pam.pilely.app/specs/backend_apps` → `### What a backend app is for`, item 2). The backend has one, `/api`, admitting `api_callers`, and root answers the page's CORS preflight there (`### Forwarding to backend apps`, item 7). The route decides instead of the access mode, so it works on a `private` backend too: the owner's private dashboard calls the owner's private backend. Take the user's id from the forwarded identity, `X-Pile-Requester-Entity: user:<id>` (`### Forwarding to backend apps`, item 3), and write it into `user_id`. Act only when the entity is `user:<id>` and `X-Pile-Requester-App` is either the backend app's own pile uuid (this app's own token, for example the owner's agent) or the frontend app's id, both from the env set. On a `public` frontend a signed-out visitor reaches `/api` too, with the frontend's anonymous token, as `X-Pile-Requester-Entity: anonymous`: answer that caller `401`. This is the shape of `https://pam.pilely.app/recipes/server/two_frontends_one_backend`, with one frontend.

**The loop.** Start it with the process, beside the HTTP listener. Wake on a short fixed tick and work out what is due from the clock and `job_runs`, never from timers held only in memory. Every running server runs the loop: an app runs up to three, and up to four run side by side during a roll (`simple_server` → `### POST /{app_uuid}/server/scale`). The process can restart after a crash, with empty memory and disk. A box that keeps failing is replaced by a new one, so schedules do not stop silently (`### What a box runs`). After 3 replacements within one hour the platform stops replacing and `status` shows `rollout.state: "degraded"`: with no server running, no job runs. The loop can see the live servers itself: with its backend token it may call `simple_server`'s `### POST /{app_uuid}/server/list` and `### POST /{app_uuid}/status` on its own app (`### The box's backend token`). A list is only a snapshot that every server reads alike, so the claim rows below stay the guard against running a job twice.

**Running a job safely twice:**

1. **Claim.** Create the run's `job_runs` row with `"key"` set to `<job>:<period>` (the run's name, for example `digest:day20412` for the 20412th UTC day), and `job`, `period`, `server_id` from `SIMPLE_SERVER_ID`, `status: "claimed"` and `expires_at_ms` set to now plus the lease length (`https://simple-db.pilely.app/README.md` → `### Create once per external event`). `200`: the run is yours; keep the answer's `_version`. `409 key_exists`: another server claimed it first, and exactly one create ever wins. Read the row the answer names with `{"consistent": true}`: `done` means it ran; `claimed` with `expires_at_ms` still ahead means it is running elsewhere; `claimed` and expired means its server died, so take it over with `records/{record_id}/update`, `"if_version"` set to the `_version` read, your own `server_id` and a new `expires_at_ms`. A `409 version_conflict` there means another server took it first: leave it.
2. **Work.** The claim is a lease (`### Lease`): a run longer than the lease renews it well before `expires_at_ms`, with an update carrying `"if_version"` set to the `_version` your last write returned and a new `expires_at_ms`. A `409` means another server took the run over: stop. Make the lease much longer than the renewal interval plus any clock difference between servers. Before the items (recipients, posts, feeds), list the period's `deliveries` rows once, in the table's `period` sort with `{"period": <period>}` (a range on the sort reads and bills only that period's rows), and skip every item that has one. Right after the item succeeds, create the row with `"key"` set to `<job>:<period>:<item>`, so a repeated write never makes a second row. An email item carries its stable `idempotency_key` (**Email.** below), so a rerun within 24 hours of a crash between the send and the row never mails it twice.
3. **Finish.** Update your claim to `status: "done"` with `"if_version"` set to your last `_version`.
4. **Catch up.** On start and on every tick, claim every due `period` as in step 1: a `done` run is skipped, and an expired claim is taken over, with `deliveries` keeping finished items from repeating. Run every missed period for reminders, and only the latest for digests and syncs.

A key is 1–200 characters from `A–Z a–z 0–9 _ - . : @ / +`; turn a job, item or event id outside that set into one inside it the same way every time (its SHA-256 hex, for example).

**Inbound hooks:**

- Give each sender its own route, `/hooks/github`, `/hooks/typeform`, and register `https://<api label>.pilely.app/hooks/<sender>` with that sender. Keep its signing secret in the env set.
- A change of address (claiming, changing or releasing a custom subdomain) breaks the old URL at once for every sender: after a claim the old nanoid host answers `301` to the new one, which a sender posting to it gets instead of the app, and after a change or a release the old subdomain host answers not-found, with no redirect. Every sender's calls fail until it is re-registered. This is by design: a label is a host, and the old host is released (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`). For hook URLs that never change, register them on a custom domain bound to the app: no label change touches it. Otherwise re-register each hook URL with its sender right after every change of address.
- On each call, check the signature over the raw body, and the timestamp when the sender signs one. Refuse a failure with a `4xx` and record nothing. Otherwise create a `hook_events` row with `"key"` set to `<sender>:<event id>`, the sender's event id, the few payload fields the work needs (a row's `fields` are capped at 16 KB) and `status: "pending"`, and answer `2xx` at once. A `409 key_exists` means the sender retried an event already recorded: answer `2xx` and record nothing more. When the row cannot be written, answer `5xx`, so the sender retries.
- The loop works through `pending` rows: it claims each with an update carrying `"if_version"` from the row it listed, `status: "working"` and a `claimed_until_ms`, does the work, and marks it `done`. A row left `working` past `claimed_until_ms` by a server that died is claimed again. The key keeps one row per event, so retries never run twice; make the work itself keyed or conditional, so a crash between the work and `done` repeats nothing.
- A hook call carries no Pilely user. Find the user through your own rows, for example a GitHub installation id saved when the user connected it.

**Email.** The server sends from the app's own account with the freestyle send, `POST https://simple-email.pilely.app/accounts/<backend app id>/send` and its backend token, with 1 to 50 addresses in `to`, a `template_id` and string variables (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/send`, `### A backend's send is the app's own, never the owner's`). No group is involved: only this backend app is admitted, and every other caller, the owner included, gets the uniform `404`. The owner's agent writes templates (`### POST /accounts/{app_id}/templates/create`) and puts their ids in the env set. Send only to `subscribers` rows: one per user, written by the server from that signed-in user's own request, deleted when they unsubscribe. Give every send a stable `idempotency_key` per logical email, built from the job, the period and the item, for example `digest:<period>:<user id>`: a rerun after a crash repeats the key, and within 24 hours the repeat answers `"replayed": true` and sends nothing. The `deliveries` row stays the long-term "done" marker, since a key is forgotten after 24 hours. On `409 idempotency_key_in_progress`, retry the item on a later tick. On `429 daily_cap_exceeded`, leave the run unfinished and go on after the UTC day rolls over. The app's freestyle sends stop at 500 recipients per UTC day, counted apart from the daily cap that `### POST /accounts/{app_id}/info` shows as `daily_cap` (`## Limits`): a job that mails more than 500 people a day spreads them over several days. That cap and the loop's own code are the only bound on how often the server sends, because no `@simple_limiter` policy counts the backend. Every send is billed to the owner. There is no send history route: the `deliveries` rows are the record of what was sent, and the owner, or the owner's agent, reads them and the traffic balance (`### POST /accounts/{app_id}/info`, an owner route; the server's backend token gets the uniform `404` there). Reminders and digests in full, with `reply_to` and confirming a typed address before mailing it: `https://pam.pilely.app/recipes/email/reminders_and_digests`.

**Running a job now.** An owner-only route, `POST /api/jobs/<job>/run`, that answers only when the forwarded entity is `user:<the owner's id from the env set>` and `X-Pile-Requester-App` is the backend app's own pile uuid or the frontend app's id. It goes through the same claim.

**Outbound calls** (monitors, feeds, bots) go to `http` and `https` addresses on ports 80 and 443 only, with API tokens from the env set: box egress is locked to HTTP(S), and every other port is closed (`simple_server` → `### What a box runs`). Use a service's HTTPS API, never its raw protocol (SMTP, a database port, a TCP ping on another port); for a service with no HTTPS endpoint, call a relay that listens on 443. An uptime monitor checks a site over HTTP(S).

## Access setup

**The apps** (`https://pilely.app/README.md` → `### POST /~/apps/register`):

| App | `app_type` | `access_mode` |
| --- | --- | --- |
| The frontend | `frontend` | `public` when people sign up for reminders or digests; `private` for the owner's own dashboard |
| The backend | `backend` | `public` when people sign up; `public` or `private` for the owner's own monitor or bot |

The public route opens `/hooks` and the `app` route opens `/api` whatever the backend's mode. Only a `public` app can be bound to a custom domain (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`), so choose `public` when the hooks should live on one. Both modes are final at register.

**Groups** (`https://simple-group.pilely.app/README.md`), created and filled by the owner's agent acting on `simple_group` directly, with a token minted for `simple-group.pilely.app` itself (`pilely_fetch POST <url>` with no `--as`): no page, box or app token may change a group. `api_callers`, holding the frontend app with `subject_type: "app"` (`### POST /groups/{group_nanoid}/members/add`). The `server` group, whose only member is the backend app with `subject_type: "app"`. An `app` member of `server` admits the backend app's boxes and never a person calling through the app. Never add a user to `api_callers` or `server`.

**Tables** (`simple_db` → `### Table access: policies`): every table carries the same ready-made policy set, the body of `access/set` and the access part of `tables/create` (`<server group id>` is the `server` group's id):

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

The server lists, creates, updates (claim and event rows) and deletes through these policies; no policy names the anonymous or the authenticated group, and a box is in neither.

**Sorts**, chosen in the same `tables/create` call and with the same care as the policies (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order the server lists a table in, and no more, since each sort adds write units to every write and a copy of every row to storage. A table the loop scans by time, such as reminders by `due_at`, declares that column as a sort, so the loop lists `{"due_at": {"lte": <now>}}` in that sort and reads only what is due. `deliveries` declares `period` in place of creation order, so a run lists `{"period": <period>}` once and reads only that period's rows, however many past periods the table holds; an `eq` on a column that is not the sort reads every row, once per call. `job_runs` is read by key and `hook_events` stays short, so they keep the default.

**Env set** (`https://simple-env.pilely.app/README.md` → `### Giving a box its env`): `read_group` is `server`, `write_group` is `null` (in `simple_env`, `null` means only the owner; in `simple_db`, an API no policy names is the owner's alone, and every table here names `server` in its policies).

**Email** (`simple_email` → `### POST /accounts/create`): one account for the app, with just its `app_id`; the freestyle send needs no group. Each template (`### POST /accounts/{app_id}/templates/create`) needs a `recipient`, the one address a template send of it goes to: give the owner's own; the server's freestyle sends ignore it and go to their `to`. Leave its `send_group` empty, so no page can template-send it.

**Public routes** on the backend (`### POST /~/apps/{pile_id}/public_routes/add`):

| `path_prefix` | `access_kind` | `group_nanoid` | `methods` |
| --- | --- | --- | --- |
| `/api` | `app` | `api_callers` | `["GET", "POST"]` |
| `/hooks` | `public` | | `["POST"]`; add `ip_allow_cidrs` when every sender publishes its address ranges |

A bot with no pages needs no `/api` route and no `api_callers`.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), on `<api label>.pilely.app`: `POST /hooks/**` keyed `ip` and again keyed `all`, each well above the senders' normal volume, and `POST /api/**` keyed `user`. How to size them: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); `simple_db` calls with an app token for the backend app (`--as <api label>.pilely.app`); `simple_group`, `simple_env`, `simple_server`, `simple_limiter` and `simple_email` with a token for that service itself (no `--as`). `<api pile_id>` and `<api label>.pilely.app` are the `pile_id` and `host` the backend's register answers, `<web pile_id>` the frontend's. The example is a daily digest people sign up for, and a GitHub webhook receiver.

1. **Register the two apps**, each with its README (see Agent surface), and read the owner's user id and email (`### POST /~/me`). Keep each `pile_id` and `host`:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Repo digest"},
     "description_i18n": {"en": "A daily email of what happened in the repository"},
     "readme_md": "<the frontend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "backend",
     "title_i18n": {"en": "Repo digest API"},
     "description_i18n": {"en": "Receives repository webhooks and sends the daily digest"},
     "readme_md": "<the backend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/me --json
   ```

2. **Create the two groups** on `simple_group` directly and add each app as an `app` member:

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Repo digest server"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Repo digest API callers"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<server group id>/members/add '{"subject_type": "app", "subject_id": "<api pile_id>"}'
   pilely_fetch POST https://simple-group.pilely.app/groups/<api_callers group id>/members/add '{"subject_type": "app", "subject_id": "<web pile_id>"}'
   ```

3. **Create the database and every table** with the policy set (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`, `### POST /apps/{app_id}/tables/create`). Every table gets the same policy set, sent whole in each call:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/create --as <api label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "job_runs",
     "columns": [{"name": "job", "type": "text"}, {"name": "period", "type": "text"}, {"name": "server_id", "type": "text"},
                 {"name": "status", "type": "text"}, {"name": "expires_at_ms", "type": "integer"}],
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
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "hook_events",
     "columns": [{"name": "sender", "type": "text"}, {"name": "event_id", "type": "text"}, {"name": "payload", "type": "json"},
                 {"name": "status", "type": "text"}, {"name": "claimed_until_ms", "type": "integer"}],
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
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "deliveries",
     "columns": [{"name": "job", "type": "text"}, {"name": "period", "type": "text"}, {"name": "item", "type": "text"}],
     "sorts": ["period"],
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
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "subscribers",
     "columns": [{"name": "user_id", "type": "text"}, {"name": "email", "type": "text"}],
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

   Check in the list that every policy of every table names `server` with `{}`.

4. **Create the email account and the digest template** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`, `### POST /accounts/{app_id}/templates/create`), with the owner's email as its `recipient` and no `send_group`; keep the template's id. A template with placeholders needs every one of them in the send's `variables`; the one here has none, so the server sends `"variables": {}`:

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<api pile_id>"}' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<api pile_id>/templates/create '{
     "name": "daily digest", "subject": "Your daily repository digest",
     "html": "<p>There is news in the repository today. Open the app to read it.</p>",
     "recipient": "<the owner email>"
   }' --json
   ```

5. **Create the env set, fill it and attach `server`** (`https://simple-env.pilely.app/README.md` → `### POST /create`, `### POST /{env_id}/set`, `### POST /{env_id}/~/access/read_group/set`). The webhook secret is the owner's: they make it in the repository's webhook settings and paste the same value into the keychain window, and the agent patches it in by name without seeing it (`https://pam.pilely.app/helper_tool/pilely_secret_store`; `https://pam.pilely.app/helper_tool/pilely_fetch`, Secrets):

   ```bash
   pilely_fetch POST https://simple-env.pilely.app/create '{"name": "repo digest"}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/set '{"APP_ID": "<api pile_id>", "FRONTEND_APP_ID": "<web pile_id>", "OWNER_ID": "<user_id>", "DIGEST_TEMPLATE_ID": "<template id>"}' --json
   node .pilely/tools/pilely.ts secret_store ask <api label>.pilely.app GITHUB_WEBHOOK_SECRET "Paste the webhook secret you set in the repository's webhook settings."
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/patch '{"set": {"GITHUB_WEBHOOK_SECRET": "[[secret:<api label>.pilely.app/GITHUB_WEBHOOK_SECRET]]"}}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/~/access/read_group/set '{"group": "<server group id>"}' --json
   ```

6. **Build the server** (`https://simple-server.pilely.app/README.md` → `### POST /{app_uuid}/binary/start-build`): zip the crate of Server code with `Cargo.toml` at the zip's root and no `target/`, and send it as the multipart part `source_bundle`. `pilely_fetch` sends JSON bodies only, so send this one call with an HTTP client that carries the owner's token for `simple-server.pilely.app`, as the README's example does. Poll the build until `status` is `succeeded` (`### POST /{app_uuid}/binary/{version}`):

   ```bash
   (cd repo_digest_api && zip -r ../source.zip . -x 'target/*' '.git/*')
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

8. **Create the limiter policies**; the limits are examples:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "hooks per ip", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/hooks/**", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 600, "window_secs": 60}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "hooks, all senders", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/hooks/**", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 20000, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "user routes", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/**", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 30, "window_secs": 3600}
   }'
   ```

9. **Add the public routes** (`### POST /~/apps/{pile_id}/public_routes/add`), then register `https://<api label>.pilely.app/hooks/github` with the repository (content type JSON, the same secret), send a test event, and check its `hook_events` row:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/api", "access_kind": "app", "group_nanoid": "<api_callers group id>", "methods": ["GET", "POST"]}' --json
   pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/hooks", "access_kind": "public", "methods": ["POST"]}' --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/hook_events/records/list '{"limit": 10}' --as <api label>.pilely.app --json
   ```

10. **Build the pages** with the backend's host in the bundle, and upload the bundle to the frontend app (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    node .pilely/reference-code/npm/create-pilely-app/index.js app --services none --sign-in --app-id <web pile_id> --no-install --json
    npm --prefix app install @pilely/core@^0.4.4 @tanstack/react-query@^5
    VITE_API_HOST=<api label>.pilely.app VITE_OWNER_ID=<user_id> npm --prefix app run build
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

11. **Try it:** sign up from the pages, run the job now as the owner, and check the `deliveries` row and the email; run it again and check nothing is sent twice. With a token for another app, call an `/api` route and check `404`:

    ```bash
    pilely_fetch POST https://<api label>.pilely.app/api/jobs/digest/run --as <api label>.pilely.app
    pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/deliveries/records/list '{"limit": 20}' --as <api label>.pilely.app --json
    ```

**Later changes:** change env keys one at a time with `simple_env` → `### POST /{env_id}/patch`; every other key stays as it is. The agent patches non-secret keys itself (template ids, the owner's id, origins). For a secret, Pam has the owner save it to the keychain, and the agent patches it in by name as in step 5; it never sees the value. A running server read its env at boot, so after a patch call `### POST /{app_uuid}/server/scale` with the same `count`, `version` and `env_id` and `roll: true`; for a new version, make the same call with the new `version`. The platform adds a new server, waits for `running`, then removes an old one, one at a time. To rotate a signing secret, have the server accept both an old and a new key: patch the new secret in beside the old one under its own key name, roll the servers (`roll: true`), switch the sender, then unset the old key with a patch and roll again. Templates change in place (`### POST /accounts/{app_id}/templates/{template_nanoid}/update`). Tables only gain columns (`### POST /apps/{app_id}/tables/{table}/columns/add`). New pages are a new bundle on the frontend. Close a path with `### POST /~/apps/{pile_id}/public_routes/remove`. A limiter policy cannot be changed: disable it and create a new one. After a change of the backend's address, re-register every hook URL with its sender, unless the hooks are on a bound custom domain, and upload the bundle with the new host.

## Server code

A Rust crate, because `binary/start-build` builds one: `Cargo.toml` at the zip's root, built with `cargo build --release` (`simple_server` → `### POST /{app_uuid}/binary/start-build`). Beside the dependencies the platform's builder already holds, the webhook check adds `hmac`, `sha2` and `hex`, fetched on the first build. The working reference backend, with its env-set loader and the full box contract, is on disk at `.pilely/reference-code/example_apps/managed_server/README.md`. `Cargo.toml`:

```toml
[package]
name = "repo_digest_api"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "repo_digest_api"
path = "src/main.rs"

[dependencies]
tokio = { version = "1", features = ["full"] }
axum = "0.8"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
reqwest = { version = "0.12", default-features = false, features = ["rustls-tls", "json"] }
tracing = "0.1"
tracing-subscriber = "0.3"
hmac = "0.12"
sha2 = "0.10"
hex = "0.4"
```

`src/main.rs`: the loop beside the listener, the claim, lease and `deliveries` of the digest job, the signed hook receiver and its worker, and the sign-up and owner routes:

```rust
use std::{
    collections::HashSet,
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use axum::{
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use hmac::{Hmac, Mac};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::Sha256;

const DB: &str = "https://simple-db.pilely.app";
const ENV: &str = "https://simple-env.pilely.app";
const EMAIL: &str = "https://simple-email.pilely.app";
const TICK: Duration = Duration::from_secs(60);
const LEASE_MS: i64 = 10 * 60 * 1000;
const DAY_MS: i64 = 86_400_000;
const DIGEST_HOUR_UTC: i64 = 8;
/// Longer than any sender retries or redelivers an event for.
const HOOK_KEEP_MS: i64 = 7 * DAY_MS;

struct App {
    http: reqwest::Client,
    token: String,
    server_id: String,
    app_id: String,
    frontend_id: String,
    owner_id: String,
    digest_template: String,
    github_secret: String,
    /// Only spares this server a claim call per tick once today's run is done.
    /// It is never the guard: job_runs is.
    digest_done: Mutex<Option<String>>,
}

enum Caller {
    User(String),
    Anonymous,
}

/// A claimed run: its job_runs row, the _version of our last write, and when the lease ends.
struct Run {
    id: String,
    version: i64,
    expires_at_ms: i64,
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn day(ms: i64) -> String {
    format!("day{}", ms / DAY_MS)
}

fn answer(status: u16, body: Value) -> Response {
    (StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR), Json(body)).into_response()
}

fn refuse(status: u16, code: &str) -> Response {
    answer(status, json!({"ok": false, "code": code}))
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
            digest_template: key("DIGEST_TEMPLATE_ID"),
            github_secret: key("GITHUB_WEBHOOK_SECRET"),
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

    /// Claim: a keyed create wins the run; an expired claim is taken over.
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
        if status != 200 || row["status"] == "done" || row["expires_at_ms"].as_i64().unwrap_or(0) > now_ms() {
            return None; // it ran, or it is running on another server
        }
        // Its server died: take it over, unless another server takes it first.
        let take = json!({"if_version": row["_version"], "fields": {"server_id": self.server_id, "expires_at_ms": expires_at_ms}});
        let (status, taken) = self.db(&format!("job_runs/records/{id}/update"), take).await;
        let version = taken["record"]["_version"].as_i64()?;
        (status == 200).then_some(Run { id, version, expires_at_ms })
    }

    /// Work: renew the lease well before it ends. False: another server took the run over, so stop.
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

    /// Finish.
    async fn finish(&self, run: &Run) {
        let done = json!({"if_version": run.version, "fields": {"status": "done"}});
        self.db(&format!("job_runs/records/{}/update", run.id), done).await;
    }

    /// The daily digest: one email per subscriber, each recorded in deliveries.
    async fn run_digest(&self, period: String) {
        let done_here = self.digest_done.lock().unwrap().clone();
        if done_here.as_deref() == Some(period.as_str()) {
            return;
        }
        let Some(mut run) = self.claim("digest", &period).await else { return };
        let Some(subscribers) = self.list_all("subscribers", json!({})).await else { return };
        // Once per run, not per subscriber: a range on the period sort reads only this
        // period's rows. The keyed create and the idempotency_key stay the guards.
        let this_period = json!({"sort": {"by": "period", "dir": "asc"}, "where": {"period": period, "job": "digest"}});
        let Some(rows) = self.list_all("deliveries", this_period).await else { return };
        let delivered: HashSet<String> = rows.iter().filter_map(|r| r["item"].as_str().map(str::to_owned)).collect();
        let mut finished = true;
        for s in subscribers {
            if !self.renew(&mut run).await {
                return;
            }
            let (Some(user_id), Some(email)) = (s["user_id"].as_str(), s["email"].as_str()) else { continue };
            if delivered.contains(user_id) {
                continue;
            }
            let key = format!("digest:{period}:{user_id}");
            let send = json!({"to": [email], "template_id": self.digest_template, "variables": {}, "idempotency_key": key});
            let (status, body) = self.post(&format!("{EMAIL}/accounts/{}/send", self.app_id), send).await;
            match status {
                200 => {
                    // 409 key_exists: another server recorded it first.
                    let row = json!({"key": key, "fields": {"job": "digest", "period": period, "item": user_id}});
                    self.db("deliveries/records/create", row).await;
                }
                // daily_cap_exceeded: leave the run unfinished.
                429 => return,
                // idempotency_key_in_progress, or a failure: this item again on a later tick.
                _ => {
                    tracing::warn!(status, code = %body["code"], "digest send not made");
                    finished = false;
                }
            }
        }
        if finished {
            self.finish(&run).await;
            *self.digest_done.lock().unwrap() = Some(period);
        }
    }

    /// Received hook events: pending ones, ones a dead server left half done, and
    /// done ones past the senders' retry window, which are deleted to keep the table short.
    async fn run_hooks(&self) {
        let now = now_ms();
        let due = json!({"where": {"or": [
            {"status": "pending"},
            {"status": "working", "claimed_until_ms": {"lt": now}},
            {"status": "done", "_updated_at_ms": {"lt": now - HOOK_KEEP_MS}}
        ]}});
        let Some(events) = self.list_all("hook_events", due).await else { return };
        for event in events {
            let Some(id) = event["id"].as_str() else { continue };
            if event["status"] == "done" {
                let drop = json!({"if_version": event["_version"]});
                self.db(&format!("hook_events/records/{id}/delete"), drop).await;
                continue;
            }
            let path = format!("hook_events/records/{id}/update");
            let claim = json!({"if_version": event["_version"], "fields": {"status": "working", "claimed_until_ms": now_ms() + LEASE_MS}});
            let (status, claimed) = self.db(&path, claim).await;
            if status != 200 {
                continue; // another server has it
            }
            act_on(&event["payload"]);
            let done = json!({"if_version": claimed["record"]["_version"], "fields": {"status": "done"}});
            self.db(&path, done).await;
        }
    }
}

/// The app's own work for one event, keyed or conditional so a repeat changes nothing.
fn act_on(payload: &Value) {
    tracing::info!(event = %payload["event"], repository = %payload["repository"], "hook event");
}

/// Started with the process, beside the HTTP listener. What is due comes from
/// the clock and job_runs on every tick, never from timers held in memory.
async fn run_loop(app: Arc<App>) {
    let mut tick = tokio::time::interval(TICK);
    loop {
        tick.tick().await;
        let now = now_ms();
        if (now % DAY_MS) / 3_600_000 >= DIGEST_HOUR_UTC {
            app.run_digest(day(now)).await;
        }
        app.run_hooks().await;
    }
}

/// GitHub signs the raw body with the shared secret: X-Hub-Signature-256: sha256=<hex>.
fn signed(secret: &str, body: &[u8], header: &str) -> bool {
    let Some(sig) = header.strip_prefix("sha256=").and_then(|h| hex::decode(h).ok()) else { return false };
    let Ok(mut mac) = Hmac::<Sha256>::new_from_slice(secret.as_bytes()) else { return false };
    mac.update(body);
    mac.verify_slice(&sig).is_ok() // a constant-time compare
}

/// POST /hooks/github: check the signature, record the event once, answer at once.
async fn github_hook(State(app): State<Arc<App>>, headers: HeaderMap, body: Bytes) -> Response {
    let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
    if !signed(&app.github_secret, &body, header("x-hub-signature-256")) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let delivery = header("x-github-delivery");
    if delivery.is_empty() || delivery.len() > 100 || !delivery.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let event: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
    // Only what the work needs: a row's fields are capped at 16 KB.
    let payload = json!({"event": header("x-github-event"), "action": event["action"], "repository": event["repository"]["full_name"]});
    let row = json!({"key": format!("github:{delivery}"), "fields": {"sender": "github", "event_id": delivery, "payload": payload, "status": "pending"}});
    match app.db("hook_events/records/create", row).await.0 {
        // 409 key_exists: a retry of an event already recorded.
        200 | 409 => StatusCode::OK.into_response(),
        // Not recorded: the sender retries later.
        _ => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}

#[derive(Deserialize)]
struct Subscribe {
    email: String,
}

/// Signed in: one subscribers row per user, keyed on the user's id.
async fn subscribe(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<Subscribe>) -> Response {
    let user_id = match app.signed_in(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let email = req.email.trim();
    let domain_ok = email.split('@').nth(1).is_some_and(|d| d.contains('.'));
    if email.len() > 254 || !email.is_ascii() || email.matches('@').count() != 1 || !domain_ok || email.contains(char::is_whitespace) {
        return refuse(400, "bad_email");
    }
    let row = json!({"key": user_id, "fields": {"user_id": user_id, "email": email}});
    match app.db("subscribers/records/create", row).await {
        (200, _) => answer(200, json!({"subscribed": true})),
        (409, existing) => {
            let id = existing["id"].as_str().unwrap_or_default();
            match app.db(&format!("subscribers/records/{id}/update"), json!({"fields": {"email": email}})).await.0 {
                200 => answer(200, json!({"subscribed": true})),
                _ => refuse(503, "unavailable"),
            }
        }
        _ => refuse(503, "unavailable"),
    }
}

/// Signed in: deletes the caller's subscribers row; no mail goes to them after.
async fn unsubscribe(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let user_id = match app.signed_in(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let Some(rows) = app.list_all("subscribers", json!({"eq": {"user_id": user_id}})).await else {
        return refuse(503, "unavailable");
    };
    for r in rows {
        if let Some(id) = r["id"].as_str() {
            app.db(&format!("subscribers/records/{id}/delete"), json!({})).await;
        }
    }
    answer(200, json!({"subscribed": false}))
}

/// The owner only: run today's digest now, through the same claim.
async fn run_digest_now(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    match app.signed_in(&headers) {
        Ok(id) if id == app.owner_id => {}
        Ok(_) => return StatusCode::NOT_FOUND.into_response(),
        Err(refused) => return refused,
    }
    let period = day(now_ms());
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
        .route("/api/unsubscribe", post(unsubscribe))
        .route("/api/jobs/digest/run", post(run_digest_now))
        .route("/hooks/github", post(github_hook))
        .with_state(app);
    let port = std::env::var("PORT").expect("PORT is not set");
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await.expect("cannot bind PORT");
    axum::serve(listener, router).await.expect("the server stopped");
}
```

Bind `0.0.0.0`, never `127.0.0.1`. Log job names and statuses, never a secret, an address or a payload. A job that runs every missed period (reminders) claims each due period in a loop on every tick instead of only today's; a job that scans a time-sorted table lists `{"due_at": {"lte": <now>}}` in that sort.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). No `@pilely` hook covers a backend app's own routes, so the pages call the backend with `window.pilely.fetch`, wrapped in TanStack's mutations, after `ready`:

```tsx
import { useState } from "react";
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import { useMutation } from "@tanstack/react-query";

const API = `https://${import.meta.env.VITE_API_HOST as string}`;
const OWNER_ID = import.meta.env.VITE_OWNER_ID as string;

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

export function DigestSignup() {
  const { ready, user, signIn } = usePilelyAuth();
  const [email, setEmail] = useState("");
  const subscribe = useMutation({ mutationFn: () => api<{ subscribed: boolean }>("/api/subscribe", { email }) });
  const unsubscribe = useMutation({ mutationFn: () => api<{ subscribed: boolean }>("/api/unsubscribe") });
  const runNow = useMutation({ mutationFn: () => api<{ started: boolean }>("/api/jobs/digest/run") });

  return (
    <main>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely to get the daily digest</button>
      </SignedOut>
      <SignedIn>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        <button disabled={!ready || subscribe.isPending} onClick={() => subscribe.mutate()}>Send me the digest</button>
        <button disabled={!ready || unsubscribe.isPending} onClick={() => unsubscribe.mutate()}>Stop the digest</button>
        {subscribe.data?.subscribed && <p>Subscribed. The digest goes out every day at 08:00 UTC.</p>}
        {(subscribe.error ?? unsubscribe.error) && <p>That did not work. Try again in a minute.</p>}
        {user?.id === OWNER_ID && (
          <button disabled={runNow.isPending} onClick={() => runNow.mutate()}>Run today's digest now</button>
        )}
      </SignedIn>
    </main>
  );
}
```

The owner's button is a convenience: the server checks the owner's id on the route itself. Mock mode (`https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`) has no fake of your server: a call to the backend's host throws `no mock for <host> <path>`. Try the loop and the hook with `PORT=8080 cargo run` against a test env set, and `curl` sending the two `X-Pile-Requester-*` headers yourself, or a signed test payload to `/hooks/github`.

## Security pitfalls

- **Check every hook's signature before using anything in it.** Anyone can call `/hooks`.
- **Refuse old timestamps and repeated event ids.**
- **The server never receives the sender's `Authorization` header.** Every other header the sender sends arrives, its signature header included. For a sender that authenticates only with `Authorization`, put a long random secret in the hook path and compare it.
- **Open `/hooks` to everyone on `POST` only, and `/api` only to `api_callers`.** Never add a `public` route on `/` or on `/api`.
- **Put every path the pages call under `/api`.** Elsewhere root drops the page's token, the server sees a signed-out caller and answers `401`, and `client.js` clears a signed-in user's token and runs the sign-in again.
- **Check the owner's id on every owner route**, from `X-Pile-Requester-Entity` (`user:<the owner's id>`). The `/api` route keeps other apps' tokens out, but this app's own token is never decided by a route, and on a `public` backend anyone signed in can mint one.
- **Take the user id only from the forwarded identity**, never from a body, a query or a hook payload.
- **Email only `subscribers` rows, and leave every template's `send_group` empty.** Never an address from a payload, a query or a form: the freestyle send mails any address the server names, and the server's code is the only check on it.
- **Send templates, never inline HTML built from fetched or received content.**
- **Every running server runs the loop.** Claim every run with a keyed create, and record every send or post in `deliveries`.
- **The loop pays for what it reads on every tick.** A `where` list reads the rows it walks, so keep `hook_events` short (the worker deletes `done` events older than the senders' retry window), give a time-scanned table its sort, and list a period's `deliveries` once per run in its `period` sort, never once per item: `deliveries` is never pruned, so a per-item `eq` reads the whole table for every subscriber.
- **Keep secrets in the env set only**, never in tables, logs, pages or `README.md`.
- **Never add a user to the `server` group or `api_callers`.** A member of `server` reads every secret and every row.
- **In `simple_env`, a `null` group means only the owner; in `simple_db`, an API no policy names is the owner's alone,** and the authenticated group (its id from `POST https://simple-group.pilely.app/groups/authenticated`) is every signed-in user. Set each on purpose.
- **When the last server stops, jobs stop and hooks fail.** A crashed server is replaced, but only 3 times in an hour. After every rollout and whenever jobs look late, watch `rollout.state` on `### POST /{app_uuid}/status` for `degraded`, not only `has_target`. On `degraded`, fix the build and call `server/scale` again.
- **Lists longer than 100 rows:** use `eq` filters or follow the cursor.
- **Signing in takes only an email.** People sign in with "Login with Pilely" and a one-time code sent to their email, with no password. Hooks and the loop need no sign-in. A sign-up form for people with no account is a public route that takes it signed out (`https://pam.pilely.app/recipes/server/signed_out_counters`).
- **If the owner's balance runs out, jobs and hooks stop working**, and no crashed server is replaced (`rollout.state: "blocked"`) until the owner tops up. Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Everything here is charged to the owner, whoever causes it, a sender's webhook included (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages and the live `price` object, never from memory:

- **The server, always on:** every running server, every hour it runs, at the server-hour price, whether or not a job is due; builds by the minute; logs by the GB; the server's share of the server network's traffic record; and its own internet traffic, such as feeds and APIs it fetches (`https://pam.pilely.app/pricing/service_cost`, Servers). The live price is the `price` object on `status`, `server/add` and `server/scale` (`simple_server` → `## Response format`, `### What it costs`). Starting a server or a build needs a balance of at least 10 server-hours.
- **The loop's reads and writes:** every tick's lists and claims, and every claim, delivery and event row, at the `@simple_db` row plus its units (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units). A shorter tick or more servers means more calls.
- **Email:** one email per recipient at the `@simple_email` row, for every reminder and digest; a replayed send is not billed again (`https://pam.pilely.app/pricing/service_cost`, Per service).
- **Hooks and pages:** each hook call and each page call the backend answers, as app traffic, and the frontend's files from the public CDN (`https://pam.pilely.app/pricing/traffic`, Prices).
- **The env set:** each read at boot and each owner call, at the `@simple_env` row.
- **Storage:** the rows by their billed size, the source zips and built binaries, and the env set (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter policies and the calls they refuse (`https://pam.pilely.app/pricing/traffic`, What counts and what does not).

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

Each app has its own `README.md`, sent as `readme_md` with its registration and replaced with `update_readme` whenever it changes, and served at `https://<label>.pilely.app/README.md`. On a `private` app only the owner's token reads it. The frontend's says what the app is and that its API is the backend's `README.md`. The backend's covers:

- What the app is, and every job: its name, its schedule in UTC, what it reads and what it sends or posts.
- The app's id and address.
- Every route: the user routes under `/api`, called with an app token for the frontend app or for this app, the owner-only `POST /api/jobs/<job>/run`, and each `/hooks/<sender>` with the sender it expects and how to register it there. Env keys by name only, never values.
- Every table: columns with types and meaning, which job writes it, and the claim rule.
- Every email template: id, purpose and variables.
- How the owner's agent operates the app: run a job now, read `job_runs`, `hook_events` and `deliveries` with an app token for this app, and roll the servers with `server/scale`.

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