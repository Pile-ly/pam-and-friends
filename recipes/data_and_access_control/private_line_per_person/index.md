# Private line per person

The owner and each person who writes in share a private thread and files that nobody else sees. A frontend-only app: a public bundle, one `simple_db` `messages` table where each person reads only their own line, a `blocked` `simple_group` group for bans, files kept in the messages' `file` column, and `simple_limiter` limits on writing.

## What it fits

Client portal for a handful of clients, coach–client plans and check-ins, tutor or teacher feedback per student, therapist or vet updates to a client, landlord–tenant maintenance requests, accountant document exchange, investor update portal, photographer's per-client proofing gallery, and small DM-style threads with the owner.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` (or a custom domain bound to the app) | The pages and the owner's user id | Anyone | The owner's agent, by uploading a new bundle |
| `messages` table | Every line: each row is one message, from a person to the owner or from the owner to one person, with an optional shared file in its `file` column | The owner (every row); each person (the rows they wrote and the rows addressed to them) | Anyone signed in and not blocked (to the owner); the owner (to anyone) |
| `people` table (optional) | One row per person the owner keeps notes on: user id, handle, status, owner's notes | The owner | The owner |
| The `file` column of `messages` | Files shared in a line, each held by its message, all billed to the owner | Whoever reads the message: the owner and that person | Whoever writes the message: the person (to the owner), the owner (to anyone); the owner removes any |
| `simple_group` | The `blocked` group; `messages` also names the platform-wide authenticated group | | The owner's agent, on `simple_group` directly (the `blocked` group) |
| `simple_limiter` | Create limits on `messages` and on uploads | | |
| `simple_email` (optional) | The owner's new-row email, from `<label>@pilely-app-email.com` | | `simple_db` (the owner's new-row email) |

`simple_db` enforces who reads which row: the read policies of `messages` hold only on the rows a person submitted plus the rows whose `to_user_id` holds their user id (`{"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}`), so each person gets only those, and any other row answers the uniform `404` (`https://simple-db.pilely.app/README.md` → `### Table access: policies`, `### Policy filters`, `### Access recipes`, the "Owner to one person" row). The pages only choose what to show.

**A person's line.** `messages` has `body` (text), `to_user_id` (text, the person a row is addressed to), `file` (file), `file_name` (text) and an optional `contact` (text). A signed-in person's page lists `messages` with `useRecords`, following the cursor through short and empty pages until it ends (`### Filter`): the answer is exactly their line, the owner's rows to them included. Writing to the owner is a create with `to_user_id` left `null`. A person may write `to_user_id` only as `null`: the `records/create` policy holds only on a new row whose `to_user_id` is `null`, so any other value answers the uniform `404` and nothing is created. Tell who wrote a row from `_submitter_user_id` (`### Submitter fields on every record`). A row just created can take a moment to show in the list: show it from the create answer.

**The owner's editor.** Show it when `usePilelyAuth().user?.id` equals the owner's user id (`https://pilely.app/README.md` → `### POST /~/me`, put in the bundle at build time). The owner lists every row:

- **New messages:** list newest first, following the cursor until rows already seen. A row's person is its `to_user_id` when the owner wrote it, otherwise its `_submitter_user_id`. The new-row email tells the owner when to look (below).
- **One person's line:** one list, newest first, with `where` `{"or": [{"_submitter_user_id": "<user id>"}, {"to_user_id": "<user id>"}]}` (`### Filter`). It reads the table's rows in order and keeps that person's, so it is billed for every row it reads, and on a big table a page can be short or empty while the cursor continues: follow it until it ends.
- **Reply:** a create with `to_user_id` set to the person's user id, taken from `_submitter_user_id` of a row they wrote, never from message text. Only the owner may address a row to someone: the owner is held by no policy.

The owner's agent does the same with an app token for this app (`### POST /~/mint/app_id_token`).

Blocking changes a group, and a group changes only through `simple_group` directly: the owner's agent, with a token minted for `simple-group.pilely.app` itself (`pilely_fetch POST <url>` with no `--as`). The editor cannot: `simple_group` answers every group change made through an app's token with the uniform `404` (`https://simple-group.pilely.app/README.md` → `## Auth`).

