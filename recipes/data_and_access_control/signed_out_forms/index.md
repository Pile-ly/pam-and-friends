# Signed-out forms

Visitors who are not signed in send a row in, with an optional file, and only the owner reads it. A frontend-only app: a public bundle and a `simple_db` table whose `records/create` and `files/upload/start` policies name the platform-wide anonymous group, `simple_limiter` limits and a bot check on what the form sends, the owner's new-row email, and optionally an email to the owner per submission: a `simple_email` template send open to the anonymous group, which goes only to the address the owner stored on the template, so a page emails the owner with no server.

## What it fits

Public contact or lead form that emails the owner, quote request, feedback or bug form with a screenshot, waitlist or launch page with no login and no confirmation email to the visitor, event RSVP, volunteer sign-up.

Not here, because each needs a server: counters (an `inc` is an update, which a signed-out visitor never makes), a confirmation email to an address a visitor typed, confirm and unsubscribe links, short links, dropping a duplicate before it is stored, checks on what is sent beyond a policy filter (field lengths, a honeypot, an email's shape), and a plain HTML form posting from another site (a navigation carries no credential). Those are `https://pam.pilely.app/recipes/server/signed_out_counters`, with the visitor's confirmation email in `https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` (or a custom domain bound to the app) | The form and the email template's id | Anyone | The owner's agent, by uploading a new bundle |
| One `simple_db` table per form (`messages`, `signups`, `rsvps`) | One row per submission, with the fields the form sent | The owner | Every signed-out visitor, and every signed-in one if the owner allows (create only) |
| A `file` column on the table (optional, `attachment`) | A file the visitor attaches to their submission, billed to the owner | The owner | The visitor, in the create only |
| `simple_group` | Nothing of the app's own: the table and the email template name the platform-wide anonymous and authenticated groups | | |
| `simple_limiter` | `ip` and `all` limits on creates, uploads and template sends, and the challenge policies that make each one solve a bot check | | |
| `simple_email` (optional) | The owner's new-row email, and the "new submission" email to the owner (a template send whose one recipient is the address the owner stored on it), from `<label>@pilely-app-email.com` | | Every signed-out visitor (the template send, to that stored address only); `simple_db` (the owner's new-row email) |

`simple_db` takes the write itself: a table whose `records/create` and `files/upload/start` policies name the anonymous group (every signed-out visitor) takes a row, and the file attached to it, from a signed-out visitor; with no read policy, only the owner reads what arrives (`https://simple-db.pilely.app/README.md` → `### Table access: policies`, `### Access recipes`, the "Signed-out contact form or sign-up, with an attachment, no backend" row). No server and no second app.

**How a signed-out visitor reaches `simple_db`.** Only a `public` app gives its signed-out visitors the anonymous credential, on its registry subdomain and on a bound custom domain alike (`simple_db` → `### Signed-out visitors on the app's pilely host and on a bound custom domain`). The page loads `client.js`, which mints that credential at boot, and `@pilely/simple-db` sends the create with it while nobody is signed in, and with the person's token once someone is (`https://pam.pilely.app/specs/frontend_apps` → `### The browser runtime`). The form needs no "Login with Pilely".

**What a signed-out row holds.** The fields the page sent, plus `_submitter_user_id` `00000000-0000-0000-0000-000000000000` (`NIL_SUBMITTER_ID` in `@pilely/simple-db`) and an empty `_submitter_handle` (`### Submitter fields on every record`): every signed-out visitor is the same nobody. Ask in the form for an email or a name when the owner will answer; neither is verified. A signed-out visitor may not send `key` (`400`), so the owner, not the table, drops duplicates when reading. A signed-out visitor never reads their row back, changes or deletes it: show "thanks" from the create answer.

**Attachment.** With `@pilely/simple-db` the `File` is the field's value, and the hook runs `upload/start`, the PUT and the create in one call; without it, `### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start`, the PUT to its `upload_url`, then `{"upload": "<upload_id>"}` in `records/create` (`### File columns`). All signed-out visitors are one caller to `simple_db`, so whoever holds an `upload_id` can attach that upload: keep it in the page that started it, never in a URL or a log. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.

