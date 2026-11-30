# My own rows

Many users, and each reads and edits only their own rows, plus rows the owner addresses to them. A frontend-only app: a public bundle and `simple_db` tables whose policies name the platform-wide authenticated group with the own-rows filter, so `simple_db` hands each signed-in user only what they wrote; files kept in their rows' `file` columns, an optional `banned` group, and `simple_limiter` limits on writing. No server.

## What it fits

Multi-user notes, journal, habit, todo or budget app, saved items and wishlists, saved searches, course progress and private quiz scores, and a per-customer status or reply from the owner.

Not here, because each needs a server: organizations or teams that share rows, roles, threads with several members, blocking one sender, and any rule beyond these policies (`https://pam.pilely.app/recipes/server/per_user_private_api`). One-to-one messages between the owner and each person are `https://pam.pilely.app/recipes/data_and_access_control/private_line_per_person`.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` (or a custom domain bound to the app) | The pages | Anyone | The owner's agent, by uploading a new bundle |
| Own-rows tables in `simple_db` (`notes`, `saved`, `progress`, ...) | Each user's rows, edited in place by their author | Each signed-in user, their own rows; the owner, every row | Each signed-in user (create, and update and delete their own rows); the owner (any row) |
| A "shared with me" table (optional, with a `to_user_id` column) | Each user's own rows, plus rows the owner addressed to one user: a status, a reply, feedback | Each signed-in user, the rows they wrote and the rows addressed to them | Each signed-in user, their own rows (always with `to_user_id` `null`); the owner, rows addressed to anyone |
| `file` columns (optional) | A file per row: a photo, a receipt, a document, billed to the owner | Whoever reads the row | Whoever may write the row |
| `simple_group` | Optionally a `banned` group; the tables name the platform-wide authenticated group | | The owner's agent, on `simple_group` directly (the `banned` group) |
| `simple_limiter` | Limits on creating, changing and uploading | | |

`simple_db` enforces the rules: each table's policies name the authenticated group (every signed-in person) with the own-rows filter `{"_submitter_user_id": "$$CALLER_ID"}`, so each signed-in user lists, gets, updates and deletes only the rows they submitted, and, on a table with a `to_user_id` column, also reads the rows addressed to them; any other row answers the uniform `404` (`https://simple-db.pilely.app/README.md` → `### Table access: policies`, `### Access recipes`, the "Each user sees and edits their own rows" and "Owner to one person" rows). The pages only choose what to show.

**Signing in.** When `usePilelyAuth().user` is `null`, show "Login with Pilely" wired to `signIn()`. A signed-out visitor reaches no table: no policy names the anonymous group.

**Reading my rows.** The page lists a table with `useRecords` and no filter: the answer is the user's own rows. The list reads the table's rows in order and keeps the user's, so it is billed for every row it reads, and on a big table a page can hold fewer rows than `limit`, or none, while the cursor continues: follow it until it ends (`hasNextPage` is `false`) (`### Filter`). The author is `_submitter_user_id`; no `owner_user_id` column is needed. A row just created can take a moment to appear in the list: show it from the create answer, or read it with `useRecord(table, id, { consistent: true })`.

**Writing.** Create with `useCreateRecord`, update with `useUpdateRecord` and delete with `useDeleteRecord`. To keep two tabs from overwriting each other, send `ifVersion` with the `_version` the page showed (`### Compare-and-set loop`). One row per thing (one `progress` row per lesson): create it with `key` set to the thing's id, so a second create answers `409 key_exists` with the existing row's `id` (`### Create once per external event`); keys are per author, so every user has their own.

**Shared with me, from the owner.** Give the table a `text` column `to_user_id`, and change five keys of its set: the three read keys hold `{"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}`, `records/create` holds `{"to_user_id": null}`, and `records/update` holds `{"_submitter_user_id": "$$CALLER_ID", "to_user_id": null}` (the row before and after must both hold, so a user can never address a row to someone else). The owner, from an owner-only screen or the owner's agent with an app token for this app (`https://pilely.app/README.md` → `### POST /~/mint/app_id_token`), writes a row with it set to the user's id, taken from `_submitter_user_id` of a row they wrote or from `https://simple-group.pilely.app/README.md` → `### POST /users/lookup`. That user then lists and gets the row but cannot change it; with the own-rows `records/delete` policy they cannot delete it either, since they did not submit it. A user may write the column only as `null`; any other value answers the uniform `404` and nothing is written.

**Files.** Give a table a `file` column and attach the file in the row's create or update (`https://simple-db.pilely.app/README.md` → `### File columns`; with `@pilely/simple-db` the `File` is the field's value). The file is the row's: only its author, the owner and a user the row is addressed to read it (`fileUrls: true`), only its author or the owner replaces or clears it, and deleting the row deletes it. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.

