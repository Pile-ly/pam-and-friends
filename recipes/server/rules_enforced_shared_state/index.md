# Rules-enforced shared state

Users act through the app's own server, the only writer, so hard rules hold: capacity limits, one per user, authors editing their own entries only within rules (some fields, before a deadline), hidden answers, turn order. Two apps: a frontend app with the pages, and a backend app whose `simple_server` server, on one box or several, answers the read and action routes and decides each rule with a conditional write on `simple_db` tables only the server writes (through a group holding the backend app).

## What it fits

Appointment booking with live slots, table or room reservations, class sign-up with real capacity, inventory and limited stock, coupon or ticket caps, auctions and sealed bids, an auto-graded quiz with a hidden answer key, a secret santa or random draw, a turn-based game, a leaderboard with validated scores, eligibility-checked votes, referral points, and listings their authors edit only within rules.

Authors editing and deleting their own rows with no other rule need no server: `simple_db` enforces it (`https://pam.pilely.app/recipes/data_and_access_control/open_board`). When an app needs a server at all: `https://pam.pilely.app/recipes/server`.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend app at `https://<label>.pilely.app` (or a custom domain bound to it) | The pages | Anyone | The owner's agent, with `bundle/start` and `bundle/commit` |
| The server: the backend app's `simple_server` boxes answering on `https://<api label>.pilely.app` (or a custom domain bound to it) | The read, action and admin routes, all under `/api`; no rule state between requests | Anyone (reads), signed-in users (actions), the owner (admin) | The owner's agent, by building and launching a new version |
| Public `simple_db` tables, in the backend app's database | What everyone may see: slots and whether taken, stock left, the highest bid, questions, the leaderboard | The server, for the pages; anyone's agent, through the backend app | The server |
| Hidden `simple_db` tables, in the backend app's database | Everything else: who booked, contact details, answer keys, sealed bids, pairings, each user's submissions | The server | The server |
| A `simple_env` set | Settings that change without a rebuild: opening hours, capacities, the owner's user id, the frontend app's id and the backend app's own id | The server, at boot | The owner |
| `simple_group` | `api_callers` (one `app` member: the frontend app), and the `server` group for the tables and the env set, whose only member is the backend app | | The owner's agent |
| `simple_limiter` | Limits on the read and action routes, on public-table reads, and a bot check on the action a bot would hammer | | |
| `simple_email` (optional) | Confirmations, from `<api label>@pilely-app-email.com` | | The server (freestyle sends, with its backend token) |