**Hearing about new rows.** Turn on the table's new-row email, `each` or `daily` (`### POST /apps/{app_id}/tables/{table}/notify/set`); every signed-out create counts. It needs the app's `simple_email` account, created with just its `app_id` (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`); the email goes to the owner's own account email and holds only the count, the table's name, the period and a link, never what was sent. It is billed to the owner and counted against the app's daily cap; a refused or failed send is dropped, never retried. The whole pattern: `https://pam.pilely.app/recipes/email/notify_owner_on_new_row`.

**Emailing the owner per submission (optional).** Once the create answers, the page can email the owner with a template send (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/templates/{template_nanoid}/send`): `sendTemplate(templateId, variables)` or `useSendTemplate()` from `@pilely/simple-email`. The template's `recipient` is the owner's own address, the only address it ever sends to (nothing verifies it), and its `send_group` is the anonymous group id; left empty, the template admits nobody. A `send_group` is one group, and a signed-in visitor is not in the anonymous group, so their template send answers `404`: show "thanks" from the create answer whatever the email answers. Every signed-out visitor is the same caller, so a `deny_group` cannot single one out. The mail goes only to the stored address: the page never names one, every other field it sends (`to`, `subject`, `html`) is ignored, no answer shows the address, and a missing variable is a `400` with nothing sent. There is no `idempotency_key`: send it once per row, after the create answers. The visitor gets no email: a confirmation to an address a visitor typed needs a server's freestyle send (`https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`). Every send is billed to the owner, whoever caused it, and counts toward the app's daily cap (200 recipients by default), the same cap the new-row email counts toward. Keep the template's text fixed and its variables few and short: a visitor fills them with anything. The whole pattern: `https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form`.

**Reading what arrived.** The owner reads the table with an app token for this app, from the owner's agent (`pilely_fetch POST <url> --as <label>.pilely.app`, `https://pilely.app/README.md` → `### POST /~/mint/app_id_token`) or from an owner-only screen in the app (the owner bypasses every policy), listing newest first and following the cursor, with `file_urls: true` for the attachments. Mark a row handled with an update; delete spam (its attachment goes with it). Replies are by hand, from the owner's own mailbox, to the address in the row.

## Access setup

**The app:** `app_type: frontend`, `access_mode: public` (`https://pilely.app/README.md` → `### POST /~/apps/register`). A protected or private app gives no anonymous credential, so a policy naming the anonymous group is inert there (`https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`).

**Groups:** none of the app's own. The table and the email template name the two platform-wide groups, which every app shares and nobody creates: the anonymous group (every signed-out visitor) and the authenticated group (every signed-in person). Get each id from `simple_group`, free to any caller through any app: `POST https://simple-group.pilely.app/groups/anonymous` and `POST https://simple-group.pilely.app/groups/authenticated` answer it as `group_nanoid` (`https://simple-group.pilely.app/README.md` → `### The anonymous and authenticated groups`); a page gets them from `anonymousGroupId()` and `authenticatedGroupId()` in `@pilely/simple-group`. The policies below write them `<anonymous group id>` and `<authenticated group id>`. An API with no policy is the owner's alone.

**Tables:** one table per form, each with this ready-made policy set, the body of `access/set` and the access part of `tables/create` (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/tables/create`):

```json
{ "policies": {
    "records/create":     [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "files/upload/start": [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ] },
  "deny_group": null }
```

- The authenticated group (every signed-in person) lets a visitor who happens to be signed in send the form too; drop its policies to take signed-out sends only.
- Leave out `files/upload/start` when the form takes no file.
- A create policy's `rows` may insist on the fields the form needs, for example `{"email": {"$exists": true}}` in place of `{}`: a row without them is refused with the uniform `404` (`### Policy filters`).
- No read, update or delete policy: only the owner reads, changes and deletes rows.

**Sorts** (`https://simple-db.pilely.app/README.md` → `### Sorts`): the default, creation order, which lists newest first for the owner. Add another only for an order the owner really reads in; each sort adds write units to every write and a copy of every row to storage.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### Limiting a simple_db table` and `### Limiting simple_email sends`): on `simple-db.pilely.app`, on `/apps/<pile_id>/tables/<table>/records/create` one policy keyed `ip`, set to what one person sends by hand, and one keyed `all` as the form's ceiling; the same pair on `/apps/<pile_id>/tables/*/files/*/upload/start`. With the email to the owner, the same pair on `simple-email.pilely.app` with `app_id` set to this app, `POST` on the template send's path `/accounts/<pile_id>/templates/*/send`: `simple_email` sets no per-caller limit of its own, so without them one script can use up the app's daily email cap and spend the owner's balance. A `user` key never counts a signed-out visitor, so only `ip` and `all` policies cap them (`### Who is counted`). How to size limits: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

**Challenge policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /challenge_policies/create`): on `simple-db.pilely.app`, `POST` on `/apps/<pile_id>/tables/<table>/records/create`, and on `/apps/<pile_id>/tables/*/files/*/upload/start` when a form takes a file; with the email to the owner, on `simple-email.pilely.app` with `app_id` set to this app, `POST` on `/accounts/<pile_id>/templates/*/send`. Root then refuses a call that carries no solved bot check with `403 challenge_required` before the service sees it, so a script cannot fill the table without solving a puzzle for every row. It challenges every caller, the owner's own creates through the app included. A refused call is never counted by the limiter policies, so unsolved spam uses up none of the `ip` or `all` limits a real visitor needs. The whole pattern: `https://pam.pilely.app/recipes/abuse_protection/bot_check_on_public_writes`.

**Email (optional)** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`): one account for the app, with just its `app_id`, for the new-row email; and for the email to the owner, one template (`### POST /accounts/{app_id}/templates/create`) with `recipient` the owner's own address and `send_group` the anonymous group id. Put its `template_id` in the bundle at build time; its text and recipient change later with `### POST /accounts/{app_id}/templates/{template_nanoid}/update`, with no new bundle.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); every `simple_db` call with an app token for this app (`--as <label>.pilely.app`); `simple_group`, `simple_limiter` and `simple_email` with a token for that service itself (no `--as`). `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers. The example is a contact form with an optional screenshot.

1. **Register the app** as `public`, with its README (see Agent surface). Keep `pile_id` and `host`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Contact"},
     "description_i18n": {"en": "Send us a message, no account needed"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Read the owner's email** (`### POST /~/me`, `email` in JSON), for the template's `recipient`, and the two platform-wide ids (keep each `group_nanoid`):

   ```bash
   pilely_fetch POST https://pilely.app/~/me --json
   pilely_fetch POST https://simple-group.pilely.app/groups/anonymous --json
   pilely_fetch POST https://simple-group.pilely.app/groups/authenticated --json
   ```

3. **Create the app's database** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   ```

4. **Create the table** with its policy set (`### POST /apps/{app_id}/tables/create`); this one insists on an `email`:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "messages",
     "columns": [{"name": "name", "type": "text"}, {"name": "email", "type": "text"}, {"name": "message", "type": "text"},
                 {"name": "attachment", "type": "file"}, {"name": "handled", "type": "boolean"}],
     "policies": {
       "records/create":     [{"group": "<anonymous group id>", "rows": {"email": {"$exists": true}}}, {"group": "<authenticated group id>", "rows": {"email": {"$exists": true}}}],
       "files/upload/start": [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}]
     },
     "deny_group": null
   }' --as <label>.pilely.app
   ```

5. **Check the table** (`### POST /apps/{app_id}/tables/list`): its `policies` hold only `records/create` and `files/upload/start`.

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/list '{"limit": 100}' --as <label>.pilely.app --json
   ```

6. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), one call per policy; the limits are examples:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "contact per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/messages/records/create", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "contact per day, all", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/messages/records/create", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 300, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "screenshots per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/files/*/upload/start", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "screenshots per day, all", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/files/*/upload/start", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 100, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "owner emails per visitor", "host": "simple-email.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/accounts/<pile_id>/templates/*/send", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "owner emails per day, all", "host": "simple-email.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/accounts/<pile_id>/templates/*/send", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 100, "window_secs": 86400}
   }'
   ```

7. **Create the challenge policies** (`### POST /challenge_policies/create`):

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
     "name": "contact bot check", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/messages/records/create"
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
     "name": "screenshot bot check", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/files/*/upload/start"
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
     "name": "owner email bot check", "host": "simple-email.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/accounts/<pile_id>/templates/*/send"
   }'
   ```

8. **Create the email account, the template and the new-row email** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`, `### POST /accounts/{app_id}/templates/create`; `simple_db` → `### POST /apps/{app_id}/tables/{table}/notify/set`). List the templates (`### POST /accounts/{app_id}/templates/list`) and check that it answers its `recipient` and `send_group`. `notify/set` answers `400 email_not_ready` until the account exists. This template has no variables, so the page sends `{}` and a visitor can put nothing of their own in the mail; to carry the row's id, add a variable as `https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form` shows.

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<pile_id>"}' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<pile_id>/templates/create '{
     "name": "new contact message",
     "subject": "New message on the contact form",
     "html": "<p>Someone sent a message on the contact form. Read it with your agent or in the app.</p>",
     "recipient": "<owner email>",
     "send_group": "<anonymous group id>",
     "deny_group": null
   }' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<pile_id>/templates/list '{}' --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/messages/notify/set '{"new_row_email": "daily"}' --as <label>.pilely.app
   ```

   Turn on either email, or both: the template send tells the owner about each message at once; the daily new-row email is a count that still arrives on a day the template sends were capped.

9. **Build the pages**, with the template's id in the bundle, and install the packages at ranges the registry resolves:

   ```bash
   node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db --app-id <pile_id> --no-install --json
   npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @pilely/simple-email@^0.5.0 @pilely/simple-limiter@^0.5.0 @tanstack/react-query@^5
   VITE_OWNER_EMAIL_TEMPLATE=<template_id> npm --prefix app run build
   ```

10. **Upload the bundle** (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

11. **Try it:** signed out, send the form once with an attachment, see the badge, and find the row with the owner's agent:

    ```bash
    pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/messages/records/list '{"limit": 50, "file_urls": true}' --as <label>.pilely.app --json
    ```

    Check that a signed-out list of the table answers `404`, a signed-out create with `key` and a solved answer answers `400`, a signed-out create with no answer answers `403 challenge_required`, and a create without `email` answers `404`. With the email to the owner on, check that the submission's email reached the template's stored address, and that a freestyle send from the page (`POST /accounts/{app_id}/send`, with `to`) answers `404`.

**Later changes:** close the form with `### POST /apps/{app_id}/tables/{table}/access/set` and `{"policies": {}, "deny_group": null}`; send the set again to reopen. `access/set` replaces the policies whole, so send the whole set every time; it never changes `new_row_email`, which changes only with `notify/set`. A limiter or challenge policy cannot be changed: disable it and create a new one.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). The form, its bot check and its email to the owner (`.pilely/reference-code/npm/simple-db/README.md` → `### Bot checks: { challenge }`, `### Files`; `.pilely/reference-code/npm/simple-email/README.md` → `## The template send, from a page`, `## Bot checks: { challenge }`; `.pilely/reference-code/npm/simple-limiter/README.md`):

