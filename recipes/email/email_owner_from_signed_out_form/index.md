# Email the owner from a signed-out form

A visitor who is not signed in sends a form, and the page emails the owner about it at once. A frontend-only app: the form's row goes into a `simple_db` table that takes signed-out creates, and the page then makes a `simple_email` **template send**, whose one recipient is the address the owner stored on the template and whose `send_group` is the platform-wide anonymous group, so every signed-out visitor may send it and nobody can point it anywhere else. `simple_limiter` limits and a bot check on the send path keep a script from using up the app's daily cap and the owner's balance. No server.

## What it fits

Public contact or lead form, quote or booking request, feedback or bug report, "notify me when it launches", a "report this page" button, an RSVP the owner wants to hear about at once. The same shape serves a signed-in form, with the authenticated group as the `send_group` (Signed-in forms, below).

Not here: an email to the visitor, such as a "we got it" or a confirmation to the address they typed (a template send reaches only its stored address; that is a server's freestyle send, `https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`); a count of new rows with no page code (`https://pam.pilely.app/recipes/email/notify_owner_on_new_row`). The form itself, its attachment and its owner screens: `https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms`.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` (or a custom domain bound to the app) | The form, and the template's id baked in at build time | Anyone | The owner's agent, by uploading a new bundle |
| `messages` table in `simple_db` | One row per submission | The owner | Every signed-out visitor (create only) |
| `simple_email`, the app's account | The sending address `<label>@pilely-app-email.com`, an optional `reply_to`, and the `new message` template: its subject and HTML, its `recipient` (the owner's own address) and its `send_group` (the anonymous group) | | Every signed-out visitor, through the template send, to that stored address only; the owner (the template) |
| `simple_group` | Nothing of the app's own: the table and the template name the platform-wide anonymous group | | |
| `simple_limiter` | `ip` and `all` limits, and a challenge policy, on the table's create and on the template send | | |

**How the send works** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/templates/{template_nanoid}/send`). The page posts to `/accounts/<pile_id>/templates/<template_id>/send` through its own app, with the anonymous credential `client.js` minted for the visitor; `sendTemplate` and `useSendTemplate` from `@pilely/simple-email` do it. The body is only the template's variables: one string per placeholder of its subject and HTML. Every other field (`to`, `subject`, `html`, anything) is ignored, so the caller can never choose the recipient or change the text, and no answer, success or error, shows the stored address. `simple_email` sends the template, filled from the variables (HTML-escaped in the body, line breaks stripped in the subject), to the template's `recipient`, from the app's address, with the account's `reply_to` as its `Reply-To`. The answer is `{ok, send_id}`.

**Who may send it.** Through the account's own app, a caller is admitted exactly when it is a member of the template's `send_group` and not of its `deny_group` (`### Who can send from an account`). A signed-out visitor is a member of the anonymous group and of no other; a signed-in person, the owner included, is not, so their send answers the uniform `404`. An empty `send_group` admits nobody. A call through any other app, from an agent, or with the owner's own token for `simple_email` answers `404` too, decided before the body is read.

**Order of the two calls.** Create the row first; once the create answers, send the template once, with the new row's `id` as a variable so the owner can find it. Show "thanks" from the create answer, whatever the email answers: the row is the truth and the email only points at it ("Email is notification, never workflow state", `## When to use`). There is no `idempotency_key` on a template send: every accepted call is a new email, so never send it in a retry loop.

**What the owner gets.** An email from `<label>@pilely-app-email.com`, with the app's display name as the From name, to the stored address, holding the template's fixed text and the row id. The owner opens the app or asks the agent to read the row; the visitor's own words stay in the table.

**Replies.** The account's `reply_to` rides every send from it, this one included (`### POST /accounts/{app_id}/set_reply_to`). On an email to the owner it only decides where the owner's own reply would go, so leave it unset here, or set it to the owner's support inbox when the app's other sends need it. Never set it to a visitor's address: it is one setting for the whole account. To answer the visitor, write from the owner's own mailbox to the address in their row.

