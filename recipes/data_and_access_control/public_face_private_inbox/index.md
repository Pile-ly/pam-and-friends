# Public face, private inbox

Anyone signed in submits and reads back only their own submissions, and only the owner (or a staff group) reads every submission. A frontend-only app: a public bundle, `simple_db` inbox tables that every signed-in user may write, where each submitter sees only their own rows and the owner and staff see and handle every row, and often public tables the owner publishes beside them.

## What it fits

Contact form, quote request, signed-in waitlist, event RSVP, booking or appointment request the owner confirms, pre-order with pay on pickup, job application, feedback and bug reports, survey or NPS, suggestion box, volunteer sign-up, contest entries, homework handed in to a teacher, support ticket intake.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` (or a custom domain bound to the app) | The pages and the form, the owner's user id, the staff group's id and the email template's id | Anyone | The owner's agent, by uploading a new bundle |
| Public `simple_db` tables (optional) | What the owner publishes: events, open slots, taken slots without names, results | Anyone | The owner |
| Inbox tables in `simple_db` | One table per form: `rsvps`, `requests`, `applications`, ..., with a `status` column the owner and staff set | The owner and the staff group (every row); each submitter (their own rows) | Every signed-in user (create); the owner and the staff group (update, delete); each submitter their own rows, when the table allows it |
| A `file` column on an inbox (optional, `attachment`) | A file the submitter attaches, held by their submission | Whoever reads the submission: the submitter, the owner and the staff group | The submitter (on create, and on update when the inbox lets submitters edit their own rows); the owner and the staff group (replace, remove) |
| `simple_group` | Optionally a `staff` group, and a `blocked` group refused on the email to the owner; the tables and the email template also name the two platform-wide groups (anonymous, authenticated) | Staff members list `staff` (`members_can_list`) | The owner's agent, on `simple_group` directly (the `staff` and `blocked` groups) |
| `simple_limiter` | A per-user limit on each inbox's `records/create`, its uploads, and `simple_email`'s template send; optionally a bot check | | |
| `simple_email` (optional) | The "new submission" email to the owner, a template send whose one recipient is the address the owner stored on the template, and the owner's new-row email, from `<label>@pilely-app-email.com` | | Every signed-in user (the template send, to that stored address only); `simple_db` (the owner's new-row email) |

Public tables follow `https://pam.pilely.app/recipes/data_and_access_control/owner_publishes_world_reads`.

`simple_db` enforces the inbox rules: an inbox's read policies admit every signed-in user only on the rows they submitted (`{"_submitter_user_id": "$$CALLER_ID"}`), so a submitter's list and get return only those, any other row answers the uniform `404`, and policies with `{}` for the `staff` group let staff read and change every row (`https://simple-db.pilely.app/README.md` → `### Table access: policies`, `### Access recipes`, the "Staff see every row, everyone else only theirs" row). The pages only choose what to show.

