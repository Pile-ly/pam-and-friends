# Submit, owner reviews, world reads

Signed-in users submit entries into a private queue and follow their own submissions, the owner approves them by copying them into a public table, and anyone reads that table, signed-out visitors included. A frontend-only app: a public bundle, a `simple_db` queue table anyone signed in can write where each submitter sees and edits only their own rows, a public table only the owner writes, images in both tables' `file` columns, and `simple_limiter` limits on submitting and reading.

## What it fits

Job board, startup, tool or resource directory, partner or local business directory, community event calendar, testimonials wall, moderated photo contest gallery, creator or personal-website directory, and curated listings with off-platform contact.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` (or a custom domain bound to the app) | The pages: the public list, the submit form, the owner's review screen; the owner's user id and the email template's id | Anyone | The owner's agent, by uploading a new bundle |
| The `submissions` table | Every field a submitter sends, contact details included, and the `status` and `listing_id` the owner sets | The owner (every row); each submitter (their own rows) | Any signed-in user (create, and update and delete their own rows); the owner (any row) |
| The public `listings` table (`jobs`, `tools`, `events`, `testimonials`, ...) | Approved entries, public columns only | Anyone | The owner |
| The `review_notes` table (optional) | The owner's private notes on submissions, by `submission_id` | The owner | The owner |
| `file` columns (`image`) on `submissions` and `listings` | A submitted image, held by its submission; an approved image, uploaded again by the owner into the listing; all billed to the owner | Whoever reads the row: the submitter and the owner (submitted), anyone (approved) | The submitter (attach, replace, clear on their own submission); the owner (any submission, and every listing) |
| `simple_group` | No group of the app's own, but optionally a `blocked` group refused on the email to the owner: the tables and the email template name the two platform-wide groups (anonymous, authenticated) | | The owner's agent, on `simple_group` directly (the `blocked` group) |
| `simple_limiter` | A cap on submissions, their images and the page's emails to the owner, read limits on the public table, and optionally a bot check | | |
| `simple_email` (optional) | The "new submission" email to the owner, a template send whose one recipient is the address the owner stored on the template, and the owner's new-row email, from `<label>@pilely-app-email.com` | | Every signed-in user (the template send, to that stored address only); `simple_db` (the owner's new-row email) |

`simple_db` enforces the queue rules: the list, get, download, update and delete policies of `submissions` hold only on the rows the caller submitted (`{"_submitter_user_id": "$$CALLER_ID"}`), so a submitter lists, gets, updates and deletes only those, and any other row answers the uniform `404` (`https://simple-db.pilely.app/README.md` → `### Table access: policies`, `### Access recipes`). The pages only choose what to show.

**Reading.** The pages read `listings` with `useRecords` and `fileUrls: true`, signed in or signed out, and use each image's `url` at once. They list in one of the table's declared sorts and narrow with `where`, following the cursor until it ends, never sorting or filtering in the page: an events calendar sorts by `starts_at` ascending with `{"starts_at": {"gte": <now>}}`, which reads only the upcoming events; a job board lists newest first, the default (`https://simple-db.pilely.app/README.md` → `### Sorts`, `### Filter`).

**Submitting.** The submit form shows "Login with Pilely" while `usePilelyAuth().user` is `null`. Signed in, it creates one row in `submissions` with `status: "pending"`. A "my submissions" screen lists `submissions`, following the cursor until it ends (a page can be short or empty before then): the answer holds only the signed-in user's own rows, each with the `status` (`pending`, `approved`, `declined`, `withdrawn`) and `listing_id` the owner set. A row just created can take a moment to appear in that list: show it from the create answer.

