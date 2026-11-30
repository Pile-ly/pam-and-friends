# Per-user private API

Many users, and each sees and changes only their own data or data shared with them, under rules table policies cannot express: organizations, roles, threads with several members, sharing by handle. Two apps: a frontend app with the pages, and a backend app whose `simple_server` server answers the API and is the only reader and writer of its `simple_db` tables, filtering every read and write by the caller it takes from the forwarded identity.

## What it fits

Team software where each organization sees only its own records, a customer portal or support desk where each customer sees only their tickets, direct messages between users, buyer-seller threads, group chats, shared lists with roles (owner, editor, viewer), AI chat history kept beside shared threads, and any multi-user app whose rule for "who sees this row" depends on other rows.

When each user needs only their own rows plus rows the owner addresses to them (notes, journals, habits, todos, saved items, course progress), no server is needed: `simple_db` enforces it with an own-rows policy (`https://pam.pilely.app/recipes/data_and_access_control/my_own_rows`). One-to-one messages between the owner and each person are `https://pam.pilely.app/recipes/data_and_access_control/private_line_per_person`. When an app needs a server at all: `https://pam.pilely.app/recipes/server`.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend app at `https://<label>.pilely.app` (or a custom domain bound to it) | The pages | Anyone | The owner's agent, with `bundle/start` and `bundle/commit` |
| The server: the backend app's `simple_server` boxes answering on `https://<api label>.pilely.app` (or a custom domain bound to it) | The API routes, all under `/api`; no state between requests | Each signed-in user, for their own data | The owner's agent, by building and calling `server/scale` |
| Server-only `simple_db` tables, in the backend app's database | Every user's rows, each with an `owner_user_id` column or a membership row that says who may see it | The server | The server |
| `file` columns in those tables (optional) | A user's own files and files shared in a thread, each held by its row | The server, which hands a short-lived link only to the users the row belongs to or is shared with | The server, attaching what each user's page uploaded straight to storage |
| A `simple_env` set | The backend app's own id, the frontend app's id, and any key the server needs for another service | The server, at boot | The owner |
| `simple_group` | `api_callers` (one `app` member: the frontend app) and the `server` group (one `app` member: the backend app) | | The owner's agent |
| `simple_limiter` | Limits on the server's routes | | |

**The server.** Its binary listens on `PORT` (`8080`) and answers `GET /healthz` with a `2xx` (`https://simple-server.pilely.app/README.md` → `### What a box runs`). It calls `simple_db` and `simple_env` with `PILELY_BACKEND_TOKEN`: there it is the backend app acting as itself, never the owner, and it reaches each table and the env set only because the `server` group, which holds the backend app as an `app` member, guards it (`### The box's backend token`). It reads its env set once at boot from `SIMPLE_ENV_ID` (``### The box's env set — `SIMPLE_ENV_ID` ``).

**How the pages call the server.** The pages load `https://pilely.app/~/client.js` and call the backend's host, put in the bundle at build time, with `window.pilely.fetch` (`https://pam.pilely.app/specs/frontend_apps` → `### The browser runtime`). When `usePilelyAuth().user` is `null`, show "Login with Pilely" wired to `signIn()`: the user signs in to the frontend app. The token the page sends is another app's token on the backend's host, so root admits it only on a path covered by an `app` public route whose group holds the frontend app (`https://pam.pilely.app/specs/backend_apps` → `### What a backend app is for`, item 2). The backend has one, `/api`, admitting `api_callers`, and root answers the page's CORS preflight there (`### Forwarding to backend apps`, item 7). The routes are `GET` and `POST` only: a cross-origin page can send nothing else. This is the shape of `https://pam.pilely.app/recipes/server/two_frontends_one_backend`, with one frontend.

**Who is calling.** On every request, read the two forwarded identity headers (`### Forwarding to backend apps`, item 3). Serve data only when `X-Pile-Requester-Entity` is `user:<id>` and `X-Pile-Requester-App` is either the backend app's own pile uuid (this app's own token, for example a user's agent) or the frontend app's id, both from the env set, and take the caller's user id from that entity. Answer a signed-out caller (`anonymous`, which a `public` frontend's anonymous token sends) `401`, any other `X-Pile-Requester-App` and an `app:` entity `404`, and a missing or malformed pair `401 bad_forwarded_identity`.

**Reading and writing.** Every table names only the `server` group, so the pages and other users' agents never reach a row directly; the server decides every read and write:

- **List mine:** each table a user lists carries a text column that starts with the user's id, such as `owner_sort` set to `<user id>:<created ms>`, declared as a sort. The server lists in that sort with `where` `{"owner_sort": {"begins_with": "<caller id>:"}}`: a `begins_with` on the sorted column reads, and is billed for, only that user's rows, newest first (`https://simple-db.pilely.app/README.md` → `### Filter`). An `eq` on an unsorted `owner_user_id` would work too, but it reads every row of the table in order and is billed for all of them, so it grows with every user the app gains. Hand `next_cursor` to the page, so it loads more on request.
- **Get, update, delete by id:** get the row, compare its `owner_user_id` with the caller, and answer `404` when they differ, the same answer as a row that does not exist. Only then return, update or delete it.
- **Create:** write the caller's id into `owner_user_id` and `owner_sort`. On these rows `_submitter_user_id` is the backend app's own pile uuid and `_submitter_handle` is empty, because the backend token is the backend app acting as itself (`simple_db` → `### Submitter fields on every record`), so never show them as the author.

**Common operations:**