**Submitting.** When `usePilelyAuth().user` is `null`, show "Login with Pilely" wired to `signIn()` instead of the form. Signed in, the page creates the row with `useCreateRecord` (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/tables/{table}/records/create`). The server stamps the submitter's id, handle and time on the row (`### Submitter fields on every record`): never ask for a name or handle in the form. Ask for an email only when the owner will reply by email, by hand from their own mailbox (Reply, below).

**After sending.** Show a "sent" screen from the create answer. The submitter's page lists the inbox, following the cursor until it ends (`hasNextPage` is `false`; a page can be short or empty before then), to show their own submissions and the `status` the owner or staff set; a row just created can take a moment to appear in that list.

**Emailing the owner (optional).** Once the create answers, the page can email the owner about the new row with a template send (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/templates/{template_nanoid}/send`): `useSendTemplate()` or `sendTemplate(templateId, variables)` from `@pilely/simple-email`, with the template's variables as the whole body. The mail goes only to the one address the owner stored on the template: the page never names an address, every other field it sends (`to`, `subject`, `html`) is ignored, and no answer shows the stored address. A missing variable is a `400` and nothing is sent. The answer is `{ send_id }`; there is no `idempotency_key`, so send it once per row, after the create answers. The row is stored whatever the email answers: on a `429` or a `500` show the "sent" screen without the email. A frontend-only app cannot email the submitter: a template send reaches only the stored address, and a "we got it" email to the person needs a backend's freestyle send (`https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`). The "sent" screen and the row's `status` are the submitter's confirmation. The whole pattern, with variables in the template: `https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form` (the same template send, with the authenticated group as `send_group`).

**Hearing about new submissions.** Turn on each inbox's new-row email (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/tables/{table}/notify/set`). With `each`, `simple_db` emails the owner soon after people other than the owner submit, at most one email per inbox every 10 minutes; with `daily`, one digest per UTC day with that day's count. The email goes to the owner's own account email and holds only how many rows arrived, the inbox's name, the period and a link to the app: never what anyone wrote or who wrote it. It is a send from the app's `simple_email` account, billed to the owner and counted against the app's daily cap like any send, so it needs that account; a refused or failed send is dropped, never retried. Rows the owner adds, from the owner view or the agent, never count. The owner still reads the submissions themselves in the inbox. The whole pattern: `https://pam.pilely.app/recipes/email/notify_owner_on_new_row`.

**Reading the inbox.**

- **An owner view inside the app.** Show it when `usePilelyAuth().user?.id` equals the owner's user id (`https://pilely.app/README.md` → `### POST /~/me`, put in the bundle at build time). With staff, show it also to a staff member: `staff` is created with `members_can_list: true`, so a member's `useMembers(STAFF)` lists it (50 members a page: page until `hasNextPage` is `false` before deciding someone is not staff), and anyone else's answers the uniform `404` (`https://simple-group.pilely.app/README.md` → `### POST /groups/{group_nanoid}/members/list`). A submitter who opens the view anyway lists only their own rows.
- **The owner's agent.** It lists the inbox with an app token for this app: `pilely_fetch POST <url> --as <label>.pilely.app` (`https://pilely.app/README.md` → `### POST /~/mint/app_id_token`).

**Inbox operations:**

- **Change or withdraw:** on an inbox with the optional own-rows `records/update` and `records/delete` policies, the submitter updates their own row (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/update`) or deletes it (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/delete`). Without them, the submitter sends another row (for example `status: "withdrawn"`) and the owner view keeps the latest row per `_submitter_user_id`.
- **Mark handled:** the owner or a staff member updates the row's `status`. Staff can because the inbox's `records/update` admits `staff` on every row. When two of them may act on one row, send `ifVersion` with the `_version` the view showed (`### Compare-and-set loop`).
- **Per item:** an RSVP or booking carries the public row's id (`event_id`, `slot_id`). List one item's rows with an `eq` filter, or count them with `useRecordCount` and the same filter (`### Filter`). List one person's rows with `eq` on `_submitter_user_id`.
- **Confirm a booking:** add the slot to the public `taken_slots` table, then reply by email (Reply, below).
- **Public totals:** the owner writes counts or results into a public table. The inbox itself never shows on a public page.
- **Close the form:** `access/set` the inbox without its `records/create` and `files/upload/start` keys and without the submitters' own-rows `records/update` and `records/delete` policies, and send the whole set again to reopen. Staff and the owner keep handling rows.
- **Attachments:** the inbox has a `file` column (`attachment`), and the submitter attaches the file in the submission itself (`https://simple-db.pilely.app/README.md` → `### File columns`): with `@pilely/simple-db` the `File` is the field's value; without it, `### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start`, the PUT to its `upload_url`, then `{"upload": "<upload_id>"}` in `records/create`. It is read by whoever reads the submission: the submitter, the owner and staff, nobody else. The owner pays for it, and it counts toward the owner's storage. The owner view lists the inbox with `fileUrls: true` and uses each field's `url` at once. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.
- **Delete an attachment:** delete its submission, or set the field to `null` (the owner, staff, or the submitter on an inbox with the own-rows `records/update` policy); the file is deleted once that commits.
- **Reply:** by hand, from the owner's (or the staff's) own mailbox, to the email in the row, so the person's answer comes back to that mailbox. A frontend-only app cannot send it: the owner is refused on the freestyle send from every surface (the owner view, the agent, `simple_email` itself), and a template send goes only to the address stored on its template (`https://simple-email.pilely.app/README.md` → `### Who can send from an account`). Replies from the app's address need a backend that makes the freestyle send (`### POST /accounts/{app_id}/send`; `https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`).

## Access setup