**The daily cap.** Each template send has one recipient and counts one toward the app's daily send cap, 200 recipients per UTC day by default, which the owner's new-row emails share (`## Limits`). Over it, the send answers `429 daily_cap_exceeded` until the UTC day rolls over; refusals are unbilled. `POST /accounts/{app_id}/info` answers `daily_cap` and `sent_today`. For a higher cap, the owner opens a support ticket on `https://customer.pilely.app/README.md` naming the app, the cap and what the mail is.

**Frequency is the owner's to cap.** `simple_email` sets no per-caller limit on the template send, and every send is billed to the owner: a template open to the anonymous group is a form anyone can submit, even without sending the row. Put an `ip` and an `all` limiter policy on the send path, and a challenge policy so each send carries a solved bot check (`### Who can send from an account`; `https://simple-limiter.pilely.app/README.md` → `### Limiting simple_email sends`).

## Access setup

**The app:** `app_type: frontend`, `access_mode: public` (`https://pilely.app/README.md` → `### POST /~/apps/register`). Only a `public` app gives signed-out visitors the anonymous credential, so a template whose `send_group` is the anonymous group admits nobody on a `protected` or `private` app (`https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`). The app needs a subdomain label: the sending address is derived from it.

**Groups:** none of the app's own. Get the anonymous group's id from `POST https://simple-group.pilely.app/groups/anonymous`, free to any caller, which answers it as `group_nanoid` (`https://simple-group.pilely.app/README.md` → `### The anonymous and authenticated groups`); a page gets it from `anonymousGroupId()` in `@pilely/simple-group`. Below it is `<anonymous group id>`. A platform-wide group is never a `deny_group`, and every signed-out visitor is the same caller, so no group can single one out.

**Tables** (`https://simple-db.pilely.app/README.md` → `### Table access: policies`): signed-out visitors create and nobody but the owner reads; the create policy insists on the fields the form needs:

```json
{ "policies": {
    "records/create": [ {"group": "<anonymous group id>", "rows": {"email": {"$exists": true}, "message": {"$exists": true}}} ] },
  "deny_group": null }
```

**Email** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`, `### POST /accounts/{app_id}/templates/create`): one account for the app, with just its `app_id`; and one template with:

- `recipient`: the owner's own address, read with `### POST /~/me`. It is the only address the template ever sends to, and nothing verifies it: never an address someone else controls.
- `send_group`: `<anonymous group id>`. `deny_group`: `null`.
- `subject` and `html`: fixed text, with as few placeholders as the owner needs, here one, `ref`, for the row id. Each placeholder is written in double curly braces around its name; below, `<the ref placeholder>` stands for it.

Put its `template_id` in the bundle at build time. Its text, recipient and groups change later with `### POST /accounts/{app_id}/templates/{template_nanoid}/update`, under the same id, with no new bundle.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`, `### Limiting simple_email sends`, `### Limiting a simple_db table`): on `simple-email.pilely.app` with `app_id` set to this app, `POST` on `/accounts/<pile_id>/templates/*/send` (or the one template's id in place of `*`), one keyed `ip` at what one person sends by hand and one keyed `all` as the day's ceiling, below the daily cap so the owner's new-row emails still get through; the same pair on the table's `records/create`. A `user` key never counts a signed-out visitor (`### Who is counted`). Over a limit, root answers `429 rate_limited` with `Retry-After` before `simple_email` is reached. How to size them: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