```tsx
import { useState } from "react";
import { PilelyError } from "@pilely/core";
import { useCreateRecord, type DbFile, type DbRecord } from "@pilely/simple-db";
import { useSendTemplate } from "@pilely/simple-email";
import { getChallenge, solveChallenge } from "@pilely/simple-limiter";

interface Message extends DbRecord {
  name: string;
  email: string;
  message: string;
  attachment: DbFile | null;
  handled: boolean | null;
}

const OWNER_EMAIL = import.meta.env.VITE_OWNER_EMAIL_TEMPLATE as string;
// A fresh answer for every request: the attachment's upload/start and the create each carry one.
const challenge = async () => solveChallenge(await getChallenge());

export function ContactForm() {
  // Not optimistic: a signed-out visitor never reads the row back, so "thanks" waits for the server.
  const send = useCreateRecord<Message>("messages", { optimistic: false, challenge });
  const emailOwner = useSendTemplate({ challenge });
  const [file, setFile] = useState<File | null>(null);

  if (send.isSuccess) return <p>Thanks, we got your message.</p>;

  const refused =
    send.error instanceof PilelyError && (send.error.code === "challenge_required" || send.error.code === "challenge_failed");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        send.mutate(
          {
            name: String(form.get("name")),
            email: String(form.get("email")),
            message: String(form.get("message")),
            attachment: file,
            handled: false,
          },
          // Once per row, after the create answered; "thanks" shows whatever the email answers.
          { onSuccess: () => emailOwner.mutate({ templateId: OWNER_EMAIL, variables: {} }) },
        );
      }}
    >
      <input name="name" />
      <input name="email" type="email" required />
      <textarea name="message" required />
      <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <button disabled={send.isPending}>Send</button>
      {refused && <p role="alert">The check did not pass. Try again.</p>}
      {send.error && !refused && <p role="alert">Could not send. Try again later.</p>}
    </form>
  );
}
```