**The app:** `app_type: frontend`, `access_mode: public` (`https://pilely.app/README.md` → `### POST /~/apps/register`). Use `protected` with an `allow_list` of emails when only known people may open it: list the email each person signs in with (one with no account yet is fine; it admits them once they sign up). The mode is final once registered: to change it, register a new app and upload the bundle there (`https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`).

**Groups** (`https://simple-group.pilely.app/README.md`), created and changed only by the owner's agent acting on `simple_group` directly, with a token minted for `simple-group.pilely.app` itself (`pilely_fetch POST <url>` with no `--as`): `simple_group` answers every group change made through an app's token, the owner view's included, with the uniform `404` (`## Auth`).

- **`staff` (optional),** created with `members_can_list: true` so the page can tell staff apart (`### POST /groups/create`). The owner's agent adds each staff member by user id (`### POST /groups/{group_nanoid}/members/add`); a staff member finds their id as `usePilelyAuth().user.id` or from any row they submit. Remove them with `### POST /groups/{group_nanoid}/members/remove`.
- **A submitters group (optional),** a class or a team, when only known people may submit.
- **`blocked` (optional),** the email template's `deny_group`, holding the submitters whose template sends are refused.

The tables also name the two platform-wide groups, which every app shares and nobody creates: the anonymous group (every signed-out visitor) and the authenticated group (every signed-in person). Get each id from `simple_group`, free to any caller through any app: `POST https://simple-group.pilely.app/groups/anonymous` and `POST https://simple-group.pilely.app/groups/authenticated` answer it as `group_nanoid` (`### The anonymous and authenticated groups`); a page gets them from `anonymousGroupId()` and `authenticatedGroupId()` in `@pilely/simple-group`. The policies below write them `<anonymous group id>` and `<authenticated group id>`. An API with no policy is the owner's alone.

**Tables** (`simple_db` → `### Table access: policies`):

| Table | Who lists, reads and downloads | Who creates and uploads | Who updates and deletes |
| --- | --- | --- | --- |
| Each inbox table | `staff` every row; each signed-in submitter their own rows | Every signed-in user (or the submitters group); `staff` uploads too | `staff`; optionally each submitter their own rows |
| Each public table | Everyone, signed out or signed in | The owner | The owner |

