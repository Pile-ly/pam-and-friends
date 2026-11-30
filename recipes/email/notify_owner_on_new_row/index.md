# Notify the owner on a new row

The owner gets an email when other people add rows to a table: soon after each new row, at most one email per table every 10 minutes, or one digest per UTC day. A frontend-only setting with no code in the pages: the app's `simple_email` account and one `notify/set` call per watched table, after which `simple_db` counts the rows and sends the notification from the app's own address to the owner's account email.

## What it fits

Any app whose rows arrive from other people while the owner is away: a contact or signed-out form, a signed-in inbox or booking request, a forum or guestbook, a submission queue the owner reviews, a client portal's messages, a waitlist, an RSVP list. It is the notice to look, not the content: the email says how many rows arrived in which table, never what they hold.

Not here: an email per submission that names the row, sent at once (a page's template send, `https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form`); mail to anyone but the owner, such as a confirmation to the person who wrote in (a server's freestyle send, `https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`); a digest of the rows' content on the owner's own schedule (a server loop, `https://pam.pilely.app/recipes/email/reminders_and_digests`).

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` | The pages, and an owner-only notifications screen (optional) | Anyone the app's access mode admits | The owner's agent, by uploading a new bundle |
| A watched `simple_db` table (`suggestions` here; any table of the app) | The rows people add, and the table's `new_row_email` setting: `off`, `each` or `daily` | The table's policies decide; the setting is shown to the owner by `tables/list` | People the table's `records/create` policies admit (the rows); the owner (the setting, with `notify/set`) |
| `simple_email`, the app's account | The sending address `<label>@pilely-app-email.com`, with the app's display name as the From name | | `simple_db`, which sends each notification from it |

**What counts.** Every `records/create` that answers `200` for a caller other than the owner counts one row toward the table's next notification: a signed-in user's, a signed-out visitor's, and one the app's own backend server makes (the server is the app, not the owner). Rows the owner creates never count, from the owner's own token, the agent or the app's own pages. A refused create never counts; a row created and then deleted still counts. Updates and deletes never count (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/tables/{table}/notify/set`).

**`each`.** The first counted row on a table that sent nothing in the last 10 minutes sends one email within about a minute. Rows counted in the 10 minutes after a notification wait and arrive together in one email when those 10 minutes end, up to about a minute late, even if no further row comes. A table never sends two notifications less than 10 minutes apart, so a busy table sends at most 144 a day.

**`daily`.** Rows are counted per UTC day. A day with counted rows sends one digest with that day's count in the first hour of the next UTC day, counted against that next day's cap; a day without rows sends nothing.

**The email.** From the app's `simple_email` address, with the app's display name as the From name, to the owner's own account email, read at send time and nobody else's. It holds the app's name, the table's name, the number of new rows, the period they cover and a link to `https://<label>.pilely.app/`. It never holds a field's value, a submitter's handle or id, or a record id, so nothing a stranger wrote reaches the owner's inbox. It never carries a `Reply-To`, whatever the account's `reply_to` (`https://simple-email.pilely.app/README.md` → `### POST /accounts/{app_id}/set_reply_to`): replying to it goes nowhere. Each watched table sends on its own.