**Blocking.** From the owner's agent, add the person's user id, from `_submitter_user_id`, to the `blocked` group (`https://simple-group.pilely.app/README.md` → `### POST /groups/{group_nanoid}/members/add`). Within 5 seconds their creates answer the uniform `404`; they still read their line. Remove them from the group to unblock (`### POST /groups/{group_nanoid}/members/remove`). A blocked person's write gets the same `404` as any refused call (`https://simple-db.pilely.app/README.md` → `### The uniform 404`): show one neutral message such as "Could not send", never "you are blocked". To end a line, block the person and delete the rows they should no longer read; they keep reading the rows they wrote until the owner deletes those.

**Files.** A file lives in the message that carries it, and the message's access is the file's (`https://simple-db.pilely.app/README.md` → `### File columns`).

- **Person to owner:** the person attaches the file to the row they write: with `@pilely/simple-db` the `File` is the `file` field's value; without it, `### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start` for `messages`/`file`, the PUT to its `upload_url`, then `{"upload": "<upload_id>"}` in `records/create`. Only the person and the owner read it, because only they read the row.
- **Owner to person:** the editor or the owner's agent attaches the file the same way to a row addressed to the person (`to_user_id`). Only that person and the owner read it.
- **Remove a file:** delete its row, or set its `file` to `null`; the file is deleted once that commits. The owner can remove every file in a line. With no `records/update` or `records/delete` policy (the set below) a person cannot remove what they sent; with the optional own-rows policies they can remove their own.
- **Show a file:** list with `fileUrls: true` and use each field's `url` at once; never store a link. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.

**Notifying a person (optional):** the app sends a person no email. The owner is refused on the freestyle send from every surface (the editor, the agent, `simple_email` itself), and a template send goes only to the address the owner stored on its template (`https://simple-email.pilely.app/README.md` → `### Who can send from an account`). The person sees the owner's reply when their open page re-checks the line; to reach them sooner, the owner writes to the `contact` they gave by hand, from the owner's own mailbox, and their answer comes back there. Emailing a person from the app's address needs a backend that makes the freestyle send (`https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`).