**Emailing the owner (optional).** Once the create answers, the page can email the owner about the new submission with a template send (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/templates/{template_nanoid}/send`): `useSendTemplate()` or `sendTemplate(templateId, variables)` from `@pilely/simple-email`, with the template's variables as the whole body. The mail goes only to the one address the owner stored on the template: the page never names an address, every other field it sends (`to`, `subject`, `html`) is ignored, and no answer shows the stored address. A missing variable is a `400` and nothing is sent. There is no `idempotency_key`: send it once per submission, after the create answers. The submission is stored whatever the email answers: on a `429` or a `500` go on without the email. A frontend-only app cannot email the submitter: a template send reaches only the stored address, so a "we got it" email to the person needs a backend's freestyle send (`https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`). The "my submissions" screen is the submitter's confirmation. The whole pattern, with variables in the template: `https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form` (the same template send, with the authenticated group as `send_group`).

**Edit or withdraw.** The submitter updates their own submission (`simple_db` → `### POST /apps/{app_id}/tables/{table}/records/{record_id}/update`): an edit sends the changed fields with `status: "pending"`, so it goes back to review; a withdrawal sends `status: "withdrawn"`. The listing changes only when the owner reviews the row again.

**Images.** The submitter attaches the image to their submission (`https://simple-db.pilely.app/README.md` → `### File columns`): with `@pilely/simple-db` the `File` is the `image` field's value; without it, `### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start`, the PUT to its `upload_url`, then `{"upload": "<upload_id>"}` in the create or update. Only the submitter and the owner can read it, because only they read the row, and the owner pays for it. The owner sees it through the app. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.

**Hearing about new submissions.** Turn on the new-row email of `submissions` (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/tables/{table}/notify/set`). With `each`, `simple_db` emails the owner soon after people other than the owner submit, at most one email every 10 minutes; with `daily`, one digest per UTC day with that day's count. The email goes to the owner's own account email and holds only how many rows arrived, the table's name, the period and a link to the app: never what anyone submitted or who submitted it. It is a send from the app's `simple_email` account, billed to the owner and counted against the app's daily cap like any send, so it needs that account; a refused or failed send is dropped, never retried. Edits and withdrawals are updates and never count: the review screen's queue still shows them. The whole pattern: `https://pam.pilely.app/recipes/email/notify_owner_on_new_row`.

**Reviewing.** The owner reviews in one or both of these ways:

- **An owner-only review screen inside the app.** Show it when `usePilelyAuth().user?.id` equals the owner's user id. Get that id from `https://pilely.app/README.md` → `### POST /~/me` and put it in the bundle at build time.
- **The owner's agent.** It always calls with an app token for this app: `pilely_fetch POST <url> --as <label>.pilely.app` (`https://pilely.app/README.md` → `### POST /~/mint/app_id_token`).

**Review operations:**

- **The queue:** list `submissions` oldest first (`"order": "oldest"`) with `where` on `status` `{"in": ["pending", "withdrawn"]}`, following the cursor (`simple_db` → `### Filter`); a count with the same `where` (`useRecordCount`) gives the queue's size for a badge. One submitter's rows: `eq` on `_submitter_user_id`.
- **Approve:** create the `listings` row from the submission's public columns only, plus `submission_id` and `author_handle` (the submission's `_submitter_handle`), or, when it was approved before, update the listing found by `eq` on `submission_id` set to the submission's `id`. For an image, the review screen downloads the submission's image from its link (`fileUrls: true`, or `### POST /apps/{app_id}/tables/{table}/records/{record_id}/files/{column}/download`) and uploads those bytes again into the listing's `image` field in the same create or update (with `@pilely/simple-db`, fetch the link into a `Blob` and pass it as the field's value). A file lives in exactly one row, so the listing holds its own copy; a new upload in its field deletes the image it replaces. Then update the submission to `status: "approved"` and its `listing_id`, with `ifVersion` set to the `_version` the review screen read (`### Compare-and-set loop`). On `409 version_conflict` the submitter changed it meanwhile: read it again and review what they sent. The listing was already created by then, so that re-review updates the listing found by `eq` on `submission_id` (or deletes it to withdraw the approval), never creates a second one.
- **Decline:** update the submission to `status: "declined"`, with `ifVersion` as above. Delete it once it no longer needs to show: its image is deleted with it.
- **Withdrawn:** delete the listing found by `eq` on `submission_id` set to the submission's `id`, then delete the submission; each row's image is deleted with its row. A listing whose submission is gone (its submitter deleted it) is withdrawn too.
- **Expire:** give time-bound listings an `expires_at` column, list with `where` `{"expires_at": {"gt": <now>}}` so past ones never reach the page, and delete them during review (found with `{"expires_at": {"lte": <now>}}`).
- **Tell the submitter:** the "my submissions" screen shows the `status` and `listing_id` the owner set. To write to them as well, the owner mails the contact address in the submission by hand, from their own mailbox. The app cannot send it: the owner is refused on the freestyle send from every surface (the review screen, the agent, `simple_email` itself), and a template send goes only to the address stored on its template (`https://simple-email.pilely.app/README.md` → `### Who can send from an account`). Approval emails from the app's address need a backend that makes the freestyle send (`https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`).