`solveChallenge` shows the visitor a corner badge while it works ("Verifying you're human…", then "Verified ✓"). One answer works for one call, within 5 minutes; a refused call is `403 challenge_required` or `challenge_failed` as a `PilelyError`, never retried, and the next submit solves a new puzzle by itself. A visitor who happens to be signed in sends the row too (the authenticated group's create policy), but their template send answers `404`: the `send_group` is the anonymous group. In mock mode every fake ignores `challenge` and nothing is sent: `https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`.

## Security pitfalls

- **Never add a read policy.** A read policy naming the anonymous group hands every visitor every submission, contact details included.
- **The challenge policy is the bot check, not the whole defence.** A solved puzzle costs a script a moment of work per row; it does not stop it. Keep the limiter policies and their `all` ceilings too.
- **Only `ip` and `all` count signed-out visitors.** A `user`-keyed policy never counts them.
- **Treat every field as untrusted** and render it as text, never as HTML. A visitor can skip the form and send any value the create policy's filter allows.
- **Never mail the address in a row automatically; reply by hand,** from the owner's own mailbox. A frontend-only app has no way to send to it: a template send goes only to the address stored on its template.
- **Never store an address someone else controls as the template's `recipient`.** Every visitor can send mail to it from the app's address, billed to the owner.
- **Keep the template's text fixed and its variables few and short.** A visitor can send the template without submitting a row, and fills its variables with anything; a `deny_group` cannot single one visitor out. The `ip` and `all` limits and the bot check on the send path are the only brakes.
- **Every send counts toward the app's daily cap,** the same cap the new-row email counts toward: when template sends use it up, that day's notifications are dropped.
- **Keep an `upload_id` in the page that started it.** All signed-out visitors are one caller, so whoever holds it can attach that upload.
- **Every row and every file is billed to the owner** and counts toward the owner's storage, spam included: delete spam as you read.
- **A signed-out visitor cannot fix or withdraw a submission.** Say so on the form, and tell people who need to follow up to sign in and use a signed-in inbox (`https://pam.pilely.app/recipes/data_and_access_control/public_face_private_inbox`).
- **If the owner's balance runs out, the form stops taking messages.** Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Every submission, attachment and email is charged to the owner, whoever sent it (`https://pam.pilely.app/pricing`, The balance; What $10 covers, for sign-ups with and without an email). Quote the numbers from the pricing pages, never from memory:

- **Each visit:** the page shell and each bundle file from the public CDN (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Each submission:** one `@simple_db` create at its row plus its write units (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units), and the owner's reads when reading them.
- **Attachments:** each upload, at the `@simple_db` files row, whatever the size, and each download link the owner opens.
- **Email:** each template send to the owner and each new-row notification is one email at the `@simple_email` row (`https://pam.pilely.app/pricing/service_cost`, Per service).
- **Storage:** rows by their billed size and attachments by their size, spam included until deleted (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter and challenge policies, the group-id reads, and every call a limit or a bot check refuses (`https://pam.pilely.app/pricing/traffic`, What counts and what does not). The `all` ceilings are what bound a flooded form's cost.

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`, and anyone can read it. It covers:

- What the app is: visitors send a form in without signing in; only the owner reads what arrives.
- The app's id and address.
- Every form table: name, columns with types and meaning, the fields its create policy insists on, and that it takes creates only.
- How an agent sends the form: `records/create` through this app (signed out, the app's anonymous credential, from `POST https://pilely.app/~/mint/anon` with `{"target": "<label>.pilely.app"}`, living 15 minutes, `https://pam.pilely.app/specs/accounts_and_tokens` → `### /~/mint/exchange and /~/mint/anon`; signed in, an app token for this app), with a solved challenge in `X-Pilely-Challenge` on each create and each `upload/start`, and how to attach a file (`upload/start`, the PUT, then `{"upload": "<upload_id>"}` in the create).
- The limits it will meet (`429 rate_limited` with `Retry-After`) and that it never reads a row back.
- That the owner is emailed per submission (the template, its id, that it emails only the owner's stored address, and that its `send_group` is the anonymous group) and a count of new rows (`new_row_email`), and that the sender gets no email from the app.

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