The ready-made policy sets, each the body of `access/set` and the access part of `tables/create` (`<staff group id>` is the `staff` group's id; with no staff, leave its policies out). Each inbox table:

```json
{ "policies": {
    "records/list":       [ {"group": "<staff group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ],
    "records/get":        [ {"group": "<staff group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ],
    "files/download":     [ {"group": "<staff group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ],
    "records/create":     [ {"group": "<authenticated group id>", "rows": {}} ],
    "files/upload/start": [ {"group": "<authenticated group id>", "rows": {}}, {"group": "<staff group id>", "rows": {}} ],
    "records/update":     [ {"group": "<staff group id>", "rows": {}} ],
    "records/delete":     [ {"group": "<staff group id>", "rows": {}} ] },
  "deny_group": null }
```

- So that submitters edit or withdraw their own row, add `{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}` to `records/update` and `records/delete`.
- When only known people may submit, the submitters group replaces the authenticated group on `records/create` and `files/upload/start`.
- An inbox that must stay write-only to submitters (they never read their row back) drops the authenticated group's policy from the three read keys, leaving `staff` (or no read policy: owner only).

Each public table:

```json
{ "policies": {
    "records/list":   [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "records/get":    [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "files/download": [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ] },
  "deny_group": null }
```

**Sorts**, chosen in the same `tables/create` call and with the same care as the policies (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order the pages list a table in, and no more, since each sort adds write units to every write and a copy of every row to storage. Inboxes keep the default, creation order, newest first for the owner's view; a public table gets the order its page shows (`starts_at` for events, `position` for a hand-ordered list), declared here rather than sorted in the page.

**Attachments** (`simple_db` → `### File columns`): no setting of their own. The inbox's `files/download` policies, the same as its read policies, keep each attachment to its submitter, the owner and staff.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### Limiting a simple_db table` and `### Limiting simple_email sends`): on `simple-db.pilely.app`, one policy on each inbox's `records/create`, keyed `user`, set to a few per hour, and with the submitters' own-rows policies one on its `records/*/update` and `records/*/delete`, keyed `user`. Add one on `records/list` and `records/*/get` for the public tables, keyed `ip`, as in the public-content recipe. With attachments, one on each inbox's `files/*/upload/start`, keyed `user`: every attachment is billed to the owner. With the email to the owner, one on `simple-email.pilely.app` with `app_id` set to this app, `POST` on the template send's path `/accounts/<pile_id>/templates/*/send`, keyed `user`, set to a few per user per hour: `simple_email` sets no per-caller limit of its own, so without it one submitter can use up the app's daily email cap and spend the owner's balance. The owner is never counted (`### Who is counted`). How to size limits: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

**Bot check (optional):** a challenge policy on each inbox's `records/create`, and on the template send's path with `app_id` set to this app (`https://simple-limiter.pilely.app/README.md` → `### POST /challenge_policies/create`), makes a script solve a proof-of-work puzzle for every submission. The page sends each such call with the `challenge` option, `async () => solveChallenge(await getChallenge())` from `@pilely/simple-limiter`. A challenge policy, unlike a limit, also challenges the owner's own calls through the app. The whole pattern: `https://pam.pilely.app/recipes/abuse_protection/bot_check_on_public_writes`.

**Email (optional)** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`): one account for the app, with just its `app_id`. The account carries no send access of its own: who may make a template send is that template's `send_group` and `deny_group`, and every send is billed to the owner, whoever caused it (`### Who can send from an account`). The owner's new-row email needs the account but no template. For the email to the owner, create one template (`### POST /accounts/{app_id}/templates/create`) with:

- `recipient`: the owner's address, or the staff's shared one. It is the only address the template ever sends to; nothing verifies it.
- `send_group`: the platform-wide authenticated group (every signed-in user), or the submitters group when only known people may submit. Left empty, the template admits nobody.
- `deny_group` (optional): the `blocked` group, whose members' template sends are refused: the owner's agent adds a submitter's `_submitter_user_id` to it (`https://simple-group.pilely.app/README.md` → `### POST /groups/{group_nanoid}/members/add`). The platform-wide groups are never a `deny_group`.

Put its `template_id` in the bundle at build time; the template's text and recipient change later with `### POST /accounts/{app_id}/templates/{template_nanoid}/update`, with no new bundle.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); every `simple_db` call with an app token for this app (`--as <label>.pilely.app`); `simple_group`, `simple_limiter` and `simple_email` with a token for that service itself (no `--as`). `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers. The example is a booking-request inbox, `requests`, with an attachment, handled by staff, emailing the owner, beside a public `slots` table.

1. **Register the app** as `public`, with its README (see Agent surface). Keep `pile_id` and `host`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Book a session"},
     "description_i18n": {"en": "Ask for a slot; we confirm by email"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Read the owner's user id and email** (`### POST /~/me`: `user_id`, `user_handle`, and in JSON `email`):

   ```bash
   pilely_fetch POST https://pilely.app/~/me --json
   ```

3. **Create the groups** on `simple_group` directly, and read the two platform-wide ids (keep each `group_nanoid`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Bookings staff", "members_can_list": true}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Bookings blocked"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/anonymous --json
   pilely_fetch POST https://simple-group.pilely.app/groups/authenticated --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<staff group id>/members/add '{"subject_type": "user", "subject_id": "<staff member user id>"}'
   ```

4. **Create the app's database** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   ```

5. **Create each table** with its policy set and sorts (`### POST /apps/{app_id}/tables/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "requests",
     "columns": [{"name": "slot_id", "type": "text"}, {"name": "note", "type": "text"}, {"name": "email", "type": "text"},
                 {"name": "status", "type": "text"}, {"name": "attachment", "type": "file"}],
     "policies": {
       "records/list":       [{"group": "<staff group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "records/get":        [{"group": "<staff group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "files/download":     [{"group": "<staff group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "records/create":     [{"group": "<authenticated group id>", "rows": {}}],
       "files/upload/start": [{"group": "<authenticated group id>", "rows": {}}, {"group": "<staff group id>", "rows": {}}],
       "records/update":     [{"group": "<staff group id>", "rows": {}}],
       "records/delete":     [{"group": "<staff group id>", "rows": {}}]
     },
     "deny_group": null
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "slots",
     "columns": [{"name": "starts_at", "type": "integer"}, {"name": "label", "type": "text"}, {"name": "taken", "type": "boolean"}],
     "policies": {
       "records/list":   [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/get":    [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "files/download": [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["starts_at"]
   }' --as <label>.pilely.app
   ```

6. **Check the tables** (`### POST /apps/{app_id}/tables/list`): every inbox's read keys name the authenticated group only with the own-rows filter (or not at all), no inbox names the anonymous group, `staff` holds `{}` on the read, update and delete keys, and every public table's `policies` hold only the three read keys.

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/list '{"limit": 100}' --as <label>.pilely.app --json
   ```

7. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), one call per policy; the limits are examples:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "requests per user per hour", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/requests/records/create", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "attachments per user per day", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/requests/files/*/upload/start", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 10, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "owner emails per user per hour", "host": "simple-email.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/accounts/<pile_id>/templates/*/send", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "slot lists per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/slots/records/list", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 120, "window_secs": 60}
   }'
   ```

   The same shape makes `records/*/get` on `slots` keyed `ip`, and, with the own-rows policies, `records/*/update` and `records/*/delete` on `requests` keyed `user`.

8. **Optionally, the bot check** (`### POST /challenge_policies/create`):

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
     "name": "requests bot check", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/requests/records/create"
   }'
   ```

9. **Optionally, the email:** create the account (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`), the template for the email to the owner with the `email` from step 2 as `recipient` (`### POST /accounts/{app_id}/templates/create`), then list the templates and check that it answers that `recipient`, `send_group` and `deny_group` (`### POST /accounts/{app_id}/templates/list`). Then turn on the inbox's new-row email, `each` or `daily` (`simple_db` → `### POST /apps/{app_id}/tables/{table}/notify/set`); that call answers `400 email_not_ready` until the account exists. This template has no variables, so the page sends `{}` and a submitter can put nothing of their own in the mail; to carry the row's id, add a variable as `https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form` shows.

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<pile_id>"}' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<pile_id>/templates/create '{
     "name": "new request",
     "subject": "New booking request",
     "html": "<p>A new booking request arrived. Open the inbox: https://<label>.pilely.app/inbox</p>",
     "recipient": "<owner email>",
     "send_group": "<authenticated group id>",
     "deny_group": "<blocked group id>"
   }' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<pile_id>/templates/list '{}' --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/requests/notify/set '{"new_row_email": "daily"}' --as <label>.pilely.app
   ```

10. **Build the pages**, with the owner's id, the staff group's id and the template's id in the bundle, and install the packages at ranges the registry resolves (`@pilely/simple-limiter` only with the bot check):

    ```bash
    node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db --sign-in --app-id <pile_id> --no-install --json
    npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @pilely/simple-group@^0.7.1 @pilely/simple-email@^0.5.0 @pilely/simple-limiter@^0.5.0 @tanstack/react-query@^5
    VITE_OWNER_ID=<user_id> VITE_STAFF_GROUP=<staff group id> VITE_OWNER_EMAIL_TEMPLATE=<template_id> npm --prefix app run build
    ```

11. **Upload the bundle** (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

12. **Try it:** sign in as two other accounts and submit once from each. Check that each one's list of `requests` holds only its own row and that its get of the other's row answers `404`. With the email to the owner on, check that each submission's email reached the template's stored address, that the same template send made signed out answers `404` (the authenticated group admits signed-in users only), and that a freestyle send from a submitter (`POST /accounts/{app_id}/send`, with `to`) answers `404`. With the new-row email on, check that the owner's account email received the notification, or that the account's `sent_today` counts it (`simple_email` → `### POST /accounts/{app_id}/info`).

**Later changes:** `### POST /apps/{app_id}/tables/{table}/access/set` replaces the `policies` and the `deny_group` whole on every call, so send the table's whole policy set each time; never give an inbox's read keys the authenticated group with `{}`. `access/set` never changes `new_row_email`; only `notify/set` does, and every call to it drops the rows not yet reported. Staff changes are group membership only. A limiter or challenge policy cannot be changed: disable it and create a new one. Tables cannot be renamed or dropped: one inbox per form, named with care.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). The form with its email to the owner, the submitter's own list, and the owner and staff view (`.pilely/reference-code/npm/simple-db/README.md` → `## Hooks`, `### Files`; `.pilely/reference-code/npm/simple-email/README.md` → `## The template send, from a page`; `.pilely/reference-code/npm/simple-group/README.md` → `## Hooks`):

```tsx
import { useEffect, useState } from "react";
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import { useCreateRecord, useRecords, useUpdateRecord, type DbFile, type DbRecord } from "@pilely/simple-db";
import { useSendTemplate } from "@pilely/simple-email";
import { useMembers } from "@pilely/simple-group";

interface Request extends DbRecord {
  slot_id: string;
  note: string;
  email: string | null;
  status: string | null;
  attachment: DbFile | null;
}

const OWNER_ID = import.meta.env.VITE_OWNER_ID as string;
const STAFF = import.meta.env.VITE_STAFF_GROUP as string;
const OWNER_EMAIL = import.meta.env.VITE_OWNER_EMAIL_TEMPLATE as string;

export function RequestForm({ slotId }: { slotId: string }) {
  const { signIn } = usePilelyAuth();
  const create = useCreateRecord<Request>("requests", { optimistic: false });
  const emailOwner = useSendTemplate();
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);

  function submit() {
    create.mutate(
      { slot_id: slotId, note, email: null, status: "new", attachment: file },
      // Once per row, after the create answered; the row is stored whatever the email answers.
      { onSuccess: () => emailOwner.mutate({ templateId: OWNER_EMAIL, variables: {} }) },
    );
  }

  return (
    <>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely to send a request</button>
      </SignedOut>
      <SignedIn>
        {create.isSuccess ? (
          <p>Sent. Your requests below show when we confirm.</p>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} />
            <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <button disabled={create.isPending}>Send</button>
            {create.error && <p role="alert">Could not send. Try again later.</p>}
          </form>
        )}
        <MyRequests />
      </SignedIn>
    </>
  );
}

// The read policy hands a submitter only their own rows: no filter in the page.
function MyRequests() {
  const mine = useRecords<Request>("requests");
  return (
    <ul>
      {mine.data?.map((r) => <li key={r.id}>{r.slot_id}: {r.status ?? "new"}</li>)}
      {mine.hasNextPage && <button onClick={() => void mine.fetchNextPage()}>More</button>}
    </ul>
  );
}

export function Inbox() {
  const { user } = usePilelyAuth();
  // staff has members_can_list on: only a staff member (or the owner) lists it; anyone else gets 404.
  const staff = useMembers(user?.id === OWNER_ID ? undefined : STAFF);
  // A page holds 50 members: read every page before deciding someone is not staff.
  useEffect(() => {
    if (staff.hasNextPage && !staff.isFetchingNextPage) void staff.fetchNextPage();
  }, [staff.hasNextPage, staff.isFetchingNextPage]);
  const isStaff = user?.id === OWNER_ID || (staff.data?.some((m) => m.subject_id === user?.id) ?? false);
  const rows = useRecords<Request>("requests", { fileUrls: true, limit: 100 });
  const update = useUpdateRecord<Request>("requests");

  // Read every page before showing counts or "all handled".
  useEffect(() => {
    if (isStaff && rows.hasNextPage && !rows.isFetchingNextPage) void rows.fetchNextPage();
  }, [isStaff, rows.hasNextPage, rows.isFetchingNextPage]);

  if (!isStaff) return null;
  return (
    <table>
      <tbody>
        {rows.data?.map((r) => (
          <tr key={r.id}>
            <td>@{r._submitter_handle}</td>
            <td>{r.note}</td>
            <td>{r.attachment?.url && <a href={r.attachment.url}>attachment</a>}</td>
            <td>
              <button onClick={() => update.mutate({ id: r.id, patch: { status: "confirmed" }, ifVersion: r._version })}>Confirm</button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
```

The owner view only chooses what to show: a non-staff user who opens it lists their own rows and gets `404` on every update. A refused template send (`404`, `429 rate_limited` or `daily_cap_exceeded`) lands in `emailOwner.error` and changes nothing about the stored row. With the bot check, give `useCreateRecord` and `useSendTemplate` the `challenge` option, `async () => solveChallenge(await getChallenge())` (`.pilely/reference-code/npm/simple-limiter/README.md`). Run these pages in mock mode while building (the fake email sends nothing and admits by the platform-wide groups only): `https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`.

## Security pitfalls

- **Never give an inbox a read policy of the authenticated group without the own-rows filter.** With `{}` every signed-in user would read every submission.
- **Hiding the owner view protects nothing.** The table policies are the protection: rerun setup steps 6 and 12 after every access change.
- **Treat every field as untrusted.** Anyone can skip the form and send any value: validate when reading, render as text, never as HTML.
- **The `email` field is not verified.** Reply to it by hand, from your own mailbox; never send to it automatically. A frontend-only app has no way to: a template send goes only to the address stored on its template, never to an address in a row.
- **Never store an address someone else controls as the template's `recipient`.** Anyone the `send_group` admits can send mail to it from the app's address, billed to the owner: keep it the owner's (or the staff's) own address.
- **Never open the template send wider than the form.** Its `send_group` decides who may email the owner: the authenticated group (or the submitters group) on a signed-in form, never the anonymous group here. A caller can never change the recipient or the template's text, but fills its variables with anything, and can send without submitting a row: keep the text fixed, the variables few and short (a row id, a topic), and read the submission itself in the inbox. Put anyone who abuses it in the `deny_group`.
- **Keep the per-user template send policy while the page emails the owner.** Every send is billed to the owner, whoever caused it, and counts toward the app's daily cap (200 recipients by default). The owner's new-row emails count toward the same cap, one recipient each: when template sends use it up, that day's notifications are dropped.
- **Submissions here are signed in.** The owner and staff always see the handle; say so on the form. A form for people who will not sign in names the anonymous group on `records/create` instead, and those submitters cannot read their rows back (`https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms`).
- **Staff read, mark, edit and delete every submission** through their `{}` policies. Submitters change only their own rows, and only on an inbox with the own-rows `records/update` and `records/delete` policies.
- **A submitter reads every column of their own row.** Keep staff notes out of it: put them in a table that only staff read and write (`staff` with `{}` on every key it uses). With the own-rows `records/update` policy a submitter can also rewrite every column of their row, `status` included, at any time: compare `_version` with the one staff last saw to spot a changed row.
- **An attachment is exactly as private as its submission.** An inbox whose `files/download` gives the authenticated group `{}` would hand every signed-in user every attachment. Deleting a submission deletes its attachment for good.
- **Every staff member sees who else is staff.** With `members_can_list` on, each member of `staff` reads every member's handle and user id.
- **Inboxes longer than 100 rows:** follow the cursor or use `eq` filters.
- **Signing in takes only an email.** People sign in with "Login with Pilely" and a one-time code sent to their email, with no password. To take submissions from people who will not sign in at all, use a signed-out form (`https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms`).
- **If the owner's balance runs out, the form stops accepting submissions and attachments.** Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Every submission, read, attachment and email is charged to the owner, whoever makes it (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages, never from memory:

- **Each visit:** the page shell and each bundle file from the public CDN (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Each read and write:** the `@simple_db` row plus its read and write units; a submitter's list reads the table's rows in order and keeps theirs, so it pays for every row it read (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Attachments:** each upload and each download link, at the `@simple_db` files row, whatever the size.
- **Email:** each template send to the owner and each new-row notification is one email at the `@simple_email` row, counted against the app's daily cap (`https://pam.pilely.app/pricing/service_cost`, Per service; `https://pam.pilely.app/pricing`, What $10 covers).
- **Group reads:** each `useMembers` call a page makes, at the `@simple_group` row.
- **Storage:** submissions and public rows by their billed size, attachments by their size, and staff and blocked users as group members (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter and challenge policies, and the calls they refuse (`https://pam.pilely.app/pricing/traffic`, What counts and what does not).

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`, and anyone can read it. It covers:

- What the app is: anyone signed in submits and reads back only their own submissions; the owner and staff read every row.
- The app's id and address.
- Every inbox table: name, purpose, columns with types and meaning, the allowed values, and the `records/create` call an agent makes for its user with an app token for this app. That the submitter reads back only their own rows, and how they change or withdraw one.
- Every public table: columns, its sorts, the `where` and `eq` filters the pages use, and how to read it.
- How a submitter's agent attaches a file: `upload/start` for the inbox's `file` column through this app, the PUT, then `{"upload": "<upload_id>"}` in `records/create`.
- How the owner's agent reads the inbox, marks rows handled and deletes attachments, and that replies are by hand from the owner's own mailbox; and that the owner is emailed a count of new submissions (`new_row_email`), never their content.
- Each email template, its id and variables, that it emails only the address the owner stored on it, and who may send it (its `send_group` and `deny_group`); and that submitters get no email from the app.

Update `README.md` whenever a table or column changes.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.