## Access setup

**The app:** `app_type: frontend`, `access_mode: public` (`https://pilely.app/README.md` → `### POST /~/apps/register`).

**Groups:** none of the app's own, except the optional `blocked` group for the email template's `deny_group`, created on `simple_group` directly by the owner's agent (`https://simple-group.pilely.app/README.md` → `### POST /groups/create`). The tables name the two platform-wide `simple_group` groups, which every app shares and nobody creates: the anonymous group (every signed-out visitor) and the authenticated group (every signed-in person). Get each id from `simple_group`, free to any caller through any app: `POST https://simple-group.pilely.app/groups/anonymous` and `POST https://simple-group.pilely.app/groups/authenticated` answer it as `group_nanoid` (`### The anonymous and authenticated groups`); a page gets them from `anonymousGroupId()` and `authenticatedGroupId()` in `@pilely/simple-group`. The policies below write them `<anonymous group id>` and `<authenticated group id>`. An API with no policy is the owner's alone.

**Tables** (`https://simple-db.pilely.app/README.md` → `### Table access: policies`):

| Table | Who lists, reads and downloads | Who creates and uploads | Who updates and deletes |
| --- | --- | --- | --- |
| `submissions` | Each signed-in submitter, their own rows | Every signed-in user | Each submitter, their own rows |
| `listings` | Everyone, signed out or signed in | The owner | The owner |
| `review_notes` | The owner | The owner | The owner |

The ready-made policy sets, each the body of `access/set` and the access part of `tables/create`. `submissions`:

```json
{ "policies": {
    "records/list":       [ {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ],
    "records/get":        [ {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ],
    "files/download":     [ {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ],
    "records/create":     [ {"group": "<authenticated group id>", "rows": {}} ],
    "files/upload/start": [ {"group": "<authenticated group id>", "rows": {}} ],
    "records/update":     [ {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ],
    "records/delete":     [ {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ] },
  "deny_group": null }
```

`listings`:

```json
{ "policies": {
    "records/list":   [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "records/get":    [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "files/download": [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ] },
  "deny_group": null }
```

`review_notes`: `{"policies": {}, "deny_group": null}`.