- **Handles:** the forwarded identity carries no handle. To show who wrote what, the page sends the signed-in user's handle (`usePilelyAuth().user.handle`), and the server keeps it only after `https://simple-group.pilely.app/README.md` → `### POST /users/lookup` turns that exact handle into the caller's own user id. Handles never change, so a stored one stays true.
- **Threads between users:** a `threads` table, one `thread_members` row per participant (`thread_id`, `user_id`, and the other side's handle to show), and `messages` (`thread_id`, `sender_user_id`, `sender_handle`, `body`, an optional `attachment` file). Start a thread by handle: the server turns the exact handle the caller typed into a user id with its backend token (`### POST /users/lookup`), so the other person need not have opened the app yet; a `404` means no account holds that handle, and each lookup is a request billed to the owner. List a user's threads in a `thread_members` sort that starts with the user's id. Before reading or posting to a thread, check that the caller has a `thread_members` row for it: a second sort, `member_key` (`<thread id>:<user id>`), makes that check one exact read. A thread with the owner is a thread with the owner as a member. New messages arrive by polling the thread route.
- **Organizations and roles:** an `org_members` table (`org_id`, `user_id`, `role`, and a `member_key` sort `<org id>:<user id>`). The organization's rows carry `org_id`, and the server checks the caller's membership and role before each read or write: viewers read, editors write, admins add members.
- **A user's own files and files in a thread:** a `file` column (`https://simple-db.pilely.app/README.md` → `### File columns`). The bytes never pass through the server: the page asks `POST /api/uploads/start` for a link; the server calls `### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start` with its backend token and answers `upload_id` and `upload_url`; the page PUTs the file straight to `upload_url` (a plain `fetch` with the file's `Content-Type` and no credential), then sends the `upload_id` with the row's create route, and the server writes `{"upload": "<upload_id>"}` into the field. A ticket works only for the caller who started it, which is the backend app for every user, so the server keeps each `upload_id` it hands out in an `uploads` row keyed by the `upload_id`, with the caller's id, and attaches only an id it handed to that same caller. To show a file, the server reads the rows with `file_urls: true` after the ownership or membership check and answers the field's `url`, valid 5 to 10 minutes, which the page uses at once; never store a link. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.
- **Replace or remove a file:** the server writes a new `{"upload": "<upload_id>"}` or `null` into the field, or deletes the row, after the ownership check; the old file is deleted once that commits.
- **Owner fixes:** the owner's agent reads and repairs any row with an app token for the backend app (`https://pilely.app/README.md` → `### POST /~/mint/app_id_token`).

**Boxes.** Run two boxes with `simple_server` → `### POST /{app_uuid}/server/scale`, `count: 2`. The platform keeps two running and replaces one that crashes. Each request goes to one live box, picked at random, so keep nothing in a box's memory or disk: every piece of state lives in tables.

**Server down.** With no live box the backend's host answers `503 pile_offline` (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 1). The pages still load: show "unavailable right now".

## Access setup

**The apps** (`https://pilely.app/README.md` → `### POST /~/apps/register`):

| App | `app_type` | `access_mode` | Why |
| --- | --- | --- | --- |
| The frontend | `frontend` | `public` | The pages open for anyone; signing in is per user. Use `protected` with an `allow_list` of emails when only known people may sign up. |
| The backend | `backend` | `public` | Only a `public` app can be bound to a custom domain (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`); the `/api` route and the server's checks decide who sees what. |

Both modes are final at register (`https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`).

**Groups** (`https://simple-group.pilely.app/README.md` → `### POST /groups/create`, `### POST /groups/{group_nanoid}/members/add`), created and filled by the owner's agent acting on `simple_group` directly, with a token minted for `simple-group.pilely.app` itself (`pilely_fetch POST <url>` with no `--as`): no page, box or app token may change a group. `api_callers`, holding the frontend app as `subject_type: "app"`. The `server` group, whose one member is the backend app (`subject_type: "app"`, the backend app's pile uuid): an `app` member admits the app's boxes and never a person calling through the app, so a table guarded by it is the owner's and the server's alone. It is also the env set's `read_group`. Never add a user to `api_callers` or `server`.

**Tables** (`https://simple-db.pilely.app/README.md` → `### Table access: policies`), all in the backend app's database: every table (`notes`, `threads`, `thread_members`, `messages`, `uploads`, `org_members`, ...) carries the same ready-made policy set, the body of `access/set` and the access part of `tables/create` (`<server group id>` is the `server` group's id):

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

Every API admits the server's boxes on every row, and nobody else but the owner. No policy names the anonymous or the authenticated group: a backend app is in neither, and either would open the table to people directly.

