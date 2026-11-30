# Two frontends, one backend

One product, three registered apps: a public frontend app for the people the product serves, a private frontend app for the owner's dashboard, and a backend app whose `simple_server` server is the only thing that reads or writes the data. The two frontends call the backend across hosts through two `app` public routes, one per frontend; the backend holds every `simple_db` table, product images included in a `file` column, its settings in a `simple_env` set and the `simple_email` account. This is the shape the platform supports: pages in frontend apps, the API in a backend app (`https://pam.pilely.app/specs/backend_apps` → `### What a backend app is for`). The example throughout is an online shop: customers browse and pay by card as guests, the owner manages products, stock and orders in the dashboard, and each customer gets an email when the order is received and when it ships.

## What it fits

Online shop with guest checkout, bakery or farm pre-orders, print-on-demand store, restaurant takeaway ordering, event tickets with a box-office dashboard, course or e-book sales with an instructor dashboard, donation page with a treasurer dashboard, booking site with a back office, and any product whose public face and management console must be separate apps with one API behind them.

The paying part (Stripe Checkout, the webhook, the keys and going live) is `https://pam.pilely.app/recipes/payments/paid_access`; this recipe covers the three apps around it and summarizes the Stripe part. With one frontend the same shape is the other Server recipes, for example `https://pam.pilely.app/recipes/server/rules_enforced_shared_state`. When an app needs a server at all: `https://pam.pilely.app/recipes/server`.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The storefront app, a `public` frontend app at `https://<shop label>.pilely.app` (or a custom domain bound to it) | The customers' pages: catalog, cart, checkout, order status | Anyone, signed-out visitors included | The owner's agent, with `bundle/start` and `bundle/commit` |
| The dashboard app, a `private` frontend app at `https://<dashboard label>.pilely.app` | The owner's pages: products, stock, orders | The owner only | The owner's agent, with `bundle/start` and `bundle/commit` |
| The backend app at `https://<api label>.pilely.app` (or a custom domain bound to it), served by its `simple_server` server | The routes: `/shop/*` for the storefront, `/admin/*` for the dashboard, `/images/<product id>`, and the webhook `/webhooks/stripe` | The storefront's pages (`/shop`, `/images`), the dashboard's pages (`/admin`), Stripe (webhook) | The owner's agent, by building and calling `server/scale` |
| `products` table, in the backend app's database | `name`, `description`, `price_cents`, `currency`, `stock`, `position`, `active`, `image` (a `file` column) | The server | The server, for the owner |
| `orders` table | One row per checkout: `status` (`pending`, `paid`, `oversold`, `shipped`, `refunded`, `abandoned`), `lines` (`json`: product id, name, unit price, quantity), `amount_cents`, `currency`, `email`, `shipping_address` (`json`), `stripe_session_id`, `stripe_payment_intent_id`, `tracking` | The server | The server |
| `stripe_events` table | One row per Stripe event received, keyed by the event id, with `type` and `status` | The server | The server |
| A `simple_env` set | The three app ids, `OWNER_ID`, `SHOP_ORIGIN`, the two template ids, `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` | The server, at boot | The owner's agent (ids, test keys by name), the owner (live keys) |
| The `simple_payment` sandbox, on the backend app | The Stripe test account and its test keys, until the owner claims it | The owner's agent | |
| `simple_email`, the backend app's account | The address `<api label>@pilely-app-email.com` and two templates, `order_received` and `order_shipped` | | The server sends (freestyle sends, with its backend token); the owner's agent edits templates |
| `simple_group` | `shop_callers` (one `app` member: the storefront app), `admin_callers` (one `app` member: the dashboard app), `server` (one `app` member: the backend app) | | The owner's agent |
| `simple_limiter` | Limits on `/shop`, `/images` and `/webhooks` | | |

**Who owns what.** The two frontend apps own nothing but their bundles and their `README.md`. Every table, file, secret, template and group belongs to the backend app or to the owner, and only the backend's server touches them. This is not a choice: a `simple_db` table answers only calls made through its own app, so a page of the storefront app, which carries a storefront token, gets the uniform `404` on the backend app's tables and their files (`https://simple-db.pilely.app/README.md` → `## Auth`). The server calls with its box's backend token, which is the backend app acting as itself, never the owner (`https://simple-server.pilely.app/README.md` → `### The box's backend token`): it reads and writes the backend app's tables, their files included, and reads the env set only because the `server` group, holding the backend app as an `app` member, guards each of them, and it sends from its email account with the freestyle send, which admits the backend app on its own account and no one else, with no group (`https://simple-email.pilely.app/README.md` → `### A backend's send is the app's own, never the owner's`). A product image's bytes never pass through a box: the dashboard's page PUTs them straight to storage, and the server attaches them (below).