**Hearing about new messages.** Turn on the new-row email of `messages` (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/tables/{table}/notify/set`). With `each`, `simple_db` emails the owner soon after people write in, at most one email every 10 minutes; with `daily`, one digest per UTC day with that day's count. The email goes to the owner's own account email and holds only how many messages arrived, the table's name, the period and a link to the app: never a message's text or who sent it. It is a send from the app's `simple_email` account, billed to the owner and counted against the app's daily cap like any send, so it needs that account; a refused or failed send is dropped, never retried. The owner's replies, from the editor or the agent, never count. People get no such email: an open page re-checks the line when it regains focus or on a slow interval. The whole pattern: `https://pam.pilely.app/recipes/email/notify_owner_on_new_row`.

## Access setup

**The app:** `app_type: frontend`, `access_mode: public` (`https://pilely.app/README.md` → `### POST /~/apps/register`). People must sign in to read or write; no policy names the anonymous group.

**Groups**, created and changed only by the owner's agent on `simple_group` directly: the `blocked` group (`https://simple-group.pilely.app/README.md` → `### POST /groups/create`). As a `deny_group`, `null` means nobody is blocked. `messages` also names the platform-wide authenticated group (every signed-in person), which every app shares and nobody creates. Get its id from `simple_group`, free to any caller through any app: `POST https://simple-group.pilely.app/groups/authenticated` answers it as `group_nanoid` (`### The anonymous and authenticated groups`); a page gets it from `authenticatedGroupId()` in `@pilely/simple-group`. The policies below write it `<authenticated group id>`. An API with no policy is the owner's alone. There is no limit on how many groups the owner has.

**Tables** (`simple_db` → `### Table access: policies`):

| Table | Who lists, reads and downloads | Who creates | Who uploads | Who updates and deletes | `deny_group` |
| --- | --- | --- | --- | --- | --- |
| `messages` | Each signed-in person, on the rows they wrote and the rows addressed to them | Every signed-in person, with `to_user_id` `null` | Every signed-in person | The owner | the `blocked` group |
| `people` | The owner | The owner | The owner | The owner | `null` |

The ready-made policy set of `messages`, the body of `access/set` and the access part of `tables/create` (`<blocked group id>` is the `blocked` group's id; declare `to_user_id` as a `text` column in the same call, since a filter may name only the table's columns):

```json
{ "policies": {
    "records/list":       [ {"group": "<authenticated group id>", "rows": {"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}} ],
    "records/get":        [ {"group": "<authenticated group id>", "rows": {"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}} ],
    "files/download":     [ {"group": "<authenticated group id>", "rows": {"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}} ],
    "records/create":     [ {"group": "<authenticated group id>", "rows": {"to_user_id": null}} ],
    "files/upload/start": [ {"group": "<authenticated group id>", "rows": {}} ] },
  "deny_group": "<blocked group id>" }
```

To let each person edit and delete their own messages, never the owner's, add `"records/update": [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID", "to_user_id": null}}]` (the row before and after must both hold, so an edit cannot readdress it) and `"records/delete": [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}]`.

`people`: `{"policies": {}, "deny_group": null}`.

**Sorts**, chosen in the same `tables/create` call and with the same care as the policies (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order the pages list a table in, and no more, since each sort adds write units to every write and a copy of every row to storage. `messages` keeps the default, creation order, which lists a line newest first; `people` needs no other.

**Files** (`simple_db` → `### File columns`): no setting of their own. A file in `messages` is read by whoever reads its row, so the `files/download` filter, the same as the read filter, keeps each line's files to that person and the owner. Every file counts toward the owner's storage.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### Limiting a simple_db table`): on `simple-db.pilely.app`, one policy on `/apps/<pile_id>/tables/messages/records/create` keyed `user`, and one on `/apps/<pile_id>/tables/messages/files/*/upload/start` keyed `user`. The owner is never counted: set them above what one person's busy line uses. How to size limits: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

**Email (optional)** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`): one account for the app, with just its `app_id`, only for the owner's new-row email; it needs no template and no `reply_to` (the new-row email never carries a `Reply-To`). The account carries no send access of its own, and every send from it is billed to the owner (`### Who can send from an account`).

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); every `simple_db` call with an app token for this app (`--as <label>.pilely.app`); `simple_group`, `simple_limiter` and `simple_email` with a token for that service itself (no `--as`). `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers. The example is a coaching portal.

1. **Register the app** as `public`, with its README (see Agent surface). Keep `pile_id` and `host`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Coaching check-ins"},
     "description_i18n": {"en": "Your private line with your coach"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Read the owner's user id** (`### POST /~/me`: `user_id`):

   ```bash
   pilely_fetch POST https://pilely.app/~/me --json
   ```

3. **Create the `blocked` group** on `simple_group` directly, and read the authenticated group's id (keep each `group_nanoid`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Coaching blocked"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/authenticated --json
   ```

4. **Create the app's database** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   ```

5. **Create `messages` and `people`** with their policy sets and sorts (`### POST /apps/{app_id}/tables/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "messages",
     "columns": [{"name": "body", "type": "text"}, {"name": "to_user_id", "type": "text"}, {"name": "file", "type": "file"},
                 {"name": "file_name", "type": "text"}, {"name": "contact", "type": "text"}],
     "policies": {
       "records/list":       [{"group": "<authenticated group id>", "rows": {"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}}],
       "records/get":        [{"group": "<authenticated group id>", "rows": {"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}}],
       "files/download":     [{"group": "<authenticated group id>", "rows": {"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}}],
       "records/create":     [{"group": "<authenticated group id>", "rows": {"to_user_id": null}}],
       "files/upload/start": [{"group": "<authenticated group id>", "rows": {}}]
     },
     "deny_group": "<blocked group id>"
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "people",
     "columns": [{"name": "user_id", "type": "text"}, {"name": "handle", "type": "text"}, {"name": "status", "type": "text"}, {"name": "notes", "type": "text"}],
     "deny_group": null
   }' --as <label>.pilely.app
   ```

6. **Check the tables** (`### POST /apps/{app_id}/tables/list`): `messages` answers the filter above on its three read keys, `{"to_user_id": null}` on `records/create` and the `blocked` group as `deny_group`; `people` answers no policies.

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/list '{"limit": 100}' --as <label>.pilely.app --json
   ```

7. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`); the limits are examples:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "messages per person per hour", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/messages/records/create", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 30, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "files per person per day", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/messages/files/*/upload/start", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 20, "window_secs": 86400}
   }'
   ```

8. **Optionally, the new-row email:** create the email account (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`), then turn on the new-row email of `messages`, `each` or `daily` (`simple_db` → `### POST /apps/{app_id}/tables/{table}/notify/set`); the call answers `400 email_not_ready` until the account exists. List the tables again to check that `messages` answers that `new_row_email`.

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<pile_id>"}' --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/messages/notify/set '{"new_row_email": "each"}' --as <label>.pilely.app
   ```

9. **Build the pages**, with the owner's id in the bundle, and install the packages at ranges the registry resolves:

   ```bash
   node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db --sign-in --app-id <pile_id> --no-install --json
   npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @tanstack/react-query@^5
   VITE_OWNER_ID=<user_id> npm --prefix app run build
   ```

10. **Upload the bundle** (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

11. **Try it:** sign in as two accounts and write a row from each. Check that each lists only its own row, that a get of the other's row answers `404`, and that a create with `to_user_id` set to the other's user id answers `404`. Reply to one as the owner, with an app token for this app, and check that only that account lists the reply. Block one account and check that its next create answers `404` within 5 seconds, then unblock it:

    ```bash
    pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/messages/records/create '{"fields": {"body": "Thanks, see you Tuesday.", "to_user_id": "<their _submitter_user_id>"}}' --as <label>.pilely.app
    pilely_fetch POST https://simple-group.pilely.app/groups/<blocked group id>/members/add '{"subject_type": "user", "subject_id": "<user id>"}'
    pilely_fetch POST https://simple-group.pilely.app/groups/<blocked group id>/members/remove '{"subject_type": "user", "subject_id": "<user id>"}'
    ```

    With the new-row email on, check that the owner's account email received the notification, or that the account's `sent_today` counts it (`simple_email` → `### POST /accounts/{app_id}/info`).