**Reading what arrived.** The email is the cue; the owner reads the rows in the app's owner screens (the owner bypasses every policy) or with the owner's agent, newest first, following the cursor (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/tables/{table}/records/list`).

**The daily cap.** Each notification is one send from the app's account and counts one recipient against the app's daily send cap, 200 recipients per UTC day by default, which the page template sends of the same app share (`https://simple-email.pilely.app/README.md` → `## Limits`). The freestyle sends of a backend have their own 500-recipient cap and never use this one. `POST /accounts/{app_id}/info` answers the cap in force as `daily_cap` and the day's count as `sent_today`. For a higher cap, the owner opens a support ticket on `https://customer.pilely.app/README.md` naming the app, the cap and what the mail is.

**When a send fails.** Each notification gets one attempt. When it is refused (the daily cap reached, no traffic balance, the email account deleted, the app's subdomain label gone) or fails, it is dropped with the rows it reported and never retried; the next notification reports only rows from its own period, and the table keeps its setting. Creating rows is never slowed or refused by it.

**Changing it.** Every `notify/set`, even with the same value, drops the rows not yet reported and starts counting again; `off` stops everything pending. `access/set` never changes it. Deleting the app's database drops every pending notification; deleting the email account makes each notification drop while the setting stays.

## Access setup

**The app:** any `app_type` and any `access_mode` (`https://pilely.app/README.md` → `### POST /~/apps/register`), as long as it has a subdomain label: the sending address is derived from it, and an app served without one cannot create an email account (`accounts/create` answers `400`), so `notify/set` answers `400 email_not_ready` with `no_account`; `no_address` is an account whose app lost its label, or whose label is a reserved name, after the account was made. The example is a `protected` frontend app: a suggestion box for a club, open to the members on its `allow_list` (`https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`).

**Groups:** none of the app's own. The table names the platform-wide authenticated group (every signed-in person), whose id `POST https://simple-group.pilely.app/groups/authenticated` answers as `group_nanoid` (`https://simple-group.pilely.app/README.md` → `### The anonymous and authenticated groups`); the policies below write it `<authenticated group id>`. On a `protected` app only the members on the allow list sign in to it.

**Tables:** the watched table keeps whatever policies its own recipe gives it; `new_row_email` is a separate setting, never part of `tables/create` or `access/set`. Every new table starts `off`. Here, members add suggestions and read their own; only the owner reads them all (`https://simple-db.pilely.app/README.md` → `### Table access: policies`):

```json
{ "policies": {
    "records/create": [ {"group": "<authenticated group id>", "rows": {}} ],
    "records/list":   [ {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ],
    "records/get":    [ {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ] },
  "deny_group": null }
```

**Email** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`): one account for the app, with just its `app_id`. The new-row email needs no template, no group and no `reply_to`. The account carries no send access of its own: nobody can send through it until the owner adds a template whose groups admit them, or a backend makes freestyle sends.

**The setting** (`simple_db` → `### POST /apps/{app_id}/tables/{table}/notify/set`): `each` for a table that gets a few rows a day and wants a quick look, `daily` for a busy one, `off` to stop. Watch only the tables the owner acts on.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### Limiting a simple_db table`): the notification itself needs none, since a busy table still sends at most one email per 10 minutes. Keep the watched table's own limits on `records/create`, keyed `user` for signed-in callers or `ip` and `all` for signed-out ones: they cap the rows, the storage and the reading the owner pays for. How to size them: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes with no `--as` (the login token); every `simple_db` call with an app token for this app (`--as <label>.pilely.app`); `simple_group` and `simple_email` with a token for that service itself (no `--as`). `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers. On an app that already has its tables, start at step 4.

1. **Register the app** as `protected`, with the members' emails on its allow list and its README (see Agent surface). Keep `pile_id` and `host`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "protected",
     "allow_list": ["ada@example.com", "grace@example.com"],
     "app_type": "frontend",
     "title_i18n": {"en": "Club suggestions"},
     "description_i18n": {"en": "Suggest something to the club organiser"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Read the authenticated group's id** (keep its `group_nanoid`), and create the app's database (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/authenticated --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   ```

3. **Create the table** with its policy set (`### POST /apps/{app_id}/tables/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "suggestions",
     "columns": [{"name": "title", "type": "text"}, {"name": "details", "type": "text"}, {"name": "status", "type": "text"}],
     "policies": {
       "records/create": [{"group": "<authenticated group id>", "rows": {}}],
       "records/list":   [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "records/get":    [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}]
     },
     "deny_group": null
   }' --as <label>.pilely.app
   ```

4. **Create the app's email account** with just its `app_id` (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`). It answers the sending address; `409 account_exists` means the app already has one, which is just as good:

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<pile_id>"}' --json
   ```

5. **Turn on the new-row email** of each watched table (`simple_db` → `### POST /apps/{app_id}/tables/{table}/notify/set`). `400 email_not_ready` names what is missing (`no_account`: step 4 first; `no_address`: the app lost its subdomain label, or it is a reserved name); `503 email_check_unavailable` means the check could not run and nothing changed, so send it again shortly:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/suggestions/notify/set '{"new_row_email": "each"}' --as <label>.pilely.app --json
   ```

6. **Check it** (`### POST /apps/{app_id}/tables/list`): the table answers `"new_row_email": "each"`; and the account answers its address, `daily_cap` and `sent_today` (`simple_email` → `### POST /accounts/{app_id}/info`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/list '{"limit": 100}' --as <label>.pilely.app --json
   pilely_fetch POST https://simple-email.pilely.app/accounts/<pile_id>/info --json
   ```

7. **Build the pages**, with the owner's user id in the bundle for the owner's screen (`### POST /~/me`, `user_id`), and install the packages at ranges the registry resolves; then upload the bundle (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

   ```bash
   pilely_fetch POST https://pilely.app/~/me --json
   node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db,simple-email --sign-in --app-id <pile_id> --no-install --json
   npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @pilely/simple-email@^0.5.0 @tanstack/react-query@^5
   VITE_OWNER_ID=<user_id> npm --prefix app run build
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
   curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
   ```

8. **Try it:** sign in as a member and add a suggestion; within about two minutes the owner's account email gets one notification naming `suggestions` and one new row, and the account's `sent_today` goes up by one. Add two more at once and check they arrive together in one email about 10 minutes after the first. Add one as the owner and check that it never counts.

**Later changes:** switch with `notify/set` at any time (`daily` on a table that got busy, `off` to stop); each call drops the rows not yet reported. Watching another table is one more `notify/set`. The email's text is fixed by `simple_db`; for an email that says more, add a template send or a server.

## Frontend code

No page code is needed: once `notify/set` is on, `simple_db` counts the creates the pages already make. The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). The member's form is an ordinary create (`.pilely/reference-code/npm/simple-db/README.md` → `### Emailing the owner about new rows`); the owner's screen, shown only to the owner, sets up the account and switches each table's email from the app itself, since both routes answer the owner through the app's own page (`.pilely/reference-code/npm/simple-email/README.md` → `## Hooks and functions`):

```tsx
import { PilelyError, usePilelyAuth } from "@pilely/core";
import { useCreateRecord, useSetNewRowEmail, useTables, type DbRecord } from "@pilely/simple-db";
import { useCreateEmailAccount, useEmailAccount } from "@pilely/simple-email";

interface Suggestion extends DbRecord {
  title: string;
  details: string;
  status: string | null;
}

const OWNER_ID = import.meta.env.VITE_OWNER_ID as string;

export function SuggestionForm() {
  const add = useCreateRecord<Suggestion>("suggestions");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        add.mutate({ title: String(form.get("title")), details: String(form.get("details")), status: "new" });
        e.currentTarget.reset();
      }}
    >
      <input name="title" required maxLength={120} />
      <textarea name="details" maxLength={2000} />
      <button disabled={add.isPending}>Suggest</button>
      {add.error && <p role="alert">Could not send it. Try again.</p>}
    </form>
  );
}

// Owner only: the account and each table's new-row email.
export function OwnerNotifications() {
  const { user } = usePilelyAuth();
  if (user?.id !== OWNER_ID) return null;
  return <NotificationSettings />;
}

function NotificationSettings() {
  const account = useEmailAccount();
  const createAccount = useCreateEmailAccount();
  const tables = useTables({ limit: 100 });
  const setNewRowEmail = useSetNewRowEmail();

  // No account yet answers the uniform 404.
  const noAccount = account.error instanceof PilelyError && account.error.status === 404;
  const notReady = setNewRowEmail.error instanceof PilelyError && setNewRowEmail.error.code === "email_not_ready";

  return (
    <section>
      <h2>Email me about new rows</h2>
      {noAccount && (
        <button disabled={createAccount.isPending} onClick={() => createAccount.mutate()}>
          Turn on email for this app
        </button>
      )}
      {account.data && (
        <p>
          From {account.data.account.address}: {account.data.sent_today ?? "?"} of {account.data.daily_cap} emails sent today (UTC).
        </p>
      )}
      {tables.data?.tables.map((t) => (
        <label key={t.name}>
          {t.name}{" "}
          <select
            value={t.new_row_email}
            disabled={setNewRowEmail.isPending}
            onChange={(e) => setNewRowEmail.mutate({ table: t.name, new_row_email: e.target.value as "off" | "each" | "daily" })}
          >
            <option value="off">off</option>
            <option value="each">soon after each (at most every 10 minutes)</option>
            <option value="daily">once a day (UTC)</option>
          </select>
        </label>
      ))}
      {notReady && <p role="alert">Turn on email for this app first.</p>}
    </section>
  );
}
```

`useSetNewRowEmail` refreshes `useTables`, so the select shows the stored value. A non-owner never sees the screen, and the routes would answer them the uniform `404` anyway. In mock mode the fakes keep the setting and the account in `localStorage` and nothing is ever sent: `https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`.

## Security pitfalls

- **The notification goes only to the owner's own account email.** Nobody can point it elsewhere, and it carries no row content, so turning it on never leaks a submission. It is no way to email anyone else.
- **It shares the daily cap with every template send of the app.** On an app whose pages make template sends open to visitors, a script that uses up the 200 recipients also drops that day's notifications; keep the `ip` and `all` limits on the template send path (`https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form`). A daily digest counts against the day it is sent, the day after its rows.
- **A dropped notification is never retried.** Do not rely on the email to know a row exists: the table is the truth. Read the table on a schedule that suits the owner, and check `sent_today` and the balance when emails stop.
- **Rows the owner creates never count,** from any of the owner's surfaces. Test it with a second account, never as the owner.
- **Rows the app's backend creates do count.** A server that writes many rows per visitor action makes a notification per 10 minutes; prefer `daily` there, or watch only the table people write to.
- **Every notification is billed to the owner,** and a flood of spam rows still sends at most one email per table per 10 minutes. The rows themselves are the cost to cap: keep the table's limiter policies.
- **Replying to the notification goes nowhere.** It carries no `Reply-To`. To answer the person who wrote, read their row and write from the owner's own mailbox to the address they gave.
- **Renaming the app's subdomain moves its sending address.** Releasing the label leaves the app with no address, and every notification drops until it has one again.
- **If the owner's balance runs out, notifications drop** with the rows they reported. Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Every notification is charged to the owner, whoever added the rows (`https://pam.pilely.app/pricing`, What $10 covers: "Every email is billed to the app's owner, whoever caused it"). Quote the numbers from the pricing pages, never from memory:

- **Each notification:** one email at the `@simple_email` row, per recipient, here always one (`https://pam.pilely.app/pricing/service_cost`, Per service). At most 144 a day per table on `each`, and one a day on `daily`.
- **Counting:** free. `simple_db` charges nothing for counting rows or sending notifications, and `notify/set` and its email-account check cost nothing on `simple_email` (`https://simple-db.pilely.app/README.md` → `### Billing`).
- **The rows:** each create at the `@simple_db` row plus its write units, and their storage, as for any table (`https://pam.pilely.app/pricing/service_cost`, Per service, Database units and Storage).
- **The account:** creating it and reading its `info` are ordinary calls at the `@simple_email` row; refused sends (cap or balance) are not billed.

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`. It covers:

- What the app is and who may add rows.
- The app's id and address.
- Every table: name, columns with types and meaning, who may create and read, and its `new_row_email` (`off`, `each` or `daily`), so an agent knows the owner hears about new rows and in what rhythm.
- That the notification goes only to the owner, carries only a count, and is no way to reach the owner with a message: a message is a row.
- How the owner's agent switches a table's email (`notify/set` with an app token for this app) and reads the rows that arrived.

Update `README.md` whenever a table or its setting changes.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.