**The server.** Its binary listens on `PORT` (`8080`) and answers `GET /healthz` with a `2xx` (`simple_server` → `### What a box runs`). It reads its env set once at boot from `SIMPLE_ENV_ID` (``### The box's env set — `SIMPLE_ENV_ID` ``).

**How a page on one host calls the backend on another.** The storefront and the dashboard load `https://pilely.app/~/client.js` and call the backend's host with `window.pilely.fetch` (`https://pam.pilely.app/specs/frontend_apps` → `### The browser runtime`). Root answers CORS on the backend's host for a page whose origin is another app's `<label>.pilely.app` host or a bound custom domain, preflights included, with `GET`, `POST` and `OPTIONS` and the `authorization`, `content-type` and `x-pilely-challenge` request headers; the backend never answers its own preflight (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 7). The token the page sends is another app's token on the backend's host, and root admits it only on a path covered by an `app` public route whose `simple_group` holds the calling app as an `app` member; everywhere else root treats it as no token (`### What a backend app is for`, item 2). So the backend has two `app` routes: `/shop`, admitting `shop_callers`, and `/admin`, admitting `admin_callers`. On a request they admit the server receives the forwarded identity (`### Forwarding to backend apps`, item 3): from a signed-out customer, `X-Pile-Requester-Entity: anonymous` with `X-Pile-Requester-App` naming the storefront app, because the storefront is `public` and `client.js` minted it an anonymous token at boot (`https://pam.pilely.app/specs/frontend_apps` → `### The browser runtime`, item 5); from the owner in the dashboard, `X-Pile-Requester-Entity: user:<the owner's id>` with `X-Pile-Requester-App` naming the dashboard app. The routes are `GET` and `POST` only: a cross-origin page can send nothing else (`https://simple-limiter.pilely.app/README.md` → `### Methods`). The pages carry the backend's host, put in each bundle at build time; the storefront's host sits in the env set as `SHOP_ORIGIN`, for the URLs the server builds.

**Who is calling, on the server.** On `/admin/*`, serve only when `X-Pile-Requester-Entity` is `user:<OWNER_ID>`, with `OWNER_ID` from the env set, and `X-Pile-Requester-App` is the dashboard app or the backend app itself (the owner's agent); answer anything else `404`. The dashboard app being `private` keeps strangers out of its pages, and the `admin_callers` route keeps other apps' tokens off `/admin`, but a token minted for the backend's own host passes every public route unexamined (`### Forwarding to backend apps`, item 5: the app's own callers are never decided by a record), and any signed-in account can mint one for a `public` app (`https://pilely.app/README.md` → `### POST /~/mint/app_id_token`). The owner id check is the guard; the other two are extra. On `/shop/*`, serve everyone who comes through the storefront or the backend itself: a customer arrives as `anonymous`, since the storefront has no sign-in (Pitfalls, "Only the owner signs in"). The order's `user_id` column stays empty; it is there for a storefront that later adds "Login with Pilely", where a signed-in customer would arrive as `user:<id>`.

**Catalog.** `GET /shop/products` lists the `active` products from `products` in their `position` sort, following `next_cursor` until it is `null` (`https://simple-db.pilely.app/README.md` → `### Filter`), and answers name, description, price, currency, whether in stock, and `https://<api host>/images/<product id>` for the picture. `GET /images/<product id>` asks `simple_db` for the product image's download link as an `app` member of the group the table's `files/download` policy names (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/files/{column}/download`), and answers `302` with `Location` set to it and `Cache-Control: public, max-age=300`: root hands the redirect to the browser unchanged and passes `Cache-Control` through on an anonymous answer (`### Forwarding to backend apps`, item 1). An `<img>` carries no token, so `/images` has no public route: on a `public` backend a tokenless `GET` reaches the server (item 4). The link is valid 5 to 10 minutes and the same within a 5-minute window, so the browser caches it; each link is billed to the owner. A product with no image answers `404`.

**Checkout and payment, in brief** (in full: `https://pam.pilely.app/recipes/payments/paid_access`). The cart lives in the page. `POST /shop/checkout` carries product ids and quantities, nothing else: the server reads each product, creates a `pending` order with `lines` and `amount_cents` copied from the rows, creates a Stripe Checkout Session priced from the rows with `metadata.order_id` set to the order's id and the success URL `<SHOP_ORIGIN>/order/<order id>?session_id={CHECKOUT_SESSION_ID}` (Stripe fills in the session id), writes the session id into the order with `if_version: 1`, and answers the session URL, which the page navigates to. Stripe's Checkout page collects the email and the shipping address, so the storefront has no form for them and no sign-in. `POST /webhooks/stripe` verifies Stripe's signature over the raw body (`Stripe-Signature` reaches the server unchanged; `Authorization` never does: `### Forwarding to backend apps`, item 5), records each event once with a keyed `stripe_events` create, re-fetches the session from Stripe, and moves the order to `paid` with a conditional update; it answers `5xx` when a step fails so Stripe sends the event again. Prices live only in `products`: there is no Stripe catalog to keep in step.

**Stock.** `stock` on the product row is the truth. When an order becomes `paid`, for each line: read the product with `{"consistent": true}`, and if `stock` covers the quantity, update it with `"if_version"` set to the `_version` read and `inc` set to minus the quantity (`### Compare-and-set loop`); on `409 version_conflict` read again. If the stock does not cover it, leave it and set the order to `oversold`, so the owner sees it in the dashboard and refunds or back-orders. A product with `stock` at zero is shown as sold out and refused at checkout, but the stock is taken only when payment is confirmed: a cart holds nothing. A line records the product's name and price at the time of the order, so the owner may change the product afterwards.

**The order page.** The success URL lands on the storefront's `/order/<order id>` page, which calls `GET /shop/orders/<order id>?session_id=<id>`. The server gets the row and answers `404` unless the session id equals the row's `stripe_session_id`: the id reached only the buyer's browser, so it is the buyer's proof, and a guest has no other. The answer carries the status, the lines, the total and the tracking once shipped. While the order is still `pending` the page polls; Paid access shows the route re-fetching the session itself, so the page says "paid" without waiting for the webhook. The page may keep the URL in `localStorage` so the customer can come back to it.

**Emails.** The server sends from the backend app's own account with the freestyle send, `POST https://simple-email.pilely.app/accounts/<backend app id>/send` and its backend token, with a template and string variables, to the address Stripe collected, in `to` (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/send`). No group is involved: only the backend app is admitted, and every other caller, the owner and both frontends included, gets the uniform `404`. Two templates, their ids in the env set: `order_received`, sent when the order becomes `paid`, and `order_shipped`, sent when the owner marks it shipped, each with the order page's URL and, for the second, the tracking as variables. Every send carries an `idempotency_key` built from the template and the order id, `received:<order id>` and `shipped:<order id>`, so a retry after a crash mails the customer once within 24 hours (`"replayed": true`, nothing sent again). The variables are the order's own values, never text the customer typed. The account's From address is `<api label>@pilely-app-email.com` and the From name is the app's display title (`### POST /accounts/create`), so give the backend app the shop's name as its title. The app's freestyle sends stop at 500 recipients per UTC day (`429 daily_cap_exceeded`, `## Limits`), about 250 orders at two emails each: past it, keep the order and send its email again after the UTC day rolls over, with the same key. That cap and the server's own code (one email per order event) are the only bound on how often it sends, because no `@simple_limiter` policy counts the backend. Every send is billed to the owner. The pattern in full: `https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`.

**The dashboard.** Every route under `/admin` is for the owner alone:

- `GET /admin/products`, `POST /admin/products` (create), `POST /admin/products/<id>` (edit name, description, price, stock, position, `active`, and `image_upload_id` to replace the image). A product is never deleted, only made inactive: orders name it.
- **Product images** live in the `image` column of `products` (`https://simple-db.pilely.app/README.md` → `### File columns`). The dashboard calls `POST /admin/products/<id>/image/start`; the server calls `### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start` for `products`/`image` with its backend token and answers `upload_id` and `upload_url`; the dashboard PUTs the file straight to `upload_url` (a plain `fetch` with the file's `Content-Type` and no credential), then sends the `upload_id` to `POST /admin/products/<id>`, and the server writes `{"upload": "<upload_id>"}` into `image`. The new image replaces the old one, which is deleted once the update commits. Only the owner reaches these routes, so every ticket the server starts is the owner's. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.
- `GET /admin/orders?status=paid`: `records/list` with `eq` on `status`, newest first, following the cursor. The page shows `paid` orders to pack, `oversold` orders to resolve, and the rest on request.
- `POST /admin/orders/<id>/ship` with the tracking: the order becomes `shipped`, with `"if": {"status": "paid"}` so it ships once (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/update`), and the `order_shipped` email goes out.
- Refunds are done in the owner's Stripe dashboard; the webhook records them.

**Boxes.** Run one server with `simple_server` → `### POST /{app_uuid}/server/scale`, `count: 1`. The platform replaces it if it crashes, and a new version is launched beside it and takes over before the old one is removed, so the shop keeps answering through a rollout (`### How scale converges`). Keep nothing in a box's memory or disk: every piece of state lives in tables.

**Server down.** With no live box the backend's host answers `503 pile_offline` (`### Forwarding to backend apps`, item 1). The storefront's pages show "the shop is closed for a moment"; the dashboard's show the same. Stripe retries the webhook, and the order page re-asks when the server is back.

## Access setup

**The apps** (`https://pilely.app/README.md` → `### POST /~/apps/register`):

| App | `app_type` | `access_mode` | Why |
| --- | --- | --- | --- |
| The backend | `backend` | `public` | A tokenless `GET` must reach `/images`, Stripe's tokenless `POST` must reach the webhook, and only a `public` app can be bound to a custom domain (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`). The `app` routes make it stricter on `/shop` and `/admin`. |
| The storefront | `frontend` | `public` | Customers are signed out. |
| The dashboard | `frontend` | `private` | Only the owner may open it; nobody else can mint a token for it. |

All three modes are final at register (`https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`).

**Groups** (`https://simple-group.pilely.app/README.md` → `### POST /groups/create`, `### POST /groups/{group_nanoid}/members/add`), created and filled by the owner's agent acting on `simple_group` directly, with a token minted for `simple-group.pilely.app` itself (`pilely_fetch POST <url>` with no `--as`): no page, box or app token may change a group. `shop_callers` holding the storefront app as `subject_type: "app"`; `admin_callers` holding the dashboard app the same way; `server` holding the backend app. In `shop_callers` and `admin_callers`, the groups of `app` public routes, an `app` member lets root admit a token of that app on the backend's host, a person's page token included (`https://pam.pilely.app/specs/backend_apps` → `### What a backend app is for`, item 2). In `server`, which guards the backend app's tables, files and env set, the `app` member matches only the backend app acting as itself, its boxes, and never a person calling through it, so what `server` guards is the owner's and the server's alone. Never add a user to any of them.

**Tables** (`simple_db` → `### Table access: policies`), all in the backend app's database: `products`, `orders` and `stripe_events` each carry the same ready-made policy set, the body of `access/set` and the access part of `tables/create` (`<server group id>` is the `server` group's id):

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

The server lists, creates, updates (orders, stock, events) and deletes through these policies; no policy names the anonymous or the authenticated group, and a box is in neither. The rows the server creates carry the backend app's pile uuid as `_submitter_user_id`.

**Sorts**, chosen in the same `tables/create` call and with the same care as the policies (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order the server lists a table in, and no more, since each sort adds write units to every write and a copy of every row to storage. `products` takes `position`, the order the storefront shows, instead of sorting each answer in the server; `orders` keeps the default, creation order, which the dashboard lists newest first; `stripe_events` is read by its key only and takes `"sorts": []`.

**Files** (`https://simple-db.pilely.app/README.md` → `### File columns`): a product image has no setting of its own. `products` has `server` as its groups, so only the owner and the server upload, read, replace and clear its images, and the server serves them from `/images`.

**Env set** (`https://simple-env.pilely.app/README.md` → `### Giving a box its env`): `APP_ID` (the backend's own pile uuid: the `{app_id}` in its `simple_db` paths and the `app_id` of its sends), `SHOP_APP_ID`, `DASHBOARD_APP_ID`, `OWNER_ID` (the owner's `user_id` from `https://pilely.app/README.md` → `### POST /~/me`), `SHOP_ORIGIN` (`https://` plus the storefront's host), `TEMPLATE_ORDER_RECEIVED`, `TEMPLATE_ORDER_SHIPPED`, `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`; `server` as its `read_group`, `write_group` left `null`. In `simple_env`, `null` means only the owner; in `simple_db` there is no `null` group, and an API a table's policies leave out is the owner's alone.

**Keys go through the keychain** (`https://pam.pilely.app/helper_tool/pilely_secret_store`, and `https://pam.pilely.app/helper_tool/pilely_fetch` → "Secrets"). No Stripe secret ever passes through your context, a task, an artifact or chat: each is saved to the keychain under the backend's host the moment it appears, and used only by its name: `STRIPE_SECRET_KEY` (the sandbox's `sk_test_`), `STRIPE_MCP_KEY` (its `ek_`), `STRIPE_WEBHOOK_SECRET` (the test webhook's `whsec_`). `sk_test_` lives only in the env set the box reads at boot, never in a bundle; the storefront needs no publishable key, because Stripe's Checkout page is Stripe's (`https://simple-payment.pilely.app/README.md` → `### POST /stripe/sandbox_management/create`). Live keys, the claim and going live: `https://pam.pilely.app/recipes/payments/paid_access`.

**Email** (`simple_email` → `### POST /accounts/create`): one account on the backend app, with just its `app_id`; the freestyle send needs no group. Each template (`### POST /accounts/{app_id}/templates/create`) needs a `recipient`, the one address a template send of it goes to: give the owner's own; the server's freestyle sends ignore it and go to their `to`. Leave its `send_group` out, so no page can template-send it.

**Public routes** on the backend (`### POST /~/apps/{pile_id}/public_routes/add`):

| `path_prefix` | `access_kind` | `group_nanoid` | `methods` |
| --- | --- | --- | --- |
| `/shop` | `app` | `shop_callers` | `["GET", "POST"]` |
| `/admin` | `app` | `admin_callers` | `["GET", "POST"]` |
| `/webhooks/stripe` | `public` | | `["POST"]`, optionally `ip_allow_cidrs` with Stripe's webhook IPs |

No route on `/images` or `/`. The preflight is `OPTIONS`, which no route lists, so the app's `public` mode admits it and root answers it.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), all on `<api label>.pilely.app`: `POST /shop/checkout` keyed `ip`, tight; `GET /shop/**` keyed `ip`; `GET /images/*` keyed `ip`; `POST /webhooks/**` keyed `all`, well above Stripe's normal volume. Customers are signed out, so `user` would count nobody there (`### Who is counted`). Nothing on `/admin`: the owner is never counted. How to size them: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); `simple_db` calls and the backend's own `/admin` routes with an app token for the backend app (`--as <api label>.pilely.app`); `simple_group`, `simple_env`, `simple_server`, `simple_limiter`, `simple_email` and `simple_payment` with a token for that service itself (no `--as`); `api.stripe.com` with the saved key (`--bearer-secret`). `<api pile_id>` and `<api label>.pilely.app` are the `pile_id` and `host` the backend's register answers, `<shop pile_id>` and `<shop label>` the storefront's, `<dashboard pile_id>` the dashboard's.

1. **Register the three apps**, each with its README (see Agent surface), giving the backend the shop's name as its title, and read the owner's user id and email (`### POST /~/me`). Keep each `pile_id` and `host`; decide the backend's address now, because both bundles will carry it:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "backend",
     "title_i18n": {"en": "Hilltop Bakery"},
     "description_i18n": {"en": "The bakery shop's API: products, orders and payment"},
     "readme_md": "<the backend README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Hilltop Bakery shop"},
     "description_i18n": {"en": "Order bread and cakes, pay by card"},
     "readme_md": "<the storefront README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "private",
     "app_type": "frontend",
     "title_i18n": {"en": "Hilltop Bakery dashboard"},
     "description_i18n": {"en": "Products, stock and orders"},
     "readme_md": "<the dashboard README.md, see Agent surface>"
   }' --json
   pilely_fetch POST https://pilely.app/~/me --json
   ```

2. **Create the three groups** on `simple_group` directly and add each app to its group (keep each `group_nanoid`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Bakery server"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Bakery shop callers"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Bakery dashboard callers"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<server group id>/members/add '{"subject_type": "app", "subject_id": "<api pile_id>"}'
   pilely_fetch POST https://simple-group.pilely.app/groups/<shop_callers group id>/members/add '{"subject_type": "app", "subject_id": "<shop pile_id>"}'
   pilely_fetch POST https://simple-group.pilely.app/groups/<admin_callers group id>/members/add '{"subject_type": "app", "subject_id": "<dashboard pile_id>"}'
   ```

3. **Create the Stripe sandbox and the webhook endpoint** (`https://simple-payment.pilely.app/README.md` → `### POST /stripe/sandbox_management/create`; in full with its claim and go-live: `https://pam.pilely.app/recipes/payments/paid_access`). Ask the owner for their country. Save `sk_test_` and `ek_` to the keychain in the create call, then create the endpoint at the webhook route with the saved key, and save its `whsec_` from that answer, the only one that shows it:

   ```bash
   pilely_fetch POST https://simple-payment.pilely.app/stripe/sandbox_management/create '{"pile_id": "<api pile_id>", "country": "US"}' --json \
     --save-secret keys.secret_key=<api label>.pilely.app/STRIPE_SECRET_KEY \
     --save-secret keys.mcp_key=<api label>.pilely.app/STRIPE_MCP_KEY
   pilely_fetch POST https://api.stripe.com/v1/webhook_endpoints \
     'url=https://<api label>.pilely.app/webhooks/stripe&enabled_events[]=checkout.session.completed&enabled_events[]=checkout.session.expired&enabled_events[]=charge.refunded&enabled_events[]=charge.dispute.created' \
     --bearer-secret <api label>.pilely.app/STRIPE_SECRET_KEY \
     --save-secret secret=<api label>.pilely.app/STRIPE_WEBHOOK_SECRET
   ```

4. **Create the backend app's database and its three tables** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`, `### POST /apps/{app_id}/tables/create`), each with the policy set and its sorts in the same call, then list them and check that every policy names `server` with `{}` and no policy names another group:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/create --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "products",
     "columns": [{"name": "name", "type": "text"}, {"name": "description", "type": "text"},
                 {"name": "price_cents", "type": "integer"}, {"name": "currency", "type": "text"},
                 {"name": "stock", "type": "integer"}, {"name": "position", "type": "integer"},
                 {"name": "active", "type": "boolean"}, {"name": "image", "type": "file"}],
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
     "sorts": ["position"]
   }' --as <api label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/create '{
     "table": "orders",
     "columns": [{"name": "status", "type": "text"}, {"name": "lines", "type": "json"},
                 {"name": "amount_cents", "type": "integer"}, {"name": "currency", "type": "text"},
                 {"name": "email", "type": "text"}, {"name": "shipping_address", "type": "json"},
                 {"name": "user_id", "type": "text"}, {"name": "stripe_session_id", "type": "text"},
                 {"name": "stripe_payment_intent_id", "type": "text"}, {"name": "tracking", "type": "text"}],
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

   pilely_fetch POST https://simple-db.pilely.app/apps/<api pile_id>/tables/list '{"limit": 100}' --as <api label>.pilely.app --json
   ```

5. **Create the email account and the two templates** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`, `### POST /accounts/{app_id}/templates/create`), each with the owner's email as its `recipient` and no `send_group`; keep both template ids. Each template's placeholders (`order_url`, and `tracking` for the second) are written in double curly braces where `<the order_url placeholder>` and `<the tracking placeholder>` stand below, as the templates route shows; a send names exactly those in its `variables`:

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<api pile_id>"}' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<api pile_id>/templates/create '{
     "name": "order_received", "subject": "We have your order",
     "html": "<p>Thank you. Your order is paid and we are getting it ready.</p><p><a href=\"<the order_url placeholder>\">See your order</a></p>",
     "recipient": "<the owner email>"
   }' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<api pile_id>/templates/create '{
     "name": "order_shipped", "subject": "Your order is on its way",
     "html": "<p>Your order has shipped. Tracking: <the tracking placeholder>.</p><p><a href=\"<the order_url placeholder>\">See your order</a></p>",
     "recipient": "<the owner email>"
   }' --json
   ```

6. **Create the env set, fill it with the ids and the keys by name, and attach `server`** (`https://simple-env.pilely.app/README.md` → `### POST /create`, `### POST /{env_id}/set`, `### POST /{env_id}/~/access/read_group/set`). The tool puts each `[[secret:...]]` value in on its way, so it never reaches you:

   ```bash
   pilely_fetch POST https://simple-env.pilely.app/create '{"name": "bakery"}' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/set '{
     "APP_ID": "<api pile_id>", "SHOP_APP_ID": "<shop pile_id>", "DASHBOARD_APP_ID": "<dashboard pile_id>",
     "OWNER_ID": "<user_id>", "SHOP_ORIGIN": "https://<shop label>.pilely.app",
     "TEMPLATE_ORDER_RECEIVED": "<order_received template id>", "TEMPLATE_ORDER_SHIPPED": "<order_shipped template id>",
     "STRIPE_SECRET_KEY": "[[secret:<api label>.pilely.app/STRIPE_SECRET_KEY]]",
     "STRIPE_WEBHOOK_SECRET": "[[secret:<api label>.pilely.app/STRIPE_WEBHOOK_SECRET]]"
   }' --json
   pilely_fetch POST https://simple-env.pilely.app/<env_id>/~/access/read_group/set '{"group": "<server group id>"}' --json
   ```