**Later changes:** `### POST /apps/{app_id}/tables/{table}/access/set` replaces the `policies` and the `deny_group` whole on every call: send the whole policy set, `deny_group` included, every time; `new_row_email` changes only with `notify/set`. Never send a read policy of the authenticated group with `{}`: that opens every line to every signed-in account. Add columns with `### POST /apps/{app_id}/tables/{table}/columns/add`. Tables cannot be renamed or dropped.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). A person's line and the owner's view of one person's line (`.pilely/reference-code/npm/simple-db/README.md` → `## Hooks`, `### Files`, `### Who can read and change rows`):

```tsx
import { useState } from "react";
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import { useCreateRecord, useRecords, type DbFile, type DbRecord } from "@pilely/simple-db";

interface Message extends DbRecord {
  body: string;
  to_user_id: string | null;
  file: DbFile | null;
  file_name: string | null;
  contact: string | null;
}

const OWNER_ID = import.meta.env.VITE_OWNER_ID as string;

export function App() {
  const { user, signIn } = usePilelyAuth();
  return (
    <>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely</button>
      </SignedOut>
      <SignedIn>{user?.id === OWNER_ID ? <OwnerInbox /> : <MyLine />}</SignedIn>
    </>
  );
}

// The read policy answers exactly this person's line: no filter in the page.
function MyLine() {
  const line = useRecords<Message>("messages", { fileUrls: true });
  const write = useCreateRecord<Message>("messages");
  return (
    <>
      <Thread rows={line.data ?? []} />
      {line.hasNextPage && <button onClick={() => void line.fetchNextPage()}>Older</button>}
      <Composer
        onSend={(body, file) =>
          // to_user_id must stay null: any other value is the uniform 404.
          write.mutate({ body, to_user_id: null, file, file_name: file?.name ?? null })
        }
      />
      {write.error && <p role="alert">Could not send.</p>}
    </>
  );
}

// The owner: one person's line, and a reply addressed to them.
function PersonLine({ personId }: { personId: string }) {
  const line = useRecords<Message>("messages", {
    where: { or: [{ _submitter_user_id: personId }, { to_user_id: personId }] },
    fileUrls: true,
  });
  const reply = useCreateRecord<Message>("messages");
  return (
    <>
      <Thread rows={line.data ?? []} />
      {line.hasNextPage && <button onClick={() => void line.fetchNextPage()}>Older</button>}
      <Composer
        onSend={(body, file) =>
          reply.mutate({ body, to_user_id: personId, file, file_name: file?.name ?? null })
        }
      />
    </>
  );
}

function OwnerInbox() {
  const recent = useRecords<Message>("messages", { limit: 50 });
  const [personId, setPersonId] = useState<string | null>(null);
  // A row's person: its to_user_id when the owner wrote it, otherwise its writer.
  const people = [...new Set((recent.data ?? []).map((m) => m.to_user_id ?? m._submitter_user_id!))];
  return personId ? (
    <PersonLine personId={personId} />
  ) : (
    <ul>
      {people.map((id) => (
        <li key={id}>
          <button onClick={() => setPersonId(id)}>{id}</button>
        </li>
      ))}
    </ul>
  );
}

function Thread({ rows }: { rows: Message[] }) {
  return (
    <ul>
      {rows.map((m) => (
        <li key={m.id}>
          <small>{m._submitter_user_id === OWNER_ID ? "Coach" : `@${m._submitter_handle}`}</small> {m.body}
          {m.file?.url && <a href={m.file.url}>{m.file_name ?? "file"}</a>}
        </li>
      ))}
    </ul>
  );
}
```

