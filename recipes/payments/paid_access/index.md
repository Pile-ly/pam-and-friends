# Paid access

People pay the owner through Stripe, and paying unlocks something: a subscription, lifetime access, a download, or an order the app fulfils. Two apps. The frontend app holds the pages and the public previews. The backend app's `simple_server` server creates Stripe Checkout Sessions, receives Stripe's webhook on a public route, records each buyer's status in a `simple_db` row, and serves the paid tables and files itself to buyers whose row grants access, with the Stripe keys in a `simple_env` set. The money goes from the buyer straight to the owner's own Stripe account: `simple_payment` only mints the Stripe test account the keys come from, and the app never calls it at runtime (`https://simple-payment.pilely.app/README.md` → `### The app never calls simple_payment at runtime`). The example throughout is a paid course: a monthly plan and a lifetime plan, lessons with downloadable files, and free previews anyone can read.

## What it fits

SaaS subscription, paid membership or community, online course, paid newsletter archive, digital downloads (templates, presets, e-books), event tickets, a small online store, and a supporter tier with perks. A shop where customers pay as guests, with orders and stock, is the same server code with orders instead of buyers (Guest checkout, orders and stock, below); its three-app shape with a back office is `https://pam.pilely.app/recipes/server/two_frontends_one_backend`.