**Sorts**, chosen in the same `tables/create` call and with the same care as the policies (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order the server lists a table in, and no more, since each sort adds write units to every write and a copy of every row to storage.

| Table | Sorts | Why |
| --- | --- | --- |
| `notes` | `owner_sort` (`<user id>:<created ms>`) | A user's notes, newest first, reading only theirs |
| `threads` | none (`"sorts": []`) | Read by id only |
| `thread_members` | `user_sort` (`<user id>:<created ms>`), `member_key` (`<thread id>:<user id>`) | A user's threads; the membership check as one exact read |
| `messages` | `thread_sort` (`<thread id>:<created ms>`) | A thread's messages, newest first |
| `uploads` | `upload_id` | The attach check as one exact read |

Write the created time as 13 digits, so the text order is the time order.

**The env set** (`https://simple-env.pilely.app/README.md` → `### Giving a box its env`): `APP_ID` (the backend app's own pile uuid) and `FRONTEND_APP_ID`, plus any key the server needs for another service. Its `read_group` is `server`. Leave its `write_group` `null`: in `simple_env`, a `null` group means nobody but the owner. In `simple_db` there is no `null` group to set: an API a table's policies leave out is the owner's alone. Set each on purpose. Never put a key in the source, a table or a bundle.

**Public route** on the backend (`### POST /~/apps/{pile_id}/public_routes/add`): `path_prefix: "/api"`, `access_kind: "app"`, `group_nanoid` set to `api_callers`, `methods: ["GET", "POST"]`. No other route. The preflight is `OPTIONS`, which root answers itself.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), all on `<api label>.pilely.app`, also when a custom domain is bound: one `POST` policy on `/api/**` keyed `user`, one `GET` policy on `/api/**` keyed `user`, and tighter `user` policies on the two routes that cost the owner most per call, `POST /api/threads` (two handle lookups) and `POST /api/uploads/start` (each upload is charged up front). Put no policy on the backend's `simple_db` tables: only the server calls them, and the `/api` policies cap what it does. How to size them: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes with no `--as` (the login token); `simple_db` calls with an app token for the backend app (`--as <api label>.pilely.app`); `simple_group`, `simple_env`, `simple_server` and `simple_limiter` with a token for that service itself (no `--as`). `<api pile_id>` and `<api label>.pilely.app` are the `pile_id` and `host` the backend's register answers, `<web pile_id>` the frontend's. The example is notes and direct messages between users.

1. **Register the two apps**, each with its README (see Agent surface). Keep each `pile_id` and `host`:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Notes and messages"},
     "description_i18n": {"en": "Your own notes, and messages with other people"},
     "readme_md": "<the frontend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "backend",
     "title_i18n": {"en": "Notes and messages API"},
     "description_i18n": {"en": "Each user's notes and threads, served only to them"},
     "readme_md": "<the backend README.md, see Agent surface>"
   }' --json
   ```

2. **Create the two groups** on `simple_group` directly and add each app as an `app` member (keep each `group_nanoid`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Notes server"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Notes API callers"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<server group id>/members/add '{"subject_type": "app", "subject_id": "<api pile_id>"}'
   pilely_fetch POST https://simple-group.pilely.app/groups/<api_callers group id>/members/add '{"subject_type": "app", "subject_id": "<web pile_id>"}'
   ```

3. **Create the backend app's database and its tables** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`, `### POST /apps/{app_id}/tables/create`), each with the policy set and its sorts in the same call:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/create --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "notes",
     "columns": [{"name": "owner_user_id", "type": "text"}, {"name": "owner_sort", "type": "text"},
                 {"name": "title", "type": "text"}, {"name": "body", "type": "text"}],
     "policies": {
       "records/list":       [{"group": "<server group id>", "rows": {}}],
       "records/get":        [{"group": "<server group id>", "rows": {}}],
       "files/download":     [{"group": "<server group id>", "rows": {}}],
       "records/create":     [{"group": "<server group id>", "rows": {}}],
       "records/update":     [{"group": "<server group id>", "rows": {}}],
       "records/delete":     [{"group": "<server group id>", "rows": {}}],
       "files/upload/start": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["owner_sort"]
   }' --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "threads",
     "columns": [{"name": "created_by", "type": "text"}],
     "policies": {
       "records/list":       [{"group": "<server group id>", "rows": {}}],
       "records/get":        [{"group": "<server group id>", "rows": {}}],
       "files/download":     [{"group": "<server group id>", "rows": {}}],
       "records/create":     [{"group": "<server group id>", "rows": {}}],
       "records/update":     [{"group": "<server group id>", "rows": {}}],
       "records/delete":     [{"group": "<server group id>", "rows": {}}],
       "files/upload/start": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": []
   }' --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "thread_members",
     "columns": [{"name": "thread_id", "type": "text"}, {"name": "user_id", "type": "text"},
                 {"name": "with_handle", "type": "text"}, {"name": "user_sort", "type": "text"},
                 {"name": "member_key", "type": "text"}],
     "policies": {
       "records/list":       [{"group": "<server group id>", "rows": {}}],
       "records/get":        [{"group": "<server group id>", "rows": {}}],
       "files/download":     [{"group": "<server group id>", "rows": {}}],
       "records/create":     [{"group": "<server group id>", "rows": {}}],
       "records/update":     [{"group": "<server group id>", "rows": {}}],
       "records/delete":     [{"group": "<server group id>", "rows": {}}],
       "files/upload/start": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["user_sort", "member_key"]
   }' --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "messages",
     "columns": [{"name": "thread_id", "type": "text"}, {"name": "thread_sort", "type": "text"},
                 {"name": "sender_user_id", "type": "text"}, {"name": "sender_handle", "type": "text"},
                 {"name": "body", "type": "text"}, {"name": "attachment", "type": "file"}],
     "policies": {
       "records/list":       [{"group": "<server group id>", "rows": {}}],
       "records/get":        [{"group": "<server group id>", "rows": {}}],
       "files/download":     [{"group": "<server group id>", "rows": {}}],
       "records/create":     [{"group": "<server group id>", "rows": {}}],
       "records/update":     [{"group": "<server group id>", "rows": {}}],
       "records/delete":     [{"group": "<server group id>", "rows": {}}],
       "files/upload/start": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["thread_sort"]
   }' --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "uploads",
     "columns": [{"name": "upload_id", "type": "text"}, {"name": "owner_user_id", "type": "text"}],
     "policies": {
       "records/list":       [{"group": "<server group id>", "rows": {}}],
       "records/get":        [{"group": "<server group id>", "rows": {}}],
       "files/download":     [{"group": "<server group id>", "rows": {}}],
       "records/create":     [{"group": "<server group id>", "rows": {}}],
       "records/update":     [{"group": "<server group id>", "rows": {}}],
       "records/delete":     [{"group": "<server group id>", "rows": {}}],
       "files/upload/start": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["upload_id"]
   }' --as <api label>.pilely.app
   ```

4. **Check the tables** (`### POST /apps/{app_id}/tables/list`): every policy of every table names `server` with `{}`, and no policy names another group:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/list '{"limit": 100}' --as <api label>.pilely.app --json
   ```

5. **Create the env set, fill it and attach `server` as its `read_group`** (`https://simple-env.pilely.app/README.md` → `### POST /create`, `### POST /{env_id}/set`, `### POST /{env_id}/~/access/read_group/set`); keep its `id`:

   ```bash
   pilely_fetch POST https://simple-env.pilely.app/create '{"name": "notes"}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/set '{"APP_ID": "<api pile_id>", "FRONTEND_APP_ID": "<web pile_id>"}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/~/access/read_group/set '{"group": "<server group id>"}' --json
   ```