`Composer` stands for the page's own text box and `<input type="file">`, handing over the text and a `File` (or `null`). The owner's person list shows ids; keep handles in the owner-only `people` table, or show each row's `_submitter_handle`. Render message text as text, as here. Run these pages in mock mode while building: `https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`.

## Security pitfalls

- **The table policies are the protection.** Hiding the editor protects nothing: run the checks in setup steps 6 and 11 after every access change.
- **The read filter is what keeps lines apart.** With `{}` in its place every signed-in account reads every line. Never name the anonymous group on `messages`: a signed-out visitor has no user id, so a line is never theirs.
- **Address rows only to an id from `_submitter_user_id`**, never from a name or handle typed in a message.
- **A person can write only to the owner.** People cannot address a row to another person here; messages between users are another table, whose `records/create` policy lets each person address anyone (`https://simple-db.pilely.app/README.md` → `### Access recipes`, "User to user messages"), and threads with several members need a server (`https://pam.pilely.app/recipes/server/per_user_private_api`).
- **Everyone signed in can write to the owner.** Keep the limiter policies on, block abusers with the `blocked` group, and treat every row as untrusted.
- **A block stops new writes, not old reads.** A blocked person still reads their whole line, files included, until the owner deletes the rows.
- **A file reaches whoever its row reaches.** Attach a file meant for one person only to a row addressed to them.
- **With no `records/update` or `records/delete` policy, people do not edit or delete what they posted.** Corrections are new rows; the owner can delete rows. Add the optional own-rows policies above to let each person edit and delete their own messages, never the owner's.
- **Deleting a message deletes its file for good**, and so does setting its `file` to `null` or attaching another in its place.
- **Render row content as text, never as raw HTML.** Load no third-party scripts you do not trust: while the owner has the app open, any script on the page can read and rewrite every line.
- **Everything in the bundle and the app's `README.md` is public.** Never put people's names, handles or user ids in them.
- **Signing in takes only an email.** People sign in with "Login with Pilely" and a one-time code sent to their email, with no password. To take first messages from people who will not sign in at all, use a signed-out form beside the line (`https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms`): a signed-out visitor has no user id, so they cannot read a reply here.
- **If the owner's balance runs out, every line stops.** Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Every message, read and file is charged to the owner, whoever makes it (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages, never from memory:

- **Each visit:** the page shell and each bundle file from the public CDN (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Each read and write:** the `@simple_db` row plus its read and write units. A person's list, and the owner's list of one person's line, read the table's rows in order and keep the matching ones, so each pays for every row it read: on a big table, one line costs as much to read as the whole table (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Files:** each upload and each download link, at the `@simple_db` files row, whatever the size.
- **New-row email (optional):** each notification is one email at the `@simple_email` row, counted against the app's daily cap.
- **Storage:** messages by their billed size, files by their size, and each blocked person as a group member (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter policies, and the calls they refuse (`https://pam.pilely.app/pricing/traffic`, What counts and what does not).

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`, and anyone can read it. It covers:

- What the app is: each person shares a private line with the owner and reads only that line.
- The app's id and address.
- Every table: `messages` and `people`, with columns, types, meaning and who reads and writes each, and the `to_user_id` rule.
- How a person's agent uses its own line: list and create `messages` rows with an app token for this app, and attach a file (`upload/start` for `messages`/`file`, the PUT, then `{"upload": "<upload_id>"}` in the create).
- How the owner's agent reads one line, replies, blocks and unblocks, and sends a file in a row addressed to the person (the rows and their files with an app token for this app, the `blocked` group with a token for `simple-group.pilely.app` itself); and that the owner is emailed a count of new messages (`new_row_email`), never their text.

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