**Bans (optional).** A `banned` group as the tables' `deny_group` stops a user's creates, updates, deletes and uploads within 5 seconds; their reads are unchanged. As a `deny_group`, `null` means nobody is banned. The owner's agent adds and removes members on `simple_group` directly (`https://simple-group.pilely.app/README.md` → `### POST /groups/{group_nanoid}/members/add`); no app page can.

**The owner.** The owner bypasses every policy and reads every user's rows, from an owner-only screen (shown when `usePilelyAuth().user?.id` equals the owner's user id from `https://pilely.app/README.md` → `### POST /~/me`) or the owner's agent. One user's rows: `eq` on `_submitter_user_id`.

## Access setup

**The app:** `app_type: frontend`, `access_mode: public` (`https://pilely.app/README.md` → `### POST /~/apps/register`). Use `protected` with an `allow_list` of emails when only known people may sign up; the mode is final once registered (`https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`).

**Groups:** the tables name the platform-wide authenticated group (every signed-in person), which every app shares and nobody creates. Get its id from `simple_group`, free to any caller through any app: `POST https://simple-group.pilely.app/groups/authenticated` answers it as `group_nanoid` (`https://simple-group.pilely.app/README.md` → `### The anonymous and authenticated groups`); a page gets it from `authenticatedGroupId()` in `@pilely/simple-group`. The policies below write it `<authenticated group id>`. Optionally a `banned` group, created and changed only by the owner's agent on `simple_group` directly (`### POST /groups/create`). An API with no policy is the owner's alone.

**Tables** (`simple_db` → `### Table access: policies`):

| Table | Who lists, reads and downloads | Who creates and uploads | Who updates | Who deletes | `deny_group` |
| --- | --- | --- | --- | --- | --- |
| Each own-rows table | Each signed-in user, their own rows | Every signed-in user | Each author, their own rows | Each author, their own rows | `null`, or the `banned` group |
| A "shared with me" table | Each signed-in user, the rows they wrote and the rows addressed to them | Every signed-in user, with `to_user_id` `null` | Each author, their own rows, `to_user_id` staying `null` | Each author, their own rows | `null`, or the `banned` group |

Every own-rows table carries this ready-made policy set, the body of `access/set` and the access part of `tables/create` (`### POST /apps/{app_id}/tables/create`):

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