6. **Build the server** (`https://simple-server.pilely.app/README.md` → `### POST /{app_uuid}/binary/start-build`): zip the crate of Server code with `Cargo.toml` at the zip's root and no `target/`, and send it as the multipart part `source_bundle`. `pilely_fetch` sends JSON bodies only, so send this one call with an HTTP client that carries the owner's token for `simple-server.pilely.app`, as the README's example does. Then poll the build until `status` is `succeeded`; on `compile_failed`, read its logs (`### POST /{app_uuid}/binary/{version}/logs`):

   ```bash
   (cd notes_api && zip -r ../source.zip . -x 'target/*' '.git/*')
   curl -X POST https://simple-server.pilely.app/<api pile_id>/binary/start-build \
     -H "Authorization: Bearer <the owner's token for simple-server>" -H "Accept: application/json" \
     -F "source_bundle=@source.zip"
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/binary/<version> --json
   ```

7. **Run two boxes** with the env set (`### POST /{app_uuid}/server/scale`), then poll `status` until `rollout.state` is `steady`. Both answers carry the live `price` object: read its `line` to the owner. If a box stops at boot, read its logs (`### POST /{app_uuid}/server/{server_id}/logs`, the id from `### POST /{app_uuid}/server/list`) and recheck step 5:

   ```bash
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/server/scale '{"count": 2, "version": <version>, "env_id": "<env_id>"}' --json
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/status --json
   ```

8. **Add the public route** (`https://pilely.app/README.md` → `### POST /~/apps/{pile_id}/public_routes/add`):

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/api", "access_kind": "app", "group_nanoid": "<api_callers group id>", "methods": ["GET", "POST"]}' --json
   ```

9. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), one call per policy; the limits are examples:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "writes per user", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/**", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 300, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "reads per user", "host": "<api label>.pilely.app",
     "method": "GET", "path": "/api/**", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 60, "window_secs": 60}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "new threads per user", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/threads", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 30, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "uploads per user", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/uploads/start", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 50, "window_secs": 86400}
   }'
   ```

10. **Build the pages** with the backend's host in the bundle, install the packages at ranges the registry resolves, and upload the bundle to the frontend app (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    node .pilely/reference-code/npm/create-pilely-app/index.js app --services none --sign-in --app-id <web pile_id> --no-install --json
    npm --prefix app install @pilely/core@^0.4.4 @tanstack/react-query@^5
    VITE_API_HOST=<api label>.pilely.app npm --prefix app run build
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

11. **Try it** in a browser with two accounts: each writes notes and checks the other cannot list, open or delete them by any id; start a thread from one to the other by handle, send a message with a file, and check both see it and a third account gets `404` on the thread. With a token for another app, call an `/api` route and check `404`; signed out, check `401`:

    ```bash
    pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/messages/records/list '{"limit": 10}' --as <api label>.pilely.app --json
    ```

**Later changes:**

- **New version or changed env set:** call `### POST /{app_uuid}/server/scale` with `count: 2`, the new `version` and the `env_id`; for changed values in the same env set, send the same `version` and `roll: true`, because a running box read its env at boot. The platform replaces the boxes one at a time and the app keeps answering. Wait until `### POST /{app_uuid}/status` shows `rollout.state: "steady"`; on `degraded`, fix the build and call `server/scale` again.
- **New pages:** a new bundle (`bundle/start`, the `PUT`s, `bundle/commit`) on the frontend; the backend is untouched.
- **Tables:** add columns with `### POST /apps/{app_id}/tables/{table}/columns/add`, then ship a build that uses them; add a sort with `### POST /apps/{app_id}/tables/{table}/sorts/set`, and list in it only once `tables/list` shows it `"ready"`. `### POST /apps/{app_id}/tables/{table}/access/set` replaces the `policies` and the `deny_group` whole on every call: send the whole `server` set every time. Tables cannot be renamed or dropped, so choose names with care.
- **Limits:** a limiter policy cannot be changed: create the new one, then disable the old one (`### POST /policies/{policy_id}/disable`).
- **New backend address:** claiming a custom subdomain turns the old nanoid host into a `301` to the new one, which a caller of the API gets instead of the app, and changing or releasing the subdomain kills the old subdomain host at once, with no redirect (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`): rebuild and upload the bundle with the new host, or bind a custom domain to the backend for an address that never changes.

## Server code

A Rust crate, because `binary/start-build` builds one: `Cargo.toml` at the zip's root, built with `cargo build --release` (`simple_server` → `### POST /{app_uuid}/binary/start-build`). It needs nothing beyond the dependencies the platform's builder already holds. The working reference backend, with its env-set loader and the full box contract, is on disk at `.pilely/reference-code/example_apps/managed_server/README.md`. `Cargo.toml`:

```toml
[package]
name = "notes_api"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "notes_api"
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

`src/main.rs`: the env set read at boot, the caller check, a user's own notes with the ownership check, threads started by handle with the membership check, messages with attachments, and the upload ticket the server hands out and later attaches:

```rust
use std::{sync::Arc, time::{SystemTime, UNIX_EPOCH}};

use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};