**Challenge policies** (`### POST /challenge_policies/create`): the same host, `app_id` and path for the template send, and the table's `records/create`. Root then refuses a call without a solved bot check `403 challenge_required` (and a wrong, expired or used one `403 challenge_failed`) before the service sees it, so every email costs a script a puzzle. It challenges every caller through the app, the owner included. Never put one on the freestyle send path `/accounts/<pile_id>/send`: only the app's backend makes that call, so it would have to fetch and solve a puzzle for every send, and that proves nothing about a caller the owner already trusts. The bot check in full: `https://pam.pilely.app/recipes/abuse_protection/bot_check_on_public_writes`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); every `simple_db` call with an app token for this app (`--as <label>.pilely.app`); `simple_group`, `simple_limiter` and `simple_email` with a token for that service itself (no `--as`). `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers.

1. **Register the app** as `public`, with its README (see Agent surface). Keep `pile_id` and `host`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Ada Studio"},
     "description_i18n": {"en": "Ask for a quote, no account needed"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Read the owner's email** (`email` in the answer) and the anonymous group's id (`group_nanoid`):

   ```bash
   pilely_fetch POST https://pilely.app/~/me --json
   pilely_fetch POST https://simple-group.pilely.app/groups/anonymous --json
   ```

3. **Create the database and the table** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`, `### POST /apps/{app_id}/tables/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "messages",
     "columns": [{"name": "name", "type": "text"}, {"name": "email", "type": "text"}, {"name": "message", "type": "text"}, {"name": "handled", "type": "boolean"}],
     "policies": {
       "records/create": [{"group": "<anonymous group id>", "rows": {"email": {"$exists": true}, "message": {"$exists": true}}}]
     },
     "deny_group": null
   }' --as <label>.pilely.app
   ```

4. **Create the email account and the template** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`, `### POST /accounts/{app_id}/templates/create`); keep the answer's `template_id`. Then list the templates (`### POST /accounts/{app_id}/templates/list`) and check that it answers the owner's address as `recipient` and the anonymous group as `send_group`:

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<pile_id>"}' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<pile_id>/templates/create '{
     "name": "new message",
     "subject": "New quote request on your site",
     "html": "<p>Someone sent the quote form. Its reference is <the ref placeholder>. Ask your agent to read it, or open the app.</p>",
     "recipient": "<owner email>",
     "send_group": "<anonymous group id>",
     "deny_group": null
   }' --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<pile_id>/templates/list '{"limit": 50}' --json
   ```

5. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), one call per policy; the limits are examples:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "owner emails per visitor", "host": "simple-email.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/accounts/<pile_id>/templates/*/send", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "owner emails per day, all", "host": "simple-email.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/accounts/<pile_id>/templates/*/send", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 150, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "messages per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/messages/records/create", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "messages per day, all", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/messages/records/create", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 300, "window_secs": 86400}
   }'
   ```

6. **Create the challenge policies** (`### POST /challenge_policies/create`):

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
     "name": "owner email bot check", "host": "simple-email.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/accounts/<pile_id>/templates/*/send"
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
     "name": "message bot check", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/messages/records/create"
   }'
   ```

7. **Build the pages** with the template's id in the bundle, and install the packages at ranges the registry resolves; then upload the bundle (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

   ```bash
   node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db,simple-email --app-id <pile_id> --no-install --json
   npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @pilely/simple-email@^0.5.0 @pilely/simple-limiter@^0.5.0 @tanstack/react-query@^5
   VITE_NEW_MESSAGE_TEMPLATE=<template_id> npm --prefix app run build
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
   curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
   ```

8. **Try it:** signed out, send the form once, see the badge, and check that the owner's inbox gets one email with the row's id, and that the account's `sent_today` went up by one (`### POST /accounts/{app_id}/info`):

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/<pile_id>/info --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/messages/records/list '{"limit": 10}' --as <label>.pilely.app --json
   ```

   Check also that the same send made signed in answers `404` (the anonymous group admits signed-out visitors only), that one with no bot check answers `403 challenge_required`, that sending past the `ip` limit answers `429 rate_limited`, that a body with `"to": ["someone@example.com"]` still mails only the owner, and that a freestyle send from the page (`POST /accounts/<pile_id>/send`) answers `404`.

**Later changes:** change the text, the recipient or the groups with `### POST /accounts/{app_id}/templates/{template_nanoid}/update`; send `subject` and `html` whole every time, and leave a field out to keep it. A shipped page picks the change up on its next send. A new placeholder needs a new bundle that sends it, since a missing variable is a `400`; ship the bundle first, then the template. Close the email with an update that sets `send_group` to `null` (the template then admits nobody), and the form with `access/set`. Never delete a template a shipped page still sends: its sends answer `400`. A limiter or challenge policy cannot be changed: disable it and create a new one.