7. **Build the server** (`https://simple-server.pilely.app/README.md` → `### POST /{app_uuid}/binary/start-build`): zip the crate of Server code, with the checkout and webhook routes of the Paid access recipe added, with `Cargo.toml` at the zip's root and no `target/`, and send it as the multipart part `source_bundle`. `pilely_fetch` sends JSON bodies only, so send this one call with an HTTP client that carries the owner's token for `simple-server.pilely.app`, as the README's example does. Then poll the build until `status` is `succeeded`; on `compile_failed`, read its logs (`### POST /{app_uuid}/binary/{version}/logs`):

   ```bash
   (cd bakery_api && zip -r ../source.zip . -x 'target/*' '.git/*')
   curl -X POST https://simple-server.pilely.app/<api pile_id>/binary/start-build \
     -H "Authorization: Bearer <the owner's token for simple-server>" -H "Accept: application/json" \
     -F "source_bundle=@source.zip"
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/binary/<version> --json
   ```

8. **Run the server** with the env set (`### POST /{app_uuid}/server/scale`), then poll `status` until `rollout.state` is `steady`. Both answers carry the live `price` object: read its `line` to the owner:

   ```bash
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/server/scale '{"count": 1, "version": <version>, "env_id": "<env_id>"}' --json
   pilely_fetch POST https://simple-server.pilely.app/<api pile_id>/status --json
   ```