const DB: &str = "https://simple-db.pilely.app";
const ENV: &str = "https://simple-env.pilely.app";
const GROUP: &str = "https://simple-group.pilely.app";

struct App {
    http: reqwest::Client,
    token: String,
    app_id: String,
    frontend_id: String,
}

fn answer(status: u16, body: Value) -> Response {
    (StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR), Json(body)).into_response()
}

fn refuse(status: u16, code: &str) -> Response {
    answer(status, json!({"ok": false, "code": code}))
}

fn not_found() -> Response {
    refuse(404, "not_found")
}

fn unavailable() -> Response {
    refuse(503, "unavailable")
}

/// The created time as 13 digits, so text order is time order.
fn stamp() -> String {
    let ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    format!("{ms:013}")
}

fn is_record_id(id: &str) -> bool {
    id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

fn text_ok(s: &str, max: usize) -> bool {
    !s.trim().is_empty() && s.len() <= max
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
        App { app_id: key("APP_ID"), frontend_id: key("FRONTEND_APP_ID"), http, token }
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

    /// One `simple_db` call on this app's own database, with the backend token.
    async fn db(&self, path: &str, body: Value) -> (u16, Value) {
        self.post(&format!("{DB}/apps/{}/tables/{path}", self.app_id), body).await
    }

    /// The first row a sorted exact match finds, following the cursor:
    /// a page can be empty while more rows remain.
    async fn find_one(&self, table: &str, sort: &str, value: &str) -> Result<Option<Value>, ()> {
        let mut cursor = Value::Null;
        loop {
            let mut list = json!({"limit": 1, "sort": {"by": sort, "dir": "asc"}, "where": {sort: value}});
            if !cursor.is_null() {
                list["cursor"] = cursor.clone();
            }
            let (status, body) = self.db(&format!("{table}/records/list"), list).await;
            if status != 200 {
                return Err(());
            }
            if let Some(row) = body["records"].as_array().and_then(|r| r.first()) {
                return Ok(Some(row.clone()));
            }
            cursor = body["next_cursor"].clone();
            if cursor.is_null() {
                return Ok(None);
            }
        }
    }

    /// The signed-in caller's user id. Only this app's own token and the
    /// frontend app's are served; a signed-out caller gets 401.
    fn caller(&self, headers: &HeaderMap) -> Result<String, Response> {
        let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
        let (entity, app) = (header("x-pile-requester-entity"), header("x-pile-requester-app"));
        if entity.is_empty() || app.is_empty() {
            return Err(refuse(401, "bad_forwarded_identity"));
        }
        if app != self.app_id && app != self.frontend_id {
            return Err(not_found());
        }
        if entity == "anonymous" {
            return Err(refuse(401, "sign_in_required"));
        }
        match entity.strip_prefix("user:") {
            Some(id) if !id.is_empty() => Ok(id.to_owned()),
            _ => Err(not_found()),
        }
    }

    /// A handle to its user id, or None when no account holds it.
    async fn lookup(&self, handle: &str) -> Result<Option<(String, String)>, ()> {
        let (status, body) = self.post(&format!("{GROUP}/users/lookup"), json!({"handle": handle})).await;
        match status {
            200 => Ok(body["user_id"].as_str().zip(body["handle"].as_str()).map(|(id, h)| (id.to_owned(), h.to_owned()))),
            404 => Ok(None),
            _ => Err(()),
        }
    }

    /// The membership check: one exact read in the member_key sort.
    async fn is_member(&self, thread_id: &str, user_id: &str) -> Result<bool, ()> {
        Ok(self.find_one("thread_members", "member_key", &format!("{thread_id}:{user_id}")).await?.is_some())
    }

    /// One page of rows whose sort column starts with `prefix`, newest first.
    async fn page(&self, table: &str, sort: &str, prefix: &str, cursor: Option<String>, file_urls: bool) -> Result<Value, ()> {
        let mut list = json!({
            "limit": 50,
            "sort": {"by": sort, "dir": "desc"},
            "where": {sort: {"begins_with": prefix}},
        });
        if file_urls {
            list["file_urls"] = json!(true);
        }
        if let Some(cursor) = cursor {
            list["cursor"] = json!(cursor);
        }
        match self.db(&format!("{table}/records/list"), list).await {
            (200, body) => Ok(body),
            _ => Err(()),
        }
    }
}

#[derive(Deserialize)]
struct PageQuery {
    cursor: Option<String>,
}

/// The caller's notes, newest first, reading only theirs.
async fn list_notes(State(app): State<Arc<App>>, headers: HeaderMap, Query(q): Query<PageQuery>) -> Response {
    let me = match app.caller(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let Ok(body) = app.page("notes", "owner_sort", &format!("{me}:"), q.cursor, false).await else { return unavailable() };
    let notes: Vec<Value> = body["records"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|n| json!({"id": n["id"], "title": n["title"], "body": n["body"], "created_at_ms": n["_created_at_ms"]}))
        .collect();
    answer(200, json!({"notes": notes, "next_cursor": body["next_cursor"]}))
}

#[derive(Deserialize)]
struct NewNote {
    title: String,
    body: String,
}

async fn create_note(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<NewNote>) -> Response {
    let me = match app.caller(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    if !text_ok(&req.title, 200) || req.body.len() > 10_000 {
        return refuse(400, "bad_note");
    }
    let fields = json!({"owner_user_id": me, "owner_sort": format!("{me}:{}", stamp()), "title": req.title, "body": req.body});
    match app.db("notes/records/create", json!({"fields": fields})).await {
        (200, created) => answer(200, json!({"id": created["record"]["id"]})),
        _ => unavailable(),
    }
}

/// Ownership check on every action by id: someone else's note is the same 404 as none.
async fn delete_note(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    let me = match app.caller(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    if !is_record_id(&id) {
        return not_found();
    }
    match app.db(&format!("notes/records/{id}/get"), json!({})).await {
        (200, got) if got["record"]["owner_user_id"] == me.as_str() => {}
        (200, _) | (404, _) => return not_found(),
        _ => return unavailable(),
    }
    match app.db(&format!("notes/records/{id}/delete"), json!({})).await.0 {
        200 => answer(200, json!({"deleted": true})),
        _ => unavailable(),
    }
}

#[derive(Deserialize)]
struct NewThread {
    /// The handle the caller typed for the other person.
    handle: String,
    /// The caller's own handle, from the page; kept only if it is theirs.
    my_handle: String,
}

/// Start a thread by handle. Both handles are checked with users/lookup.
async fn start_thread(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<NewThread>) -> Response {
    let me = match app.caller(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    if !text_ok(&req.handle, 64) || !text_ok(&req.my_handle, 64) {
        return refuse(400, "bad_handle");
    }
    let Ok(mine) = app.lookup(&req.my_handle).await else { return unavailable() };
    let Some((my_id, my_handle)) = mine.filter(|(id, _)| *id == me) else { return refuse(400, "not_your_handle") };
    let Ok(other) = app.lookup(&req.handle).await else { return unavailable() };
    let Some((other_id, other_handle)) = other else { return refuse(404, "no_such_handle") };
    if other_id == my_id {
        return refuse(400, "cannot_message_yourself");
    }
    let (status, created) = app.db("threads/records/create", json!({"fields": {"created_by": my_id}})).await;
    let Some(thread_id) = created["record"]["id"].as_str().filter(|_| status == 200).map(str::to_owned) else {
        return unavailable();
    };
    // One member row per side, keyed so a retried create never makes a second.
    for (user, with) in [(&my_id, &other_handle), (&other_id, &my_handle)] {
        let row = json!({
            "key": format!("{thread_id}:{user}"),
            "fields": {
                "thread_id": thread_id, "user_id": user, "with_handle": with,
                "user_sort": format!("{user}:{}", stamp()), "member_key": format!("{thread_id}:{user}"),
            },
        });
        if !matches!(app.db("thread_members/records/create", row).await.0, 200 | 409) {
            return unavailable();
        }
    }
    answer(200, json!({"thread_id": thread_id, "with": other_handle}))
}

/// The caller's threads, newest first.
async fn list_threads(State(app): State<Arc<App>>, headers: HeaderMap, Query(q): Query<PageQuery>) -> Response {
    let me = match app.caller(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let Ok(body) = app.page("thread_members", "user_sort", &format!("{me}:"), q.cursor, false).await else { return unavailable() };
    let threads: Vec<Value> = body["records"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|m| json!({"thread_id": m["thread_id"], "with": m["with_handle"]}))
        .collect();
    answer(200, json!({"threads": threads, "next_cursor": body["next_cursor"]}))
}

/// A thread's messages, for its members only, with short-lived links to attachments.
async fn list_messages(State(app): State<Arc<App>>, headers: HeaderMap, Path(thread_id): Path<String>, Query(q): Query<PageQuery>) -> Response {
    let me = match app.caller(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    if !is_record_id(&thread_id) {
        return not_found();
    }
    match app.is_member(&thread_id, &me).await {
        Ok(true) => {}
        Ok(false) => return not_found(),
        Err(()) => return unavailable(),
    }
    let Ok(body) = app.page("messages", "thread_sort", &format!("{thread_id}:"), q.cursor, true).await else { return unavailable() };
    let messages: Vec<Value> = body["records"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|m| json!({
            "id": m["id"], "from": m["sender_handle"], "mine": m["sender_user_id"] == me.as_str(), "body": m["body"],
            "attachment": m["attachment"]["url"], "attachment_type": m["attachment"]["content_type"],
            "created_at_ms": m["_created_at_ms"],
        }))
        .collect();
    answer(200, json!({"messages": messages, "next_cursor": body["next_cursor"]}))
}

#[derive(Deserialize)]
struct NewMessage {
    body: String,
    my_handle: String,
    upload_id: Option<String>,
}

async fn post_message(State(app): State<Arc<App>>, headers: HeaderMap, Path(thread_id): Path<String>, Json(req): Json<NewMessage>) -> Response {
    let me = match app.caller(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    if !is_record_id(&thread_id) {
        return not_found();
    }
    if req.body.len() > 4_000 || (req.body.trim().is_empty() && req.upload_id.is_none()) || !text_ok(&req.my_handle, 64) {
        return refuse(400, "bad_message");
    }
    match app.is_member(&thread_id, &me).await {
        Ok(true) => {}
        Ok(false) => return not_found(),
        Err(()) => return unavailable(),
    }
    let Ok(mine) = app.lookup(&req.my_handle).await else { return unavailable() };
    let Some((_, my_handle)) = mine.filter(|(id, _)| *id == me) else { return refuse(400, "not_your_handle") };
    let mut fields = json!({
        "thread_id": thread_id, "thread_sort": format!("{thread_id}:{}", stamp()),
        "sender_user_id": me, "sender_handle": my_handle, "body": req.body,
    });
    let mut ticket = None;
    if let Some(upload_id) = req.upload_id {
        // Attach only an upload this server handed to this same caller.
        if upload_id.len() != 22 || !upload_id.chars().all(|c| c.is_ascii_alphanumeric()) {
            return refuse(400, "bad_upload");
        }
        match app.find_one("uploads", "upload_id", &upload_id).await {
            Ok(Some(row)) if row["owner_user_id"] == me.as_str() => ticket = row["id"].as_str().map(str::to_owned),
            Ok(_) => return refuse(400, "bad_upload"),
            Err(()) => return unavailable(),
        }
        fields["attachment"] = json!({"upload": upload_id});
    }
    match app.db("messages/records/create", json!({"fields": fields})).await {
        (200, created) => {
            if let Some(row_id) = ticket {
                app.db(&format!("uploads/records/{row_id}/delete"), json!({})).await;
            }
            answer(200, json!({"id": created["record"]["id"]}))
        }
        (400, _) => refuse(400, "bad_upload"),
        _ => unavailable(),
    }
}

#[derive(Deserialize)]
struct UploadStart {
    content_type: String,
}

/// A link to PUT one attachment straight to storage; the bytes never pass through here.
async fn start_upload(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<UploadStart>) -> Response {
    let me = match app.caller(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let allowed = ["image/png", "image/jpeg", "image/webp", "application/pdf"];
    if !allowed.contains(&req.content_type.as_str()) {
        return refuse(400, "bad_content_type");
    }
    let (status, started) = app.db("messages/files/attachment/upload/start", json!({"content_type": req.content_type})).await;
    let Some(upload_id) = started["upload_id"].as_str().filter(|_| status == 200) else { return unavailable() };
    let row = json!({"key": upload_id, "fields": {"upload_id": upload_id, "owner_user_id": me}});
    if app.db("uploads/records/create", row).await.0 != 200 {
        return unavailable();
    }
    answer(200, json!({"upload_id": upload_id, "upload_url": started["upload_url"]}))
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().init();
    let app = Arc::new(App::boot().await);
    let router = Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/api/notes", get(list_notes).post(create_note))
        .route("/api/notes/{id}/delete", post(delete_note))
        .route("/api/threads", get(list_threads).post(start_thread))
        .route("/api/threads/{id}/messages", get(list_messages).post(post_message))
        .route("/api/uploads/start", post(start_upload))
        .with_state(app);
    let port = std::env::var("PORT").expect("PORT is not set");
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await.expect("cannot bind PORT");
    axum::serve(listener, router).await.expect("the server stopped");
}
```

Bind `0.0.0.0`, never `127.0.0.1`: root reaches the box over the private network. Log only method, path and status, never a token, an env value, a handle or a request body. An organization's routes follow the same shape as a thread's: an `org_members` row found in its `member_key` sort before every read or write, and its `role` checked for writes.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). No `@pilely` hook covers a backend app's own routes, so the pages call the backend with `window.pilely.fetch` (`https://pam.pilely.app/specs/frontend_apps` → `### The browser runtime`), wrapped in TanStack's hooks with keys under `["pilely"]`, so a sign-in or sign-out clears them (`@pilely/core` README, `## What the provider does`), and wait for `ready` before the first call. An attachment goes in three steps: a link from `/api/uploads/start`, a plain `PUT` of the file to it, then the message with its `upload_id`:

```tsx
import { useState } from "react";
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const API = `https://${import.meta.env.VITE_API_HOST as string}`;

interface Message {
  id: string;
  from: string;
  mine: boolean;
  body: string;
  attachment: string | null;
  attachment_type: string | null;
  created_at_ms: number;
}

class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | null) {
    super(code ?? `HTTP ${status}`);
  }
}

// Every call to the backend goes through window.pilely.fetch: it carries the
// frontend app's token and re-mints it on 401 token_expired.
async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await window.pilely!.fetch(`${API}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, answer?.code ?? null);
  return answer as T;
}

// The bytes go straight to storage, never through the server.
async function upload(file: File): Promise<string> {
  const { upload_id, upload_url } = await api<{ upload_id: string; upload_url: string }>("/api/uploads/start", {
    content_type: file.type,
  });
  const put = await fetch(upload_url, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
  if (!put.ok) throw new Error("upload failed");
  return upload_id;
}

export function StartThread({ onStarted }: { onStarted: (threadId: string) => void }) {
  const { user } = usePilelyAuth();
  const [handle, setHandle] = useState("");
  const start = useMutation({
    mutationFn: () => api<{ thread_id: string }>("/api/threads", { handle, my_handle: user?.handle ?? "" }),
    onSuccess: (t) => onStarted(t.thread_id),
  });
  const code = start.error instanceof ApiError ? start.error.code : null;
  return (
    <form onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
      <input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="their handle" />
      <button disabled={start.isPending}>Message</button>
      {code === "no_such_handle" && <p>No one has that handle.</p>}
    </form>
  );
}

export function Thread({ threadId }: { threadId: string }) {
  const { ready, user, signIn } = usePilelyAuth();
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const messages = useQuery({
    queryKey: ["pilely", "api", "threads", threadId],
    queryFn: () => api<{ messages: Message[]; next_cursor: string | null }>(`/api/threads/${threadId}/messages`),
    enabled: ready && user !== null,
    refetchInterval: 15_000, // new messages arrive by polling
    retry: false,
  });
  const send = useMutation({
    mutationFn: async () => {
      const upload_id = file ? await upload(file) : undefined;
      return api<{ id: string }>(`/api/threads/${threadId}/messages`, { body: text, my_handle: user?.handle ?? "", upload_id });
    },
    onSuccess: () => {
      setText("");
      setFile(null);
      void queryClient.invalidateQueries({ queryKey: ["pilely", "api", "threads", threadId] });
    },
  });

  return (
    <main>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely</button>
      </SignedOut>
      <SignedIn>
        {messages.error && <p>Nothing here for you, or unavailable right now.</p>}
        {messages.data?.messages.map((m) => (
          <article key={m.id} className={m.mine ? "mine" : "theirs"}>
            <strong>@{m.from}</strong>
            <p>{m.body}</p>
            {m.attachment && m.attachment_type?.startsWith("image/") && <img src={m.attachment} alt="" />}
            {m.attachment && !m.attachment_type?.startsWith("image/") && <a href={m.attachment}>Download</a>}
          </article>
        ))}
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} />
        <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button disabled={send.isPending} onClick={() => send.mutate()}>Send</button>
        {send.error && <p>That did not send. Try again.</p>}
      </SignedIn>
    </main>
  );
}
```

The page renders message text as text, never as HTML, and uses each attachment link at once: it expires within minutes, and the next poll brings a fresh one. The notes page has the same shape: `GET /api/notes` with the cursor for "load more", `POST /api/notes`, and `POST /api/notes/<id>/delete`. Mock mode (`https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`) has no fake of your server: a call to the backend's host throws `no mock for <service> <path>`, so try these pages against the running backend, and the server alone with `PORT=8080 cargo run` and `curl` sending the two `X-Pile-Requester-*` headers yourself.

## Security pitfalls

- **Take the user id only from the forwarded identity**, never from the body, query or path.
- **Check ownership or membership on every get, update, delete and post by id**, not only on lists, and answer a row the caller may not see with the same `404` as a row that does not exist.
- **Never give a table a policy naming the authenticated group** "because the server filters": every signed-in user can then read it directly through the backend app, and a backend app is not in that group anyway. Never add a person to `server`: a member reads every row directly.
- **Refuse signed-out callers and callers through any app but the frontend** on every data route: `anonymous`, an `app:` entity, and any `X-Pile-Requester-App` other than the backend app's own or the frontend app's. The `/api` route keeps other apps' tokens out, but this app's own token is never decided by a route, and anyone signed in can mint one for a `public` app.
- **Keep a handle only after `users/lookup` turns it into the caller's own id.** A handle the page sends is only a claim.
- **Attach only uploads the server handed to the same caller.** Every ticket the server starts is the backend app's, so without the `uploads` row any user could attach anyone's upload.
- **Put every path the pages call under `/api`.** Elsewhere root drops the page's token, the server sees a signed-out caller and answers `401`, and `client.js` clears the user's token and runs the sign-in again.
- **The server can read every row.** Keep its routes few and repeat setup step 11 after every route change.
- **Never send the backend token or env values to a page or a log.**
- **Render user content as text or sanitized markdown, never as raw HTML.** A script on the page can call every route as the signed-in user.
- **List a user's rows in a sort that starts with their id**, and hand the cursor to the page. An `eq` on an unsorted column reads, and bills, every row of the table; a number is `count: true`, never a walk of every row.
- **Deleting a row deletes its file for good**, and so does a `null` or a new upload in its field. The server decides both, after the ownership check.
- **On a `429` or `503` from `simple_db`**, answer "try again later" and do not retry in a loop.
- **In `simple_env`, a `null` group means only the owner; in `simple_db`, an API no policy names is the owner's alone.** A box is in neither platform-wide group, so only a group holding the backend app as an `app` member lets the server in.
- **Signing in takes only an email.** People sign in with "Login with Pilely" and a one-time code sent to their email, with no password. The pages open signed out. To take something in from people who will not sign in, add a public route that takes it signed out (`https://pam.pilely.app/recipes/server/signed_out_counters`).
- **If the owner's balance runs out, the app stops serving data,** and the servers stop at the end of their paid hour (`rollout.state: "blocked"` until a top-up). Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Everything here is charged to the owner, whoever calls (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages and the live `price` object, never from memory:

- **The servers:** every running server, every hour it runs, at the server-hour price; builds by the minute; server and build logs by the GB; each server's share of the server network's traffic record; the server's own internet traffic (`https://pam.pilely.app/pricing/service_cost`, Servers). The live price and how many days the balance covers are the `price` object on `status`, `server/add` and `server/scale` (`simple_server` → `## Response format`, `### What it costs`): read its `line` to the owner. Two boxes cost twice one. Starting a server or a build needs a balance of at least 10 server-hours (`https://pam.pilely.app/pricing`, The balance).
- **Each visit:** the page shell and each bundle file from the public CDN, and each answer the backend sends, as app traffic (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Each read and write the server makes:** the `@simple_db` row plus its read and write units, each sort adding write units to every write; a list is billed for every row it reads, which is why the per-user lists read in a sort that starts with the user's id (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Files:** each upload started, charged up front whatever happens next, each download link a list signs with `file_urls`, and the file's size in storage from attach to removal (`https://pam.pilely.app/pricing/service_cost`, Per service and Storage; `https://pam.pilely.app/pricing/traffic`, Prices).
- **Handle lookups:** each `users/lookup` the server makes is a request billed to the owner, at the `@simple_group` row.
- **The env set:** each read at boot and each owner call, at the `@simple_env` row.
- **Storage:** rows by their billed size (each sort stores every row once more), files, the source zips and built binaries, and the env set (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter policies, and the calls they refuse (`https://pam.pilely.app/pricing/traffic`, What counts and what does not).

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

Each app has its own `README.md`, sent as `readme_md` with its registration and replaced with `update_readme` whenever it changes, and served at `https://<label>.pilely.app/README.md`. Anyone can read both.

- **The backend's:** what the app is (each signed-in user sees and changes only their own data and the threads they belong to, through the server); the app's id and address; every `/api` route: method, path, request and response fields, errors, and whose rows it acts on. Agents reach the data only through these routes: the tables are the owner's and the server's alone. A user's agent calls with an app token for the backend app. For the owner's agent: the tables, their columns and sorts, the groups, the env set id, and the rollout steps.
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