## Signed-in forms

The same send works for a signed-in form, as in an inbox or a submission queue (`https://pam.pilely.app/recipes/data_and_access_control/public_face_private_inbox`, `https://pam.pilely.app/recipes/data_and_access_control/submit_owner_reviews_world_reads`):

- `send_group`: the authenticated group, from `POST https://simple-group.pilely.app/groups/authenticated` (`authenticatedGroupId()`), or an owner group of the people the form is for. Then a signed-out send answers `404`, and the owner's own send through the app is admitted, as for any signed-in user.
- `deny_group`: optionally a `blocked` group of the owner's own, created on `simple_group` directly (`### POST /groups/create`); the owner's agent adds a submitter's `_submitter_user_id` to it (`### POST /groups/{group_nanoid}/members/add`) to refuse their sends from the next request on.
- Limiter: a policy keyed `user` on the send path, a few per user per hour, and an `all` ceiling. The owner is never counted.
- The app may be `protected`: the authenticated group then reaches only the people on its allow list.

A `send_group` is one group: a form that takes both signed-out and signed-in visitors emails the owner only from the side its group names. Use two templates, one per group, and send the one that matches `usePilelyAuth().user`.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). The form creates the row, then sends the template with the row's id, each call with its own fresh bot-check answer (`.pilely/reference-code/npm/simple-email/README.md` → `## The template send, from a page`, `## Bot checks: { challenge }`, `## Error codes`; `.pilely/reference-code/npm/simple-db/README.md` → `### Bot checks: { challenge }`; `.pilely/reference-code/npm/simple-limiter/README.md`):

```tsx
import { useState } from "react";
import { PilelyError } from "@pilely/core";
import { useCreateRecord, type DbRecord } from "@pilely/simple-db";
import { useSendTemplate } from "@pilely/simple-email";
import { getChallenge, solveChallenge } from "@pilely/simple-limiter";

interface Message extends DbRecord {
  name: string;
  email: string;
  message: string;
  handled: boolean | null;
}

const NEW_MESSAGE = import.meta.env.VITE_NEW_MESSAGE_TEMPLATE as string;
// One answer per call, within 5 minutes: a function gives each request its own.
const challenge = async () => solveChallenge(await getChallenge());

export function QuoteForm() {
  // Not optimistic: a signed-out visitor never reads the row back.
  const send = useCreateRecord<Message>("messages", { optimistic: false, challenge });
  const emailOwner = useSendTemplate({ challenge });
  const [emailed, setEmailed] = useState<boolean | null>(null);

  if (send.isSuccess) {
    // The row is stored whatever the email answered.
    return <p>Thanks, we got your request{emailed === false ? "" : " and will reply soon"}.</p>;
  }

  const code = send.error instanceof PilelyError ? send.error.code : null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        send.mutate(
          {
            name: String(form.get("name")).slice(0, 100),
            email: String(form.get("email")).slice(0, 254),
            message: String(form.get("message")).slice(0, 5000),
            handled: false,
          },
          {
            // Once per row, after the create answered: a template send has no idempotency_key.
            onSuccess: (row) =>
              emailOwner.mutate(
                { templateId: NEW_MESSAGE, variables: { ref: row.id } },
                {
                  onSuccess: () => setEmailed(true),
                  // daily_cap_exceeded or rate_limited (both 429), a bot check, a 404: never retried.
                  onError: () => setEmailed(false),
                },
              ),
          },
        );
      }}
    >
      <input name="name" maxLength={100} />
      <input name="email" type="email" required maxLength={254} />
      <textarea name="message" required maxLength={5000} />
      <button disabled={send.isPending}>Send</button>
      {(code === "challenge_required" || code === "challenge_failed") && <p role="alert">The check did not pass. Try again.</p>}
      {code === "rate_limited" && <p role="alert">Too many messages from here. Try again later.</p>}
      {send.error && !code && <p role="alert">Could not send. Try again later.</p>}
    </form>
  );
}
```