9. **Add the three public routes** (`https://pilely.app/README.md` → `### POST /~/apps/{pile_id}/public_routes/add`):

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/shop", "access_kind": "app", "group_nanoid": "<shop_callers group id>", "methods": ["GET", "POST"]}' --json
   pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/admin", "access_kind": "app", "group_nanoid": "<admin_callers group id>", "methods": ["GET", "POST"]}' --json
   pilely_fetch POST https://pilely.app/~/apps/<api pile_id>/public_routes/add '{"path_prefix": "/webhooks/stripe", "access_kind": "public", "methods": ["POST"]}' --json
   ```

10. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), one call per policy; the limits are examples:

    ```bash
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "checkouts per ip", "host": "<api label>.pilely.app",
      "method": "POST", "path": "/shop/checkout", "key": "ip",
      "strategy": {"type": "fixed_window", "limit": 10, "window_secs": 3600}
    }'
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "shop reads per ip", "host": "<api label>.pilely.app",
      "method": "GET", "path": "/shop/**", "key": "ip",
      "strategy": {"type": "fixed_window", "limit": 300, "window_secs": 60}
    }'
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "images per ip", "host": "<api label>.pilely.app",
      "method": "GET", "path": "/images/*", "key": "ip",
      "strategy": {"type": "fixed_window", "limit": 600, "window_secs": 60}
    }'
    pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
      "name": "stripe webhooks", "host": "<api label>.pilely.app",
      "method": "POST", "path": "/webhooks/**", "key": "all",
      "strategy": {"type": "fixed_window", "limit": 5000, "window_secs": 3600}
    }'
    ```

11. **Build the two bundles** with the backend's host in each, install the packages at ranges the registry resolves, and publish each to its own app (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of its `dist` with its exact size. The storefront has no sign-in; the dashboard does:

    ```bash
    node .pilely/reference-code/npm/create-pilely-app/index.js shop --services none --app-id <shop pile_id> --no-install --json
    node .pilely/reference-code/npm/create-pilely-app/index.js dashboard --services none --sign-in --app-id <dashboard pile_id> --no-install --json
    npm --prefix shop install @pilely/core@^0.4.4 @tanstack/react-query@^5
    npm --prefix dashboard install @pilely/core@^0.4.4 @tanstack/react-query@^5
    VITE_API_HOST=<api label>.pilely.app npm --prefix shop run build
    VITE_API_HOST=<api label>.pilely.app npm --prefix dashboard run build
    pilely_fetch POST https://pilely.app/~/apps/<shop pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @shop/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<shop pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

    Then the same three calls for `<dashboard pile_id>` with `dashboard/dist`.

