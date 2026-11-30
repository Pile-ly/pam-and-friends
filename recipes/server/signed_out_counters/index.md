# Signed-out counters

Visitors who are not signed in add to a count, follow a short link, sign up and confirm by email, or send a form that the server checks before it stores it; only the owner reads what arrives. Two apps: a frontend app with the pages and forms, and a backend app whose `simple_server` server takes each signed-out write on a `public` public route, checks it, and stores it in `simple_db` tables that only the owner and the server can read or write.

## What it fits

Page-view and like counters, a URL shortener with click counts, a newsletter or waitlist signup with an email confirmation and unsubscribe links, a contact or lead form that drops duplicates and checks each field before it is stored, and a plain HTML form posting from another site.

A form that only stores a row, with an optional file, needs no server: `simple_db` takes signed-out creates itself (`https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms`), and the page can email the owner with a template send (`https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form`). This recipe is for what that cannot do: counters (an `inc` is an update, which a signed-out visitor never makes), a confirmation to an address a visitor typed, confirm and unsubscribe links, short links, dropping a duplicate before it is stored, checks beyond a policy filter (field lengths, a honeypot, an email's shape), and a plain HTML form posting from another site (a navigation carries no credential). When an app needs a server at all: `https://pam.pilely.app/recipes/server`.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend app at `https://<label>.pilely.app` (or a custom domain bound to it) | The pages: landing, forms, "thanks", and the confirm and unsubscribe pages that emails link to | Anyone | The owner's agent, with `bundle/start` and `bundle/commit` |
| The server: the backend app's `simple_server` box answering on `https://<api label>.pilely.app` (or a custom domain bound to it) | The intake routes (`POST /subscribe`, `/confirm`, `/unsubscribe`, `/contact`, `/like/<key>`, `/view/<key>`), `GET /count/<key>` and `GET /r/<slug>` | Anyone | The owner's agent, by building and calling `server/scale` |
| `subscribers` table, in the backend app's database | `email`, `status` (`pending`, `confirmed`, `unsubscribed`), `confirm_token`, `unsubscribe_token` | The owner and the server | The server |
| `messages` table | Contact and feedback submissions | The owner and the server | The server |
| `links` table | `slug`, `target_url`, `clicks` (`integer`) | The owner and the server | The owner (new links), the server (clicks) |
| `counts` table | One row per counter, keyed by the counter's key: `key`, `total` (`integer`) | The owner and the server | The server |
| A `simple_env` set | The backend app's own id, the frontend's origin, the owner's address, the template ids and the counter keys the app knows | The server, at boot | The owner |
| `simple_group` | The `server` group, whose only member is the backend app | | The owner's agent |
| `simple_limiter` | Per-IP and whole-route limits on each intake route, and a bot check on the routes a bot would fill | | |
| `simple_email` | The confirmation and the owner's notice, from `<api label>@pilely-app-email.com` | | The server (freestyle sends, with its backend token) |

**The server.** Its binary listens on `PORT` (`8080`) and answers `GET /healthz` with a `2xx` (`https://simple-server.pilely.app/README.md` → `### What a box runs`). It calls `simple_db`, `simple_env` and `simple_email` with `PILELY_BACKEND_TOKEN`: there it is the backend app acting as itself, never the owner. It reaches the tables and the env set only because the `server` group, which holds the backend app as an `app` member, guards them (`### The box's backend token`); it sends from the backend app's own email account with the freestyle send, which admits that backend and no one else, with no group (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/send`). It answers API calls only; every page is the frontend's (`https://pam.pilely.app/specs/backend_apps` → `### What a backend app is for`).

**How the pages call the server.** Signed-out writes need no token, so no `app` route and no group: a page posts with a plain `fetch` to the backend's host, put in the bundle at build time, and a `public` public route admits the tokenless `POST` (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, items 4 and 5). Root answers CORS on the backend's host for a page on any app's `<label>.pilely.app` host or on a bound custom domain, preflights included (item 7), so the page reads the answer and shows "thanks" itself. Reads (`GET /count/<key>`, `GET /r/<slug>`) need no route on a `public` app. The pages never read a table: the intake tables are the owner's and the server's. The one exception to "no token" is a route with a challenge policy (below).

**Forms on other sites.** A page on another app's host or a bound custom domain posts with `fetch`, as above. A plain HTML form on any site posts to an intake route as a navigation, with a form body: the server sees `Accept: text/html` and answers `303` with `Location` set to the frontend's "thanks" page, `<SITE_ORIGIN>/thanks` from its env set; root hands the redirect to the browser unchanged (item 1). To a `fetch` it answers JSON. A plain form carries no bot-check answer, so keep it on a route with no challenge policy. Never embed a page in an `<iframe>` on another site: root answers every page with `Content-Security-Policy: frame-ancestors 'self'`.

**Every intake route:**

- Accept only the fields the form has, cap each one's length, check the email's shape, and answer `400` to anything else.
- Ignore the identity headers: a signed-out visitor arrives as `X-Pile-Requester-Entity: anonymous`, and nothing here depends on who it is. Never take a user id or a recipient from the body.
- Add a hidden honeypot field (`website`). When it is filled, store nothing and answer as if it worked.
- Write with `records/create` (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/tables/{table}/records/create`) and answer `{"ok": true}` (or the `303`). Never echo stored rows.

**Operations:**

- **Newsletter or waitlist:** trim and lowercase the email, then look it up in the `email` sort with `where` `{"email": "<address>"}` (`### Filter`): an exact match on the sorted column reads only that address's rows. Follow `next_cursor` until a row matches or the cursor is `null`: an empty first page does not mean the address is absent. If it exists, answer the same "thanks" and write nothing.
- **Confirm:** for a new address, create its `subscribers` row with `status: "pending"` and two random tokens, then send the confirmation template once, as a freestyle send with the address in `to`, the confirm and unsubscribe links as its variables and `idempotency_key` tied to the new row, `confirm:<row id>` (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/send`). A retry after a timeout repeats that key, so the address gets one email (`"replayed": true`, nothing sent again). The link opens the frontend's page, `<SITE_ORIGIN>/confirm?id=<row id>&token=<confirm token>`, which shows a Confirm button that posts both to the backend's `/confirm`. The server gets the row by id, compares the token, and sets `status: "confirmed"` with `"if": {"status": "pending"}` (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/update`). On `409 condition_failed` it reads the row again: already `confirmed` (a second click) answers `200`, anything else, such as an address that unsubscribed, answers `409 not_pending`. Opening the link changes nothing: mail scanners open links. The confirmation in full, with `reply_to` and the daily caps: `https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`.
- **Unsubscribe:** every email carries `<SITE_ORIGIN>/unsubscribe?id=<row id>&token=<unsubscribe token>`, a frontend page with the same kind of button, which posts to `/unsubscribe` and sets `status: "unsubscribed"`.
- **Contact form:** store the message. To tell the owner, send a notice template, a freestyle send to the owner's own address from the env set, with an `idempotency_key` per UTC hour (`notice:hour<N>`): the same key and body within 24 hours answers `"replayed": true`, so the owner gets at most one notice an hour. A page that only emails the owner needs no backend: `https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form`.
- **Short links:** `GET /r/<slug>` looks the slug up in the `slug` sort of `links`, adds one to its `clicks` with `{"inc": {"clicks": 1}}`, and answers `302` with `Location` set to the link's target. Root hands the redirect to the browser unchanged, whatever host it names. A redirect is an API answer, so short links stay on the backend's host (or a domain bound to it). The owner's agent adds links.
- **Counters:** `POST /like/<key>` and `POST /view/<key>` add one to the key's `counts` row with `records/{record_id}/update` and `{"inc": {"total": 1}}` (`https://simple-db.pilely.app/README.md` → `### Counter`); `GET /count/<key>` answers the total. To get a counter's row, create it with `"key"` set to `count:<key>` and `{"key": "<key>", "total": 0}` as its fields: `200` or `409 key_exists` both give its `id`, which never changes, so each box keeps it in memory. Concurrent increments never lose a count, on any number of servers. Count only keys the app knows (its pages, from the env set's `COUNTER_KEYS`), so visitors cannot create rows. Remember a like in the page's `localStorage` to hide the button.
- **Reading:** the owner's agent lists the tables with an app token for the backend app: `pilely_fetch POST <url> --as <api host>` (`https://pilely.app/README.md` → `### POST /~/mint/app_id_token`). It adds short links the same way.

**Who did what.** Every row the server writes carries the backend app's own pile uuid as `_submitter_user_id` and an empty `_submitter_handle` (`simple_db` → `### Submitter fields on every record`), whoever posted. A signed-out visitor has no identity anyway: what they typed (an email, a name) is in your own columns and is never verified.

**Box.** One box is enough for most sites: `simple_server` → `### POST /{app_uuid}/server/scale`, `count: 1`. The platform replaces it if it crashes, and a new version starts beside it and takes over before the old one is removed. The counter ids each box keeps in memory are only a cache: every count lives in `counts`.

**Server down.** With no live box the backend's host answers `503 pile_offline` (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 1). The pages still load: show "try again in a moment" on a failed post, and hide a count that does not answer.

## Access setup

**The apps** (`https://pilely.app/README.md` → `### POST /~/apps/register`):

| App | `app_type` | `access_mode` | Why |
| --- | --- | --- | --- |
| The frontend | `frontend` | `public` | The pages open for anyone, signed out. |
| The backend | `backend` | `public` | A `protected` or `private` backend answers every tokenless call the uniform `404` except on a public route, `/~/mint/anon` mints a token only for a `public` app, and only a `public` app can be bound to a custom domain (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`). |

Both modes are final at register (`https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`).

**The `server` group** (`https://simple-group.pilely.app/README.md` → `### POST /groups/create`, `### POST /groups/{group_nanoid}/members/add`): one group whose only member is the backend app (`subject_type: "app"`, its pile uuid), created and filled by the owner's agent acting on `simple_group` directly, with a token minted for `simple-group.pilely.app` itself (`pilely_fetch POST <url>` with no `--as`): no page, box or app token may change a group. An `app` member admits the app's boxes and never a person calling through the app, so what it guards is the owner's and the server's alone. It guards the tables and is the env set's `read_group`. Never add a person to it.

**Tables** (`https://simple-db.pilely.app/README.md` → `### Table access: policies`), in the backend app's database: every table (`subscribers`, `messages`, `links`, `counts`) carries the same ready-made policy set, the body of `access/set` and the access part of `tables/create` (`<server group id>` is the `server` group's id):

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

The server lists, creates and updates rows (confirm, unsubscribe, counters, clicks) through these policies; no policy names the anonymous or the authenticated group, and a box is in neither. The owner reads and writes every row whatever the policies say.

**Sorts**, chosen in the same `tables/create` call and with the same care as the policies (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order the server lists a table in, and no more, since each sort adds write units to every write and a copy of every row to storage.

| Table | Sorts | Why |
| --- | --- | --- |
| `subscribers` | `_created_at_ms`, `email` | The owner reads them newest first; the duplicate check is one exact read |
| `messages` | `_created_at_ms` (the default) | The owner reads them newest first |
| `links` | `slug` | `GET /r/<slug>` is one exact read |
| `counts` | none (`"sorts": []`) | Read by id only |

**The env set** (`https://simple-env.pilely.app/README.md` → `### Giving a box its env`): `APP_ID` (the backend app's own pile uuid: the `{app_id}` of its `simple_db` paths and its sends), `SITE_ORIGIN` (`https://` plus the frontend's host), `OWNER_EMAIL`, `CONFIRM_TEMPLATE_ID`, `NOTICE_TEMPLATE_ID` and `COUNTER_KEYS` (the keys the app counts, comma-separated). Its `read_group` is `server`. Leave its `write_group` `null`: in `simple_env`, a `null` group means nobody but the owner. In `simple_db` there is no `null` group to set: an API a table's policies leave out is the owner's alone.

**Email** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`): one account on the backend app, with just its `app_id`, and two templates from `### POST /accounts/{app_id}/templates/create`. Each template needs a `recipient`, the one address a template send of it goes to: give the owner's own; the server's freestyle sends ignore it and go to their `to`. Leave its `send_group` out, so no page can template-send it. The From name is the backend app's display title, so give it the site's name. The freestyle send takes 1 to 50 addresses in `to` and a stable `idempotency_key`. The app's freestyle sends stop at 500 recipients per UTC day (`429 daily_cap_exceeded`); that cap and the server's own code are the only bound on how often it sends, because no `@simple_limiter` policy counts the backend: the intake routes' policies are what keep visitors from making it send. Every send is billed to the owner.

**Public routes** on the backend (`https://pilely.app/README.md` → `### POST /~/apps/{pile_id}/public_routes/add`): one per path that takes a `POST`, with `access_kind: "public"` and `methods: ["POST"]`: `/subscribe`, `/confirm`, `/unsubscribe`, `/contact`, `/like`, `/view`. `GET` routes need none on a `public` app. Never a public route on `/`.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`): on `<api label>.pilely.app`, for each intake route (`POST /subscribe`, `POST /contact`, `POST /like/*`, `POST /view/*`, `GET /r/*`, ...), one policy keyed `ip`, set to what one person does by hand, and one keyed `all` as the route's ceiling. Give `/subscribe` and `/contact` the tightest limits: each `/subscribe` can send an email. A `user` key never counts a signed-out visitor (`### Who is counted`). How to size them: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

**Challenge policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /challenge_policies/create`): on `<api label>.pilely.app`, `POST` on the routes a bot would fill and that cost the owner most, here `/subscribe`. Root then refuses a post that carries no solved bot check with `403 challenge_required` before the server sees it, on a custom domain bound to the backend too, and strips the answer, so the server never handles one (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, items 1 and 3). A challenge is bound to the app it was started through, and root accepts its answer only on a call made through that same app (`https://simple-limiter.pilely.app/README.md` → `### Who may get a challenge`). A post to the backend's host is made through the backend app, so the page starts it with an anonymous token for the backend: `POST https://pilely.app/~/mint/anon` with `{"target": "<api host>"}` (`https://pam.pilely.app/specs/accounts_and_tokens` → `### /~/mint/exchange and /~/mint/anon`), then `POST https://simple-limiter.pilely.app/challenge` with that token (`### POST /challenge`), `solveChallenge()` from `@pilely/simple-limiter` on the answer, and the form's post with the same token as `Authorization` and the answer as `X-Pilely-Challenge`. The page's own `getChallenge()` would bind the challenge to the frontend app instead, and root would refuse it here as `challenge_failed`. One answer works for one post, within 5 minutes; on `403 challenge_required` or `challenge_failed` show "try again" and start over. Unsolved posts are never counted by the limiter policies. The bot check in full: `https://pam.pilely.app/recipes/abuse_protection/bot_check_on_public_writes`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); `simple_db` calls with an app token for the backend app (`--as <api label>.pilely.app`); `simple_group`, `simple_env`, `simple_server`, `simple_limiter` and `simple_email` with a token for that service itself (no `--as`). `<api pile_id>` and `<api label>.pilely.app` are the `pile_id` and `host` the backend's register answers, `<web pile_id>` and `<label>.pilely.app` the frontend's. The example is a launch site: a newsletter with confirmation, a contact form, a like counter per post and short links.

1. **Register the two apps**, each with its README (see Agent surface), and read the owner's email (`### POST /~/me`). Keep each `pile_id` and `host`; the bundle carries the backend's host, the env set the frontend's:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Launch"},
     "description_i18n": {"en": "News, a newsletter and a way to reach us"},
     "readme_md": "<the frontend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "backend",
     "title_i18n": {"en": "Launch"},
     "description_i18n": {"en": "Signups, contact messages, likes and short links, no sign-in"},
     "readme_md": "<the backend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/me --json
   ```

2. **Create the `server` group** on `simple_group` directly and add the backend app as an `app` member (keep its `group_nanoid`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Launch server"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<server group id>/members/add '{"subject_type": "app", "subject_id": "<api pile_id>"}'
   ```

3. **Create the backend app's database and its tables** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`, `### POST /apps/{app_id}/tables/create`), each with the policy set and its sorts in the same call:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/create --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "subscribers",
     "columns": [{"name": "email", "type": "text"}, {"name": "status", "type": "text"},
                 {"name": "confirm_token", "type": "text"}, {"name": "unsubscribe_token", "type": "text"}],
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
     "sorts": ["_created_at_ms", "email"]
   }' --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "messages",
     "columns": [{"name": "name", "type": "text"}, {"name": "email", "type": "text"}, {"name": "message", "type": "text"}],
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
     "table": "links",
     "columns": [{"name": "slug", "type": "text"}, {"name": "target_url", "type": "text"}, {"name": "clicks", "type": "integer"}],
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
     "sorts": ["slug"]
   }' --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "counts",
     "columns": [{"name": "key", "type": "text"}, {"name": "total", "type": "integer"}],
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
   ```

4. **Check the tables** (`### POST /apps/{app_id}/tables/list`): every policy of every table names `server` with `{}`, and no policy names another group:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/list '{"limit": 100}' --as <api label>.pilely.app --json
   ```

5. **Create the email account and the two templates** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`, `### POST /accounts/{app_id}/templates/create`), each with the owner's email as its `recipient` and no `send_group`; keep each template's id. The confirmation carries two placeholders, `confirm_url` and `unsubscribe_url`, each written in double curly braces where `<the confirm_url placeholder>` and `<the unsubscribe_url placeholder>` stand below, as the templates route shows; the send then names exactly those two in its `variables`. The notice has none, so the server sends it `"variables": {}`:

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<api pile_id>"}' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<api pile_id>/templates/create '{
     "name": "confirm signup", "subject": "Confirm your subscription",
     "html": "<p>Tap to confirm your subscription: <a href=\"<the confirm_url placeholder>\">Confirm</a>.</p><p>Not you? <a href=\"<the unsubscribe_url placeholder>\">Unsubscribe</a>.</p>",
     "recipient": "<the owner email>"
   }' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<api pile_id>/templates/create '{
     "name": "new contact messages", "subject": "New messages on your site",
     "html": "<p>Someone sent a message through your contact form. Ask your agent to read the new messages.</p>",
     "recipient": "<the owner email>"
   }' --json
   ```

6. **Create the env set, fill it and attach `server` as its `read_group`** (`https://simple-env.pilely.app/README.md` → `### POST /create`, `### POST /{env_id}/set`, `### POST /{env_id}/~/access/read_group/set`); keep its `id`:

   ```bash
   pilely_fetch POST https://simple-env.pilely.app/create '{"name": "launch"}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/set '{
     "APP_ID": "<api pile_id>", "SITE_ORIGIN": "https://<label>.pilely.app", "OWNER_EMAIL": "<the owner email>",
     "CONFIRM_TEMPLATE_ID": "<confirm template id>", "NOTICE_TEMPLATE_ID": "<notice template id>",
     "COUNTER_KEYS": "post-hello,post-roadmap,home"
   }' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/~/access/read_group/set '{"group": "<server group id>"}' --json
   ```

7. **Build the server** (`https://simple-server.pilely.app/README.md` → `### POST /{app_uuid}/binary/start-build`): zip the crate of Server code with `Cargo.toml` at the zip's root and no `target/`, and send it as the multipart part `source_bundle`. `pilely_fetch` sends JSON bodies only, so send this one call with an HTTP client that carries the owner's token for `simple-server.pilely.app`, as the README's example does. Then poll the build until `status` is `succeeded`; on `compile_failed`, read its logs (`### POST /{app_uuid}/binary/{version}/logs`):

   ```bash
   (cd launch_api && zip -r ../source.zip . -x 'target/*' '.git/*')
   curl -X POST https://simple-server.pilely.app/<api pile_id>/binary/start-build \
     -H "Authorization: Bearer <the owner's token for simple-server>" -H "Accept: application/json" \
     -F "source_bundle=@source.zip"
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/binary/<version> --json
   ```

8. **Run one box** with the env set (`### POST /{app_uuid}/server/scale`), then poll `status` until `has_target` is `true` and `rollout.state` is `steady`. Both answers carry the live `price` object: read its `line` to the owner:

   ```bash
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/server/scale '{"count": 1, "version": <version>, "env_id": "<env_id>"}' --json
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/status --json
   ```

9. **Create the limiter and challenge policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`, `### POST /challenge_policies/create`), one call per policy, before the routes open; the limits are examples. Repeat the `ip` and `all` pair for `/contact`, `/like/*`, `/view/*`, `/confirm`, `/unsubscribe` and `GET /r/*`:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "signups per ip", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/subscribe", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "signups, everyone", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/subscribe", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 300, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "likes per ip", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/like/*", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 60, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
     "name": "signup bot check", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/subscribe"
   }'
   ```

10. **Add the public routes** (`https://pilely.app/README.md` → `### POST /~/apps/{pile_id}/public_routes/add`), one call per path:

    ```bash
    pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/subscribe", "access_kind": "public", "methods": ["POST"]}' --json
    pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/confirm", "access_kind": "public", "methods": ["POST"]}' --json
    pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/unsubscribe", "access_kind": "public", "methods": ["POST"]}' --json
    pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/contact", "access_kind": "public", "methods": ["POST"]}' --json
    pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/like", "access_kind": "public", "methods": ["POST"]}' --json
    pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/view", "access_kind": "public", "methods": ["POST"]}' --json
    ```

11. **Add the first short link** as the owner, with an app token for the backend app:

    ```bash
    pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/links/records/create '{"fields": {"slug": "launch", "target_url": "https://<label>.pilely.app/posts/hello", "clicks": 0}}' --as <api label>.pilely.app
    ```

12. **Build the pages** with the backend's host in the bundle, install the packages at ranges the registry resolves, and upload the bundle to the frontend app (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    node .pilely/reference-code/npm/create-pilely-app/index.js app --services none --app-id <web pile_id> --no-install --json
    npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-limiter@^0.5.0 @tanstack/react-query@^5
    VITE_API_HOST=<api label>.pilely.app npm --prefix app run build
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

13. **Try it** signed out, from the frontend's pages: sign up, see the badge, get the email, confirm from its link, and sign up again with the same address and check no second email arrives; send the contact form and find the row with the owner's agent; like a post and read the count; open `https://<api label>.pilely.app/r/launch` and check the redirect and the click. With no token at all, check that a `POST` to a backend path with no public route answers `401`, a `POST /subscribe` with no answer answers `403 challenge_required`, and repeating `/like/<key>` past its `ip` limit answers `429`. Post a plain HTML form to `/contact` and check the `303` lands on "thanks":

    ```bash
    curl -i -X POST https://<api label>.pilely.app/contact -H "Accept: text/html" \
      --data-urlencode "name=Ada" --data-urlencode "email=ada@example.com" --data-urlencode "message=Hello"
    pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/messages/records/list '{"limit": 10}' --as <api label>.pilely.app --json
    ```

**Later changes:**

- **New code or changed env set:** one `### POST /{app_uuid}/server/scale` call with `count: 1`, the new `version` and the `env_id` (`roll: true` with the same `version` for changed values in the same env set, such as a new counter key). The platform starts the new box and removes the old one once the new one is `running`, so the forms keep answering. Wait until `status` shows `rollout.state: "steady"`.
- **New pages:** a new bundle on the frontend.
- **Close a form:** `### POST /~/apps/{pile_id}/public_routes/remove`.
- **Limits:** a limiter or challenge policy cannot be changed: disable it (`### POST /policies/{policy_id}/disable`, `### POST /challenge_policies/{policy_id}/disable`) and create a new one.
- **Tables:** columns are add-only (`### POST /apps/{app_id}/tables/{table}/columns/add`), and tables cannot be renamed or dropped.
- **New backend address:** claiming, changing or releasing its custom subdomain breaks the old host at once for forms on other sites and short links already shared: after a claim the old nanoid host answers a `301`, not the app, and after a change or a release the old subdomain host is gone, with no redirect (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`). Bind a custom domain to the backend for an address that never changes. A new frontend address changes `SITE_ORIGIN`: patch it and roll. Links in emails already sent keep working after a first claim of the frontend's subdomain (the old nanoid host forwards them), and stop working after a change or a release.

## Server code

A Rust crate, because `binary/start-build` builds one: `Cargo.toml` at the zip's root, built with `cargo build --release` (`simple_server` → `### POST /{app_uuid}/binary/start-build`). Beside the dependencies the platform's builder already holds, it names `serde_urlencoded`, which `axum` already depends on, to read a plain HTML form's body. The working reference backend, with its env-set loader and the full box contract, is on disk at `.pilely/reference-code/example_apps/managed_server/README.md`. `Cargo.toml`:

```toml
[package]
name = "launch_api"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "launch_api"
path = "src/main.rs"

[dependencies]
tokio = { version = "1", features = ["full"] }
axum = "0.8"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
serde_urlencoded = "0.7"
reqwest = { version = "0.12", default-features = false, features = ["rustls-tls", "json"] }
tracing = "0.1"
tracing-subscriber = "0.3"
```

`src/main.rs`: the env set read at boot, the signup with its duplicate check and once-only confirmation, confirm and unsubscribe, the contact form that takes JSON or a plain form, counters on known keys, and short links:

```rust
use std::{
    collections::HashMap,
    io::Read,
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{de::DeserializeOwned, Deserialize};
use serde_json::{json, Value};

const DB: &str = "https://simple-db.pilely.app";
const ENV: &str = "https://simple-env.pilely.app";
const EMAIL: &str = "https://simple-email.pilely.app";

struct App {
    http: reqwest::Client,
    token: String,
    app_id: String,
    site_origin: String,
    owner_email: String,
    confirm_template: String,
    notice_template: String,
    counter_keys: Vec<String>,
    /// Counter row ids, which never change. Only a cache: the counts live in `counts`.
    counter_ids: Mutex<HashMap<String, String>>,
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// 32 random bytes as hex, for a confirm or unsubscribe token.
fn random_token() -> String {
    let mut bytes = [0u8; 32];
    std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut bytes)).expect("no randomness");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn json_answer(status: u16, body: Value) -> Response {
    (StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR), Json(body)).into_response()
}

fn refuse(status: u16, code: &str) -> Response {
    json_answer(status, json!({"ok": false, "code": code}))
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

/// A page's fetch sends JSON; a plain HTML form sends a form body.
fn parse_body<T: DeserializeOwned>(headers: &HeaderMap, body: &Bytes) -> Option<T> {
    let kind = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    if kind.starts_with("application/json") {
        serde_json::from_slice(body).ok()
    } else if kind.starts_with("application/x-www-form-urlencoded") {
        serde_urlencoded::from_bytes(body).ok()
    } else {
        None
    }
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
        App {
            app_id: key("APP_ID"),
            site_origin: key("SITE_ORIGIN"),
            owner_email: key("OWNER_EMAIL"),
            confirm_template: key("CONFIRM_TEMPLATE_ID"),
            notice_template: key("NOTICE_TEMPLATE_ID"),
            counter_keys: key("COUNTER_KEYS").split(',').map(|k| k.trim().to_owned()).filter(|k| !k.is_empty()).collect(),
            counter_ids: Mutex::new(HashMap::new()),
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

    /// One freestyle send from this app's own account.
    async fn send(&self, to: &str, template: &str, variables: Value, key: &str) -> u16 {
        let send = json!({"to": [to], "template_id": template, "variables": variables, "idempotency_key": key});
        self.post(&format!("{EMAIL}/accounts/{}/send", self.app_id), send).await.0
    }

    /// The first row an exact match in a sort finds, following the cursor.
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

    /// A counter's row id: a keyed create answers it on 200 and on 409 alike.
    async fn counter_id(&self, key: &str) -> Option<String> {
        if !self.counter_keys.iter().any(|k| k == key) {
            return None;
        }
        if let Some(id) = self.counter_ids.lock().unwrap().get(key) {
            return Some(id.clone());
        }
        let create = json!({"key": format!("count:{key}"), "fields": {"key": key, "total": 0}});
        let (status, body) = self.db("counts/records/create", create).await;
        let id = match status {
            200 => body["record"]["id"].as_str()?.to_owned(),
            409 => body["id"].as_str()?.to_owned(),
            _ => return None,
        };
        self.counter_ids.lock().unwrap().insert(key.to_owned(), id.clone());
        Some(id)
    }

    /// JSON to a fetch; a 303 to the frontend's thanks page to a plain form.
    fn done(&self, headers: &HeaderMap) -> Response {
        let accept = headers.get(header::ACCEPT).and_then(|v| v.to_str().ok()).unwrap_or("");
        if accept.contains("text/html") {
            (StatusCode::SEE_OTHER, [(header::LOCATION, format!("{}/thanks", self.site_origin))]).into_response()
        } else {
            json_answer(200, json!({"ok": true}))
        }
    }
}

#[derive(Deserialize)]
struct Signup {
    email: String,
    #[serde(default)]
    website: String,
}

/// POST /subscribe (challenged): one row per address, one confirmation per row.
async fn subscribe(State(app): State<Arc<App>>, headers: HeaderMap, body: Bytes) -> Response {
    let Some(req) = parse_body::<Signup>(&headers, &body) else { return refuse(400, "bad_request") };
    if !req.website.is_empty() {
        return app.done(&headers); // the honeypot: store nothing, answer as if it worked
    }
    let Some(email) = clean_email(&req.email) else { return refuse(400, "bad_email") };
    match app.find_one("subscribers", "email", &email).await {
        Ok(Some(_)) => return app.done(&headers), // already known: the same thanks, nothing written
        Ok(None) => {}
        Err(()) => return refuse(503, "unavailable"),
    }
    let (confirm, unsubscribe) = (random_token(), random_token());
    let fields = json!({"email": email, "status": "pending", "confirm_token": confirm, "unsubscribe_token": unsubscribe});
    let (status, created) = app.db("subscribers/records/create", json!({"fields": fields})).await;
    let Some(id) = created["record"]["id"].as_str().filter(|_| status == 200) else { return refuse(503, "unavailable") };
    let variables = json!({
        "confirm_url": format!("{}/confirm?id={id}&token={confirm}", app.site_origin),
        "unsubscribe_url": format!("{}/unsubscribe?id={id}&token={unsubscribe}", app.site_origin),
    });
    let sent = app.send(&email, &app.confirm_template, variables, &format!("confirm:{id}")).await;
    if sent != 200 {
        // The row is stored; the owner's agent can resend later with the same key.
        tracing::warn!(status = sent, "confirmation not sent");
    }
    app.done(&headers)
}

#[derive(Deserialize)]
struct TokenAction {
    id: String,
    token: String,
}

/// POST /confirm and POST /unsubscribe: the row's id and its token, from the email's link.
async fn set_status(app: &App, req: TokenAction, token_column: &str, from: Option<&str>, to: &str) -> Response {
    if !is_record_id(&req.id) || req.token.len() != 64 {
        return refuse(400, "bad_link");
    }
    let path = format!("subscribers/records/{}", req.id);
    let row = match app.db(&format!("{path}/get"), json!({"consistent": true})).await {
        (200, got) => got["record"].clone(),
        (404, _) => return refuse(400, "bad_link"),
        _ => return refuse(503, "unavailable"),
    };
    if row[token_column].as_str() != Some(req.token.as_str()) {
        return refuse(400, "bad_link");
    }
    let mut update = json!({"fields": {"status": to}});
    if let Some(from) = from {
        update["if"] = json!({"status": from});
    }
    let now = match app.db(&format!("{path}/update"), update).await.0 {
        200 => return json_answer(200, json!({"ok": true, "status": to})),
        // 409 condition_failed: the row is no longer `from`. A second click on
        // a confirm link finds it confirmed; an unsubscribed row stays unsubscribed.
        409 => match app.db(&format!("{path}/get"), json!({"consistent": true})).await {
            (200, got) => got["record"]["status"].as_str().unwrap_or_default().to_owned(),
            _ => return refuse(503, "unavailable"),
        },
        _ => return refuse(503, "unavailable"),
    };
    if now == to {
        json_answer(200, json!({"ok": true, "status": to}))
    } else {
        refuse(409, "not_pending")
    }
}

async fn confirm(State(app): State<Arc<App>>, Json(req): Json<TokenAction>) -> Response {
    set_status(&app, req, "confirm_token", Some("pending"), "confirmed").await
}

async fn unsubscribe(State(app): State<Arc<App>>, Json(req): Json<TokenAction>) -> Response {
    set_status(&app, req, "unsubscribe_token", None, "unsubscribed").await
}

#[derive(Deserialize)]
struct Contact {
    name: String,
    email: String,
    message: String,
    #[serde(default)]
    website: String,
}

/// POST /contact: from a page's fetch or a plain HTML form on any site.
async fn contact(State(app): State<Arc<App>>, headers: HeaderMap, body: Bytes) -> Response {
    let Some(req) = parse_body::<Contact>(&headers, &body) else { return refuse(400, "bad_request") };
    if !req.website.is_empty() {
        return app.done(&headers);
    }
    let Some(email) = clean_email(&req.email) else { return refuse(400, "bad_email") };
    let (name, message) = (req.name.trim(), req.message.trim());
    if name.is_empty() || name.len() > 100 || message.is_empty() || message.len() > 5_000 {
        return refuse(400, "bad_message");
    }
    let fields = json!({"name": name, "email": email, "message": message});
    if app.db("messages/records/create", json!({"fields": fields})).await.0 != 200 {
        return refuse(503, "unavailable");
    }
    // At most one notice an hour: the same key and body within 24 hours is a replay.
    let hour = now_ms() / 3_600_000;
    app.send(&app.owner_email, &app.notice_template, json!({}), &format!("notice:hour{hour}")).await;
    app.done(&headers)
}

/// POST /like/{key} and POST /view/{key}: add one to a counter the app knows.
async fn add_one(State(app): State<Arc<App>>, Path(key): Path<String>) -> Response {
    let Some(id) = app.counter_id(&key).await else { return refuse(404, "no_such_counter") };
    match app.db(&format!("counts/records/{id}/update"), json!({"inc": {"total": 1}})).await {
        (200, body) => json_answer(200, json!({"total": body["record"]["total"]})),
        _ => refuse(503, "unavailable"),
    }
}

/// GET /count/{key}: the total, for anyone.
async fn count(State(app): State<Arc<App>>, Path(key): Path<String>) -> Response {
    let Some(id) = app.counter_id(&key).await else { return refuse(404, "no_such_counter") };
    match app.db(&format!("counts/records/{id}/get"), json!({})).await {
        (200, body) => json_answer(200, json!({"total": body["record"]["total"]})),
        _ => refuse(503, "unavailable"),
    }
}

/// GET /r/{slug}: count the click and send the browser to a link the owner added.
async fn short_link(State(app): State<Arc<App>>, Path(slug): Path<String>) -> Response {
    if slug.is_empty() || slug.len() > 64 || !slug.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return StatusCode::NOT_FOUND.into_response();
    }
    let link = match app.find_one("links", "slug", &slug).await {
        Ok(Some(link)) => link,
        Ok(None) => return StatusCode::NOT_FOUND.into_response(),
        Err(()) => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
    };
    let Some(target) = link["target_url"].as_str().filter(|t| t.starts_with("https://")) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if let Some(id) = link["id"].as_str() {
        app.db(&format!("links/records/{id}/update"), json!({"inc": {"clicks": 1}})).await;
    }
    (StatusCode::FOUND, [(header::LOCATION, target.to_owned())]).into_response()
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().init();
    let app = Arc::new(App::boot().await);
    let router = Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/subscribe", post(subscribe))
        .route("/confirm", post(confirm))
        .route("/unsubscribe", post(unsubscribe))
        .route("/contact", post(contact))
        .route("/like/{key}", post(add_one))
        .route("/view/{key}", post(add_one))
        .route("/count/{key}", get(count))
        .route("/r/{slug}", get(short_link))
        .with_state(app);
    let port = std::env::var("PORT").expect("PORT is not set");
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await.expect("cannot bind PORT");
    axum::serve(listener, router).await.expect("the server stopped");
}
```

Bind `0.0.0.0`, never `127.0.0.1`: root reaches the box over the private network. Log only method, path and status, never a token, an address or a message. Likes and views share one counter per key here; give them separate keys (`like:<post>`, `view:<post>`) for two numbers.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). The pages call the backend's routes with a plain `fetch` and no token, because every route here is open to signed-out visitors and nothing depends on who calls. The one challenged route, `/subscribe`, takes an anonymous token for the backend's host, minted by the page itself, so its bot check is bound to the backend app; `solveChallenge()` comes from `@pilely/simple-limiter` (`.pilely/reference-code/npm/simple-limiter/README.md`) and draws the corner badge while it works:

```tsx
import { useEffect, useState } from "react";
import { CHALLENGE_HEADER } from "@pilely/core";
import { solveChallenge, type Challenge } from "@pilely/simple-limiter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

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

// A bot check bound to the backend app: an anonymous token for its host,
// a challenge fetched with that token, solved in the page.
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

export function Subscribe() {
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState(""); // the honeypot, hidden from people
  const subscribe = useMutation({
    mutationFn: async () => {
      const { token, answer } = await backendChallenge(); // one fresh answer per post
      return post<{ ok: true }>("/subscribe", { email, website }, { authorization: `Bearer ${token}`, [CHALLENGE_HEADER]: answer });
    },
  });
  const code = subscribe.error instanceof ApiError ? subscribe.error.code : null;
  if (subscribe.isSuccess) return <p>Thanks. Check your inbox to confirm.</p>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); subscribe.mutate(); }}>
      <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
      <input className="visually-hidden" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} aria-hidden="true" />
      <button disabled={subscribe.isPending}>Subscribe</button>
      {code === "bad_email" && <p>That does not look like an email address.</p>}
      {(code === "challenge_required" || code === "challenge_failed") && <p>The check did not pass. Try again.</p>}
      {subscribe.error && !code && <p>Try again in a moment.</p>}
    </form>
  );
}

// The page the confirmation email links to: opening it changes nothing; the button posts.
export function ConfirmPage({ action }: { action: "confirm" | "unsubscribe" }) {
  const params = new URLSearchParams(window.location.search);
  const done = useMutation({ mutationFn: () => post<{ status: string }>(`/${action}`, { id: params.get("id"), token: params.get("token") }) });
  if (done.isSuccess) return <p>{action === "confirm" ? "You're subscribed." : "You're unsubscribed."}</p>;
  return (
    <main>
      <button disabled={done.isPending} onClick={() => done.mutate()}>{action === "confirm" ? "Confirm" : "Unsubscribe"}</button>
      {done.error && <p>This link does not work any more.</p>}
    </main>
  );
}

export function LikeButton({ counterKey }: { counterKey: string }) {
  const queryClient = useQueryClient();
  const remembered = `liked:${counterKey}`;
  const [liked, setLiked] = useState(false);
  useEffect(() => {
    try { setLiked(localStorage.getItem(remembered) === "1"); } catch { /* storage blocked */ }
  }, [remembered]);
  const total = useQuery({
    queryKey: ["count", counterKey],
    queryFn: async () => {
      const res = await fetch(`${API}/count/${encodeURIComponent(counterKey)}`);
      if (!res.ok) throw new ApiError(res.status, null);
      return ((await res.json()) as { total: number }).total;
    },
    retry: false,
  });
  const like = useMutation({
    mutationFn: () => post<{ total: number }>(`/like/${encodeURIComponent(counterKey)}`, {}),
    onSuccess: (answer) => {
      queryClient.setQueryData(["count", counterKey], answer.total);
      setLiked(true);
      try { localStorage.setItem(remembered, "1"); } catch { /* storage blocked */ }
    },
  });
  return (
    <button disabled={liked || like.isPending} onClick={() => like.mutate()}>
      ♥ {total.data ?? ""}
    </button>
  );
}
```

The counter's keys stay outside `["pilely"]`: they carry no token and nothing a sign-in changes. Never keep the anonymous backend token beyond the one post: it lives 15 minutes and works only on the backend's host. Mock mode (`https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`) has no fake of your server or of `/~/mint/anon`, so try these pages against the running backend, and the server alone with `PORT=8080 cargo run` and `curl`.

## Security pitfalls

- **Never give an intake table a policy naming the anonymous or the authenticated group.** Only the server and the owner touch these tables. Never add a person to `server`: a member reads every row directly.
- **Send only one confirmation per new address**, from a fixed template, keyed to its `subscribers` row. This is the `simple_email` README's double opt-in rule (`### POST /accounts/{app_id}/send` → `#### When to use`): at most one fixed-template confirmation to an address a visitor typed, with an `idempotency_key` tied to that address's row and no visitor text in the mail. Nothing else goes to an address until it is `confirmed`; the contact form never mails the address it was given.
- **Never put visitor text in an email.** Names and messages stay in the table; the owner's notice says only that something arrived.
- **Validate every field on the server.** Render stored text as text, never as HTML.
- **Redirect only to `SITE_ORIGIN` from the env set**, never to a URL from the request, `Origin` or `Referer`.
- **The challenge policies are the bot check, not the whole defence.** A solved puzzle costs a script a moment of work per post, it does not stop it: keep the limiter policies, the honeypot and the server's checks, and the `all` ceilings.
- **Start the challenge with the backend's anonymous token.** One the page's own `getChallenge()` starts is bound to the frontend app and fails on the backend's host.
- **Short links open only URLs the owner added.** Never send the browser to a URL from the request, and allow only `https://` targets.
- **Change state on `POST` only**, except the click count on `GET /r/<slug>`. The confirm and unsubscribe pages post; opening them changes nothing.
- **Signed-out counts are easy to inflate:** anyone can add to them, up to the limiter's ceilings. Never pay out or rank anything on them.
- **Count only keys the app knows.** A counter route that creates a row for any key lets a visitor fill the table.
- **Keep nothing on the server's disk.** Every row lives in `simple_db`; the counter ids in memory are only a cache.
- **Stored emails are personal data.** Honour unsubscribe at once and delete rows on request (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/delete`).
- **Tables longer than 100 rows:** follow the cursor, and narrow with `where` in a sort; the number of subscribers is `count: true`, never a walk of every row.
- **In `simple_env`, a `null` group means only the owner; in `simple_db`, an API no policy names is the owner's alone.** A box is in neither platform-wide group, so only a group holding the backend app as an `app` member lets the server in.
- **If the owner's balance runs out, the forms, counts and short links stop working,** and the box stops at the end of its paid hour. Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Everything here is charged to the owner, whoever posts, a stranger's script included (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages and the live `price` object, never from memory:

- **The server, always on:** the running box, every hour it runs, at the server-hour price, whether or not anyone posts; builds by the minute; logs by the GB; its share of the server network's traffic record (`https://pam.pilely.app/pricing/service_cost`, Servers). The live price is the `price` object on `status`, `server/add` and `server/scale` (`simple_server` → `## Response format`, `### What it costs`). Starting a server or a build needs a balance of at least 10 server-hours.
- **Each post and read:** each answer the backend sends, every redirect and count included, as app traffic, and the frontend's files from the public CDN (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Each row and each count:** every create, update, `inc` and lookup the server makes, at the `@simple_db` row plus its units; each sort adds write units to every write (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Email:** each confirmation and each owner notice, one email per recipient at the `@simple_email` row; a replayed send is not billed again (`https://pam.pilely.app/pricing/service_cost`, Per service).
- **The env set:** each read at boot and each owner call, at the `@simple_env` row.
- **Storage:** the rows by their billed size (each sort stores every row once more), the source zips and built binaries, and the env set (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter and challenge policies, and the calls they refuse: a post refused by a limit or a failed bot check is not counted as traffic (`https://pam.pilely.app/pricing/traffic`, What counts and what does not). That is why the limits sit in front of every intake route.

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

Each app has its own `README.md`, sent as `readme_md` with its registration and replaced with `update_readme` whenever it changes, and served at `https://<label>.pilely.app/README.md`. Anyone can read both.

- **The backend's:** what the app is: anyone submits, counts or follows a link without signing in, only the owner reads; the app's id and address; every intake route: method, path, fields with types and length caps, the answers (`400`, `429`, `403 challenge_required` on `/subscribe` and how to start its challenge with the backend's anonymous token, the `303` to a plain form), and that it needs no sign-in; `GET /count/<key>` and `GET /r/<slug>`; every table: name, purpose, columns with types and meaning, its sorts, and that only the owner and the server reach it; how the owner's agent reads the tables, adds a short link, adds a counter key (patch `COUNTER_KEYS` and roll), reads counts and exports confirmed subscribers, always with an app token for this app, and never sending to a `pending` address; and each email template and its variables.
- **The frontend's:** what the site is, and that its forms post to the backend, whose `README.md` lists the routes.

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