**The server.** Its binary listens on `PORT` (`8080`) and answers `GET /healthz` with a `2xx` (`https://simple-server.pilely.app/README.md` → `### What a box runs`). It calls `simple_db`, `simple_env` and `simple_email` with `PILELY_BACKEND_TOKEN`: there it is the backend app acting as itself, never the owner, and it reaches each table and the env set only because the `server` group, which holds the backend app as an `app` member, guards it (`### The box's backend token`). It reads its env set once at boot from `SIMPLE_ENV_ID` (``### The box's env set — `SIMPLE_ENV_ID` ``). Its email needs no group: the freestyle send admits the backend app on its own account and no one else (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/send`).

**How the pages call the server.** The pages load `https://pilely.app/~/client.js` and call the backend's host, put in the bundle at build time, with `window.pilely.fetch` (`https://pam.pilely.app/specs/frontend_apps` → `### The browser runtime`). The token the page sends is another app's token on the backend's host, so root admits it only on a path covered by an `app` public route whose group holds the frontend app (`https://pam.pilely.app/specs/backend_apps` → `### What a backend app is for`, item 2). The backend has one, `/api`, admitting `api_callers`, and root answers the page's CORS preflight there (`### Forwarding to backend apps`, item 7). A signed-out visitor is admitted too: the frontend is `public`, so `client.js` minted it an anonymous token at boot (`### The browser runtime`, item 5), and the server receives `X-Pile-Requester-Entity: anonymous` with `X-Pile-Requester-App` naming the frontend app (`### Forwarding to backend apps`, item 3). This is the shape of `https://pam.pilely.app/recipes/server/two_frontends_one_backend`, with one frontend.

**Reading.** The pages cannot read the backend app's tables themselves: a `simple_db` table answers only calls made through its own app (`https://simple-db.pilely.app/README.md` → `## Auth`), and a page holds the frontend app's token. The tables cannot move to the frontend app either, because the server, which writes them, reaches only the backend app's tables. So every page read is a server route:

- **Public reads** (`GET /api/slots`, `GET /api/leaderboard`): the server lists or gets the public table and answers the rows, signed in or signed out. Answer only the columns the page shows; a public table holds nothing secret anyway.
- **The caller's own hidden data** (my booking, my match, my score): `GET /api/me/...`, for a signed-in caller only, answering only the caller's rows.

Pages never see hidden tables. An agent may also read the public tables directly with an app token for the backend app, since they are open to readers.

**Acting.** A page POSTs an action (`/api/book`, `/api/bid`, `/api/answer`) to the backend with `window.pilely.fetch`. The server:

1. Takes the caller from the forwarded identity (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 3). It acts only for `X-Pile-Requester-Entity: user:<id>` with `X-Pile-Requester-App` set to the backend app's own pile uuid (this app's own token, for example a user's agent) or the frontend app's id, and refuses `anonymous`, an `app:` entity, and every other app id.
2. Validates the request, using the server clock for every deadline.
3. Decides the rule and writes the rows as below (`simple_db` → `### POST /apps/{app_id}/tables/{table}/records/create` and `### POST /apps/{app_id}/tables/{table}/records/{record_id}/update`), then answers with the result. The page shows that answer instead of reading again.

**Who did what.** Every row the server writes carries the backend app's own pile uuid as `_submitter_user_id` and an empty `_submitter_handle`, because its backend token is the backend app acting as itself (`simple_db` → `### Submitter fields on every record`). Store the acting user's id and handle in your own columns (`user_id` in hidden tables, `handle` in public ones) and check them for "edit or delete your own". The forwarded identity carries no handle: take it from the page and keep it only after `https://simple-group.pilely.app/README.md` → `### POST /users/lookup` turns it into the caller's own user id.

**Deciding a rule.** Each rule lives on one row the server writes conditionally, its guard row: the slot (`booked`, `capacity`), the item (`stock_left`), the auction (`highest_bid`, `closes_at_ms`), the game (`turn`). For each rule-checked action:

1. Read the guard row with `records/{record_id}/get` and `{"consistent": true}` (`simple_db` → `### POST /apps/{app_id}/tables/{table}/records/{record_id}/get`).
2. Decide from what it read and the server clock.
3. Write the guard row with `records/{record_id}/update` and `"if_version"` set to the `_version` it read (`simple_db` → `### Compare-and-set loop`). Where the first one takes it (a single seat, a username, a pairing), claim with `"if": {"holder": null}` instead (`### Claim a slot`).
4. On `409 version_conflict`, someone else acted in between and nothing changed: go back to step 1, a few rounds at most, then answer "try again". On `409 condition_failed` from a claim, it is taken: say so.
5. Only after the guard write answers `200`, write the rows that follow from it (the `bookings` row, the bid in `bids`). If one of them fails, undo the guard with another conditional update, or an `inc` back, before answering the error.

"One per user" is a keyed create: create the user's row with `"key"` set to the user's id, or to `<slot id>:<user id>` for one per user per slot (`### Create once per external event`). `409 key_exists` means they already have one, and a retried action never makes a second. Counts nobody caps (likes, referral points) use `inc` (`### Counter`).

**Many boxes.** The server holds no rule state between requests, so any number of boxes may answer the routes at once, and a roll that runs two side by side breaks no rule. Never decide from a `records/list` or from a copy held in memory: a list is not strongly consistent, and another box may have written since. Two boxes keep the app answering while one is replaced (`simple_server` → `### POST /{app_uuid}/server/scale`).

**Owner operations** (run the draw, open next week's slots, cancel a booking, close the auction) are admin routes under `/api/admin` on the same server that act only when the caller's user id is the owner's. The owner's agent calls them with an app token for the backend app: `pilely_fetch POST <url> --as <api host>` (`https://pilely.app/README.md` → `### POST /~/mint/app_id_token`). An admin page in the frontend calls them like any other route.

**Confirmations (optional).** The server sends them from the backend app's email account with the freestyle send, `POST https://simple-email.pilely.app/accounts/<backend app id>/send` and its backend token (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/send` and `### A backend's send is the app's own, never the owner's`): 1 to 50 addresses in `to`, a template and its variables, and an `idempotency_key` tied to the action's row, for example `booking:<row id>`, so a retried action never emails twice. No group is involved, and every other caller, the owner included, gets the `404`. Ask the user for the address and keep it in a hidden table. The app's freestyle sends stop at 500 recipients per UTC day (`429 daily_cap_exceeded`); that cap and the server's own code (one confirmation per action) are the only bound on how often it sends, because no `@simple_limiter` policy counts the backend: the limits on the action routes are what cap the confirmations. Every send is billed to the owner. The whole pattern, with its code: `https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`.

**Server down.** With no live box the backend's host answers `503 pile_offline` (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 1). Every read goes through the server, so the pages load but show nothing: show "unavailable right now".

## Access setup

**The apps** (`https://pilely.app/README.md` → `### POST /~/apps/register`):

| App | `app_type` | `access_mode` | Why |
| --- | --- | --- | --- |
| The frontend | `frontend` | `public` | The pages open signed out, and its anonymous token carries signed-out reads to `/api`. |
| The backend | `backend` | `public` | Only a `public` app can be bound to a custom domain (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`); the `/api` route and the server's checks decide who may do what. |

Both modes are final at register (`https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`).

**Groups** (`https://simple-group.pilely.app/README.md` → `### POST /groups/create`, `### POST /groups/{group_nanoid}/members/add`): `api_callers`, holding the frontend app as `subject_type: "app"`; and `server`, whose only member is the backend app (`subject_type: "app"`, the backend app's pile uuid). The owner's agent creates and fills both acting on `simple_group` directly, with a token minted for `simple-group.pilely.app` itself (`pilely_fetch POST <url>` with no `--as`): no page, box or app token may change a group. In `server`, the `app` member admits the backend app's boxes and never a person calling through the app, so a table it guards is the owner's and the server's alone. Never add a person to either group and never grant anyone a permission on `server`.

**Tables** (`https://simple-db.pilely.app/README.md` → `### Table access: policies`), all in the backend app's database:

| Table | Who lists, reads and downloads | Who creates, updates, deletes and uploads |
| --- | --- | --- |
| Each public table (`slots`, `items`, `questions`, `leaderboard`, ...) | The server, and anyone through the backend app, signed out or signed in | The server |
| Each hidden table (`bookings`, `answer_keys`, `bids`, `pairings`, `contacts`, ...) | The server | The server |

The ready-made policy sets, each the body of `access/set` and the access part of `tables/create` (`<server group id>` is the `server` group's id; `<anonymous group id>` and `<authenticated group id>` are the two platform-wide groups every app shares, each id the `group_nanoid` that `POST https://simple-group.pilely.app/groups/anonymous` and `POST https://simple-group.pilely.app/groups/authenticated` answer, free; a box is in neither). Each public table:

```json
{ "policies": {
    "records/list":       [ {"group": "<server group id>", "rows": {}}, {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "records/get":        [ {"group": "<server group id>", "rows": {}}, {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "files/download":     [ {"group": "<server group id>", "rows": {}}, {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "records/create":     [ {"group": "<server group id>", "rows": {}} ],
    "records/update":     [ {"group": "<server group id>", "rows": {}} ],
    "records/delete":     [ {"group": "<server group id>", "rows": {}} ],
    "files/upload/start": [ {"group": "<server group id>", "rows": {}} ] },
  "deny_group": null }
```

Each hidden table:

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

Never put the anonymous or the authenticated group on a write key or on a hidden table: that lets people write or read it without the server.

**Sorts**, chosen in the same `tables/create` call and with the same care as the policies (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order the pages list a table in, and no more, since each sort adds write units to every write and a copy of every row to storage. A public table gets the order its pages show (`starts_at` for slots, `score` for a leaderboard, read descending), declared here rather than sorted in the page or the server; a hidden table the server only reads by id or by an `eq` filter keeps the default.

**The env set** (`https://simple-env.pilely.app/README.md` → `### Giving a box its env`): `APP_ID` (the backend app's own pile uuid), `FRONTEND_APP_ID`, `OWNER_ID` and any settings. Its `read_group` is `server`. Leave its `write_group` `null`: in `simple_env`, a `null` group means nobody but the owner. In `simple_db` there is no `null` group to set: an API a table's policies leave out is the owner's alone. Set each on purpose.

**Server routes:** `GET /healthz`; `GET /api/...` public reads for anyone; `POST /api/...` actions for signed-in users; `GET /api/me/...` for the caller's own hidden data; `POST /api/admin/...` for the owner only.

**Public route** on the backend (`### POST /~/apps/{pile_id}/public_routes/add`): `path_prefix: "/api"`, `access_kind: "app"`, `group_nanoid` set to `api_callers`, `methods: ["GET", "POST"]`. No other route. The preflight is `OPTIONS`, which root answers itself.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`):

- On `<api label>.pilely.app`: on `POST /api/**`, one policy keyed `user` and one keyed `ip`, each above one person's honest use. Add a tighter `user` policy on the action a bot would hammer, such as `POST /api/book`, and a challenge policy on it (`https://simple-limiter.pilely.app/README.md` → `### POST /challenge_policies/create`), so every call to it carries a solved bot check: the page gets and solves one with `getChallenge()` and `solveChallenge()` from `@pilely/simple-limiter` and sends the answer as `X-Pilely-Challenge`. On `GET /api/**`, one policy keyed `ip`, above what one person browsing uses: `user` never counts signed-out readers (`### Who is counted`).
- On `simple-db.pilely.app`: one policy on `records/list` and one on `records/*/get` for the public tables, keyed `ip` (`### Limiting a simple_db table`), for agents reading them directly. The backend app's own server is never counted.

How to size them: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`; the bot check in full: `https://pam.pilely.app/recipes/abuse_protection/bot_check_on_public_writes`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); `simple_db` calls with an app token for the backend app (`--as <api label>.pilely.app`); `simple_group`, `simple_env`, `simple_server`, `simple_limiter` and `simple_email` with a token for that service itself (no `--as`). `<api pile_id>` and `<api label>.pilely.app` are the `pile_id` and `host` the backend's register answers, `<web pile_id>` and `<label>.pilely.app` the frontend's. The example is appointment booking: a public `slots` table and a hidden `bookings` table.

1. **Register the two apps**, each with its README (see Agent surface). Keep each `pile_id` and `host`:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Book a session"},
     "description_i18n": {"en": "Pick a free slot and book it"},
     "readme_md": "<the frontend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "backend",
     "title_i18n": {"en": "Bookings API"},
     "description_i18n": {"en": "Slots and bookings, one seat per person"},
     "readme_md": "<the backend README.md, see Agent surface>"
   }' --json
   ```

2. **Read the owner's user id** (`### POST /~/me`: `user_id`):

   ```bash
   pilely_fetch POST https://pilely.app/~/me --json
   ```

3. **Create the two groups** on `simple_group` directly, add each app as an `app` member, and read the two platform-wide ids (keep each `group_nanoid`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Bookings server"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Bookings API callers"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<server group id>/members/add '{"subject_type": "app", "subject_id": "<api pile_id>"}'
   pilely_fetch POST https://simple-group.pilely.app/groups/<api_callers group id>/members/add '{"subject_type": "app", "subject_id": "<web pile_id>"}'
   pilely_fetch POST https://simple-group.pilely.app/groups/anonymous --json
   pilely_fetch POST https://simple-group.pilely.app/groups/authenticated --json
   ```

4. **Create the backend app's database and its tables** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`, `### POST /apps/{app_id}/tables/create`), each with its policy set and sorts in the same call:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/create --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "slots",
     "columns": [{"name": "title", "type": "text"}, {"name": "starts_at", "type": "integer"},
                 {"name": "capacity", "type": "integer"}, {"name": "booked", "type": "integer"}],
     "policies": {
       "records/list":       [{"group": "<server group id>", "rows": {}}, {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/get":        [{"group": "<server group id>", "rows": {}}, {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "files/download":     [{"group": "<server group id>", "rows": {}}, {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/create":     [{"group": "<server group id>", "rows": {}}],
       "records/update":     [{"group": "<server group id>", "rows": {}}],
       "records/delete":     [{"group": "<server group id>", "rows": {}}],
       "files/upload/start": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["starts_at"]
   }' --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "bookings",
     "columns": [{"name": "slot_id", "type": "text"}, {"name": "user_id", "type": "text"}],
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
   ```

5. **Check the tables** (`### POST /apps/{app_id}/tables/list`): every write key names only `server`, and every policy of `bookings` names only `server`:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/list '{"limit": 100}' --as <api label>.pilely.app --json
   ```

6. **Create the env set, fill it and attach `server` as its `read_group`** (`https://simple-env.pilely.app/README.md` → `### POST /create`, `### POST /{env_id}/set`, `### POST /{env_id}/~/access/read_group/set`); keep its `id`:

   ```bash
   pilely_fetch POST https://simple-env.pilely.app/create '{"name": "bookings"}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/set '{"APP_ID": "<api pile_id>", "FRONTEND_APP_ID": "<web pile_id>", "OWNER_ID": "<user_id>"}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/~/access/read_group/set '{"group": "<server group id>"}' --json
   ```

7. **Optionally, the confirmation email account** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`, `### POST /accounts/{app_id}/templates/create`): the account with just the backend's `app_id`, and a template whose required `recipient` is the owner's own address (the freestyle send ignores it) and whose `send_group` is left out, so no page can template-send it. Put the template's id in the env set (`### POST /{env_id}/patch`):

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<api pile_id>"}' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<api pile_id>/templates/create '{
     "name": "booking confirmed", "subject": "Your booking is confirmed",
     "html": "<p>Your session is booked. See you there.</p>", "recipient": "<the owner email>"
   }' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/patch '{"set": {"CONFIRM_TEMPLATE_ID": "<template id>"}}' --json
   ```

8. **Build the server** (`https://simple-server.pilely.app/README.md` → `### POST /{app_uuid}/binary/start-build`): zip the crate of Server code with `Cargo.toml` at the zip's root and no `target/`, and send it as the multipart part `source_bundle`. `pilely_fetch` sends JSON bodies only, so send this one call with an HTTP client that carries the owner's token for `simple-server.pilely.app`, as the README's example does. Then poll the build until `status` is `succeeded`; on `compile_failed`, read its logs (`### POST /{app_uuid}/binary/{version}/logs`):

   ```bash
   (cd bookings_api && zip -r ../source.zip . -x 'target/*' '.git/*')
   curl -X POST https://simple-server.pilely.app/<api pile_id>/binary/start-build \
     -H "Authorization: Bearer <the owner's token for simple-server>" -H "Accept: application/json" \
     -F "source_bundle=@source.zip"
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/binary/<version> --json
   ```

9. **Run the boxes** with the env set (`### POST /{app_uuid}/server/scale`: `count: 2`, or `count: 1` with no spare), then poll `status` until `rollout.state` is `steady`. Both answers carry the live `price` object: read its `line` to the owner. If a box stops at boot, read its logs (`### POST /{app_uuid}/server/{server_id}/logs`, the id from `### POST /{app_uuid}/server/list`) and recheck step 6:

   ```bash
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/server/scale '{"count": 2, "version": <version>, "env_id": "<env_id>"}' --json
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/status --json
   ```

10. **Add the public route** (`### POST /~/apps/{pile_id}/public_routes/add`):

    ```bash
    pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/api", "access_kind": "app", "group_nanoid": "<api_callers group id>", "methods": ["GET", "POST"]}' --json
    ```

11. **Create the limiter and challenge policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`, `### POST /challenge_policies/create`), one call per policy; the limits are examples:

    ```bash
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "actions per user", "host": "<api label>.pilely.app",
      "method": "POST", "path": "/api/**", "key": "user",
      "strategy": {"type": "fixed_window", "limit": 60, "window_secs": 3600}
    }'
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "actions per ip", "host": "<api label>.pilely.app",
      "method": "POST", "path": "/api/**", "key": "ip",
      "strategy": {"type": "fixed_window", "limit": 120, "window_secs": 3600}
    }'
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "bookings per user", "host": "<api label>.pilely.app",
      "method": "POST", "path": "/api/book", "key": "user",
      "strategy": {"type": "fixed_window", "limit": 10, "window_secs": 86400}
    }'
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "reads per ip", "host": "<api label>.pilely.app",
      "method": "GET", "path": "/api/**", "key": "ip",
      "strategy": {"type": "fixed_window", "limit": 300, "window_secs": 60}
    }'
    pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
      "name": "booking bot check", "host": "<api label>.pilely.app",
      "method": "POST", "path": "/api/book"
    }'
    ```

    The same shape makes the `simple-db.pilely.app` pair, with `"app_id": "<api pile_id>"` and the paths `/apps/<api pile_id>/tables/slots/records/list` and `/apps/<api pile_id>/tables/slots/records/*/get`, keyed `ip`.

12. **Build the pages** with the backend's host in the bundle, install the packages at ranges the registry resolves, and upload the bundle to the frontend app (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    node .pilely/reference-code/npm/create-pilely-app/index.js app --services none --sign-in --app-id <web pile_id> --no-install --json
    npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-limiter@^0.5.0 @tanstack/react-query@^5
    VITE_API_HOST=<api label>.pilely.app npm --prefix app run build
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

13. **Open the first slots** through the admin route, with an app token for the backend app:

    ```bash
    pilely_fetch POST https://<api label>.pilely.app/api/admin/slots '{"title": "Monday 10:00", "starts_at": 1799056800000, "capacity": 4}' --as <api label>.pilely.app
    ```

14. **Try it** in a browser: read the slots signed out, book signed in, race two accounts for the last seat and check only one wins, and book the same slot twice and check `409 already_booked`. With a token for another app, call `/api/book` and check `404`.

**Later changes:**

- **New version or changed env set:** call `### POST /{app_uuid}/server/scale` with the same `count`, the new `version` and the `env_id`; for changed values in the same env set, send the same `version` and `roll: true`, because a running box read its env at boot. The platform adds a new box, waits for `running`, then removes an old one, so the app keeps answering. Wait until `### POST /{app_uuid}/status` shows `rollout.state: "steady"`.
- **New pages:** a new bundle (`bundle/start`, the `PUT`s, `bundle/commit`) on the frontend; the backend is untouched.
- **Box health:** a `crashed` box is replaced by itself. Check `### POST /{app_uuid}/status` after every deploy and whenever the app stops answering. If `rollout.state` is `degraded`, the build keeps crashing: fix it and call `server/scale` again.
- **Access:** `### POST /apps/{app_id}/tables/{table}/access/set` replaces the `policies` and the `deny_group` whole on every call, so send the table's whole policy set every time. Add columns with `### POST /apps/{app_id}/tables/{table}/columns/add`, then ship a build that uses them. Tables cannot be renamed or dropped, so choose names with care.
- **Limits:** a limiter or challenge policy cannot be changed: create the new one, then disable the old one (`### POST /policies/{policy_id}/disable`).
- **New backend address:** claiming a custom subdomain turns the old nanoid host into a `301` to the new one, which a caller of the API gets instead of the app, and changing or releasing the subdomain kills the old subdomain host at once, with no redirect (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`): upload the bundle with the new host, or bind a custom domain to the backend for an address that never changes.

## Server code

A Rust crate, because `binary/start-build` builds one: `Cargo.toml` at the zip's root, built with `cargo build --release` (`simple_server` → `### POST /{app_uuid}/binary/start-build`). It needs nothing beyond the dependencies the platform's builder already holds. The working reference backend, with its env-set loader and the full box contract, is on disk at `.pilely/reference-code/example_apps/managed_server/README.md`. `Cargo.toml`:

```toml
[package]
name = "bookings_api"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "bookings_api"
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

`src/main.rs`: the env set read at boot, the caller check, a public read, the booking with its compare-and-set guard and keyed booking row, the caller's own bookings, and one owner route:

```rust
use std::{sync::Arc, time::{SystemTime, UNIX_EPOCH}};

use axum::{
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};

const DB: &str = "https://simple-db.pilely.app";
const ENV: &str = "https://simple-env.pilely.app";

struct App {
    http: reqwest::Client,
    token: String,
    app_id: String,
    frontend_id: String,
    owner_id: String,
}

enum Caller {
    User(String),
    Anonymous,
}

impl App {
    /// Reads the env set once, at boot. A box that cannot read it exits
    /// instead of serving without its settings.
    async fn boot() -> App {
        let token = std::env::var("PILELY_BACKEND_TOKEN").expect("PILELY_BACKEND_TOKEN is not set");
        let env_id = std::env::var("SIMPLE_ENV_ID").expect("SIMPLE_ENV_ID is not set");
        let http = reqwest::Client::new();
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
        App { app_id: key("APP_ID"), frontend_id: key("FRONTEND_APP_ID"), owner_id: key("OWNER_ID"), http, token }
    }

    /// One `simple_db` call on this app's own database, with the backend token.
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

    /// Who is calling, from the two headers root stamps. Only this app's own
    /// token and the frontend app's are served; any other app gets the 404.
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
}

fn answer(status: u16, body: Value) -> Response {
    (StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR), Json(body)).into_response()
}

fn refuse(status: u16, code: &str) -> Response {
    answer(status, json!({"ok": false, "code": code}))
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn is_record_id(id: &str) -> bool {
    id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

#[derive(Deserialize)]
struct Page {
    cursor: Option<String>,
}

/// Public read: the open slots, soonest first, signed in or signed out. The
/// cursor goes back to the page instead of the server reading the whole table.
async fn slots(State(app): State<Arc<App>>, headers: HeaderMap, Query(page): Query<Page>) -> Response {
    if let Err(refused) = app.caller(&headers) {
        return refused;
    }
    let mut list = json!({
        "limit": 50,
        "sort": {"by": "starts_at", "dir": "asc"},
        "where": {"starts_at": {"gt": now_ms()}},
    });
    if let Some(cursor) = page.cursor {
        list["cursor"] = json!(cursor);
    }
    let (status, body) = app.db("slots/records/list", list).await;
    if status != 200 {
        return refuse(503, "unavailable");
    }
    let slots: Vec<Value> = body["records"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|s| {
            let left = s["capacity"].as_i64().unwrap_or(0) - s["booked"].as_i64().unwrap_or(0);
            json!({"id": s["id"], "title": s["title"], "starts_at": s["starts_at"], "left": left})
        })
        .collect();
    answer(200, json!({"slots": slots, "next_cursor": body["next_cursor"]}))
}

#[derive(Deserialize)]
struct BookRequest {
    slot_id: String,
}

/// Takes one seat of a slot for the signed-in caller, at most one per user per slot.
async fn book(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<BookRequest>) -> Response {
    let user_id = match app.signed_in(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    if !is_record_id(&req.slot_id) {
        return refuse(400, "bad_slot");
    }
    let slot_path = format!("slots/records/{}", req.slot_id);

    // The guard row: a consistent read, then a write that holds only if
    // nobody wrote in between. A few rounds at most.
    let mut seated = false;
    for _ in 0..5 {
        let (status, got) = app.db(&format!("{slot_path}/get"), json!({"consistent": true})).await;
        match status {
            200 => {}
            404 => return refuse(404, "no_such_slot"),
            _ => return refuse(503, "unavailable"),
        }
        let slot = &got["record"];
        let booked = slot["booked"].as_i64().unwrap_or(0);
        if slot["starts_at"].as_i64().unwrap_or(0) <= now_ms() {
            return refuse(409, "closed");
        }
        if booked >= slot["capacity"].as_i64().unwrap_or(0) {
            return refuse(409, "full");
        }
        let write = json!({"fields": {"booked": booked + 1}, "if_version": slot["_version"]});
        match app.db(&format!("{slot_path}/update"), write).await.0 {
            200 => {
                seated = true;
                break;
            }
            409 => continue,
            _ => return refuse(503, "unavailable"),
        }
    }
    if !seated {
        return refuse(409, "try_again");
    }

    // One booking per user per slot: a keyed create. On any failure, give the seat back.
    let create = json!({
        "key": format!("{}:{}", req.slot_id, user_id),
        "fields": {"slot_id": req.slot_id, "user_id": user_id},
    });
    let (status, created) = app.db("bookings/records/create", create).await;
    if status != 200 {
        app.db(&format!("{slot_path}/update"), json!({"inc": {"booked": -1}})).await;
        return if status == 409 { refuse(409, "already_booked") } else { refuse(503, "unavailable") };
    }
    answer(200, json!({"booking_id": created["record"]["id"], "slot_id": req.slot_id}))
}

/// The caller's own bookings, from the hidden table, following the cursor:
/// an `eq` list can answer short or empty pages before it ends.
async fn my_bookings(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let user_id = match app.signed_in(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let mut mine = Vec::new();
    let mut cursor = Value::Null;
    loop {
        let mut list = json!({"limit": 100, "eq": {"user_id": user_id}});
        if !cursor.is_null() {
            list["cursor"] = cursor.clone();
        }
        let (status, body) = app.db("bookings/records/list", list).await;
        if status != 200 {
            return refuse(503, "unavailable");
        }
        for b in body["records"].as_array().cloned().unwrap_or_default() {
            mine.push(json!({"booking_id": b["id"], "slot_id": b["slot_id"]}));
        }
        cursor = body["next_cursor"].clone();
        if cursor.is_null() || mine.len() >= 500 {
            break;
        }
    }
    answer(200, json!({"bookings": mine}))
}

#[derive(Deserialize)]
struct NewSlot {
    title: String,
    starts_at: i64,
    capacity: i64,
}

/// Owner only: open a slot.
async fn add_slot(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<NewSlot>) -> Response {
    match app.signed_in(&headers) {
        Ok(id) if id == app.owner_id => {}
        Ok(_) => return StatusCode::NOT_FOUND.into_response(),
        Err(refused) => return refused,
    }
    if req.title.is_empty() || req.title.len() > 200 || req.capacity < 1 || req.starts_at <= now_ms() {
        return refuse(400, "bad_slot");
    }
    let create = json!({"fields": {"title": req.title, "starts_at": req.starts_at, "capacity": req.capacity, "booked": 0}});
    match app.db("slots/records/create", create).await {
        (200, created) => answer(200, json!({"slot_id": created["record"]["id"]})),
        _ => refuse(503, "unavailable"),
    }
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().init();
    let app = Arc::new(App::boot().await);
    let router = Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/api/slots", get(slots))
        .route("/api/book", post(book))
        .route("/api/me/bookings", get(my_bookings))
        .route("/api/admin/slots", post(add_slot))
        .with_state(app);
    let port = std::env::var("PORT").expect("PORT is not set");
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await.expect("cannot bind PORT");
    axum::serve(listener, router).await.expect("the server stopped");
}
```

Bind `0.0.0.0`, never `127.0.0.1`: root reaches the box over the private network. Log only method, path and status, never a token, an env value or a request body. The confirmation, when the app sends one, is a freestyle send after the booking row is written, keyed `booking:<booking id>` (`https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`).

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). No `@pilely` hook covers a backend app's own routes, so the pages call the backend with `window.pilely.fetch`, wrapped in TanStack's hooks with keys under `["pilely"]`, so a sign-in or sign-out clears them (`@pilely/core` README, `## A route no hook covers`), and wait for `ready` before the first call. The bot check comes from `@pilely/simple-limiter` (`.pilely/reference-code/npm/simple-limiter/README.md`):

```tsx
import { CHALLENGE_HEADER, SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import { getChallenge, solveChallenge } from "@pilely/simple-limiter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const API = `https://${import.meta.env.VITE_API_HOST as string}`;

interface Slot {
  id: string;
  title: string;
  starts_at: number;
  left: number;
}

class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | null) {
    super(code ?? `HTTP ${status}`);
  }
}

// Every call to the backend goes through window.pilely.fetch: it carries the
// frontend app's token (or the anonymous one) and re-mints it on 401 token_expired.
async function api<T>(path: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}): Promise<T> {
  const res = await window.pilely!.fetch(`${API}${path}`, {
    method: init.method ?? "GET",
    body: init.body,
    headers: { "content-type": "application/json", ...init.headers },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body?.code ?? null);
  return body as T;
}

export function Slots() {
  const { ready, signIn } = usePilelyAuth();
  const queryClient = useQueryClient();
  const slots = useQuery({
    queryKey: ["pilely", "api", "slots"],
    queryFn: () => api<{ slots: Slot[]; next_cursor: string | null }>("/api/slots"),
    enabled: ready,
  });
  const book = useMutation({
    // With the challenge policy on POST /api/book: a fresh answer for this one call.
    mutationFn: async (slotId: string) =>
      api<{ booking_id: string }>("/api/book", {
        method: "POST",
        body: JSON.stringify({ slot_id: slotId }),
        headers: { [CHALLENGE_HEADER]: await solveChallenge(await getChallenge()) },
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["pilely", "api"] }),
  });

  if (slots.error) return <p>Unavailable right now. Try again in a minute.</p>;
  const failed = book.error instanceof ApiError ? book.error.code : null;
  return (
    <main>
      {failed === "full" && <p>That slot just filled up.</p>}
      {failed === "already_booked" && <p>You already have this slot.</p>}
      {slots.data?.slots.map((s) => (
        <article key={s.id}>
          <h3>{s.title}</h3>
          <p>{new Date(s.starts_at).toLocaleString()} · {s.left} left</p>
          <SignedIn>
            <button disabled={s.left < 1 || book.isPending} onClick={() => book.mutate(s.id)}>Book</button>
          </SignedIn>
          <SignedOut>
            <button onClick={() => void signIn()}>Login with Pilely to book</button>
          </SignedOut>
        </article>
      ))}
    </main>
  );
}
```

The page shows the server's answer and refetches; it never decides whether a seat is free. A `503 pile_offline` from root (no box running) lands in `slots.error`. Mock mode (`https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`) has no fake of your server: a call to the backend's host throws `no mock for <host> <path>`, so try these pages against the running backend, and the server alone with `PORT=8080 cargo run` and `curl` sending the two `X-Pile-Requester-*` headers yourself.

## Security pitfalls

- **Every write goes through the server, the owner's included.** Never write the tables from the agent or by hand while the server runs. Use the admin routes.
- **Everything in a public table is public**, including columns the page never shows. Answer keys, bids, pairings, contact details and user ids go in hidden tables only, never behind a flag.
- **Answer with only what the caller may see.** No route returns a hidden row, the answer key, other people's bids or another user's match, not even inside an error.
- **Refuse anonymous callers and callers through any app but the frontend on every action**, and check the owner's user id on every admin route. The `/api` route keeps other apps' tokens out, but this app's own token is never decided by a route, and anyone signed in can mint one for a `public` app.
- **Put every path the pages call under `/api`.** Elsewhere root drops the page's token, the server sees a signed-out caller and answers `401`, and `client.js` clears a signed-in user's token and runs the sign-in again.
- **Use the server clock** for opening times, deadlines and reveals, never a time the page sends.
- **Validate every field the page sends:** type, range, and that the slot or item exists.
- **Scores from a game played in the page prove nothing** unless the server replays the moves.
- **Every rule-checked write is conditional:** `if_version` from a consistent get, `if` for a claim, or `key` for one per user. A plain update decided from an earlier read lets two requests, on one box or two, both pass the rule.
- **Keep the backend token and env values out of logs, pages and responses.**
- **Render user-written text as text or sanitized markdown, never as raw HTML.**
- **Lists longer than 100 rows:** list in a declared sort, narrow with `where` or `eq`, and follow the cursor (`simple_db` → `### Filter`), and hand the cursor to the page rather than reading a whole table for one request. A number (seats taken, entries so far) is `count: true`, never a walk of every row.
- **In `simple_env`, a `null` group means only the owner; in `simple_db`, an API no policy names is the owner's alone.** A box is in neither platform-wide group, so only a group holding the backend app as an `app` member lets the server in.
- **Signing in takes only an email.** People sign in with "Login with Pilely" and a one-time code sent to their email, with no password. Reading needs no sign-in.
- **If the owner's balance runs out, the app stops serving data and taking actions,** and the servers stop at the end of their paid hour (`rollout.state: "blocked"` until a top-up). Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Everything here is charged to the owner, whoever calls (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages and the live `price` object, never from memory:

- **The servers:** every running server, every hour it runs, at the server-hour price; builds by the minute; server and build logs by the GB; each server's share of the server network's traffic record; the server's own internet traffic (`https://pam.pilely.app/pricing/service_cost`, Servers). The live price and how many days the balance covers are the `price` object on `status`, `server/add` and `server/scale` (`simple_server` → `## Response format`, `### What it costs`): read its `line` to the owner. Two boxes cost twice one. Starting a server or a build needs a balance of at least 10 server-hours (`https://pam.pilely.app/pricing`, The balance).
- **Each visit:** the page shell and each bundle file from the public CDN, and each answer the backend sends, as app traffic (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Each read and write the server makes:** the `@simple_db` row plus its read and write units; a consistent get costs about twice a plain one, and a compare-and-set round that loses pays for its read again (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **The env set:** each read at boot and each owner call, at the `@simple_env` row.
- **Confirmations (optional):** each one email at the `@simple_email` row.
- **Storage:** rows by their billed size, the source zips and built binaries, and the env set (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter and challenge policies, and the calls they refuse (`https://pam.pilely.app/pricing/traffic`, What counts and what does not).

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

Each app has its own `README.md`, sent as `readme_md` with its registration and replaced with `update_readme` whenever it changes, and served at `https://<label>.pilely.app/README.md`. Anyone can read both.

- **The backend's:** what the app is and its rules: capacity, one per user, who may edit what, deadlines; the app's id and address; every public table: name, purpose, columns with types and meaning, its sorts, and the `where` and `eq` filters, readable with an app token for this app; hidden tables by name only; every route: method, path, body, who may call it, the rule it enforces, its answers and errors, and that `POST /api/book` needs a solved challenge in `X-Pilely-Challenge`; and how the owner's agent runs owner operations: the admin routes, always with an app token for this app.
- **The frontend's:** what the app is, and that its API is the backend's `README.md`.

Update the backend's `README.md` whenever a route, table or column changes.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.