A "shared with me" table (declare `to_user_id` as a `text` column in the same call, since a filter may name only the table's columns):

```json
{ "policies": {
    "records/list":       [ {"group": "<authenticated group id>", "rows": {"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}} ],
    "records/get":        [ {"group": "<authenticated group id>", "rows": {"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}} ],
    "files/download":     [ {"group": "<authenticated group id>", "rows": {"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}} ],
    "records/create":     [ {"group": "<authenticated group id>", "rows": {"to_user_id": null}} ],
    "files/upload/start": [ {"group": "<authenticated group id>", "rows": {}} ],
    "records/update":     [ {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID", "to_user_id": null}} ],
    "records/delete":     [ {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ] },
  "deny_group": null }
```

Leave out `files/upload/start` on a table without a `file` column. With bans, `"deny_group": "<banned group id>"` on every table.

**Sorts**, chosen in the same `tables/create` call and with the same care as the policies (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order the pages list a table in, and no more, since each sort adds write units to every write and a copy of every row to storage. Notes and saved items keep the default, creation order; a todo list that shows items by due date declares `due_at`.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### Limiting a simple_db table`): on `simple-db.pilely.app`, keyed `user`, one on `/apps/<pile_id>/tables/*/records/create` and one each on `records/*/update` and `records/*/delete`; with files, one on `/apps/<pile_id>/tables/*/files/*/upload/start`. Every call is billed to the owner; the owner is never counted. How to size limits: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); every `simple_db` call with an app token for this app (`--as <label>.pilely.app`); `simple_group` and `simple_limiter` with a token for that service itself (no `--as`). `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers. The example is a course-progress app: each learner's `progress` per lesson, and `notes` where the owner addresses feedback to one learner.

1. **Register the app** as `public`, with its README (see Agent surface). Keep `pile_id` and `host`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Course tracker"},
     "description_i18n": {"en": "Track your lessons; your progress is yours alone"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Read the owner's user id** (`### POST /~/me`: `user_id`) and the authenticated group's id (keep its `group_nanoid`):

   ```bash
   pilely_fetch POST https://pilely.app/~/me --json
   pilely_fetch POST https://simple-group.pilely.app/groups/authenticated --json
   ```

3. **Create the app's database** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   ```

4. **Create each table** with its policy set and sorts (`### POST /apps/{app_id}/tables/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "progress",
     "columns": [{"name": "lesson_id", "type": "text"}, {"name": "done", "type": "boolean"}, {"name": "score", "type": "integer"}],
     "policies": {
       "records/list":   [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "records/get":    [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "records/create": [{"group": "<authenticated group id>", "rows": {}}],
       "records/update": [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "records/delete": [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}]
     },
     "deny_group": null
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "notes",
     "columns": [{"name": "body", "type": "text"}, {"name": "lesson_id", "type": "text"}, {"name": "to_user_id", "type": "text"}, {"name": "attachment", "type": "file"}],
     "policies": {
       "records/list":       [{"group": "<authenticated group id>", "rows": {"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}}],
       "records/get":        [{"group": "<authenticated group id>", "rows": {"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}}],
       "files/download":     [{"group": "<authenticated group id>", "rows": {"$or": [{"_submitter_user_id": "$$CALLER_ID"}, {"to_user_id": "$$CALLER_ID"}]}}],
       "records/create":     [{"group": "<authenticated group id>", "rows": {"to_user_id": null}}],
       "files/upload/start": [{"group": "<authenticated group id>", "rows": {}}],
       "records/update":     [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID", "to_user_id": null}}],
       "records/delete":     [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}]
     },
     "deny_group": null
   }' --as <label>.pilely.app
   ```

5. **Check the tables** (`### POST /apps/{app_id}/tables/list`): every table answers the own-rows filter (or the `$or` filter) on its read, update and delete keys, and no key names the authenticated group with `{}` except `records/create` and `files/upload/start` on an own-rows table.

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/list '{"limit": 100}' --as <label>.pilely.app --json
   ```

6. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), one call per policy; the limits are examples:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "creates per user per minute", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/records/create", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 30, "window_secs": 60}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "updates per user per minute", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/records/*/update", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 60, "window_secs": 60}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "uploads per user per day", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/files/*/upload/start", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 20, "window_secs": 86400}
   }'
   ```

   The same shape makes `records/*/delete` keyed `user`.

7. **Build the pages**, with the owner's id in the bundle, and install the packages at ranges the registry resolves:

   ```bash
   node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db --sign-in --app-id <pile_id> --no-install --json
   npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @tanstack/react-query@^5
   VITE_OWNER_ID=<user_id> npm --prefix app run build
   ```

8. **Upload the bundle** (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
   curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
   ```

9. **Try it:** sign in with two accounts and write rows from each. Check that neither can list, get, update or delete the other's rows, by any id, and that a create in `notes` with `to_user_id` set answers `404`. Then address a note to one of them as the owner (the user id from `users/lookup` or a row they wrote), and check that only that account lists it and that its update answers `404`:

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/users/lookup '{"handle": "<their handle>"}' --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/notes/records/create '{"fields": {"body": "Great work on lesson 3.", "lesson_id": "l3", "to_user_id": "<user_id>"}}' --as <label>.pilely.app
   ```

**Later changes:** `### POST /apps/{app_id}/tables/{table}/access/set` replaces the `policies` and the `deny_group` whole on every call, so send the whole set every time. Never give a read key the authenticated group with `{}`: every signed-in user would read every row. To add bans later, create the `banned` group and `access/set` each table with the same policies and the new `deny_group`. Add columns with `### POST /apps/{app_id}/tables/{table}/columns/add`. Tables cannot be renamed or dropped.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). My progress, one row per lesson, and my notes with the owner's feedback beside them (`.pilely/reference-code/npm/simple-db/README.md` → `## Hooks`, `### Who can read and change rows`, `### Files`):

```tsx
import { useEffect } from "react";
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import {
  useCreateRecord,
  useDeleteRecord,
  useRecords,
  useUpdateRecord,
  type DbFile,
  type DbRecord,
} from "@pilely/simple-db";

interface Progress extends DbRecord {
  lesson_id: string;
  done: boolean;
  score: number | null;
}
interface Note extends DbRecord {
  body: string;
  lesson_id: string;
  to_user_id: string | null;
  attachment: DbFile | null;
}

export function App() {
  const { signIn } = usePilelyAuth();
  return (
    <>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely</button>
      </SignedOut>
      <SignedIn>
        <MyProgress />
        <MyNotes />
      </SignedIn>
    </>
  );
}

function MyProgress() {
  // The read policy answers only my rows; follow the cursor through short and empty pages.
  const rows = useRecords<Progress>("progress", { limit: 100 });
  useEffect(() => {
    if (rows.hasNextPage && !rows.isFetchingNextPage) void rows.fetchNextPage();
  }, [rows.hasNextPage, rows.isFetchingNextPage]);
  // One row per lesson: the key is the lesson's id, so a second create is 409 key_exists.
  const start = useCreateRecord<Progress>("progress", { key: (f) => f.lesson_id });
  const update = useUpdateRecord<Progress>("progress");

  const byLesson = new Map((rows.data ?? []).filter((r) => r._key === r.lesson_id).map((r) => [r.lesson_id, r]));
  const done = (lessonId: string) => {
    const row = byLesson.get(lessonId);
    if (row) update.mutate({ id: row.id, patch: { done: true }, ifVersion: row._version });
    else start.mutate({ lesson_id: lessonId, done: true, score: null });
  };
  return <Lessons done={byLesson} onDone={done} loading={rows.hasNextPage} />;
}

function MyNotes() {
  const { user } = usePilelyAuth();
  const notes = useRecords<Note>("notes", { fileUrls: true });
  const add = useCreateRecord<Note>("notes");
  const remove = useDeleteRecord("notes");
  return (
    <ul>
      {notes.data?.map((n) => (
        <li key={n.id}>
          {n.to_user_id === user?.id && <strong>From your teacher: </strong>}
          {n.body}
          {n.attachment?.url && <a href={n.attachment.url}>attachment</a>}
          {n._submitter_user_id === user?.id && <button onClick={() => remove.mutate({ id: n.id, ifVersion: n._version })}>Delete</button>}
        </li>
      ))}
      {notes.hasNextPage && <button onClick={() => void notes.fetchNextPage()}>Older</button>}
      <li>
        {/* to_user_id stays null: any other value is the uniform 404. */}
        <button onClick={() => add.mutate({ body: "New note", lesson_id: "l1", to_user_id: null, attachment: null })}>Add note</button>
      </li>
    </ul>
  );
}
```

`Lessons` stands for the page's own list of the course's lessons. Count a progress row only when its `_key` equals its `lesson_id`: a user may update their own row's columns, so a row moved to another lesson must not count there. Run these pages in mock mode while building (the mock user owns the app and bypasses the policies, so sign in as the owner and as a second user in the real app before shipping): `https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`.

## Security pitfalls

- **The own-rows filter is the protection;** hiding a screen protects nothing. Rerun the checks in setup steps 5 and 9 after every access change.
- **Never give a read key the authenticated group with `{}`.** Every signed-in user would read every row, files included.
- **The owner reads every row.** Say so in the app: this is not end-to-end private.
- **With these sets a user never writes a row another user reads.** Rows between users need another table whose `records/create` holds `{}` and whose reads hold the `$or` filter (`https://simple-db.pilely.app/README.md` → `### Access recipes`, "User to user messages"); organizations, roles, threads with several members, blocking one sender and any rule beyond these policies need a server (`https://pam.pilely.app/recipes/server/per_user_private_api`).
- **Address rows only to an id from `_submitter_user_id` or an exact `users/lookup`,** never from a name typed in a row.
- **A user rewrites every column of their own row at any time.** Keep what only the owner decides (a grade, an approval) in rows the owner writes, addressed with `to_user_id`, which the user reads but cannot change.
- **A ban stops new writes, not old reads.** A banned user still reads their rows and what was addressed to them.
- **Render user content as text, never as raw HTML.** Load no third-party scripts you do not trust: while the owner has the app open, any script on the page can read and rewrite every user's rows.
- **Deleting a row deletes its file for good**, and so does clearing or replacing the field.
- **Signing in takes only an email.** People sign in with "Login with Pilely" and a one-time code sent to their email, with no password. A signed-out visitor reaches no table.
- **If the owner's balance runs out, every user's data stops.** Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Every user's reads, writes and files are charged to the owner, whoever makes them (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages, never from memory:

- **Each visit:** the page shell and each bundle file from the public CDN (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Each read and write:** the `@simple_db` row plus its read and write units. A user's list reads the table's rows in order and keeps theirs, so it pays for every row it read: as users and rows grow, each user's list costs more (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Files:** each upload and each download link, at the `@simple_db` files row, whatever the size.
- **Storage:** every user's rows by their billed size (each sort adds a copy), files by their size, and banned users as group members (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter policies, and the calls they refuse (`https://pam.pilely.app/pricing/traffic`, What counts and what does not).

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`, and anyone can read it. It covers:

- What the app is: each signed-in user reads and edits only their own rows, plus rows the owner addresses to them.
- The app's id and address.
- Every table: name, purpose, columns with types and meaning, which tables carry `to_user_id` and its rule, the keys rows are created with, its sorts and the `eq` filters the pages use.
- How a user's agent reads and writes its user's rows, always with an app token for this app, and attaches a file (`upload/start`, the PUT, then `{"upload": "<upload_id>"}` in the create or update).
- How the owner's agent reads one user's rows (`eq` on `_submitter_user_id`), addresses a row to a user (`to_user_id`, from `users/lookup` or a row they wrote), and bans and unbans (on `simple_group` directly, with a token for `simple-group.pilely.app` itself).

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