12. **Add the first product** through the owner's route, with an app token for the backend app, and give it an image with the same three steps the dashboard uses:

    ```bash
    pilely_fetch POST https://<api label>.pilely.app/admin/products '{"name": "Sourdough loaf", "description": "Baked this morning", "price_cents": 650, "currency": "usd", "stock": 20, "position": 1}' --as <api label>.pilely.app --json
    pilely_fetch POST https://<api label>.pilely.app/admin/products/<product id>/image/start '{"content_type": "image/jpeg"}' --as <api label>.pilely.app --json
    curl -X PUT "<upload_url>" -H "Content-Type: image/jpeg" --data-binary @loaf.jpg
    pilely_fetch POST https://<api label>.pilely.app/admin/products/<product id> '{"image_upload_id": "<upload_id>"}' --as <api label>.pilely.app --json
    ```

13. **Try it** signed out, in a browser: open the storefront, see the product and its image, pay with Stripe's test card, check the order page says paid, the stock went down, and the `order_received` email reached the address you gave Stripe; mark it shipped in the dashboard and check the second email; post an unsigned webhook and check `400`; with a second account's token for the backend's host, call `/admin/orders` and check `404`.

**Later changes:**

- **Claim and go live:** `https://pam.pilely.app/recipes/payments/paid_access` (the claim link, the live webhook endpoint the owner creates, the live keys the owner saves to the keychain, and the roll after the patch). There is no catalog to re-create: prices live in `products`.
- **New server version:** build, then `server/scale` with the same `count` and `env_id` and the new `version`. For changed values in the same env set, send the same `version` and `roll: true`, because a running box read its env at boot. On `degraded`, fix the build and call it again.
- **New pages:** a new bundle (`bundle/start`, the `PUT`s, `bundle/commit`) on the storefront or the dashboard. The other two apps are untouched.
- **New address for the backend:** claiming a custom subdomain turns the old nanoid host into a `301` to the new one, which a caller of the API gets instead of the app, and changing or releasing the subdomain kills the old subdomain host at once, with no redirect (`https://pam.pilely.app/specs/addresses_and_discovery` → `### Addresses`): rebuild and upload both bundles with the new host, update the Stripe webhook endpoint URL, and re-read the email address, which follows the label. For a backend address that never changes, bind a custom domain to it: a domain and each of its subdomains serves one app, so the storefront and the backend can share one domain.
- **New address for the storefront:** patch `SHOP_ORIGIN` (`simple_env` → `### POST /{env_id}/patch`) and call `server/scale` with `roll: true`.
- **Templates** change in place (`simple_email` → `### POST /accounts/{app_id}/templates/{template_nanoid}/update`); the ids stay. Tables only gain columns (`simple_db` → `### POST /apps/{app_id}/tables/{table}/columns/add`). A limiter policy cannot be changed: create the new one, then disable the old one.

## Server code

A Rust crate, because `binary/start-build` builds one: `Cargo.toml` at the zip's root, built with `cargo build --release` (`simple_server` → `### POST /{app_uuid}/binary/start-build`). It needs nothing beyond the dependencies the platform's builder already holds; the Stripe webhook check of the Paid access recipe adds its own. The working reference backend, with its env-set loader and the full box contract, is on disk at `.pilely/reference-code/example_apps/managed_server/README.md`. `Cargo.toml`:

```toml
[package]
name = "bakery_api"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "bakery_api"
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

`src/main.rs`: the env set read at boot, the two caller checks (one per frontend), the catalog and its images, the order page, and the owner's products, image uploads, orders and shipping. `POST /shop/checkout` and `POST /webhooks/stripe` go in beside them, from `https://pam.pilely.app/recipes/payments/paid_access`:

```rust
use std::sync::Arc;

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};

const DB: &str = "https://simple-db.pilely.app";
const ENV: &str = "https://simple-env.pilely.app";
const EMAIL: &str = "https://simple-email.pilely.app";

struct App {
    http: reqwest::Client,
    token: String,
    app_id: String,
    shop_app: String,
    dashboard_app: String,
    owner_id: String,
    shop_origin: String,
    template_shipped: String,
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

fn unavailable() -> Response {
    refuse(503, "unavailable")
}

fn is_record_id(id: &str) -> bool {
    id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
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
            shop_app: key("SHOP_APP_ID"),
            dashboard_app: key("DASHBOARD_APP_ID"),
            owner_id: key("OWNER_ID"),
            shop_origin: key("SHOP_ORIGIN"),
            template_shipped: key("TEMPLATE_ORDER_SHIPPED"),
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

    fn identity<'a>(headers: &'a HeaderMap) -> Result<(&'a str, &'a str), Response> {
        let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
        let (entity, app) = (header("x-pile-requester-entity"), header("x-pile-requester-app"));
        if entity.is_empty() || app.is_empty() {
            return Err(refuse(401, "bad_forwarded_identity"));
        }
        Ok((entity, app))
    }

    /// /shop: anyone, signed out or in, through the storefront or this app itself.
    /// Answers the signed-in customer's id, if any.
    fn shop_caller(&self, headers: &HeaderMap) -> Result<Option<String>, Response> {
        let (entity, app) = Self::identity(headers)?;
        if app != self.shop_app && app != self.app_id {
            return Err(not_found());
        }
        Ok(entity.strip_prefix("user:").filter(|id| !id.is_empty()).map(str::to_owned))
    }

    /// /admin: the owner alone, through the dashboard or this app itself.
    fn owner(&self, headers: &HeaderMap) -> Result<(), Response> {
        let (entity, app) = Self::identity(headers)?;
        let is_owner = entity.strip_prefix("user:") == Some(self.owner_id.as_str());
        if is_owner && (app == self.dashboard_app || app == self.app_id) {
            Ok(())
        } else {
            Err(not_found())
        }
    }

    fn image_url(headers: &HeaderMap, product_id: &Value) -> String {
        // The host the caller used, stamped by root, for absolute URLs.
        let host = headers.get("x-pile-original-host").and_then(|v| v.to_str().ok()).unwrap_or_default();
        format!("https://{host}/images/{}", product_id.as_str().unwrap_or_default())
    }
}

/// GET /shop/products: the active products, in the order the owner set.
async fn products(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    if let Err(refused) = app.shop_caller(&headers) {
        return refused;
    }
    let filter = json!({"sort": {"by": "position", "dir": "asc"}, "eq": {"active": true}});
    let Some(rows) = app.list_all("products", filter, 500).await else { return unavailable() };
    let products: Vec<Value> = rows
        .iter()
        .map(|p| json!({
            "id": p["id"], "name": p["name"], "description": p["description"],
            "price_cents": p["price_cents"], "currency": p["currency"],
            "in_stock": p["stock"].as_i64().unwrap_or(0) > 0,
            "image": if p["image"].is_null() { Value::Null } else { json!(App::image_url(&headers, &p["id"])) },
        }))
        .collect();
    answer(200, json!({"products": products}))
}

/// GET /images/{id}: a redirect to the product image's short-lived link. No token: an <img> sends none.
async fn image(State(app): State<Arc<App>>, Path(id): Path<String>) -> Response {
    if !is_record_id(&id) {
        return not_found();
    }
    match app.db(&format!("products/records/{id}/files/image/download"), json!({})).await {
        (200, link) => match link["url"].as_str() {
            Some(url) => (
                StatusCode::FOUND,
                [(header::LOCATION, url.to_owned()), (header::CACHE_CONTROL, "public, max-age=300".to_owned())],
            )
                .into_response(),
            None => unavailable(),
        },
        (404, _) => not_found(),
        _ => unavailable(),
    }
}

#[derive(Deserialize)]
struct OrderQuery {
    session_id: String,
}

/// GET /shop/orders/{id}?session_id=...: only the browser that paid holds the session id.
async fn order(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>, Query(q): Query<OrderQuery>) -> Response {
    if let Err(refused) = app.shop_caller(&headers) {
        return refused;
    }
    if !is_record_id(&id) || q.session_id.is_empty() {
        return not_found();
    }
    let row = match app.db(&format!("orders/records/{id}/get"), json!({})).await {
        (200, got) => got["record"].clone(),
        (404, _) => return not_found(),
        _ => return unavailable(),
    };
    if row["stripe_session_id"].as_str() != Some(q.session_id.as_str()) {
        return not_found();
    }
    answer(200, json!({
        "status": row["status"], "lines": row["lines"], "amount_cents": row["amount_cents"],
        "currency": row["currency"], "tracking": row["tracking"],
    }))
}

/// GET /admin/products: every product, active or not.
async fn admin_products(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    if let Err(refused) = app.owner(&headers) {
        return refused;
    }
    let filter = json!({"sort": {"by": "position", "dir": "asc"}});
    match app.list_all("products", filter, 1000).await {
        Some(rows) => answer(200, json!({"products": rows})),
        None => unavailable(),
    }
}

#[derive(Deserialize)]
struct ProductFields {
    name: Option<String>,
    description: Option<String>,
    price_cents: Option<i64>,
    currency: Option<String>,
    stock: Option<i64>,
    position: Option<i64>,
    active: Option<bool>,
    image_upload_id: Option<String>,
}

impl ProductFields {
    /// The checked fields to write, or None when one is out of range.
    fn to_fields(&self) -> Option<Value> {
        let mut fields = json!({});
        if let Some(name) = &self.name {
            if name.trim().is_empty() || name.len() > 120 {
                return None;
            }
            fields["name"] = json!(name.trim());
        }
        if let Some(description) = &self.description {
            if description.len() > 2_000 {
                return None;
            }
            fields["description"] = json!(description);
        }
        if let Some(price) = self.price_cents {
            if !(50..=10_000_000).contains(&price) {
                return None;
            }
            fields["price_cents"] = json!(price);
        }
        if let Some(currency) = &self.currency {
            if currency.len() != 3 || !currency.chars().all(|c| c.is_ascii_lowercase()) {
                return None;
            }
            fields["currency"] = json!(currency);
        }
        if let Some(stock) = self.stock {
            if stock < 0 {
                return None;
            }
            fields["stock"] = json!(stock);
        }
        if let Some(position) = self.position {
            fields["position"] = json!(position);
        }
        if let Some(active) = self.active {
            fields["active"] = json!(active);
        }
        if let Some(upload_id) = &self.image_upload_id {
            if upload_id.len() != 22 || !upload_id.chars().all(|c| c.is_ascii_alphanumeric()) {
                return None;
            }
            fields["image"] = json!({"upload": upload_id});
        }
        Some(fields)
    }
}

/// POST /admin/products: a new product, inactive until the owner turns it on, unless sent.
async fn create_product(State(app): State<Arc<App>>, headers: HeaderMap, Json(req): Json<ProductFields>) -> Response {
    if let Err(refused) = app.owner(&headers) {
        return refused;
    }
    if req.name.is_none() || req.price_cents.is_none() || req.currency.is_none() {
        return refuse(400, "name_price_currency_required");
    }
    let Some(mut fields) = req.to_fields() else { return refuse(400, "bad_product") };
    if fields.get("active").is_none() {
        fields["active"] = json!(false);
    }
    if fields.get("stock").is_none() {
        fields["stock"] = json!(0);
    }
    match app.db("products/records/create", json!({"fields": fields})).await {
        (200, created) => answer(200, json!({"id": created["record"]["id"]})),
        (400, _) => refuse(400, "bad_product"),
        _ => unavailable(),
    }
}

/// POST /admin/products/{id}: change any field, or attach a new image (the old one is deleted).
async fn update_product(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>, Json(req): Json<ProductFields>) -> Response {
    if let Err(refused) = app.owner(&headers) {
        return refused;
    }
    if !is_record_id(&id) {
        return not_found();
    }
    let Some(fields) = req.to_fields() else { return refuse(400, "bad_product") };
    if fields.as_object().is_some_and(|f| f.is_empty()) {
        return refuse(400, "nothing_to_change");
    }
    match app.db(&format!("products/records/{id}/update"), json!({"fields": fields})).await {
        (200, updated) => answer(200, json!({"id": id, "version": updated["record"]["_version"]})),
        (404, _) => not_found(),
        (400, _) => refuse(400, "bad_product"),
        _ => unavailable(),
    }
}

#[derive(Deserialize)]
struct ImageStart {
    content_type: String,
}

/// POST /admin/products/{id}/image/start: a link the dashboard PUTs the image to.
async fn start_image(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>, Json(req): Json<ImageStart>) -> Response {
    if let Err(refused) = app.owner(&headers) {
        return refused;
    }
    if !is_record_id(&id) || !["image/png", "image/jpeg", "image/webp"].contains(&req.content_type.as_str()) {
        return refuse(400, "bad_image");
    }
    match app.db("products/files/image/upload/start", json!({"content_type": req.content_type})).await {
        (200, started) => answer(200, json!({"upload_id": started["upload_id"], "upload_url": started["upload_url"]})),
        _ => unavailable(),
    }
}

#[derive(Deserialize)]
struct OrdersQuery {
    status: String,
    cursor: Option<String>,
}

/// GET /admin/orders?status=paid: one page, newest first, with the cursor for the next.
async fn admin_orders(State(app): State<Arc<App>>, headers: HeaderMap, Query(q): Query<OrdersQuery>) -> Response {
    if let Err(refused) = app.owner(&headers) {
        return refused;
    }
    let statuses = ["pending", "paid", "oversold", "shipped", "refunded", "abandoned"];
    if !statuses.contains(&q.status.as_str()) {
        return refuse(400, "bad_status");
    }
    let mut list = json!({"limit": 50, "order": "newest", "eq": {"status": q.status}});
    if let Some(cursor) = q.cursor {
        list["cursor"] = json!(cursor);
    }
    match app.db("orders/records/list", list).await {
        (200, body) => answer(200, json!({"orders": body["records"], "next_cursor": body["next_cursor"]})),
        _ => unavailable(),
    }
}

#[derive(Deserialize)]
struct Ship {
    tracking: String,
}

/// POST /admin/orders/{id}/ship: paid becomes shipped once, then one email, keyed to the order.
async fn ship(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>, Json(req): Json<Ship>) -> Response {
    if let Err(refused) = app.owner(&headers) {
        return refused;
    }
    let tracking = req.tracking.trim();
    if !is_record_id(&id) || tracking.is_empty() || tracking.len() > 100 {
        return refuse(400, "bad_request");
    }
    let update = json!({"if": {"status": "paid"}, "fields": {"status": "shipped", "tracking": tracking}});
    let order = match app.db(&format!("orders/records/{id}/update"), update).await {
        (200, updated) => updated["record"].clone(),
        (409, _) => return refuse(409, "not_paid_or_already_shipped"),
        (404, _) => return not_found(),
        _ => return unavailable(),
    };
    let (Some(email), Some(session)) = (order["email"].as_str(), order["stripe_session_id"].as_str()) else {
        return answer(200, json!({"shipped": true, "emailed": false}));
    };
    let send = json!({
        "to": [email],
        "template_id": app.template_shipped,
        "variables": {"order_url": format!("{}/order/{id}?session_id={session}", app.shop_origin), "tracking": tracking},
        "idempotency_key": format!("shipped:{id}"),
    });
    let (status, _) = app.post(&format!("{EMAIL}/accounts/{}/send", app.app_id), send).await;
    // On 429 daily_cap_exceeded, send again after the UTC day rolls over, with the same key.
    answer(200, json!({"shipped": true, "emailed": status == 200}))
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().init();
    let app = Arc::new(App::boot().await);
    let router = Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/shop/products", get(products))
        .route("/shop/orders/{id}", get(order))
        .route("/images/{id}", get(image))
        .route("/admin/products", get(admin_products).post(create_product))
        .route("/admin/products/{id}", post(update_product))
        .route("/admin/products/{id}/image/start", post(start_image))
        .route("/admin/orders", get(admin_orders))
        .route("/admin/orders/{id}/ship", post(ship))
        // .route("/shop/checkout", post(checkout)) and .route("/webhooks/stripe", post(stripe_webhook)):
        // the Paid access recipe's server code.
        .with_state(app);
    let port = std::env::var("PORT").expect("PORT is not set");
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await.expect("cannot bind PORT");
    axum::serve(listener, router).await.expect("the server stopped");
}
```