`solveChallenge` draws a corner badge while it works ("Verifying you're human…", then "Verified ✓"). The variables are only the row id: the visitor's words never go into the email. `sendTemplate(templateId, variables, { challenge })` is the same send as a plain function. A refusal is a `PilelyError`: match on `code`, not status, since `daily_cap_exceeded` and `rate_limited` are both `429`. In mock mode the fake admits a signed-out caller on the anonymous group's test id, appends the send to an in-memory outbox and logs it to the console, sends nothing, and ignores `challenge`; it does not model the daily cap or rate limits (`https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`).

## Security pitfalls

- **The recipient is the owner's own address, and only that.** Anyone the `send_group` admits can make the app mail it, billed to the owner: never store an address someone else controls, and never one a visitor gave.
- **Keep the text fixed and the variables few and short.** A visitor fills them with anything, and can send the template without sending the row. A row id, or a choice from a fixed list, is enough; the message stays in the table.
- **Keep the `ip` and `all` limits and the challenge policy on the send path.** `simple_email` caps nothing per caller: without them one script uses up the day's 200 recipients and spends the owner's balance. A solved puzzle costs a script a moment; it does not stop it.
- **The daily cap is shared** with the owner's new-row emails: when template sends use it up, that day's notifications drop. Set the send path's `all` ceiling below the cap.
- **Send once per row, after the create.** Never retry a failed send in a loop: every accepted call is a new email, and a `429` will not clear before the window or the UTC day ends.
- **A platform-wide group is never a `deny_group`,** and every signed-out visitor is the same caller: to stop an abuser of a public template, lower the limits or close the template (`send_group: null`).
- **Never set the account's `reply_to` to a visitor's address.** It is one setting for every send of the account. Reply by hand from the owner's mailbox to the address in the row.
- **Treat every field as untrusted.** Render rows as text, never HTML, in the owner's screens.
- **If the owner's balance runs out, the send answers the uniform `404`** and the form keeps taking rows. Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Every email and every row is charged to the owner, whoever sent the form (`https://pam.pilely.app/pricing`, The balance; What $10 covers, for a sign-up form with an email to the owner per sign-up). Quote the numbers from the pricing pages, never from memory:

- **Each email:** one template send, one recipient, at the `@simple_email` row (`https://pam.pilely.app/pricing/service_cost`, Per service).
- **Each submission:** one `@simple_db` create at its row plus its write units, and the owner's reads when reading them (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Each visit:** the page shell and the bundle's files from the public CDN (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Storage:** the rows by their billed size, spam included until deleted (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the group-id read, the limiter and challenge policies, and every call they refuse; sends refused by the daily cap or the balance are not billed either (`https://pam.pilely.app/pricing/traffic`, What counts and what does not). The `all` ceilings bound what a flood costs.

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`. It covers:

- What the app is: visitors send the form without signing in, and the owner is emailed about each one.
- The app's id and address.
- The `messages` table: columns with types and meaning, the fields its create policy insists on, and that it takes creates only.
- How an agent sends the form: `records/create` signed out (the app's anonymous credential, from `POST https://pilely.app/~/mint/anon` with `{"target": "<label>.pilely.app"}`, `https://pam.pilely.app/specs/accounts_and_tokens` → `### /~/mint/exchange and /~/mint/anon`), then the template send with `{"ref": "<row id>"}`, each with a solved challenge in `X-Pilely-Challenge`.
- The template: its id, its one variable, that it emails only the address the owner stored on it, that its `send_group` is the anonymous group, and that the sender gets no email from the app.
- The limits it will meet (`429 rate_limited` with `Retry-After`, `429 daily_cap_exceeded`).

Update `README.md` whenever the table, the template or its variables change.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.