**Sorts**, chosen in the same `tables/create` call and with the same care (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order a page or the review screen lists the table in, and no more, since each adds write units to every write and a copy of every row to storage. `listings`: `["starts_at"]` for an events calendar, the default `["_created_at_ms"]` for a job board, both when the site shows both. `submissions` and `review_notes`: the default, creation order (the queue's `"order": "oldest"` needs it).

**Images** (`simple_db` → `### File columns`): no setting of their own. A submitted image is read by whoever reads its submission, the submitter and the owner; a listing's image by anyone, like the listing. Only the owner writes `listings`, so only the owner puts an image there, from the review screen or with an app token for this app.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### Limiting a simple_db table`): on `simple-db.pilely.app`, one policy on `submissions` `records/create` keyed `user` with a small hourly limit, one keyed `all` with a daily limit that caps the queue, and one on `submissions` `records/*/update` and `records/*/delete` keyed `user`. On `listings`, one policy on `records/list` and one on `records/*/get`, keyed `ip` (a `user` key never counts the signed-out visitors who are most of the readers), set well above what one person browsing uses; they also cap the image links `fileUrls` adds. One on `submissions` `files/*/upload/start` keyed `user` with a small hourly limit: every submitted image is billed to the owner. With the email to the owner, one on `simple-email.pilely.app` with `app_id` set to this app, `POST` on the template send's path `/accounts/<pile_id>/templates/*/send`, keyed `user`, a few per user per hour (`### Limiting simple_email sends`): `simple_email` sets no per-caller limit of its own, so without it one submitter can use up the app's daily email cap and spend the owner's balance. The owner is never counted, so the review screen uses up none of them. How to size limits: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

**Bot check (optional):** a challenge policy on `submissions` `records/create` (`https://simple-limiter.pilely.app/README.md` → `### POST /challenge_policies/create`) makes a script solve a proof-of-work puzzle for every submission; the page sends each create with `@pilely/simple-db`'s `challenge` option, and a create without an answer is `403 challenge_required`, the owner's own included. The whole pattern: `https://pam.pilely.app/recipes/abuse_protection/bot_check_on_public_writes`.

**Email (optional)** (`https://simple-email.pilely.app/README.md` → `### Who can send from an account`): one account for the app, with just its `app_id` (`### POST /accounts/create`). The account carries no send access of its own: who may make a template send is that template's `send_group` and `deny_group`, and every send is billed to the owner, whoever caused it. The owner's new-row email needs the account but no template. For the email to the owner, create one template (`### POST /accounts/{app_id}/templates/create`) with `recipient` the owner's own address (the only address it ever sends to; nothing verifies it), `send_group` the platform-wide authenticated group (every signed-in user; left empty, the template admits nobody), and optionally `deny_group` the `blocked` group, to which the owner's agent adds a submitter's `_submitter_user_id` to refuse their template sends (`https://simple-group.pilely.app/README.md` → `### POST /groups/{group_nanoid}/members/add`); a platform-wide group is never a `deny_group`. Put its `template_id` in the bundle at build time; its text and recipient change later with `### POST /accounts/{app_id}/templates/{template_nanoid}/update`, with no new bundle.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); every `simple_db` call with an app token for this app (`--as <label>.pilely.app`); `simple_group`, `simple_limiter` and `simple_email` with a token for that service itself (no `--as`). `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers. The example is a community events calendar.

1. **Register the app** as `public`, with its README (see Agent surface). Keep `pile_id` and `host`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Town events"},
     "description_i18n": {"en": "Submit an event; approved events show to everyone"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Read the owner's user id and email** (`### POST /~/me`: `user_id`, and in JSON `email`):

   ```bash
   pilely_fetch POST https://pilely.app/~/me --json
   ```

3. **Read the two platform-wide ids**, and optionally create the `blocked` group, on `simple_group` directly (keep each `group_nanoid`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/anonymous --json
   pilely_fetch POST https://simple-group.pilely.app/groups/authenticated --json
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Town events blocked"}' --json
   ```

4. **Create the app's database** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   ```

5. **Create the tables** with their policy sets and sorts (`### POST /apps/{app_id}/tables/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "submissions",
     "columns": [{"name": "title", "type": "text"}, {"name": "starts_at", "type": "integer"}, {"name": "place", "type": "text"},
                 {"name": "description", "type": "text"}, {"name": "link", "type": "text"}, {"name": "contact_email", "type": "text"},
                 {"name": "image", "type": "file"}, {"name": "status", "type": "text"}, {"name": "listing_id", "type": "text"}],
     "policies": {
       "records/list":       [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "records/get":        [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "files/download":     [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "records/create":     [{"group": "<authenticated group id>", "rows": {}}],
       "files/upload/start": [{"group": "<authenticated group id>", "rows": {}}],
       "records/update":     [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "records/delete":     [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}]
     },
     "deny_group": null
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "listings",
     "columns": [{"name": "title", "type": "text"}, {"name": "starts_at", "type": "integer"}, {"name": "place", "type": "text"},
                 {"name": "description", "type": "text"}, {"name": "link", "type": "text"}, {"name": "image", "type": "file"},
                 {"name": "submission_id", "type": "text"}, {"name": "author_handle", "type": "text"}],
     "policies": {
       "records/list":   [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/get":    [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "files/download": [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["starts_at"]
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "review_notes",
     "columns": [{"name": "submission_id", "type": "text"}, {"name": "note", "type": "text"}],
     "deny_group": null
   }' --as <label>.pilely.app
   ```

   `listings` reads only by `starts_at`; the review screen finds a listing by `eq` on `submission_id`, which needs no sort.

6. **Check the tables** (`### POST /apps/{app_id}/tables/list`): `submissions` answers the own-rows filter on its read, update and delete keys, `listings` only the three read keys, `review_notes` no policies, and each table's `sorts` are the ones chosen.

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/list '{"limit": 100}' --as <label>.pilely.app --json
   ```

7. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), one call per policy; the limits are examples:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "submissions per user per hour", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/submissions/records/create", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 3, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "submissions per day, all", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/submissions/records/create", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 200, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "submission images per user per hour", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/submissions/files/*/upload/start", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "listing lists per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/listings/records/list", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 120, "window_secs": 60}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "owner emails per user per hour", "host": "simple-email.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/accounts/<pile_id>/templates/*/send", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 3, "window_secs": 3600}
   }'
   ```

   The same shape makes the rest: `listings` `records/*/get` keyed `ip`, and `submissions` `records/*/update` and `records/*/delete` keyed `user`.

8. **Optionally, the bot check** on submitting (`### POST /challenge_policies/create`):

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
     "name": "submissions bot check", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/submissions/records/create"
   }'
   ```

9. **Optionally, the email:** create the account (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`), the template for the email to the owner with the `email` from step 2 as `recipient` (`### POST /accounts/{app_id}/templates/create`), list the templates and check that it answers that `recipient`, `send_group` and `deny_group` (`### POST /accounts/{app_id}/templates/list`), then turn on the new-row email of `submissions`, `each` or `daily` (`simple_db` → `### POST /apps/{app_id}/tables/{table}/notify/set`); that call answers `400 email_not_ready` until the account exists. This template has no variables, so the page sends `{}`; to carry the submission's id, add a variable as `https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form` shows.

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<pile_id>"}' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<pile_id>/templates/create '{
     "name": "new submission",
     "subject": "New event submitted",
     "html": "<p>A new event is waiting for review: https://<label>.pilely.app/review</p>",
     "recipient": "<owner email>",
     "send_group": "<authenticated group id>",
     "deny_group": "<blocked group id>"
   }' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<pile_id>/templates/list '{}' --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/submissions/notify/set '{"new_row_email": "each"}' --as <label>.pilely.app
   ```

10. **Build the pages**, with the owner's id and the template's id in the bundle, and install the packages at ranges the registry resolves (`@pilely/simple-email` only with the email to the owner, `@pilely/simple-limiter` only with the bot check):

    ```bash
    node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db --sign-in --app-id <pile_id> --no-install --json
    npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @pilely/simple-email@^0.5.0 @pilely/simple-limiter@^0.5.0 @tanstack/react-query@^5
    VITE_OWNER_ID=<user_id> VITE_OWNER_EMAIL_TEMPLATE=<template_id> npm --prefix app run build
    ```

11. **Upload the bundle** (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

12. **Try it:** sign in as two accounts and submit once from each. Check that each lists only its own submission, and gets `404` on a get, update or delete of the other's. Approve one and check that a signed-out visitor lists it in `listings`. With the email to the owner on, check that each submission's email reached the template's stored address, that the same template send made signed out answers `404`, and that a freestyle send from a submitter (`POST /accounts/{app_id}/send`, with `to`) answers `404`. With the new-row email on, check that the owner's account email received the notification, or that the account's `sent_today` counts it (`simple_email` → `### POST /accounts/{app_id}/info`).

**Later changes:** `### POST /apps/{app_id}/tables/{table}/access/set` replaces the `policies` and the `deny_group` whole on every call, so send the table's whole policy set every time; never give `submissions` a read policy of the authenticated group with `{}`. `new_row_email` changes only with `notify/set`. Add columns with `### POST /apps/{app_id}/tables/{table}/columns/add`. A limiter or challenge policy cannot be changed: disable it and create a new one. Tables cannot be renamed or dropped.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). The public calendar, the submit form with its email to the owner, and the owner's approve step (`.pilely/reference-code/npm/simple-db/README.md` → `## Hooks`, `### Files`; `.pilely/reference-code/npm/simple-email/README.md` → `## The template send, from a page`):

```tsx
import { useState } from "react";
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import { useCreateRecord, useRecords, useUpdateRecord, type DbFile, type DbRecord } from "@pilely/simple-db";
import { useSendTemplate } from "@pilely/simple-email";

interface EventFields {
  title: string;
  starts_at: number;
  place: string;
  description: string;
  link: string | null;
  image: DbFile | null;
}
interface Submission extends DbRecord, EventFields {
  contact_email: string | null;
  status: string;
  listing_id: string | null;
}
interface Listing extends DbRecord, EventFields {
  submission_id: string;
  author_handle: string;
}

const OWNER_ID = import.meta.env.VITE_OWNER_ID as string;
const OWNER_EMAIL = import.meta.env.VITE_OWNER_EMAIL_TEMPLATE as string;

// Anyone, signed out included: upcoming events in the declared starts_at sort.
export function Calendar() {
  // Fixed once per mount: `where` is part of the query key, so a fresh Date.now() on every
  // render would be a new key, a new billed records/list and new signed file links each time.
  const [now] = useState(() => Date.now());
  const events = useRecords<Listing>("listings", {
    sort: { by: "starts_at", dir: "asc" },
    where: { starts_at: { gte: now } },
    fileUrls: true,
  });
  return (
    <ul>
      {events.data?.map((e) => (
        <li key={e.id}>
          {e.image?.url && <img src={e.image.url} alt="" />}
          <h3>{e.title}</h3>
          <p>{new Date(e.starts_at).toLocaleString()} · {e.place} · by @{e.author_handle}</p>
          {e.link?.startsWith("https://") && <a href={e.link} rel="nofollow noopener">Details</a>}
        </li>
      ))}
      {events.hasNextPage && <button onClick={() => void events.fetchNextPage()}>Later events</button>}
    </ul>
  );
}

export function Submit({ fields }: { fields: Omit<EventFields, "image"> & { image: File | null; contact_email: string | null } }) {
  const { signIn } = usePilelyAuth();
  const create = useCreateRecord<Submission>("submissions", { optimistic: false });
  const emailOwner = useSendTemplate();
  const mine = useRecords<Submission>("submissions"); // the read policy answers only my rows

  function submit() {
    create.mutate(
      { ...fields, status: "pending", listing_id: null },
      // Once per submission, after the create answered; a refused create lands in create.error.
      { onSuccess: () => emailOwner.mutate({ templateId: OWNER_EMAIL, variables: {} }) },
    );
  }

  return (
    <>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely to submit an event</button>
      </SignedOut>
      <SignedIn>
        <button disabled={create.isPending} onClick={submit}>Submit for review</button>
        {create.error && <p role="alert">Could not submit. Try again later.</p>}
        <ul>
          {mine.data?.map((s) => <li key={s.id}>{s.title}: {s.status}</li>)}
        </ul>
      </SignedIn>
    </>
  );
}

// The owner's review screen: copy the public columns, the image as a fresh upload.
export function useApprove() {
  const { user } = usePilelyAuth();
  const createListing = useCreateRecord<Listing>("listings", { optimistic: false });
  const updateSubmission = useUpdateRecord<Submission>("submissions", { optimistic: false });

  return async (s: Submission) => {
    if (user?.id !== OWNER_ID) return;
    // s was read with fileUrls: true; a file lives in one row, so the listing gets its own copy.
    const image = s.image?.url ? await (await fetch(s.image.url)).blob() : null;
    const listing = await createListing.mutateAsync({
      title: s.title, starts_at: s.starts_at, place: s.place, description: s.description, link: s.link,
      image, submission_id: s.id, author_handle: s._submitter_handle,
    });
    // ifVersion: a 409 version_conflict means the submitter changed it since the screen read it.
    // The listing above already exists then: the re-review updates (or deletes) the listing found
    // by eq on submission_id, never creates a second one.
    await updateSubmission.mutateAsync({ id: s.id, patch: { status: "approved", listing_id: listing.id }, ifVersion: s._version });
  };
}
```

The review screen lists the queue with `useRecords<Submission>("submissions", { order: "oldest", where: { status: { in: ["pending", "withdrawn"] } }, fileUrls: true })` and shows each image from its `url` at once (a link lives 5 to 10 minutes). With the bot check, give the submit form's `useCreateRecord` the `challenge` option, `async () => solveChallenge(await getChallenge())` (`.pilely/reference-code/npm/simple-limiter/README.md`). Run these pages in mock mode while building: `https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`.

## Security pitfalls

- **Copy only public columns into `listings`.** Contact emails and phone numbers stay in `submissions`, and the owner's notes in `review_notes`.
- **Never let a read policy of `submissions` lose the own-rows filter:** with the authenticated group and `{}`, every signed-in user would read every submission.
- **A submitter reads and can rewrite every column of their own submission, `status` and `listing_id` included.** Never put the owner's notes in it. Their `status` only changes what they see: nothing is published until the owner copies it into `listings`, so decide from what the submission holds when you review it. Never act on a submission's `listing_id`: a submitter can point it at someone else's listing. Find a submission's listing by `eq` on `submission_id` in `listings`, which only the owner writes.
- **Never give `listings` a `records/create`, `records/update` or `files/upload/start` policy:** one naming the authenticated group publishes without review.
- **Take credit from `_submitter_handle`**, never from a name typed in the form.
- **Treat every submitted field as hostile.** Render as text, never HTML, and publish only `https://` links.
- **An approved image is the owner's copy.** The submitter can replace or clear the image in their own submission, which never touches the listing; the listing changes only when the owner reviews again.
- **A submitted image is exactly as private as its submission.** Keep the own-rows filter on the `files/download` policy of `submissions`: with it only the submitter and the owner read the image before review.
- **Expect spam.** Keep the limiter policies on, and group the queue by `_submitter_user_id`. A bot check makes a script solve a puzzle for every submission; it challenges the owner's own creates on `submissions` too.
- **Never email the contact address automatically.** It is unchecked: write to it only by hand, from your own mailbox, after reading the submission. A frontend-only app has no way to: a template send goes only to the address stored on its template, never to an address in a row.
- **Never store an address someone else controls as the template's `recipient`, and never open the template send wider than the form.** Anyone the `send_group` admits can send mail to the recipient from the app's address: keep it the owner's own, and the `send_group` the authenticated group, never the anonymous group on this signed-in form. A caller can never change the recipient or the template's text, but fills its variables with anything, and can send without submitting: keep the text fixed, the variables few and short (a row id, a title), review the submission itself, and put anyone who abuses it in the `deny_group`. Keep the per-user template send policy while the page emails the owner: every send is billed to the owner, whoever caused it, and counts toward the app's daily cap, the same cap the owner's new-row emails count toward.
- **Hiding the review screen protects nothing.** The table policies are the protection: run the checks in setup steps 6 and 12 after every access change.
- **Lists longer than 100 rows:** list in a declared sort, narrow with `where` or `eq`, and follow the cursor (`simple_db` → `### Filter`).
- **Deleting a row deletes its image for good**: a listing's copy with the listing, a submission's with the submission.
- **Signing in takes only an email.** People sign in with "Login with Pilely" and a one-time code sent to their email, with no password. Reading `listings` needs no sign-in at all. To take submissions from people who will not sign in, give `submissions` a `records/create` (and `files/upload/start`) policy naming the anonymous group, as a signed-out form does (`https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms`): those submitters cannot follow, edit or withdraw their submissions, and a `user`-keyed limit never counts a signed-out visitor, so cap them with an `ip` policy (the `all` ceiling counts them too).
- **If the owner's balance runs out, the site stops serving data and taking submissions.** Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Every submission, review step, public read, image and email is charged to the owner, whoever makes it (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages, never from memory:

- **Each visit:** the page shell and each bundle file from the public CDN (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Each read and write:** the `@simple_db` row plus its read and write units; a submitter's "my submissions" list reads the table's rows in order and keeps theirs, so it pays for every row it read (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Images:** each upload and each download link, at the `@simple_db` files row, whatever the size. An approval uploads the image a second time, into the listing, and the review screen's fetch of the submitted image is one more link.
- **Email (optional):** each template send to the owner and each new-row notification is one email at the `@simple_email` row, counted against the app's daily cap (`https://pam.pilely.app/pricing/service_cost`, Per service).
- **Storage:** submissions, listings and notes by their billed size (each sort adds a copy), and every image by its size, an approved image twice (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter and challenge policies, and the calls they refuse (`https://pam.pilely.app/pricing/traffic`, What counts and what does not).

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`, and anyone can read it. It covers:

- What the app is: signed-in users submit, the owner approves, anyone reads.
- The app's id and address.
- Every table: name, purpose, columns with types and meaning, who reads and writes it, which `submissions` columns are copied to `listings`, its sorts and the `where` and `eq` filters the pages use.
- How to read: the `records/list` and `records/<id>/get` calls on `listings`, and how an image field becomes a link (`file_urls: true`, or the `download` route, through this app).
- How to submit: the `submissions` columns, how to attach an image (`upload/start` for `submissions`/`image`, the PUT, then `{"upload": "<upload_id>"}` in the create or update), and how a submitter lists, edits and withdraws their own submissions; with a bot check, that each create needs a solved challenge in `X-Pilely-Challenge`.
- How the owner's agent reviews: always with an app token for this app, and the queue, approve (downloading the submitted image and uploading it again into the listing), decline (deleting the submission deletes its image), withdrawn and expire steps; and that the owner is emailed a count of new submissions (`new_row_email`), never their content.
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