Bind `0.0.0.0`, never `127.0.0.1`: root reaches the box over the private network. Log only method, path and status, never a token, an env value, an address or a request body. `X-Pile-Original-Host` is the host the caller used, the nanoid host or a bound custom domain (`https://pam.pilely.app/specs/backend_apps` → `### Forwarding to backend apps`, item 3): build the image URLs from it, and the storefront's URLs from `SHOP_ORIGIN`, never from `Origin` or `Referer`.

## Frontend code

Both frontends follow `@pilely/core`: the scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). No `@pilely` hook covers a backend app's own routes, so the pages call the backend with `window.pilely.fetch` (`https://pam.pilely.app/specs/frontend_apps` → `### The browser runtime`), wrapped in TanStack's hooks with keys under `["pilely"]`, so a sign-in or sign-out clears them (`@pilely/core` README, `## What the provider does`), and wait for `ready` before the first call. Both bundles share this helper:

```ts
// api.ts, in each frontend
const API = `https://${import.meta.env.VITE_API_HOST as string}`;

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | null) {
    super(code ?? `HTTP ${status}`);
  }
}

// The page's token (the storefront's anonymous one for a guest, the owner's on the
// dashboard) goes only to the backend's host, and is re-minted on 401 token_expired.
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
```

The storefront: the catalog, the cart in the page, and checkout handing the browser to Stripe. There is no sign-in, so no `SignedIn` or "Login with Pilely":

```tsx
import { useState } from "react";
import { usePilelyAuth } from "@pilely/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./api";

interface Product {
  id: string;
  name: string;
  description: string;
  price_cents: number;
  currency: string;
  in_stock: boolean;
  image: string | null;
}

export function Shop() {
  const { ready } = usePilelyAuth();
  const [cart, setCart] = useState<Record<string, number>>({});
  const catalog = useQuery({
    queryKey: ["pilely", "shop", "products"],
    queryFn: () => api<{ products: Product[] }>("/shop/products"),
    enabled: ready,
  });
  // POST /shop/checkout comes from the Paid access recipe: ids and quantities only.
  const checkout = useMutation({
    mutationFn: () =>
      api<{ url: string }>("/shop/checkout", {
        lines: Object.entries(cart).map(([product_id, quantity]) => ({ product_id, quantity })),
      }),
    onSuccess: ({ url }) => window.location.assign(url),
  });

  if (catalog.error) return <p>The shop is closed for a moment. Try again soon.</p>;
  return (
    <main>
      {catalog.data?.products.map((p) => (
        <article key={p.id}>
          {p.image && <img src={p.image} alt={p.name} loading="lazy" />}
          <h3>{p.name}</h3>
          <p>{p.description}</p>
          <p>{(p.price_cents / 100).toFixed(2)} {p.currency.toUpperCase()}</p>
          <button disabled={!p.in_stock} onClick={() => setCart({ ...cart, [p.id]: (cart[p.id] ?? 0) + 1 })}>
            {p.in_stock ? "Add to cart" : "Sold out"}
          </button>
        </article>
      ))}
      <button disabled={Object.keys(cart).length === 0 || checkout.isPending} onClick={() => checkout.mutate()}>
        Pay by card
      </button>
    </main>
  );
}

// /order/<id>?session_id=... : the page Stripe sends the buyer back to.
export function OrderStatus({ orderId }: { orderId: string }) {
  const { ready } = usePilelyAuth();
  const sessionId = new URLSearchParams(window.location.search).get("session_id") ?? "";
  const order = useQuery({
    queryKey: ["pilely", "shop", "order", orderId],
    queryFn: () => api<{ status: string; amount_cents: number; currency: string; tracking: string | null }>(
      `/shop/orders/${orderId}?session_id=${encodeURIComponent(sessionId)}`,
    ),
    enabled: ready && sessionId !== "",
    refetchInterval: (q) => (q.state.data?.status === "pending" ? 3_000 : false),
  });
  if (order.error) return <p>We could not find this order.</p>;
  if (!order.data) return <p>Loading…</p>;
  return (
    <main>
      <p>Status: {order.data.status === "pending" ? "waiting for payment" : order.data.status}</p>
      <p>Total: {(order.data.amount_cents / 100).toFixed(2)} {order.data.currency.toUpperCase()}</p>
      {order.data.tracking && <p>Tracking: {order.data.tracking}</p>}
    </main>
  );
}
```

The dashboard: the owner signs in to the `private` app; a product image goes in three steps, a link from the backend, a plain `PUT` of the file to it, then the product update with its `upload_id`:

```tsx
import { useState } from "react";
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

interface Order {
  id: string;
  status: string;
  lines: { name: string; quantity: number }[];
  email: string;
  shipping_address: { name?: string; address?: Record<string, string> } | null;
}

export function ProductImage({ productId }: { productId: string }) {
  const queryClient = useQueryClient();
  const replace = useMutation({
    mutationFn: async (file: File) => {
      const { upload_id, upload_url } = await api<{ upload_id: string; upload_url: string }>(
        `/admin/products/${productId}/image/start`,
        { content_type: file.type },
      );
      const put = await fetch(upload_url, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
      if (!put.ok) throw new Error("upload failed");
      return api(`/admin/products/${productId}`, { image_upload_id: upload_id });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["pilely", "admin", "products"] }),
  });
  return (
    <label>
      Replace image
      <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => e.target.files?.[0] && replace.mutate(e.target.files[0])} />
      {replace.error && <span>That did not upload. Try again.</span>}
    </label>
  );
}