A one-time sale where nothing in the app changes after the payment (Stripe's receipt or an emailed file is the whole delivery) needs no server: a frontend app sells it through a Stripe Payment Link or the Buy Button, with only the `pk_test_` publishable key in the bundle (`https://simple-payment.pilely.app/README.md` → `### What a frontend app can sell`). Everything else here needs the server. When an app needs a server at all: `https://pam.pilely.app/recipes/server`.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend app at `https://<label>.pilely.app` (or a custom domain bound to it) | The pages: plans, previews, lessons, account | Anyone | The owner's agent, with `bundle/start` and `bundle/commit` |
| The backend app at `https://<api label>.pilely.app` (or a custom domain bound to it), served by its `simple_server` server | The API routes `/api/checkout`, `/api/me`, `/api/billing_portal` and the paid content routes (`/api/lessons`, `/api/lessons/<id>/download`); `GET /checkout/done`; the webhook route `/webhooks/stripe` | Signed-in users (`/api/*`), the buyer's browser (`/checkout/done`), Stripe (webhook) | The owner's agent, by building and calling `server/scale` |
| A `simple_env` set | `APP_ID`, `FRONTEND_APP_ID`, `SITE_ORIGIN`, `PLANS` (each plan's price id and mode), `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | The backend's server, at boot | The owner's agent (ids, test keys by name), the owner (live keys) |
| The `simple_payment` sandbox, on the backend app | The Stripe test account and its test keys, until the owner claims it | The owner's agent | |
| `subscriptions` table, in the backend app's database | One row per buyer, keyed by the buyer's Pilely user id: `user_id`, `plan`, `status`, `customer_id`, `subscription_id`, `payment_intent_id`, `period_end_ms` | The server | The server |
| `stripe_events` table, in the backend app's database | One row per Stripe event received, keyed by the event id, with `type` and `status` | The server | The server |
| Paid tables in the backend app's `simple_db`, files included in their `file` columns | `lessons`: `title`, `body`, `position`, `file` | The server, for buyers whose row grants access | The owner's agent, through the backend app |
| Public tables and files, in the frontend app | `plans` (name, price shown, what it includes), `previews` (title, excerpt, `image`) | Anyone, through the frontend app | The owner |
| `simple_group` | `api_callers` (one `app` member: the frontend app) and `server` (one `app` member: the backend app); the public tables also name the two platform-wide groups (anonymous, authenticated) | | The owner's agent |
| `simple_limiter` | Limits on checkout, the success route, the paid content routes and the webhook | | |

**Who holds what.** The public content lives in the frontend app, because its pages read it directly: a `simple_db` table, and every file it holds, answer only calls made through their own app (`https://simple-db.pilely.app/README.md` → `## Auth`), and a page holds the frontend app's token. The payment records and the paid content live in the backend app, because only its server writes the one and serves the other. The server calls with its box's backend token, which is the backend app acting as itself, never the owner (`https://simple-server.pilely.app/README.md` → `### The box's backend token`): it reads the env set, reads and writes its tables and reads its files only because the `server` group, which holds the backend app as an `app` member, guards them. No box, page or app token can change a group, so a purchase is recorded in the buyer's `subscriptions` row, and the server, not a group, decides who reads paid content. The server never reads the frontend app's data.

**The server.** Its binary listens on `PORT` (`8080`) and answers `GET /healthz` with a `2xx` (`simple_server` → `### What a box runs`). It reads its env set once at boot from `SIMPLE_ENV_ID` (``### The box's env set — `SIMPLE_ENV_ID` ``), and calls Stripe's API at `https://api.stripe.com/v1` with the secret key from it, over HTTPS, the only egress a box has besides HTTP.

**How the pages call the server.** The pages load `https://pilely.app/~/client.js` and call everything with `window.pilely.fetch` (`https://pam.pilely.app/specs/frontend_apps` → `### The browser runtime`): the frontend's own public tables and files on the `simple-*` hosts, and the backend's host, put in the bundle at build time. A buyer signs in to the frontend app. The token the page sends is another app's token on the backend's host, so root admits it only on a path covered by an `app` public route whose group holds the frontend app (`https://pam.pilely.app/specs/backend_apps` → `### What a backend app is for`, item 2). The backend has one, `/api`, admitting `api_callers`, and root answers the page's CORS preflight there (`### Forwarding to backend apps`, item 7). The server learns who is calling from the forwarded identity (item 3): it acts only when `X-Pile-Requester-Entity` is `user:<id>` and `X-Pile-Requester-App` is the backend's own pile uuid (this app's own token, for example the buyer's agent) or the frontend app's id, both from the env set, and takes the caller's user id from that entity.

**Buying:**

- **Checkout:** the page calls `POST /api/checkout` with a plan key. The server takes the plan's price id and mode from `PLANS` in the env set, never from the request, and creates a Stripe Checkout Session (`POST https://api.stripe.com/v1/checkout/sessions`; Stripe's reference: `https://docs.stripe.com/api/checkout/sessions/create`) with `client_reference_id` and `metadata[pilely_user_id]` set to the caller's user id, `metadata[plan]` set to the plan key, the same two on the subscription (`subscription_data[metadata]`) for a subscription plan, and the caller's Stripe customer id when their row has one (`customer`); a one-time plan with no customer yet sends `customer_creation=always`, so every buyer has a customer id the refund and dispute events can be traced back by. It answers the session URL, and the page navigates to it. The success URL is the server's own `https://<X-Pile-Original-Host>/checkout/done?session_id={CHECKOUT_SESSION_ID}`, built from the host the call used (`### Forwarding to backend apps`, item 3), so it works on `<api label>.pilely.app` and on a bound custom domain alike; Stripe puts the session id in for the placeholder (`https://docs.stripe.com/payments/checkout/custom-success-page`). The cancel URL is the frontend's plans page, `<SITE_ORIGIN>/plans`, from the env set.
- **Success route:** `GET /checkout/done` re-fetches that session from Stripe with the secret key (`GET https://api.stripe.com/v1/checkout/sessions/<id>`; `https://docs.stripe.com/api/checkout/sessions/retrieve`), applies it exactly as the webhook would (same row, same status), and answers `303` with `Location` set to the frontend's page, `<SITE_ORIGIN>/welcome`: root hands every redirect to the browser unchanged (item 1). It is a navigation, so it carries no token and arrives as `X-Pile-Requester-Entity: anonymous`; it needs no identity, because the session id is what it acts on and the session names the buyer, and on a `public` backend a tokenless `GET` reaches the server (item 4). It is outside `/api`, where a tokenless call is refused. If the re-fetch fails it still sends the buyer to the welcome page, and the webhook applies the payment.
- **Webhook:** `POST /webhooks/stripe`. Verify Stripe's signature over the raw body with the signing secret, else answer `400` (Server code; Stripe's description: `https://docs.stripe.com/webhooks`, "Verify webhook signatures manually"). The `Stripe-Signature` header reaches the server unchanged; `Authorization` never does, because it carries Pilely credentials (`### Forwarding to backend apps`, item 5), so the signature is the only proof the call is Stripe's. Create the event's `stripe_events` row with `"key"` set to the event id and `status: "received"` (`https://simple-db.pilely.app/README.md` → `### Create once per external event`). On `409 key_exists` the event was seen before: read the row the answer names, and if it is `done` answer `200` and do nothing more. Otherwise re-fetch the session, subscription or charge from Stripe, write the buyer's `subscriptions` row, update the event row to `status: "done"`, then answer `200`. Answer `5xx` if any step fails, so Stripe sends it again (for up to three days live, a few hours in a sandbox); a second run is safe because it re-fetches from Stripe and every write is keyed or conditional. Events the app does not use answer `200` at once.
- **The buyer's row:** create it with `"key"` set to the buyer's user id; `409 key_exists` names the row that exists, so two events or two boxes never make a second one. To change it, read it with `{"consistent": true}`, decide from the re-fetched Stripe object, and update with `"if_version"` set to the `_version` read; on `409 version_conflict` another event wrote first: start again (`simple_db` → `### Compare-and-set loop`).
- **Stripe customer to Pilely user:** the user id comes from `client_reference_id` or the session's and subscription's metadata; the row stores the customer id beside it. A refund or a dispute names only the charge, whose `customer` the server looks up by `eq` on `customer_id` (`simple_db` → `### Filter`), following `next_cursor` until a row matches or the cursor is `null`: an empty first page does not mean the user is absent.
- **Grant:** a subscription whose status is `active` or `trialing`, or a paid one-time session: write that status (`paid` for a one-time plan) into the buyer's row. A row in a granting status, with a period end still ahead for a subscription, is what unlocks paid content.
- **Revoke:** `canceled`, `unpaid`, `incomplete_expired`, a refund (`refunded`) or a dispute (`disputed`): write that status, so the row no longer unlocks anything. The example keeps `past_due` granting during Stripe's payment retries; take it out of the granting set to lock a buyer out at the first failed renewal.
- **Manage or cancel:** `POST /api/billing_portal` opens a Stripe Customer Portal session for the caller's customer id (`POST https://api.stripe.com/v1/billing_portal/sessions`; `https://docs.stripe.com/api/customer_portal/sessions/create`), with the return URL `<SITE_ORIGIN>/account`. Cancelling there sends `customer.subscription.updated` and, at the period end, `customer.subscription.deleted`.

**Showing "subscribed":** the page calls `GET /api/me`; the server answers the caller's plan, status, period end and whether it grants access, from their row. If the period has ended while the row still grants, it re-fetches the subscription from Stripe and fixes the row first. If `/api/me` does not grant yet when the welcome page opens, the page retries it briefly before it shows the plans.

**Paid content:** the pages call the server's content routes, under `/api`: `GET /api/lessons` lists the `lessons` rows, and `POST /api/lessons/<id>/download` asks `simple_db` for the lesson file's link (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/tables/{table}/records/{record_id}/files/{column}/download`, as an `app` member of the group the table's `files/download` policy names) and answers that link, valid 5 to 10 minutes, in JSON, which the page opens at once. Any caller whose row does not grant gets `404`: show the plans. The check runs on every content route, not only on the first page.

**Several products:** one plan key per course or tier in `PLANS`, and each content route checks the plan it belongs to (a `plan` column on the paid table, compared with the row's `plan`); or one row per purchase, keyed `<user id>:<product>`, for buyers who own several things at once.

**Guest checkout, orders and stock.** For a shop, tickets or anything bought without signing in, the server sells orders instead of access, and the owner keeps the catalog in a server-only `products` table instead of Stripe:

- `POST /shop/checkout` carries product ids and quantities, nothing else. The server reads each product, refuses a line whose product is inactive or out of stock, creates an `orders` row in `pending` with `lines` (product id, name, unit price, quantity) and `amount_cents` copied from the rows, then creates a Checkout Session in `payment` mode priced from the rows (`line_items[i][price_data]`, so there is no Stripe catalog to keep in step), with `metadata[order_id]` set to the order's id, `shipping_address_collection` when the goods ship, and the success URL `<SHOP_ORIGIN>/order/<order id>?session_id={CHECKOUT_SESSION_ID}`. It writes the session id into the order with `if_version: 1` and answers the session URL. Stripe's Checkout page collects the email and the address, so the storefront has no form and no sign-in.
- The webhook, on `checkout.session.completed` (and `checkout.session.async_payment_succeeded` for a delayed method), re-fetches the session, checks `payment_status` is `paid`, and moves the order from `pending` to `paid` with `"if": {"status": "pending"}`, storing the email, the address and the payment intent from the session. Then the stock: for each line, read the product with `{"consistent": true}`, and if `stock` covers the quantity, update it with `"if_version"` and `inc` set to minus the quantity; on `409 version_conflict` read again. Each line then gets its marker in the order's `lines`, `"stock": "taken"` or `"short"`, with `"if_version"` on the order. When any line is `short`, set the order to `oversold` for the owner to refund or back-order. A cart holds nothing: stock is taken only when payment is confirmed. On `checkout.session.expired` the order goes from `pending` to `abandoned`; on `charge.refunded` the order the payment intent names goes to `refunded`.
- When any step fails, the webhook answers `503`, so Stripe sends the event again. Every write is conditional and the retry skips every line already marked, so the second run moves nothing twice, except a line whose stock write landed and whose marker did not: that one is taken again, and its stock reads low, never high (Server code, after the shop's routes). A paid order then gets its receipt from the server's freestyle send (`https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`).
- The order page proves the buyer by the session id: `GET /shop/orders/<id>?session_id=<id>` answers `404` unless it equals the row's `stripe_session_id`. The full storefront, dashboard and order page: `https://pam.pilely.app/recipes/server/two_frontends_one_backend`, which takes its checkout and webhook routes from Server code below.

**Server down:** with no live box the backend's host answers `503 pile_offline` (`### Forwarding to backend apps`, item 1). The pages and the public previews are the frontend app's and keep working; paid content and checkout stop with the server, because the server serves both. Run two boxes (`count: 2` in `server/scale`) and show "unavailable right now" when a call fails, never "you have not paid". Stripe retries the webhook, so no payment is lost while the server is away.

## Access setup

**The apps** (`https://pilely.app/README.md` → `### POST /~/apps/register`):

| App | `app_type` | `access_mode` | Why |
| --- | --- | --- | --- |
| The frontend | `frontend` | `public` | The plans and previews open signed out; the paid content is the backend's, behind `/api`. |
| The backend | `backend` | `public` | A tokenless `GET` must reach `/checkout/done` and Stripe's tokenless `POST` must reach the webhook, and only a `public` app can be bound to a custom domain (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`). The `/api` route makes it stricter there. |

Both modes are final at register (`https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`).

**Groups** (`https://simple-group.pilely.app/README.md` → `### POST /groups/create`, `### POST /groups/{group_nanoid}/members/add`), created and filled by the owner's agent acting on `simple_group` directly, with a token minted for `simple-group.pilely.app` itself (`pilely_fetch POST <url>` with no `--as`): no page, box or app token may change a group. `api_callers`, holding the frontend app as `subject_type: "app"`. `server`, holding the backend app the same way (its pile uuid). In `api_callers`, the group of an `app` public route, the `app` member lets root admit a token of the frontend app on the backend's host, a buyer's page token included (`https://pam.pilely.app/specs/backend_apps` → `### What a backend app is for`, item 2). In `server`, which guards the backend's tables, files and env set, the `app` member matches only the backend app acting as itself, its boxes, and never a person calling through it, so what `server` guards is the owner's and the server's alone. Never add a user to `api_callers` or `server`. The public tables also name the two platform-wide groups, which every app shares and nobody creates: the anonymous group (every signed-out visitor) and the authenticated group (every signed-in person); a box is in neither. Get each id from `simple_group`, free to any caller through any app: `POST https://simple-group.pilely.app/groups/anonymous` and `POST https://simple-group.pilely.app/groups/authenticated` answer it as `group_nanoid` (`### The anonymous and authenticated groups`); a page gets them from `anonymousGroupId()` and `authenticatedGroupId()` in `@pilely/simple-group`. The policies below write them `<anonymous group id>` and `<authenticated group id>`. An API a table's policies leave out is the owner's alone.

**Tables** (`simple_db` → `### Table access: policies`):

| Table | App | Who lists, reads and downloads | Who creates, updates, deletes and uploads |
| --- | --- | --- | --- |
| `subscriptions` (or `orders`), `stripe_events` | The backend | The server | The server |
| Each paid table (`lessons`, ...) | The backend | The server | The owner |
| Each public table (`plans`, `previews`, ...) | The frontend | Everyone, signed out or signed in | The owner |

The ready-made policy sets, each the body of `access/set` and the access part of `tables/create` (`<server group id>` is the `server` group's id). `subscriptions` and `stripe_events` (and `orders` and `products` for a shop):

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

Each paid table: `records/list`, `records/get` and `files/download`, each `[{"group": "<server group id>", "rows": {}}]`, and nothing else, with `"deny_group": null`. The owner writes it from their own surfaces through the backend app; the server only reads it.

Each public table, in the frontend app:

```json
{ "policies": {
    "records/list":   [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "records/get":    [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "files/download": [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ] },
  "deny_group": null }
```

The rows the server creates carry the backend app's pile uuid as `_submitter_user_id`; the buyer's id is in the row's own `user_id` column.

**Sorts**, chosen in the same `tables/create` call and with the same care as the policies (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order the pages list a table in, and no more, since each sort adds write units to every write and a copy of every row to storage. `lessons`, `plans` and `previews` take `position`, the order the pages show, instead of sorting in the page; `subscriptions` and `stripe_events` are looked up by key and by `eq` and take `"sorts": []`.

**Files** (`https://simple-db.pilely.app/README.md` → `### File columns`): each file lives in a `file` column of the row that holds it, and that table's policies decide who uploads, reads, replaces and deletes it. Paid files are attached by the owner's agent with an app token for the backend app (`pilely_fetch POST <url> --as <api host>`) to rows of the paid tables, whose read policies name only `server`, so only the owner and the server read them. Preview images are attached by the owner to rows of the frontend app's public tables, which anyone reads. Clearing a field, attaching a new upload in its place or deleting its row deletes the old file. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.

**Env set** (`https://simple-env.pilely.app/README.md` → `### Giving a box its env`): `APP_ID` (the backend's own pile uuid: the `{app_id}` in its `simple_db` paths), `FRONTEND_APP_ID`, `SITE_ORIGIN` (`https://` plus the frontend's host), `PLANS` (a JSON object: each plan key with its `price` id and its `mode`, `subscription` or `payment`), `PORTAL_CONFIGURATION` (the sandbox's Customer Portal configuration id; unset at go-live, when the portal settings the owner saves in their dashboard are the default), `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`; `server` as its `read_group`, `write_group` left `null`. In `simple_env`, `null` means only the owner.

**Keys go through the keychain** (`https://pam.pilely.app/helper_tool/pilely_secret_store`, and `https://pam.pilely.app/helper_tool/pilely_fetch` → "Secrets"). No Stripe secret ever passes through your context, a task, an artifact or chat: each is saved to the keychain under the backend's host the moment it appears, and used only by its name. Where each key belongs (`https://simple-payment.pilely.app/README.md` → `### POST /stripe/sandbox_management/{sandbox_uuid}/keys`):

- `pk_test_`, the publishable key, may ship anywhere, the bundle included, and is not a secret. This recipe needs none: Stripe's Checkout page is Stripe's. A Payment Link or a Buy Button on a frontend-only page uses it.
- `sk_test_`, the secret key, lives only in the env set the box reads at boot, and in the keychain as `STRIPE_SECRET_KEY`: never in the bundle, the source, a `README.md` or a table.
- `ek_`, the MCP key, is the building agent's own credential, kept in the keychain as `STRIPE_MCP_KEY`; it expires 7 days after the claim. The app never uses it.
- `whsec_`, the webhook's signing secret, is shown once, in the answer that creates the endpoint, and kept as `STRIPE_WEBHOOK_SECRET`.
- The live keys, `STRIPE_SECRET_KEY_LIVE` (`sk_live_`) and `STRIPE_WEBHOOK_SECRET_LIVE` (the live `whsec_`), are saved by the owner, in the window Pam opens for them. Never ask for them.

How the tool moves them:

- **Saving the sandbox's keys:** add `--json --save-secret keys.secret_key=<api host>/STRIPE_SECRET_KEY --save-secret keys.mcp_key=<api host>/STRIPE_MCP_KEY` to the `create` call. `keys.publishable_key` is not a secret and prints as it is.
- **Calling Stripe:** `pilely_fetch POST https://api.stripe.com/v1/<path> '<form body>' --bearer-secret <api host>/STRIPE_SECRET_KEY` (a `GET` takes `--bearer-secret` too). Stripe's API takes a form body, `name=Monthly&...`, authenticated with the secret key as a bearer token (`https://docs.stripe.com/api/authentication`).
- **Saving the webhook's secret:** add `--save-secret secret=<api host>/STRIPE_WEBHOOK_SECRET` to the `POST https://api.stripe.com/v1/webhook_endpoints` call (`https://docs.stripe.com/api/webhook_endpoints/create`).
- **Filling the env set:** write each secret as `[[secret:<api host>/<NAME>]]` inside the JSON body of `simple_env`'s `set` or `patch`, and the tool puts the value in on its way. It does this only for `simple-env.pilely.app` and `api.stripe.com`.
- **Reading back never works:** every answer prints a saved key as `<saved to keychain: ...>` and anything else that looks like a Stripe secret as `<redacted>`, so a key you did not save on the way in cannot be read back. The sandbox's keys can be fetched again from `### POST /stripe/sandbox_management/{sandbox_uuid}/keys` with the same `--save-secret` options; the webhook's cannot: roll it in Stripe instead.
- **When a key is missing** (`no secret saved as ...`): never ask for its value. Say so in your answer, naming the key, and Pam has the owner save it.

**Public routes** on the backend (`### POST /~/apps/{pile_id}/public_routes/add`):

| `path_prefix` | `access_kind` | `group_nanoid` | `methods` |
| --- | --- | --- | --- |
| `/api` | `app` | `api_callers` | `["GET", "POST"]` |
| `/webhooks/stripe` | `public` | | `["POST"]`, optionally `ip_allow_cidrs` with Stripe's webhook IPs |

No route on `/checkout`: the `public` mode admits its tokenless `GET`. Stripe publishes its webhook IPs at `https://docs.stripe.com/ips`; an `ip_allow_cidrs` list must be kept in step with it by hand, and the signature check is the guard either way.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), all on `<api label>.pilely.app`: `POST /api/checkout` keyed `user`, tight; the paid content routes keyed `user`; `GET /checkout/*` keyed `ip`; `POST /webhooks/**` keyed `all`, well above Stripe's normal volume. A policy on `simple-db.pilely.app` would not count the paid reads: the server makes them, and the app's own server is never counted (`### Who is counted`). For a per-member usage cap, add a 30-day policy (`window_secs: 2592000`) keyed `user` on the content routes; it counts 30 days from the member's first counted call, not a calendar month, so it does not follow the billing period (`### How a window counts`). The owner is never counted. For a guest shop, key `/shop/*` by `ip`: `user` counts nobody signed out. How to size them: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes with no `--as` (the login token); `simple_db` calls with an app token for the app that owns the database (`--as <api label>.pilely.app` for the backend's, `--as <label>.pilely.app` for the frontend's); `simple_group`, `simple_env`, `simple_server`, `simple_limiter` and `simple_payment` with a token for that service itself (no `--as`); `api.stripe.com` with the saved key (`--bearer-secret`). `<api pile_id>` and `<api label>.pilely.app` are the `pile_id` and `host` the backend's register answers, `<web pile_id>` and `<label>.pilely.app` the frontend's.

1. **Register the two apps**, each with its README (see Agent surface). Keep each `pile_id` and `host`; decide the backend's address now, because the bundle, the success URL and the Stripe webhook endpoint carry it:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Clay Class"},
     "description_i18n": {"en": "Pottery lessons, monthly or for life"},
     "readme_md": "<the frontend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "backend",
     "title_i18n": {"en": "Clay Class API"},
     "description_i18n": {"en": "Checkout, membership and the paid lessons"},
     "readme_md": "<the backend README.md, see Agent surface>"
   }' --json
   ```

2. **Create the Stripe sandbox on the backend app** (`https://simple-payment.pilely.app/README.md` → `### POST /stripe/sandbox_management/create`). Ask the owner for the two-letter code of the country their Stripe account will be in; the body is exactly this pair. Save `sk_test_` and `ek_` to the keychain in the same call, and keep `sandbox.sandbox_uuid`. At most 3 creations a day, one sandbox per app (`409 sandbox_already_exists`: read its `status` instead):

   ```bash
   pilely_fetch POST https://simple-payment.pilely.app/stripe/sandbox_management/create '{"pile_id": "<api pile_id>", "country": "US"}' --json \
     --save-secret keys.secret_key=<api label>.pilely.app/STRIPE_SECRET_KEY \
     --save-secret keys.mcp_key=<api label>.pilely.app/STRIPE_MCP_KEY
   ```

3. **Create the products, the prices and the webhook endpoint in the sandbox**, with the saved key (Stripe's references: `https://docs.stripe.com/api/products/create`, `https://docs.stripe.com/api/prices/create`, `https://docs.stripe.com/api/webhook_endpoints/create`). Keep each price id (`price_...`, not a secret), and save the endpoint's `whsec_` from its create answer, the only one that shows it:

   ```bash
   pilely_fetch POST https://api.stripe.com/v1/products 'name=Clay Class membership' \
     --bearer-secret <api label>.pilely.app/STRIPE_SECRET_KEY
   pilely_fetch POST https://api.stripe.com/v1/prices 'product=<prod id>&unit_amount=900&currency=usd&recurring[interval]=month' \
     --bearer-secret <api label>.pilely.app/STRIPE_SECRET_KEY
   pilely_fetch POST https://api.stripe.com/v1/prices 'product=<prod id>&unit_amount=9900&currency=usd' \
     --bearer-secret <api label>.pilely.app/STRIPE_SECRET_KEY
   pilely_fetch POST https://api.stripe.com/v1/webhook_endpoints \
     'url=https://<api label>.pilely.app/webhooks/stripe&enabled_events[]=checkout.session.completed&enabled_events[]=checkout.session.async_payment_succeeded&enabled_events[]=customer.subscription.created&enabled_events[]=customer.subscription.updated&enabled_events[]=customer.subscription.deleted&enabled_events[]=charge.refunded&enabled_events[]=charge.dispute.created' \
     --bearer-secret <api label>.pilely.app/STRIPE_SECRET_KEY \
     --save-secret secret=<api label>.pilely.app/STRIPE_WEBHOOK_SECRET
   pilely_fetch POST https://api.stripe.com/v1/billing_portal/configurations \
     'features[subscription_cancel][enabled]=true&features[subscription_cancel][mode]=at_period_end&features[payment_method_update][enabled]=true&features[invoice_history][enabled]=true' \
     --bearer-secret <api label>.pilely.app/STRIPE_SECRET_KEY
   ```

   Keep the portal configuration's id (`bpc_...`) for the env set: Stripe opens a Customer Portal session only for an account with a portal configuration, and in the sandbox, which has no dashboard until the owner claims it, the server names this one (`https://docs.stripe.com/api/customer_portal/configurations/create`). Renewals and failed renewals need no `invoice.*` events: each moves the subscription's status, which arrives as `customer.subscription.updated`, and the server re-fetches the subscription either way. For a guest shop, enable `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired` and `charge.refunded` (a `charge.dispute.created` also enabled is answered `200` and left to the owner's Stripe dashboard), and create no products, prices or portal: the server prices each session from its `products` rows.

4. **Create the two groups** on `simple_group` directly, add each app to its group, and read the two platform-wide group ids (keep each `group_nanoid`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Clay Class server"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Clay Class API callers"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<server group id>/members/add '{"subject_type": "app", "subject_id": "<api pile_id>"}'
   pilely_fetch POST https://simple-group.pilely.app/groups/<api_callers group id>/members/add '{"subject_type": "app", "subject_id": "<web pile_id>"}'
   pilely_fetch POST https://simple-group.pilely.app/groups/anonymous --json
   pilely_fetch POST https://simple-group.pilely.app/groups/authenticated --json
   ```

5. **Create the env set, fill it with the ids, the plans and the keys by name, and attach `server`** (`https://simple-env.pilely.app/README.md` → `### POST /create`, `### POST /{env_id}/set`, `### POST /{env_id}/~/access/read_group/set`). `set` replaces the whole object; the tool puts each `[[secret:...]]` value in on its way, so it never reaches you:

   ```bash
   pilely_fetch POST https://simple-env.pilely.app/create '{"name": "clay-class"}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/set '{
     "APP_ID": "<api pile_id>", "FRONTEND_APP_ID": "<web pile_id>",
     "SITE_ORIGIN": "https://<label>.pilely.app",
     "PLANS": {"monthly": {"price": "<monthly price id>", "mode": "subscription"},
               "lifetime": {"price": "<lifetime price id>", "mode": "payment"}},
     "PORTAL_CONFIGURATION": "<bpc id>",
     "STRIPE_SECRET_KEY": "[[secret:<api label>.pilely.app/STRIPE_SECRET_KEY]]",
     "STRIPE_WEBHOOK_SECRET": "[[secret:<api label>.pilely.app/STRIPE_WEBHOOK_SECRET]]"
   }' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/~/access/read_group/set '{"group": "<server group id>"}' --json
   ```

6. **Create the backend app's database and its three tables** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`, `### POST /apps/{app_id}/tables/create`), each with its policy set and sorts in the same call:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/create --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "subscriptions",
     "columns": [{"name": "user_id", "type": "text"}, {"name": "plan", "type": "text"},
                 {"name": "status", "type": "text"}, {"name": "customer_id", "type": "text"},
                 {"name": "subscription_id", "type": "text"}, {"name": "payment_intent_id", "type": "text"},
                 {"name": "period_end_ms", "type": "integer"}],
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
     "table": "stripe_events",
     "columns": [{"name": "type", "type": "text"}, {"name": "status", "type": "text"}],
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
     "table": "lessons",
     "columns": [{"name": "title", "type": "text"}, {"name": "body", "type": "text"},
                 {"name": "position", "type": "integer"}, {"name": "file", "type": "file"}],
     "policies": {
       "records/list":   [{"group": "<server group id>", "rows": {}}],
       "records/get":    [{"group": "<server group id>", "rows": {}}],
       "files/download": [{"group": "<server group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["position"]
   }' --as <api label>.pilely.app
   ```

7. **Create the frontend app's database and its two public tables**, then list each app's tables (`### POST /apps/{app_id}/tables/list`) and check every table's `policies` and `sorts` against the sets above:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<web pile_id>/create --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<web pile_id>/tables/create '{
     "table": "plans",
     "columns": [{"name": "plan_key", "type": "text"}, {"name": "name", "type": "text"},
                 {"name": "price_label", "type": "text"}, {"name": "includes", "type": "text"},
                 {"name": "position", "type": "integer"}],
     "policies": {
       "records/list":   [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/get":    [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "files/download": [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["position"]
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<web pile_id>/tables/create '{
     "table": "previews",
     "columns": [{"name": "title", "type": "text"}, {"name": "excerpt", "type": "text"},
                 {"name": "position", "type": "integer"}, {"name": "image", "type": "file"}],
     "policies": {
       "records/list":   [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/get":    [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "files/download": [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["position"]
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/list '{"limit": 100}' --as <api label>.pilely.app --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<web pile_id>/tables/list '{"limit": 100}' --as <label>.pilely.app --json
   ```

8. **Add the content**: the plans the pages show (the `plan_key`s match `PLANS`), and each lesson with its file in three steps, an upload link, a `PUT` of the bytes with no credential, then the row with its `upload_id` (`### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start`, `### POST /apps/{app_id}/tables/{table}/records/create`). Previews take their images the same way, through the frontend app:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<web pile_id>/tables/plans/records/create '{"fields": {"plan_key": "monthly", "name": "Monthly", "price_label": "$9 a month", "includes": "Every lesson, cancel any time", "position": 1}}' --as <label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<web pile_id>/tables/plans/records/create '{"fields": {"plan_key": "lifetime", "name": "Lifetime", "price_label": "$99 once", "includes": "Every lesson, for good", "position": 2}}' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/lessons/files/file/upload/start '{"content_type": "application/pdf"}' --as <api label>.pilely.app --json
   curl -X PUT "<upload_url>" -H "Content-Type: application/pdf" --data-binary @lesson-1.pdf
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/lessons/records/create '{"fields": {"title": "Centering", "body": "<the lesson text>", "position": 1, "file": {"upload": "<upload_id>"}}}' --as <api label>.pilely.app
   ```

9. **Build the server** (`https://simple-server.pilely.app/README.md` → `### POST /{app_uuid}/binary/start-build`): zip the crate of Server code with `Cargo.toml` at the zip's root and no `target/`, and send it as the multipart part `source_bundle`. `pilely_fetch` sends JSON bodies only, so send this one call with an HTTP client that carries the owner's token for `simple-server.pilely.app`, as the README's example does. Then poll the build until `status` is `succeeded`; on `compile_failed`, read its logs (`### POST /{app_uuid}/binary/{version}/logs`):

   ```bash
   (cd clay_api && zip -r ../source.zip . -x 'target/*' '.git/*')
   curl -X POST https://simple-server.pilely.app/<api pile_id>/binary/start-build \
     -H "Authorization: Bearer <the owner's token for simple-server>" -H "Accept: application/json" \
     -F "source_bundle=@source.zip"
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/binary/<version> --json
   ```

10. **Run the server** with the env set (`### POST /{app_uuid}/server/scale`), then poll `status` until `rollout.state` is `steady`. Both answers carry the live `price` object: read its `line` to the owner:

    ```bash
    pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/server/scale '{"count": 2, "version": <version>, "env_id": "<env_id>"}' --json
    pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/status --json
    ```

11. **Add the two public routes** (`https://pilely.app/README.md` → `### POST /~/apps/{pile_id}/public_routes/add`):

    ```bash
    pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/api", "access_kind": "app", "group_nanoid": "<api_callers group id>", "methods": ["GET", "POST"]}' --json
    pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/webhooks/stripe", "access_kind": "public", "methods": ["POST"]}' --json
    ```

12. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), one call per policy; the limits are examples:

    ```bash
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "checkouts per user", "host": "<api label>.pilely.app",
      "method": "POST", "path": "/api/checkout", "key": "user",
      "strategy": {"type": "fixed_window", "limit": 10, "window_secs": 3600}
    }'
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "lessons per user", "host": "<api label>.pilely.app",
      "method": "GET", "path": "/api/lessons", "key": "user",
      "strategy": {"type": "fixed_window", "limit": 120, "window_secs": 60}
    }'
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "downloads per user", "host": "<api label>.pilely.app",
      "method": "POST", "path": "/api/lessons/*/download", "key": "user",
      "strategy": {"type": "fixed_window", "limit": 60, "window_secs": 3600}
    }'
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "checkout returns per ip", "host": "<api label>.pilely.app",
      "method": "GET", "path": "/checkout/*", "key": "ip",
      "strategy": {"type": "fixed_window", "limit": 30, "window_secs": 3600}
    }'
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "stripe webhooks", "host": "<api label>.pilely.app",
      "method": "POST", "path": "/webhooks/**", "key": "all",
      "strategy": {"type": "fixed_window", "limit": 5000, "window_secs": 3600}
    }'
    ```

13. **Build the bundle** with the backend's host in it, install the packages at ranges the registry resolves, and publish it to the frontend app (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    node .pilely/reference-code/npm/create-pilely-app/index.js app --services none --sign-in --app-id <web pile_id> --no-install --json
    npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @tanstack/react-query@^5
    VITE_API_HOST=<api label>.pilely.app npm --prefix app run build
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<web pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

14. **Try it** in a browser, with Stripe's test card `4242 4242 4242 4242`, any future date and any three digits (`https://docs.stripe.com/testing`): read the plans and previews signed out; sign in, buy the monthly plan, land on the welcome page, check `/api/me` grants and a lesson downloads; cancel in the billing portal and check access ends at the period end (or cancel at once in the Stripe dashboard and check it ends now); refund the lifetime purchase in the Stripe dashboard and check access ends; post an unsigned webhook and check `400`; with a token for another app, call `/api/me` and check `404`.

**Later changes:**

- **Claim:** give the owner the claim link, `onboarding_url` from `### POST /stripe/sandbox_management/{sandbox_uuid}/status`; it is valid 7 days, and `### POST /stripe/sandbox_management/{sandbox_uuid}/onboarding_refresh` gives a fresh one. An unclaimed sandbox is deleted by Stripe 60 days after creation, and payments stop. When the owner says it is done, call `### POST /stripe/sandbox_management/{sandbox_uuid}/mark_claimed`, which checks with Stripe (`409 not_yet_claimed` until it is). Test keys keep working after the claim. The owner's side of this, step by step: `https://pam.pilely.app/flows/app_building/post_building/stripe_management`.
- **Go live** (`simple_payment` → `### Go-live`): the owner finishes Stripe's onboarding, creates the live products, prices and webhook endpoint (same URL, same events) in their own Stripe dashboard, saves its Customer Portal settings there, and tells the agent the live price ids. The agent patches `PLANS` and drops the sandbox's portal configuration itself (`simple_env` → `### POST /{env_id}/patch`, `{"set": {"PLANS": {...}}, "unset": ["PORTAL_CONFIGURATION"]}`); every other key stays as it is. For `STRIPE_SECRET_KEY` (`sk_live_`) and `STRIPE_WEBHOOK_SECRET` (the live `whsec_`), Pam has the owner save them to the keychain as `STRIPE_SECRET_KEY_LIVE` and `STRIPE_WEBHOOK_SECRET_LIVE`, and the agent patches both in by name: `{"set": {"STRIPE_SECRET_KEY": "[[secret:<api host>/STRIPE_SECRET_KEY_LIVE]]", "STRIPE_WEBHOOK_SECRET": "[[secret:<api host>/STRIPE_WEBHOOK_SECRET_LIVE]]"}}`. If either is missing, stop and say which. Delete the test rows of `subscriptions` and `stripe_events`, call `### POST /{app_uuid}/server/scale` with the same `count`, `version` and `env_id` and `roll: true` (a running server read its env at boot and keeps the test keys until it is replaced), wait until `status` shows `rollout.state: "steady"`, then run one real purchase and refund it. Take test-card hints off the pages. A guest shop has no catalog to re-create: its prices live in `products`.
- **Changing a key:** patch only that key (`### POST /{env_id}/patch` with `{"set": {"KEY": "value"}}`; `{"unset": ["KEY"]}` removes one). For a secret, Pam has the owner save the new one to the keychain under the same name, and you patch it in by name (`[[secret:<api host>/<NAME>]]`). Then call `server/scale` with `roll: true` (same `count`, `version` and `env_id`). The server is replaced and the app keeps answering.
- **A new price or plan:** create it in Stripe (in the sandbox with the saved key, live in the owner's dashboard), patch `PLANS`, roll, and add its row to `plans`. Existing subscribers keep the price they bought until moved in Stripe.
- **New version:** build, then call `server/scale` with the same `count` and `env_id` and the new `version`. If `status` shows `rollout.state: "degraded"`, the build keeps crashing: fix it and call `server/scale` again.
- **New pages or content:** a new bundle (`bundle/start`, the `PUT`s, `bundle/commit`) on the frontend, or new public rows and files through the frontend app; new lessons and files go through the backend app. The server is untouched.
- **New backend address:** claiming a custom subdomain turns the old nanoid host into a `301` to the new one, and changing or releasing the subdomain kills the old subdomain host at once, with no redirect (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`). Either way Stripe's calls to the old webhook URL fail (a `301` is not the app) and the bundle's calls stop reaching the backend. Right after any change, update the Stripe webhook endpoint URL (`POST https://api.stripe.com/v1/webhook_endpoints/<we id>` with `url=...` in the sandbox; the owner in the dashboard when live) and upload the bundle with the new host; the success URL follows the host on its own. For an address that never changes, bind a custom domain to the backend.
- **New frontend address:** patch `SITE_ORIGIN` and call `server/scale` with `roll: true`.

## Server code

A Rust crate, because `binary/start-build` builds one: `Cargo.toml` at the zip's root, built with `cargo build --release` (`simple_server` → `### POST /{app_uuid}/binary/start-build`). Beside the dependencies the platform's builder already holds, the webhook check adds `hmac`, `sha2` and `hex`, fetched on the first build. Stripe is called over its plain HTTP API with `reqwest`, so no Stripe library is needed. The working reference backend, with its env-set loader and the full box contract, is on disk at `.pilely/reference-code/example_apps/managed_server/README.md`. `Cargo.toml`:

```toml
[package]
name = "clay_api"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "clay_api"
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

`src/stripe.rs`: Stripe's API with the secret key, and the webhook signature check. Stripe signs each delivery with the endpoint's `whsec_` secret: the `Stripe-Signature` header is `t=<unix seconds>,v1=<hex>`, possibly with several `v1` entries while a secret is being rolled, and each `v1` is the HMAC-SHA256 of `<t>.<the raw body>`. The check runs over the raw bytes as they arrived, before anything is parsed, compares in constant time, ignores every scheme but `v1`, and refuses a timestamp more than 5 minutes from the box's clock, Stripe's default tolerance against replays (`https://docs.stripe.com/webhooks`, "Verify webhook signatures manually" and "Preventing replay attacks"). Both apps of this recipe, and the shop below, use the same file:

```rust
//! Stripe's API with the secret key, and the webhook signature check.

use axum::http::HeaderMap;
use hmac::{Hmac, Mac};
use serde_json::Value;
use sha2::Sha256;

const API: &str = "https://api.stripe.com/v1";
/// A signed timestamp more than 5 minutes off the box's clock is a replay.
const TOLERANCE_SECS: i64 = 300;

pub struct Stripe {
    http: reqwest::Client,
    key: String,
}

impl Stripe {
    pub fn new(http: reqwest::Client, key: String) -> Stripe {
        Stripe { http, key }
    }

    /// GET /v1/<path>. Err carries Stripe's status, or 502 when Stripe is unreachable.
    pub async fn get(&self, path: &str) -> Result<Value, u16> {
        self.send(self.http.get(format!("{API}/{path}"))).await
    }

    /// POST /v1/<path> with a form body, the way Stripe's API takes it.
    pub async fn post(&self, path: &str, form: &[(String, String)]) -> Result<Value, u16> {
        self.send(self.http.post(format!("{API}/{path}")).form(form)).await
    }

    async fn send(&self, request: reqwest::RequestBuilder) -> Result<Value, u16> {
        let Ok(resp) = request.bearer_auth(&self.key).send().await else { return Err(502) };
        let status = resp.status().as_u16();
        let body: Value = resp.json().await.map_err(|_| 502u16)?;
        if status == 200 {
            Ok(body)
        } else {
            Err(status)
        }
    }
}

/// An id Stripe made, safe to put in a path: its prefix, then letters, digits and `_`.
pub fn is_id(id: &str, prefix: &str) -> bool {
    id.starts_with(prefix) && id.len() <= 255 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// `Stripe-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">[,v1=...]`.
pub fn signature_ok(secret: &str, header: &str, body: &[u8], now_secs: i64) -> bool {
    let mut timestamp: Option<&str> = None;
    let mut signatures: Vec<Vec<u8>> = Vec::new();
    for part in header.split(',') {
        match part.trim().split_once('=') {
            Some(("t", t)) => timestamp = Some(t),
            Some(("v1", sig)) => {
                if let Ok(sig) = hex::decode(sig) {
                    signatures.push(sig);
                }
            }
            _ => {} // v0 and any other scheme are ignored
        }
    }
    let Some(t) = timestamp else { return false };
    let Ok(t_secs) = t.parse::<i64>() else { return false };
    if (now_secs - t_secs).abs() > TOLERANCE_SECS {
        return false;
    }
    signatures.iter().any(|sig| {
        let Ok(mut mac) = Hmac::<Sha256>::new_from_slice(secret.as_bytes()) else { return false };
        mac.update(t.as_bytes());
        mac.update(b".");
        mac.update(body);
        mac.verify_slice(sig).is_ok() // a constant-time compare
    })
}

/// The verified event, or None: answer 400 and record nothing.
pub fn verified_event(secret: &str, headers: &HeaderMap, body: &[u8], now_secs: i64) -> Option<Value> {
    let header = headers.get("stripe-signature").and_then(|v| v.to_str().ok())?;
    if !signature_ok(secret, header, body, now_secs) {
        return None;
    }
    let event: Value = serde_json::from_slice(body).ok()?;
    (event["id"].as_str().is_some() && event["type"].as_str().is_some()).then_some(event)
}
```

`src/main.rs`: the env set read at boot, the caller check, checkout, the success route, the webhook, the buyer's row, `/api/me`, the billing portal and the paid lessons:

```rust
mod stripe;

use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use stripe::Stripe;

const DB: &str = "https://simple-db.pilely.app";
const ENV: &str = "https://simple-env.pilely.app";

/// The statuses that unlock paid content. Take "past_due" out to lock a buyer
/// out at the first failed renewal instead of during Stripe's retries.
const GRANTING: [&str; 4] = ["active", "trialing", "past_due", "paid"];

/// The events this app acts on; every other one answers 200 at once.
const HANDLED: [&str; 7] = [
    "checkout.session.completed",
    "checkout.session.async_payment_succeeded",
    "customer.subscription.created",
    "customer.subscription.updated",
    "customer.subscription.deleted",
    "charge.refunded",
    "charge.dispute.created",
];

struct App {
    http: reqwest::Client,
    token: String,
    app_id: String,
    frontend_app: String,
    site_origin: String,
    plans: Value,
    portal_configuration: Option<String>,
    webhook_secret: String,
    stripe: Stripe,
}

fn answer(status: u16, body: Value) -> Response {
    (StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR), Json(body)).into_response()
}

fn refuse(status: u16, code: &str) -> Response {
    answer(status, json!({"ok": false, "code": code}))
}

fn not_found() -> Response {
    StatusCode::NOT_FOUND.into_response()
}

/// 503: the pages say "unavailable right now"; Stripe sends a webhook again.
fn unavailable() -> Response {
    refuse(503, "unavailable")
}

fn is_record_id(id: &str) -> bool {
    id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// A row unlocks paid content while its status grants and, for a subscription, its period lasts.
fn grants(row: &Value) -> bool {
    let status_grants = GRANTING.contains(&row["status"].as_str().unwrap_or(""));
    let in_period = row["period_end_ms"].as_i64().map_or(true, |end| end > now_ms());
    status_grants && in_period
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
        assert!(env["PLANS"].is_object(), "env key PLANS is missing");
        App {
            app_id: key("APP_ID"),
            frontend_app: key("FRONTEND_APP_ID"),
            site_origin: key("SITE_ORIGIN"),
            plans: env["PLANS"].clone(),
            portal_configuration: env["PORTAL_CONFIGURATION"].as_str().map(str::to_owned),
            webhook_secret: key("STRIPE_WEBHOOK_SECRET"),
            stripe: Stripe::new(http.clone(), key("STRIPE_SECRET_KEY")),
            http,
            token,
        }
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

    /// Every row a list returns, following the cursor through short and empty pages.
    async fn list_all(&self, table: &str, filter: Value, max: usize) -> Option<Vec<Value>> {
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
            if cursor.is_null() || rows.len() >= max {
                return Some(rows);
            }
        }
    }

    /// The buyer's row, found by `eq` on one column. An empty first page is not "absent".
    async fn find_row(&self, column: &str, value: &str) -> Result<Option<Value>, ()> {
        let mut eq = Map::new();
        eq.insert(column.to_owned(), json!(value));
        let rows = self.list_all("subscriptions", json!({"eq": eq}), 1).await.ok_or(())?;
        Ok(rows.into_iter().next())
    }

    /// /api: a signed-in person, through the frontend or this app itself. Answers their user id.
    fn buyer(&self, headers: &HeaderMap) -> Result<String, Response> {
        let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
        let (entity, app) = (header("x-pile-requester-entity"), header("x-pile-requester-app"));
        if entity.is_empty() || app.is_empty() {
            return Err(refuse(401, "bad_forwarded_identity"));
        }
        if app != self.frontend_app && app != self.app_id {
            return Err(not_found());
        }
        match entity.strip_prefix("user:") {
            Some(id) if !id.is_empty() => Ok(id.to_owned()),
            _ => Err(refuse(401, "sign_in_required")),
        }
    }

    /// The caller, when their row unlocks paid content; anyone else gets the 404.
    async fn member(&self, headers: &HeaderMap) -> Result<String, Response> {
        let user_id = self.buyer(headers)?;
        match self.find_row("user_id", &user_id).await {
            Ok(Some(row)) if grants(&row) => Ok(user_id),
            Ok(_) => Err(not_found()),
            Err(()) => Err(unavailable()),
        }
    }

    /// Writes the buyer's row: a create keyed by the user id, else a compare-and-set
    /// update. `decide` sees the row as stored (null when there is none) and answers
    /// the fields to write, or None to leave it.
    async fn write_row(&self, user_id: &str, decide: impl Fn(&Value) -> Option<Value>) -> Result<(), ()> {
        let mut row_id: Option<String> = None;
        for _ in 0..5 {
            let Some(id) = row_id.clone() else {
                let Some(mut fields) = decide(&Value::Null) else { return Ok(()) };
                fields["user_id"] = json!(user_id);
                match self.db("subscriptions/records/create", json!({"key": user_id, "fields": fields})).await {
                    (200, _) => return Ok(()),
                    (409, body) if body["code"] == "key_exists" => {
                        row_id = Some(body["id"].as_str().ok_or(())?.to_owned());
                        continue;
                    }
                    _ => return Err(()),
                }
            };
            let row = match self.db(&format!("subscriptions/records/{id}/get"), json!({"consistent": true})).await {
                (200, got) => got["record"].clone(),
                _ => return Err(()),
            };
            let Some(fields) = decide(&row) else { return Ok(()) };
            let update = json!({"fields": fields, "if_version": row["_version"]});
            match self.db(&format!("subscriptions/records/{id}/update"), update).await {
                (200, _) => return Ok(()),
                (409, _) => continue, // version_conflict: another event wrote first; decide again
                _ => return Err(()),
            }
        }
        Err(())
    }

    /// A Checkout Session, re-fetched: a paid one-time plan, or the subscription it started.
    async fn apply_session(&self, session_id: &str) -> Result<(), ()> {
        if !stripe::is_id(session_id, "cs_") {
            return Ok(());
        }
        let session = match self.stripe.get(&format!("checkout/sessions/{session_id}")).await {
            Ok(session) => session,
            Err(404) => return Ok(()),
            Err(_) => return Err(()),
        };
        if session["status"] != "complete" {
            return Ok(());
        }
        let Some(user_id) = session["client_reference_id"].as_str() else { return Ok(()) };
        match session["mode"].as_str() {
            Some("subscription") => match session["subscription"].as_str() {
                Some(subscription) => self.apply_subscription(subscription).await,
                None => Ok(()),
            },
            // "unpaid" is a delayed method: checkout.session.async_payment_succeeded follows.
            Some("payment") if session["payment_status"] == "paid" => {
                let fields = json!({
                    "plan": session["metadata"]["plan"], "status": "paid",
                    "customer_id": session["customer"], "subscription_id": null,
                    "payment_intent_id": session["payment_intent"], "period_end_ms": null,
                });
                self.write_row(user_id, |_| Some(fields.clone())).await
            }
            _ => Ok(()),
        }
    }

    /// A subscription, re-fetched, so the order events arrive in never matters.
    async fn apply_subscription(&self, subscription_id: &str) -> Result<(), ()> {
        if !stripe::is_id(subscription_id, "sub_") {
            return Ok(());
        }
        let sub = match self.stripe.get(&format!("subscriptions/{subscription_id}")).await {
            Ok(sub) => sub,
            Err(404) => return Ok(()),
            Err(_) => return Err(()),
        };
        let Some(user_id) = sub["metadata"]["pilely_user_id"].as_str() else { return Ok(()) };
        let status = sub["status"].as_str().unwrap_or("").to_owned();
        // Newer API versions keep the period end on the subscription's items.
        let period_end = sub["items"]["data"][0]["current_period_end"].as_i64().or(sub["current_period_end"].as_i64());
        let fields = json!({
            "plan": sub["metadata"]["plan"], "status": status,
            "customer_id": sub["customer"], "subscription_id": subscription_id,
            "payment_intent_id": null, "period_end_ms": period_end.map(|secs| secs * 1000),
        });
        let grants_now = GRANTING.contains(&status.as_str());
        self.write_row(user_id, |row| {
            // A lifetime purchase is never replaced by a subscription, and an older
            // subscription ending never takes away a newer one that grants.
            let owns_lifetime = row["status"] == "paid";
            let other_subscription = row["subscription_id"].as_str().is_some_and(|s| s != subscription_id);
            if owns_lifetime || (other_subscription && grants(row) && !grants_now) {
                None
            } else {
                Some(fields.clone())
            }
        })
        .await
    }

    /// A refund or a dispute: the charge, re-fetched, names the customer whose row loses access.
    async fn revoke_for_charge(&self, charge_id: &str, status: &str) -> Result<(), ()> {
        if !stripe::is_id(charge_id, "ch_") && !stripe::is_id(charge_id, "py_") {
            return Ok(());
        }
        let charge = match self.stripe.get(&format!("charges/{charge_id}")).await {
            Ok(charge) => charge,
            Err(404) => return Ok(()),
            Err(_) => return Err(()),
        };
        if status == "refunded" && charge["refunded"] != true {
            return Ok(()); // a partial refund keeps access
        }
        let Some(customer) = charge["customer"].as_str() else { return Ok(()) };
        let Some(row) = self.find_row("customer_id", customer).await? else { return Ok(()) };
        let Some(user_id) = row["user_id"].as_str() else { return Ok(()) };
        self.write_row(user_id, |_| Some(json!({"status": status}))).await
    }
}

#[derive(Deserialize)]
struct CheckoutRequest {
    plan: String,
}

/// POST /api/checkout: a Checkout Session for the caller and one plan from the env set.
async fn checkout(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<CheckoutRequest>) -> Response {
    let user_id = match app.buyer(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let plan = &app.plans[req.plan.as_str()];
    let (Some(price), Some(mode)) = (plan["price"].as_str(), plan["mode"].as_str()) else {
        return refuse(400, "unknown_plan");
    };
    let row = match app.find_row("user_id", &user_id).await {
        Ok(row) => row,
        Err(()) => return unavailable(),
    };
    if row.as_ref().is_some_and(grants) {
        return refuse(409, "already_member");
    }
    // The host the caller used, stamped by root: the nanoid host or a bound custom domain.
    let host = headers.get("x-pile-original-host").and_then(|v| v.to_str().ok()).unwrap_or_default();
    let mut success_url = format!("https://{host}/checkout/done?session_id=");
    success_url.push_str("{CHECKOUT_SESSION_ID}"); // Stripe puts the session id in
    let mut form: Vec<(String, String)> = vec![
        ("mode".into(), mode.into()),
        ("line_items[0][price]".into(), price.into()),
        ("line_items[0][quantity]".into(), "1".into()),
        ("success_url".into(), success_url),
        ("cancel_url".into(), format!("{}/plans", app.site_origin)),
        ("client_reference_id".into(), user_id.clone()),
        ("metadata[pilely_user_id]".into(), user_id.clone()),
        ("metadata[plan]".into(), req.plan.clone()),
    ];
    if mode == "subscription" {
        form.push(("subscription_data[metadata][pilely_user_id]".into(), user_id.clone()));
        form.push(("subscription_data[metadata][plan]".into(), req.plan.clone()));
    }
    match row.as_ref().and_then(|r| r["customer_id"].as_str()) {
        Some(customer) => form.push(("customer".into(), customer.into())),
        None if mode == "payment" => form.push(("customer_creation".into(), "always".into())),
        None => {}
    }
    match app.stripe.post("checkout/sessions", &form).await {
        Ok(session) => answer(200, json!({"url": session["url"]})),
        Err(_) => unavailable(),
    }
}

#[derive(Deserialize)]
struct Done {
    session_id: Option<String>,
}

/// GET /checkout/done?session_id=...: a navigation, so no token and no identity.
/// The session names the buyer; on a failure the webhook applies it.
async fn checkout_done(State(app): State<Arc<App>>, Query(q): Query<Done>) -> Response {
    if let Some(session_id) = q.session_id {
        let _ = app.apply_session(&session_id).await;
    }
    (StatusCode::SEE_OTHER, [(header::LOCATION, format!("{}/welcome", app.site_origin))]).into_response()
}

/// POST /webhooks/stripe: verify, record once, re-fetch, write, then answer.
async fn stripe_webhook(State(app): State<Arc<App>>, headers: HeaderMap, body: Bytes) -> Response {
    let now_secs = now_ms() / 1000;
    let Some(event) = stripe::verified_event(&app.webhook_secret, &headers, &body, now_secs) else {
        return refuse(400, "bad_signature");
    };
    let (event_id, kind) = (event["id"].as_str().unwrap_or_default(), event["type"].as_str().unwrap_or_default());
    if !HANDLED.contains(&kind) {
        return answer(200, json!({"ok": true}));
    }
    // Once only: the event's row, keyed by its id. Exactly one of two racing creates wins.
    let event_row = match app.db("stripe_events/records/create", json!({"key": event_id, "fields": {"type": kind, "status": "received"}})).await {
        (200, created) => created["record"]["id"].as_str().map(str::to_owned),
        (409, existing) if existing["code"] == "key_exists" => {
            let id = existing["id"].as_str().unwrap_or_default().to_owned();
            match app.db(&format!("stripe_events/records/{id}/get"), json!({"consistent": true})).await {
                (200, got) if got["record"]["status"] == "done" => return answer(200, json!({"ok": true})),
                (200, _) => Some(id), // received, never finished: run it again
                _ => return unavailable(),
            }
        }
        _ => return unavailable(),
    };
    let Some(event_row) = event_row else { return unavailable() };
    let object = &event["data"]["object"];
    let object_id = object["id"].as_str().unwrap_or_default();
    let applied = match kind {
        "checkout.session.completed" | "checkout.session.async_payment_succeeded" => app.apply_session(object_id).await,
        "charge.refunded" => app.revoke_for_charge(object_id, "refunded").await,
        "charge.dispute.created" => app.revoke_for_charge(object["charge"].as_str().unwrap_or_default(), "disputed").await,
        _ => app.apply_subscription(object_id).await, // customer.subscription.*
    };
    // A failed step answers 5xx, so Stripe sends the event again; the re-run re-fetches.
    if applied.is_err() {
        return unavailable();
    }
    match app.db(&format!("stripe_events/records/{event_row}/update"), json!({"fields": {"status": "done"}})).await {
        (200, _) => answer(200, json!({"ok": true})),
        _ => unavailable(),
    }
}

/// GET /api/me: the caller's plan and whether it unlocks paid content.
async fn me(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let user_id = match app.buyer(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let Ok(mut row) = app.find_row("user_id", &user_id).await else { return unavailable() };
    // The period ended while the row still says active: Stripe may have renewed it. Ask first.
    let stale = row
        .as_ref()
        .filter(|r| GRANTING.contains(&r["status"].as_str().unwrap_or("")) && !grants(r))
        .and_then(|r| r["subscription_id"].as_str().map(str::to_owned));
    if let Some(subscription_id) = stale {
        if app.apply_subscription(&subscription_id).await.is_err() {
            return unavailable();
        }
        let Ok(fresh) = app.find_row("user_id", &user_id).await else { return unavailable() };
        row = fresh;
    }
    match row {
        Some(r) => answer(200, json!({
            "plan": r["plan"], "status": r["status"], "period_end_ms": r["period_end_ms"], "grants": grants(&r),
        })),
        None => answer(200, json!({"plan": null, "status": null, "period_end_ms": null, "grants": false})),
    }
}

/// POST /api/billing_portal: Stripe's page to change the card, see invoices or cancel.
async fn billing_portal(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let user_id = match app.buyer(&headers) {
        Ok(id) => id,
        Err(refused) => return refused,
    };
    let customer = match app.find_row("user_id", &user_id).await {
        Ok(row) => row.and_then(|r| r["customer_id"].as_str().map(str::to_owned)),
        Err(()) => return unavailable(),
    };
    let Some(customer) = customer else { return not_found() };
    let mut form = vec![
        ("customer".to_owned(), customer),
        ("return_url".to_owned(), format!("{}/account", app.site_origin)),
    ];
    if let Some(configuration) = &app.portal_configuration {
        form.push(("configuration".to_owned(), configuration.clone()));
    }
    match app.stripe.post("billing_portal/sessions", &form).await {
        Ok(session) => answer(200, json!({"url": session["url"]})),
        Err(_) => unavailable(),
    }
}

/// GET /api/lessons: the paid lessons, in the owner's order, for members only.
async fn lessons(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    if let Err(refused) = app.member(&headers).await {
        return refused;
    }
    let filter = json!({"sort": {"by": "position", "dir": "asc"}});
    let Some(rows) = app.list_all("lessons", filter, 500).await else { return unavailable() };
    let lessons: Vec<Value> = rows
        .iter()
        .map(|l| json!({"id": l["id"], "title": l["title"], "body": l["body"], "has_file": !l["file"].is_null()}))
        .collect();
    answer(200, json!({"lessons": lessons}))
}

/// POST /api/lessons/{id}/download: a link valid 5 to 10 minutes, for members only.
async fn download(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    if let Err(refused) = app.member(&headers).await {
        return refused;
    }
    if !is_record_id(&id) {
        return not_found();
    }
    match app.db(&format!("lessons/records/{id}/files/file/download"), json!({})).await {
        (200, link) => answer(200, json!({"url": link["url"]})),
        (404, _) => not_found(),
        _ => unavailable(),
    }
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().init();
    let app = Arc::new(App::boot().await);
    let router = Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/api/checkout", post(checkout))
        .route("/api/me", get(me))
        .route("/api/billing_portal", post(billing_portal))
        .route("/api/lessons", get(lessons))
        .route("/api/lessons/{id}/download", post(download))
        .route("/checkout/done", get(checkout_done))
        .route("/webhooks/stripe", post(stripe_webhook))
        .with_state(app);
    let port = std::env::var("PORT").expect("PORT is not set");
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await.expect("cannot bind PORT");
    axum::serve(listener, router).await.expect("the server stopped");
}
```

Bind `0.0.0.0`, never `127.0.0.1`: root reaches the box over the private network. Log only method, path and status, never a token, an env value, a Stripe object or a request body. The webhook takes the body as raw `Bytes`, never as parsed JSON: re-serialized JSON is not the bytes Stripe signed. `X-Pile-Original-Host` is the host the caller used (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 3): build the success URL from it, and the frontend's URLs from `SITE_ORIGIN`, never from `Origin` or `Referer`. A refund or dispute ends access only when the buyer's row is found by its customer id, which is why every checkout makes or reuses a customer.

### Guest checkout: orders and stock

The shop of `https://pam.pilely.app/recipes/server/two_frontends_one_backend` takes these two routes into its `src/main.rs`, with `src/stripe.rs` above beside it and the three crates added to its `Cargo.toml`. Its `App` gains three fields, read in `App::boot()` from the env keys the shop's env set already holds:

```rust
// In struct App:
    stripe: stripe::Stripe,
    webhook_secret: String,
    template_received: String,

// In App::boot(), before `http,`:
            stripe: stripe::Stripe::new(http.clone(), key("STRIPE_SECRET_KEY")),
            webhook_secret: key("STRIPE_WEBHOOK_SECRET"),
            template_received: key("TEMPLATE_ORDER_RECEIVED"),

// At the top of main.rs: `mod stripe;`, and `body::Bytes` in the axum import.
// In the router:
        .route("/shop/checkout", post(checkout))
        .route("/webhooks/stripe", post(stripe_webhook))
```

The routes, and the order's three moves (paid, abandoned, refunded):

```rust
#[derive(Deserialize)]
struct CartLine {
    product_id: String,
    quantity: i64,
}

#[derive(Deserialize)]
struct Cart {
    lines: Vec<CartLine>,
}

fn now_secs() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// POST /shop/checkout: product ids and quantities in; names and prices only from `products`.
async fn checkout(State(app): State<Arc<App>>, headers: HeaderMap, Json(cart): Json<Cart>) -> Response {
    let customer = match app.shop_caller(&headers) {
        Ok(customer) => customer,
        Err(refused) => return refused,
    };
    if cart.lines.is_empty() || cart.lines.len() > 20 {
        return refuse(400, "bad_cart");
    }
    let mut lines = Vec::new();
    let mut form: Vec<(String, String)> = Vec::new();
    let mut amount = 0i64;
    let mut currency: Option<String> = None;
    for (i, line) in cart.lines.iter().enumerate() {
        if !is_record_id(&line.product_id) || !(1..=20).contains(&line.quantity) {
            return refuse(400, "bad_cart");
        }
        let product = match app.db(&format!("products/records/{}/get", line.product_id), json!({})).await {
            (200, got) => got["record"].clone(),
            (404, _) => return refuse(400, "unknown_product"),
            _ => return unavailable(),
        };
        if product["active"] != true || product["stock"].as_i64().unwrap_or(0) < line.quantity {
            return refuse(409, "sold_out");
        }
        let price = product["price_cents"].as_i64().unwrap_or(0);
        let line_currency = product["currency"].as_str().unwrap_or("usd").to_owned();
        if currency.get_or_insert_with(|| line_currency.clone()) != &line_currency {
            return refuse(400, "mixed_currencies");
        }
        amount += price * line.quantity;
        lines.push(json!({"product_id": line.product_id, "name": product["name"], "unit_price_cents": price, "quantity": line.quantity}));
        form.push((format!("line_items[{i}][quantity]"), line.quantity.to_string()));
        form.push((format!("line_items[{i}][price_data][currency]"), line_currency));
        form.push((format!("line_items[{i}][price_data][unit_amount]"), price.to_string()));
        form.push((format!("line_items[{i}][price_data][product_data][name]"), product["name"].as_str().unwrap_or("Item").to_owned()));
    }
    let order = json!({"fields": {
        "status": "pending", "lines": lines, "amount_cents": amount,
        "currency": currency.unwrap_or_default(), "user_id": customer,
    }});
    let order_id = match app.db("orders/records/create", order).await {
        (200, created) => created["record"]["id"].as_str().unwrap_or_default().to_owned(),
        _ => return unavailable(),
    };
    let mut success_url = format!("{}/order/{order_id}?session_id=", app.shop_origin);
    success_url.push_str("{CHECKOUT_SESSION_ID}"); // Stripe puts the session id in
    form.extend([
        ("mode".to_owned(), "payment".to_owned()),
        ("success_url".to_owned(), success_url),
        ("cancel_url".to_owned(), format!("{}/cart", app.shop_origin)),
        ("metadata[order_id]".to_owned(), order_id.clone()),
        // Stripe's page collects the address; name every country the shop ships to.
        ("shipping_address_collection[allowed_countries][0]".to_owned(), "US".to_owned()),
    ]);
    let session = match app.stripe.post("checkout/sessions", &form).await {
        Ok(session) => session,
        Err(_) => return unavailable(),
    };
    let (Some(session_id), Some(url)) = (session["id"].as_str(), session["url"].as_str()) else { return unavailable() };
    let update = json!({"if_version": 1, "fields": {"stripe_session_id": session_id}});
    match app.db(&format!("orders/records/{order_id}/update"), update).await {
        (200, _) => answer(200, json!({"url": url})),
        _ => unavailable(),
    }
}

impl App {
    /// Takes `quantity` off a product's stock with a compare-and-set. Ok(false) when the
    /// stock does not cover it; Err on a failure, for Stripe's retry to try again.
    async fn take_stock(&self, product_id: &str, quantity: i64) -> Result<bool, ()> {
        for _ in 0..5 {
            let product = match self.db(&format!("products/records/{product_id}/get"), json!({"consistent": true})).await {
                (200, got) => got["record"].clone(),
                (404, _) => return Ok(false), // no such product: the owner resolves the order
                _ => return Err(()),
            };
            if product["stock"].as_i64().unwrap_or(0) < quantity {
                return Ok(false);
            }
            let update = json!({"if_version": product["_version"], "inc": {"stock": -quantity}});
            match self.db(&format!("products/records/{product_id}/update"), update).await {
                (200, _) => return Ok(true),
                (409, _) => continue, // version_conflict: another order took stock first
                _ => return Err(()),
            }
        }
        Err(()) // still racing after five tries
    }

    /// Marks line `i` of the order `"taken"` or `"short"`, with a compare-and-set on the order.
    async fn mark_line(&self, order_id: &str, i: usize, mark: &str) -> Result<Value, ()> {
        for _ in 0..5 {
            let mut order = match self.db(&format!("orders/records/{order_id}/get"), json!({"consistent": true})).await {
                (200, got) => got["record"].clone(),
                _ => return Err(()),
            };
            let Some(line) = order["lines"].get_mut(i) else { return Err(()) };
            line["stock"] = json!(mark);
            let update = json!({"if_version": order["_version"], "fields": {"lines": order["lines"]}});
            match self.db(&format!("orders/records/{order_id}/update"), update).await {
                (200, updated) => return Ok(updated["record"].clone()),
                (409, _) => continue, // version_conflict: the owner shipped it meanwhile; mark again
                _ => return Err(()),
            }
        }
        Err(())
    }

    /// checkout.session.completed: pending becomes paid exactly once, then stock and the receipt.
    async fn order_paid(&self, session_id: &str) -> Result<(), ()> {
        if !stripe::is_id(session_id, "cs_") {
            return Ok(());
        }
        let session = match self.stripe.get(&format!("checkout/sessions/{session_id}")).await {
            Ok(session) => session,
            Err(404) => return Ok(()),
            Err(_) => return Err(()),
        };
        let Some(order_id) = session["metadata"]["order_id"].as_str().filter(|id| is_record_id(id)) else { return Ok(()) };
        if session["payment_status"] != "paid" {
            return Ok(()); // a delayed method: checkout.session.async_payment_succeeded follows
        }
        // Newer API versions keep the address under collected_information.
        let shipping = match &session["collected_information"]["shipping_details"] {
            Value::Null => session["shipping_details"].clone(),
            details => details.clone(),
        };
        let paid = json!({"if": {"status": "pending"}, "fields": {
            "status": "paid", "email": session["customer_details"]["email"],
            "shipping_address": shipping, "stripe_payment_intent_id": session["payment_intent"],
        }});
        let mut order = match self.db(&format!("orders/records/{order_id}/update"), paid).await {
            (200, updated) => updated["record"].clone(),
            // Not pending: an earlier run moved it, and may have stopped before the stock step ended.
            (409, _) => match self.db(&format!("orders/records/{order_id}/get"), json!({"consistent": true})).await {
                (200, got) => got["record"].clone(),
                _ => return Err(()),
            },
            (404, _) => return Ok(()),
            _ => return Err(()),
        };
        // "shipped" too: the owner may ship a paid order before a failed stock step is retried.
        if order["status"] != "paid" && order["status"] != "shipped" {
            return Ok(()); // oversold, refunded or abandoned: nothing left to take
        }
        // Each line carries its own marker, "taken" or "short", so a retry takes only the
        // lines an earlier run did not finish. A failure answers Err: Stripe sends it again.
        let lines = order["lines"].as_array().cloned().unwrap_or_default();
        for (i, line) in lines.iter().enumerate() {
            if !line["stock"].is_null() {
                continue;
            }
            let (Some(product_id), Some(quantity)) = (line["product_id"].as_str(), line["quantity"].as_i64()) else { continue };
            let mark = if self.take_stock(product_id, quantity).await? { "taken" } else { "short" };
            order = self.mark_line(order_id, i, mark).await?;
        }
        let short = order["lines"].as_array().is_some_and(|lines| lines.iter().any(|l| l["stock"] == "short"));
        if short {
            let oversold = json!({"if": {"status": "paid"}, "fields": {"status": "oversold"}});
            return match self.db(&format!("orders/records/{order_id}/update"), oversold).await {
                // 409: already shipped or oversold; the owner sees the "short" line in the dashboard.
                (200, _) | (409, _) => Ok(()), // the owner refunds or back-orders it
                _ => Err(()),
            };
        }
        if let Some(email) = order["email"].as_str() {
            let send = json!({
                "to": [email],
                "template_id": self.template_received,
                "variables": {"order_url": format!("{}/order/{order_id}?session_id={session_id}", self.shop_origin)},
                "idempotency_key": format!("received:{order_id}"),
            });
            // A retry sends with the same key, so the receipt goes once.
            // On 429 daily_cap_exceeded, send again after the UTC day rolls over, with the same key.
            let _ = self.post(&format!("{EMAIL}/accounts/{}/send", self.app_id), send).await;
        }
        Ok(())
    }

    /// checkout.session.expired: a pending order nobody paid becomes abandoned.
    async fn order_abandoned(&self, session_id: &str) -> Result<(), ()> {
        if !stripe::is_id(session_id, "cs_") {
            return Ok(());
        }
        let session = match self.stripe.get(&format!("checkout/sessions/{session_id}")).await {
            Ok(session) => session,
            Err(404) => return Ok(()),
            Err(_) => return Err(()),
        };
        let Some(order_id) = session["metadata"]["order_id"].as_str().filter(|id| is_record_id(id)) else { return Ok(()) };
        if session["status"] != "expired" {
            return Ok(());
        }
        let abandoned = json!({"if": {"status": "pending"}, "fields": {"status": "abandoned"}});
        match self.db(&format!("orders/records/{order_id}/update"), abandoned).await {
            (200, _) | (409, _) | (404, _) => Ok(()),
            _ => Err(()),
        }
    }

    /// charge.refunded: the order the payment intent names becomes refunded, once fully refunded.
    async fn order_refunded(&self, charge_id: &str) -> Result<(), ()> {
        if !stripe::is_id(charge_id, "ch_") && !stripe::is_id(charge_id, "py_") {
            return Ok(());
        }
        let charge = match self.stripe.get(&format!("charges/{charge_id}")).await {
            Ok(charge) => charge,
            Err(404) => return Ok(()),
            Err(_) => return Err(()),
        };
        let Some(intent) = charge["payment_intent"].as_str() else { return Ok(()) };
        if charge["refunded"] != true {
            return Ok(());
        }
        let Some(rows) = self.list_all("orders", json!({"eq": {"stripe_payment_intent_id": intent}}), 1).await else { return Err(()) };
        let Some(order_id) = rows.first().and_then(|o| o["id"].as_str()) else { return Ok(()) };
        match self.db(&format!("orders/records/{order_id}/update"), json!({"fields": {"status": "refunded"}})).await {
            (200, _) | (404, _) => Ok(()),
            _ => Err(()),
        }
    }
}

/// POST /webhooks/stripe, for the shop: the same check and once-only row as the membership server.
async fn stripe_webhook(State(app): State<Arc<App>>, headers: HeaderMap, body: Bytes) -> Response {
    let Some(event) = stripe::verified_event(&app.webhook_secret, &headers, &body, now_secs()) else {
        return refuse(400, "bad_signature");
    };
    let (event_id, kind) = (event["id"].as_str().unwrap_or_default(), event["type"].as_str().unwrap_or_default());
    let handled = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.expired", "charge.refunded"];
    if !handled.contains(&kind) {
        return answer(200, json!({"ok": true})); // a dispute is answered in the owner's Stripe dashboard
    }
    let event_row = match app.db("stripe_events/records/create", json!({"key": event_id, "fields": {"type": kind, "status": "received"}})).await {
        (200, created) => created["record"]["id"].as_str().map(str::to_owned),
        (409, existing) if existing["code"] == "key_exists" => {
            let id = existing["id"].as_str().unwrap_or_default().to_owned();
            match app.db(&format!("stripe_events/records/{id}/get"), json!({"consistent": true})).await {
                (200, got) if got["record"]["status"] == "done" => return answer(200, json!({"ok": true})),
                (200, _) => Some(id),
                _ => return unavailable(),
            }
        }
        _ => return unavailable(),
    };
    let Some(event_row) = event_row else { return unavailable() };
    let object_id = event["data"]["object"]["id"].as_str().unwrap_or_default();
    let applied = match kind {
        "checkout.session.expired" => app.order_abandoned(object_id).await,
        "charge.refunded" => app.order_refunded(object_id).await,
        _ => app.order_paid(object_id).await,
    };
    if applied.is_err() {
        return unavailable(); // 5xx: Stripe sends the event again
    }
    match app.db(&format!("stripe_events/records/{event_row}/update"), json!({"fields": {"status": "done"}})).await {
        (200, _) => answer(200, json!({"ok": true})),
        _ => unavailable(),
    }
}
```

A paid order whose stock fell short becomes `oversold` and gets no receipt until the owner decides. Any failure on the way, a stock read, a stock write, a marker or the `oversold` move, answers `503`, and Stripe's retry finds the order already `paid` and carries on from the first line with no `stock` marker, so the lines marked `taken` are never taken again and stock is never left untaken. A line's stock write and its marker are two writes on two rows: if the box stops, or the marker's answer is lost, between them, the retry takes that one line twice, and the product's `stock` reads low by that quantity, never high, so the shop never sells what it does not have. Fix it from the dashboard's product edit.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). The public plans and previews are the frontend app's own tables, read with `useRecords` from `@pilely/simple-db` (`.pilely/reference-code/npm/simple-db/README.md`), signed out or in. No `@pilely` hook covers a backend app's own routes, so the pages call the backend with `window.pilely.fetch`, wrapped in TanStack's hooks with keys under `["pilely"]`, so a sign-in or sign-out clears them (`@pilely/core` README, `## A route no hook covers`), and wait for `ready` before the first call. No Stripe script and no publishable key: the browser goes to Stripe's own Checkout and portal pages and comes back.

```ts
// api.ts
const API = `https://${import.meta.env.VITE_API_HOST as string}`;

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | null) {
    super(code ?? `HTTP ${status}`);
  }
}

// The signed-in buyer's frontend token goes only to the backend's host,
// and is re-minted on 401 token_expired.
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await window.pilely!.fetch(`${API}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, answer?.code ?? null);
  return answer as T;
}

export interface Me {
  plan: string | null;
  status: string | null;
  period_end_ms: number | null;
  grants: boolean;
}
```

The plans page: the public tables for everyone, and the buy buttons for a signed-in visitor. Signing in comes before checkout, and the page says so:

```tsx
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import { useRecords, type DbFile, type DbRecord } from "@pilely/simple-db";
import { useMutation } from "@tanstack/react-query";
import { api, ApiError } from "./api";

interface Plan extends DbRecord {
  plan_key: string;
  name: string;
  price_label: string;
  includes: string;
}

interface Preview extends DbRecord {
  title: string;
  excerpt: string;
  image: DbFile | null;
}

export function Plans() {
  const { signIn } = usePilelyAuth();
  const plans = useRecords<Plan>("plans", { sort: { by: "position", dir: "asc" } });
  const previews = useRecords<Preview>("previews", { sort: { by: "position", dir: "asc" }, fileUrls: true });
  const buy = useMutation({
    mutationFn: (plan: string) => api<{ url: string }>("/api/checkout", { plan }),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const failed = buy.error instanceof ApiError ? buy.error.code : buy.error ? "unavailable" : null;

  return (
    <main>
      {previews.data?.map((p) => (
        <article key={p.id}>
          {p.image?.url && <img src={p.image.url} alt="" loading="lazy" />}
          <h3>{p.title}</h3>
          <p>{p.excerpt}</p>
        </article>
      ))}
      {failed === "already_member" && <p>You already have access. Open the lessons.</p>}
      {failed && failed !== "already_member" && <p>Payments are unavailable right now. Try again in a minute.</p>}
      {plans.data?.map((plan) => (
        <section key={plan.id}>
          <h2>{plan.name}</h2>
          <p>{plan.price_label}</p>
          <p>{plan.includes}</p>
          <SignedIn>
            <button disabled={buy.isPending} onClick={() => buy.mutate(plan.plan_key)}>Buy</button>
          </SignedIn>
          <SignedOut>
            <p>Sign in first, with your email: then you pay, and your access stays with your account.</p>
            <button onClick={() => void signIn()}>Login with Pilely</button>
          </SignedOut>
        </section>
      ))}
    </main>
  );
}
```

The welcome page Stripe's return lands on (through `/checkout/done`), retrying `/api/me` briefly while the webhook catches up; and the lessons and account pages, which treat a `404` as "not a member" and anything else as "unavailable", never the other way round:

```tsx
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, ApiError, type Me } from "./api";

export function Welcome() {
  const { ready } = usePilelyAuth();
  const me = useQuery({
    queryKey: ["pilely", "api", "me", "welcome"],
    // Not granted yet counts as a failure, so TanStack asks again: up to about 30 seconds.
    // The success route has normally applied the payment already.
    queryFn: async () => {
      const answer = await api<Me>("/api/me");
      if (!answer.grants) throw new Error("not yet");
      return answer;
    },
    enabled: ready,
    retry: 10,
    retryDelay: 3_000,
  });
  if (me.data) return <p>Thank you. Your lessons are open: <a href="/lessons">start here</a>.</p>;
  if (me.isError) return <p>We have not seen your payment yet. <a href="/plans">Back to the plans</a>.</p>;
  return <p>Confirming your payment…</p>;
}

interface Lesson {
  id: string;
  title: string;
  body: string;
  has_file: boolean;
}

export function Lessons() {
  const { ready, signIn } = usePilelyAuth();
  const lessons = useQuery({
    queryKey: ["pilely", "api", "lessons"],
    queryFn: () => api<{ lessons: Lesson[] }>("/api/lessons"),
    enabled: ready,
    retry: false,
  });
  // The link is valid 5 to 10 minutes: open it at once, never store it.
  const download = useMutation({
    mutationFn: (id: string) => api<{ url: string }>(`/api/lessons/${id}/download`, {}),
    onSuccess: ({ url }) => window.open(url, "_blank", "noopener"),
  });
  const notMember = lessons.error instanceof ApiError && lessons.error.status === 404;

  return (
    <main>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely</button>
      </SignedOut>
      <SignedIn>
        {notMember && <p>The lessons are for members. <a href="/plans">See the plans</a>.</p>}
        {lessons.error && !notMember && <p>The lessons are unavailable right now. Try again in a minute.</p>}
        {lessons.data?.lessons.map((l) => (
          <article key={l.id}>
            <h3>{l.title}</h3>
            <p>{l.body}</p>
            {l.has_file && <button onClick={() => download.mutate(l.id)}>Download</button>}
          </article>
        ))}
      </SignedIn>
    </main>
  );
}

export function Account() {
  const { ready } = usePilelyAuth();
  const me = useQuery({ queryKey: ["pilely", "api", "me"], queryFn: () => api<Me>("/api/me"), enabled: ready });
  const portal = useMutation({
    mutationFn: () => api<{ url: string }>("/api/billing_portal", {}),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  if (!me.data) return <p>Loading…</p>;
  return (
    <main>
      <p>Plan: {me.data.plan ?? "none"} · {me.data.grants ? "active" : "no access"}</p>
      {me.data.period_end_ms && <p>Renews or ends on {new Date(me.data.period_end_ms).toLocaleDateString()}</p>}
      {me.data.status && me.data.status !== "paid" && (
        <button disabled={portal.isPending} onClick={() => portal.mutate()}>Change card, see invoices or cancel</button>
      )}
    </main>
  );
}
```

Render lesson and plan text as text, never as HTML. Show "unavailable right now" on a `503` or a network error, so a buyer is never told they have not paid while the server is away. Mock mode (`https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`) fakes `@pilely/simple-db`, so the plans and previews work there with `seedMock`; it has no fake of your server or of Stripe: a call to the backend's host throws `no mock for <host> <path>`. Try checkout against the running backend with Stripe's test card, and the server alone with `PORT=8080 cargo run` and `curl` sending the two `X-Pile-Requester-*` headers yourself. Every webhook path is tried by acting in the sandbox: a test purchase, a cancel in the portal, a refund with the saved key (`POST https://api.stripe.com/v1/refunds` with `payment_intent=<pi id>`).

## Security pitfalls

- **Grant access only from what the server fetched from Stripe**: a verified webhook, or the success route's own re-fetch of the session. Never from the success URL's query alone, a browser call, or the webhook's body without a re-fetch.
- **Verify every webhook's signature before using anything in it**, over the raw body, with the timestamp tolerance. `/webhooks/stripe` is public: anyone can post to it.
- **Take prices from the env set, or from your own `products` rows**, never from the request. A checkout body is a plan key, or product ids and quantities.
- **Process each event once:** create its `stripe_events` row, keyed by the event id, before anything else; a `409 key_exists` on a `done` row means it is processed.
- **Re-fetch from Stripe before deciding**, so event order does not matter.
- **One `subscriptions` row per buyer:** create it only with `"key"` set to the buyer's user id, and update it only with `if_version` from a consistent get, so racing events and boxes neither duplicate nor overwrite it.
- **Every order and stock change is a conditional write** (`if_version` or `if`), so two boxes, the webhook and the success route never double-count.
- **Answer `5xx` when a step fails** and `2xx` only when the event is fully applied or deliberately ignored: a `2xx` tells Stripe never to send it again.
- **On every `/api` route, refuse signed-out callers and every app but two:** the frontend, and the backend itself. The route keeps other apps' tokens out, but this app's own token is never decided by a route, and anyone signed in can mint one for a `public` app, so the server checks `X-Pile-Requester-App` itself. Admitting the backend's own token is safe: it carries only the caller's own user id, so it reaches only that person's row and the paid content their row unlocks, the same as through the frontend, and it reads nothing the server's `server` group guards, which matches only the backend's boxes.
- **Put every path the pages call with a token under `/api`.** Elsewhere root drops the token, the server sees a signed-out caller and answers `401`, and `client.js` clears the buyer's token and runs the sign-in again.
- **Build redirect and return URLs from the env set and `X-Pile-Original-Host`**, never from `Origin`, `Referer` or the request.
- **Secrets only in the env set and the keychain:** never in the bundle, source, `README.md`, tables, an artifact, a task or chat. Move them only by name, through the tool. `pk_test_` is the only key that may ship.
- **Never ask for live keys.** The owner saves them to the keychain, in the window Pam opens for them.
- **Keep `subscriptions`, `stripe_events` and `orders` server-only:** a reader sees every row, and every buyer's email and address.
- **In `simple_env`, a `null` group means only the owner; `simple_db` has no `null` group:** an API a table's policies leave out is the owner's alone, and the authenticated group (its id from `POST https://simple-group.pilely.app/groups/authenticated`) is every signed-in user. Set each on purpose.
- **Only the server decides who has paid**, from the rows it writes. Never add a person to `server`: a member reads every paid row and every buyer's row directly.
- **Check the buyer's row on every content route**, not only on the first page: the row is the only gate.
- **Refunding a subscription:** refund and cancel it together in Stripe. A full refund of any of its charges, a renewal's included, sets the buyer's row to `refunded` and locks them out, but the subscription still runs: the next `customer.subscription.updated` (its renewal, or any change in the portal) writes its status back and grants access again.
- **Access control is not copy protection:** buyers can save what they read, and a download URL works for anyone for its few minutes.
- **Signing in takes only an email.** People sign in with "Login with Pilely" and a one-time code sent to their email, with no password. A buyer signs in before checkout: say so on the plans page, before the buy button. The preview tables stay readable signed out.
- **The success route is a navigation from Stripe**, open to anyone with a session id: it only re-fetches and applies what Stripe says, and always redirects to the same page.
- **If the owner's balance runs out, the app stops:** the backend answers `503 out_of_traffic_credits`, the frontend's shell is not served, the webhook fails and Stripe retries for up to three days. Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Everything here is charged to the owner, whoever calls, a buyer and Stripe's webhook included (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages and the live `price` object, never from memory:

- **The server:** every running server, every hour it runs, at the server-hour price, so two boxes cost twice one; builds by the minute; server and build logs by the GB; its share of the server network's traffic record; its own internet traffic, its calls to Stripe included (`https://pam.pilely.app/pricing/service_cost`, Servers). The live price and how many days the balance covers are the `price` object on `status`, `server/add` and `server/scale` (`simple_server` → `## Response format`, `### What it costs`): read its `line` to the owner. Starting a server or a build needs a balance of at least 10 server-hours (`https://pam.pilely.app/pricing`, The balance).
- **Each visit:** the page shell and each bundle file from the public CDN, each read of the public tables, each preview image link, and each answer the backend sends, the webhook's and the `303`s included, as app traffic (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Each read and write the server makes:** the `@simple_db` row plus its read and write units; a consistent get costs about twice a plain one, and every `/api/me` and content call reads the buyer's row (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Files:** each upload started, each download link the server asks for (the paid lessons) or a page reads (the previews), and each file's size in storage from upload to replacement (`https://pam.pilely.app/pricing/service_cost`, Per service and Storage; `https://pam.pilely.app/pricing/traffic`, Prices).
- **The env set:** each read at boot and each owner call, at the `@simple_env` row.
- **Email, for a shop:** each receipt, one per recipient at the `@simple_email` row; a replayed send is not billed again.
- **Storage:** rows by their billed size, files, the source zips and built binaries, and the env set (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the `simple_payment` sandbox and its calls, the limiter policies, and the calls they refuse (`https://pam.pilely.app/pricing/service_cost`, Per service; `https://pam.pilely.app/pricing/traffic`, What counts and what does not). Pilely takes no cut of a payment. Stripe's own fees on each payment are Stripe's, outside the platform, charged to the owner's Stripe account (`https://stripe.com/pricing`).

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

Each app has its own `README.md`, sent as `readme_md` with its registration and replaced with `update_readme` whenever it changes, and served at `https://<label>.pilely.app/README.md`. Anyone can read both.

- **The frontend's:** what the app is: who pays for what, and what paying unlocks; the app's id and address; the plans and what each includes; every public table and file: name, purpose, columns, its sorts and the `where` and `eq` filters, read through this app; and that buying and the paid content go through the backend's `README.md`.
- **The backend's:** the app's id and address; the routes `/api/checkout`, `/api/me`, `/api/billing_portal` and the paid content routes, with method, path, request and response fields and errors, called with an app token for the frontend app or for this app; that `/checkout/done` is the buyer's browser's and the webhook is Stripe's. Not the server-only tables. For the owner's agent: the sandbox's state (test, claimed, live), the webhook endpoint's URL and events, the env set's key names, rebuilding and rolling the server with `server/scale`, switching one key with `simple_env` `patch`, and that live keys come only from the owner, who saves them to the keychain, and go into the env set by name.

Update the backend's `README.md` whenever a route or plan changes, and the frontend's whenever a plan or table changes.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.