export function OrdersToPack() {
  const { ready, signIn } = usePilelyAuth();
  const queryClient = useQueryClient();
  const [tracking, setTracking] = useState<Record<string, string>>({});
  const orders = useQuery({
    queryKey: ["pilely", "admin", "orders", "paid"],
    // A filtered page can hold fewer rows than asked, or none, with a cursor
    // still to follow: keep reading until 50 orders or the end.
    queryFn: async () => {
      const found: Order[] = [];
      let cursor: string | null = null;
      do {
        const query = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
        const page = await api<{ orders: Order[]; next_cursor: string | null }>(`/admin/orders?status=paid${query}`);
        found.push(...page.orders);
        cursor = page.next_cursor;
      } while (cursor && found.length < 50);
      return { orders: found, next_cursor: cursor };
    },
    enabled: ready,
  });
  const ship = useMutation({
    mutationFn: (id: string) => api<{ shipped: boolean; emailed: boolean }>(`/admin/orders/${id}/ship`, { tracking: tracking[id] ?? "" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["pilely", "admin", "orders"] }),
  });
  return (
    <main>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely</button>
      </SignedOut>
      <SignedIn>
        {orders.data?.orders.map((o) => (
          <article key={o.id}>
            <p>{o.lines.map((l) => `${l.quantity} × ${l.name}`).join(", ")}</p>
            <p>{o.shipping_address?.name} · {o.email}</p>
            <input value={tracking[o.id] ?? ""} onChange={(e) => setTracking({ ...tracking, [o.id]: e.target.value })} placeholder="tracking number" />
            <button disabled={!tracking[o.id] || ship.isPending} onClick={() => ship.mutate(o.id)}>Mark shipped</button>
          </article>
        ))}
      </SignedIn>
    </main>
  );
}
```

Both render product text and addresses as text, never as HTML. Mock mode (`https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`) has no fake of your server: a call to the backend's host throws `no mock for <service> <path>`, so try these pages against the running backend, and the server alone with `PORT=8080 cargo run` and `curl` sending the two `X-Pile-Requester-*` headers yourself.

## Security pitfalls

- **Check the owner's id on every `/admin` route**, from the `user:<id>` in `X-Pile-Requester-Entity` alone. The dashboard's `private` mode and the `admin_callers` route are not the guard: a token minted for the backend's own host is never decided by a public route.
- **Treat `/shop` as open to the world.** Anyone can mint the storefront's or the backend's anonymous token; the `app` route shapes traffic and names the calling app, nothing more. Every rule on `/shop` must hold for an anonymous stranger.
- **Take prices and stock only from `products`**, never from the request. A checkout body is product ids and quantities.
- **Mark an order paid only from what the server fetched from Stripe**: a verified webhook, or the order route's own re-fetch of the session. Never from the success URL's query alone.
- **Process each Stripe event once:** create its `stripe_events` row, keyed by the event id, before anything else.
- **Every stock change and every status change is a conditional write** (`if_version` or `if`), so two boxes, the webhook and the order route never double-count or double-ship.
- **The order route answers only to the session id.** Never list orders on `/shop`, and never put the email or the address in a URL.
- **Keep every table's policies naming `server` only.** The frontends cannot read them anyway, but a policy naming the anonymous or the authenticated group would open them to anyone who mints a token for the backend's host, and admits no box.
- **Never build a URL from the `Origin` or `Referer` header.** Use `SHOP_ORIGIN` from the env set, and `X-Pile-Original-Host` for the backend's own URLs.
- **Two fixed templates per order, nothing more.** The buyer's address came from Stripe's Checkout, the mail carries no customer text, and no other mail ever goes to it: no marketing, no form-triggered sends.
- **Secrets only in the env set and the keychain:** never in a bundle, the source, a `README.md`, a table, an artifact, a task or chat. Move them only by name, through the tool. Never ask for live keys: the owner saves them to the keychain, in the window Pam opens for them.
- **In `simple_env`, a `null` group means only the owner; `simple_db` has no `null` group:** an API a table's policies leave out is the owner's alone, and the authenticated group (its id from `POST https://simple-group.pilely.app/groups/authenticated`) is every signed-in user. Set each on purpose.
- **Never add a user to `shop_callers`, `admin_callers` or `server`.** They hold apps.
- **Render product text and addresses as text, never as HTML**, on both frontends.
- **Routes are `GET` and `POST` only.** A cross-origin page can send nothing else, and a state change on `GET` is open to any link.
- **Only the owner signs in.** Customers never sign in: the storefront has no "Login with Pilely", and the backend learns nothing about a customer the server did not store from Stripe.
- **Lists longer than 100 rows:** follow the cursor, and hand it to the dashboard page rather than reading every order for one request. The `eq` on `status` reads the orders in creation order and is billed for each it reads.
- **If the owner's balance runs out, all three apps stop:** the backend answers `503 out_of_traffic_credits`, the storefront's shell is not served, the webhook fails and Stripe retries. Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Everything here is charged to the owner, whoever calls, a guest customer and Stripe's webhook included (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages and the live `price` object, never from memory:

- **The server:** every running server, every hour it runs, at the server-hour price; builds by the minute; server and build logs by the GB; its share of the server network's traffic record; its own internet traffic, such as its calls to Stripe (`https://pam.pilely.app/pricing/service_cost`, Servers). The live price and how many days the balance covers are the `price` object on `status`, `server/add` and `server/scale` (`simple_server` → `## Response format`, `### What it costs`): read its `line` to the owner. Starting a server or a build needs a balance of at least 10 server-hours (`https://pam.pilely.app/pricing`, The balance).
- **Each visit, on both frontends:** the page shell and each bundle file from the public CDN, and each answer the backend sends, redirects included, as app traffic (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Product images:** each download link the server asks for, and the image's size in storage from upload to replacement; each upload started (`https://pam.pilely.app/pricing/service_cost`, Per service and Storage; `https://pam.pilely.app/pricing/traffic`, Prices). The 5-minute cache on `/images` keeps the links few.
- **Each read and write the server makes:** the `@simple_db` row plus its read and write units; a consistent get costs about twice a plain one (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Email:** each order email, one per recipient at the `@simple_email` row; a replayed send is not billed again.
- **The env set:** each read at boot and each owner call, at the `@simple_env` row.
- **Storage:** rows by their billed size, images, the source zips and built binaries, and the env set (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the `simple_payment` sandbox and its calls, the limiter policies, and the calls they refuse (`https://pam.pilely.app/pricing/service_cost`, Per service; `https://pam.pilely.app/pricing/traffic`, What counts and what does not). Stripe's own fees on each payment are Stripe's, outside the platform.

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

Each app has its own `README.md`, sent as `readme_md` with its registration and replaced with `update_readme` whenever it changes, and served at `https://<label>.pilely.app/README.md`.

- **The backend's**, readable by anyone: what the shop is and that customers pay as guests; the app's id and address; every `/shop` route with method, path, request and response fields and errors, called with an app token for the storefront app or for this app; that `/admin` is the owner's and `/webhooks/stripe` is Stripe's; the email templates and their variables; and, for the owner's agent, the `/admin` routes (with an app token for this app), the tables and their columns, the groups, the env set's key names, the sandbox's state (test, claimed, live), rebuilding and rolling the server with `server/scale`, and that live keys come only from the owner.
- **The storefront's**, readable by anyone: what the shop sells, that it has no sign-in, and that the API is the backend's `README.md`.
- **The dashboard's**, readable by the owner's token alone, since the app is `private`: what each page does and which `/admin` route it calls.

Update the backend's `README.md` whenever a route, table, template or group changes.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.