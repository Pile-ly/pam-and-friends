# Members-only shared space

A known group of people reads and adds, each member edits their own items, and editors and the owner curate. A frontend-only app: a `protected` bundle whose allow list holds the members' emails, a `simple_group` members group named in the policies of every `simple_db` table, files included in their rows' `file` columns, members editing and deleting their own rows in place, an `editors` group that may change any row, and `simple_limiter` limits per member.

## What it fits

Family chore chart, shared grocery or packing list, family recipe book, wedding planner, roommate expense splitter, team task board or kanban, small-team CRM and sales pipeline, inventory and orders tracker, maintenance log, content calendar, internal issue tracker, team wiki, hiring-team applicant tracker, club roster and member directory, sports team management, shift schedule, nonprofit donation tracker, and a small polled group chat.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` (a protected app cannot be bound to a custom domain; only a public app can) | The pages, the owner's user id, the group ids | The owner and the allow list | The owner's agent, by uploading a new bundle |
| Item tables in `simple_db` | Tasks, list items, contacts, expenses: one row per thing | Members | Members (create, and update and delete their own items); editors and the owner (update, delete any item) |
| Event tables in `simple_db` (only when members change each other's items) | One row per change to an item its author does not own: "done", "moved to Doing", "assigned to @ann" | Members | Members (create), the owner (delete) |
| Curated tables in `simple_db` | Board columns, categories, settings | Members | The owner |
| `join_requests` table | Requests to become a member | The owner | Any signed-in user who can open the app |
| `file` columns on the item tables (`attachment`, `photo`) | Attachments and photos, each held by its item | Members | Whoever may write the item: members (on a new item and their own items), editors and the owner (any item) |
| `simple_group` | A `members` group with `members_can_list` on and an optional `editors` group; `join_requests` also names the platform-wide authenticated group | Members (who is in `members`) | The owner's agent, on `simple_group` directly |
| `simple_limiter` | Per-user limits on creates, changes, lists and uploads | | |

`simple_db` enforces who may change a row: an item table's `records/update` and `records/delete` admit `members` only on the rows they created (`{"_submitter_user_id": "$$CALLER_ID"}`), so any other row answers a member the uniform `404` and stays unchanged, and admit `editors` on every row (`{}`) (`https://simple-db.pilely.app/README.md` → `### Table access: policies`). The pages only choose what to offer.

**Reading.** Pages list tables with the `@pilely/simple-db` hooks and show `_submitter_handle` beside every item and event (`https://simple-db.pilely.app/README.md` → `### Submitter fields on every record`). A signed-in user who cannot read a members table gets `404` from it, whether they never joined, are waiting for the owner, or were removed: `simple_db` answers every no-access case with the same `404`, by design (`### The uniform 404`). Show one neutral join screen that fits every case, such as "Not a member: request to join"; never read a `404` alone as "not a member yet" or "request pending".

**Changing state.** A member updates and deletes the items they created in place (`simple_db` → `### POST /apps/{app_id}/tables/{table}/records/{record_id}/update` and `### POST /apps/{app_id}/tables/{table}/records/{record_id}/delete`). Editors, whose `records/update` and `records/delete` policies hold on every row, update and delete any item, so moving a card or marking a task done is one update. Send `ifVersion` with the `_version` the page showed, so two people never overwrite each other (`### Compare-and-set loop`). Offer "edit" on an item only to its author (`_submitter_user_id`) and to editors.

When every member may change every item (a family grocery list, a shared packing list), give `members` the filter `{}` instead of the own-rows filter on the item tables' `records/update` and `records/delete`. When members change some of each other's items but not all of them, keep an event table for those changes, `item_id`, `kind`, `value`, and fold it in the page:

- **Current state:** for each item, the newest event of each `kind` wins (`_created_at_ms`) over the item row. An item with a `removed` event is hidden.
- **Fold rules:** decide in the fold which events count, by `_submitter_user_id`. For example, count `removed` only from the owner, or `done` only from the assignee.
- **One item's history:** list its events with an `eq` filter on `item_id` (`simple_db` → `### Filter`).

On every screen:

- **Totals and balances** (expense splits, stock levels) are computed from the rows on every read, never stored.
- **One member's items:** list with `eq` on `_submitter_user_id`.
- **Live screens** (board, chat) re-list on a modest interval while the screen is visible, and stop when it is hidden.

**Curating.** Editors curate items from the same pages: update any item, or delete one. The owner curates from an owner-only admin screen (shown when `usePilelyAuth().user?.id` equals the owner's user id from `https://pilely.app/README.md` → `### POST /~/me`) or from the owner's agent with an app token for this app (`### POST /~/mint/app_id_token`):

- **Compact** (with event tables): write the folded state into the item row (`simple_db` → `### POST /apps/{app_id}/tables/{table}/records/{record_id}/update`), then delete the folded events (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/delete`).
- **Remove content:** delete the item and its events (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/delete`). The item's files are deleted with it, whoever attached them (`https://simple-db.pilely.app/README.md` → `### File columns`). Editors and the owner can remove any item, and clear or replace any item's file.

**Membership.** Every change to a group goes through `simple_group` directly: the owner's agent, with a token minted for `simple-group.pilely.app` itself (`pilely_fetch POST <url>` with no `--as`). No page can change a group, the owner-only admin screen included: `simple_group` answers every group change made through an app's token with the uniform `404` (`https://simple-group.pilely.app/README.md` → `## Auth`; `.pilely/reference-code/npm/simple-group/README.md` → `## Which hooks work from an app page`). Pages read: the admin screen lists `join_requests` and the members, and resolves a handle with `useHandleLookup` (`### POST /users/lookup`), for the owner to act on from their agent.

- **Join:** a non-member presses "Request to join", which creates a `join_requests` row.
- **Admit:** the owner's agent adds the row's `_submitter_user_id` to `members` as `subject_type: "user"` (`### POST /groups/{group_nanoid}/members/add`), then deletes the request with an app token for this app. On a `protected` app the requester already opened the app, so their email is on the allow list.
- **Add by handle:** the owner can also add someone they know by handle, with no join request: the owner's agent turns the exact handle into a user id (`### POST /users/lookup`; a `404` means no account holds that handle), then adds that id to `members` the same way. On a `protected` app, also add the email they sign in with to the allow list so they can open the app; the allow list takes emails, never handles, so ask the person for it.
- **Remove:** the owner's agent removes the user from `members` (`### POST /groups/{group_nanoid}/members/remove`) and, with the login token, drops their email from the allow list. Their next page load is refused, but the app token a page of theirs already holds keeps working at `simple-db` for up to 24 hours: the group removal is what cuts their data.
- **Leave:** a member removes their own user id from `members` on `simple_group` directly, from their own agent with a token for `simple-group.pilely.app` (`### Who may perform a member action`). The app's page cannot do it; it says so, and the owner can remove them on request.
- **Who is in:** create `members` with `members_can_list: true` (`### POST /groups/create`; turn it on later with `### POST /groups/{group_nanoid}/set_members_can_list`, both from the owner's agent on `simple_group` directly). Every member's page then lists the group with `useMembers` (`### POST /groups/{group_nanoid}/members/list`), paging until `hasNextPage` is `false`; each row's `label` is the member's handle, `null` for a deleted account. There is no roster table. A non-member gets the same `404` as for the tables.

## Access setup

**The app:** `app_type: frontend`, `access_mode: protected`, `allow_list` holding the email every member signs in with (`https://pilely.app/README.md` → `### POST /~/apps/register`). An email with no account yet is accepted and admits that person once they sign up with it; emails compare case-insensitively; handles are not accepted; only the owner ever sees the list. The allow list holds at most 256 emails; for a larger group register `access_mode: public` and rely on the members group alone. The mode cannot change after register, so choose it for the group the app will grow to; changing it later means registering a new app. Either way, the members group on each table, which guards the table's files too, is what keeps data in. The allow list only decides who can open the app. More on modes, the allow list and sign-in: `https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`.

**Groups** (`https://simple-group.pilely.app/README.md` → `### POST /groups/create`), created and changed only by the owner's agent on `simple_group` directly: `members`, created with `members_can_list: true`; and optionally `editors`, who change any item (every editor is also in `members`), also created with `members_can_list: true` so an editor's page can tell it is an editor's. No group has a member limit: every member is one row on the owner's storage. `join_requests` also names the platform-wide authenticated group (every signed-in person), which every app shares and nobody creates. Get its id from `simple_group`, free to any caller through any app: `POST https://simple-group.pilely.app/groups/authenticated` answers it as `group_nanoid` (`### The anonymous and authenticated groups`); a page gets it from `authenticatedGroupId()` in `@pilely/simple-group`. The policies below write it `<authenticated group id>`. An API with no policy is the owner's alone.

**Tables** (`https://simple-db.pilely.app/README.md` → `### Table access: policies`; no policy names the anonymous group, and `deny_group` is `null` on every table):

| Table | Who lists, reads and downloads | Who creates | Who updates and deletes | Who uploads |
| --- | --- | --- | --- | --- |
| Item tables (`tasks`, `items`, ...) | `members` | `members` | `editors` any row, `members` their own rows (or `members` any row when everyone may change everything) | `members`, `editors` |
| Event tables (`task_events`, ...) | `members` | `members` | the owner | the owner |
| Curated tables (`columns`, `settings`) | `members` | the owner | the owner | the owner |
| `join_requests` | the owner | every signed-in user | the owner | the owner |
| Owner-only notes | the owner | the owner | the owner | the owner |

The ready-made policy sets, each the body of `access/set` and the access part of `tables/create` (`<members id>` and `<editors id>` are the two groups' ids). Each item table:

```json
{ "policies": {
    "records/list":       [ {"group": "<members id>", "rows": {}} ],
    "records/get":        [ {"group": "<members id>", "rows": {}} ],
    "files/download":     [ {"group": "<members id>", "rows": {}} ],
    "records/create":     [ {"group": "<members id>", "rows": {}} ],
    "files/upload/start": [ {"group": "<members id>", "rows": {}}, {"group": "<editors id>", "rows": {}} ],
    "records/update":     [ {"group": "<editors id>", "rows": {}}, {"group": "<members id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ],
    "records/delete":     [ {"group": "<editors id>", "rows": {}}, {"group": "<members id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ] },
  "deny_group": null }
```

With no `editors` group, leave its policies out. When everyone may change everything, `records/update` and `records/delete` are `[{"group": "<members id>", "rows": {}}]`.

- Each event table: `records/list`, `records/get` and `records/create`, each `[{"group": "<members id>", "rows": {}}]`, and nothing else.
- Each curated table: `records/list`, `records/get` and `files/download`, each `[{"group": "<members id>", "rows": {}}]`, and nothing else.
- `join_requests`: `{"records/create": [{"group": "<authenticated group id>", "rows": {}}]}` and nothing else.
- Owner-only notes: `{}`.

Never put the authenticated or the anonymous group on any table but `join_requests`, and there only on `records/create`.

**Sorts**, chosen in the same `tables/create` call and with the same care as the policies (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order the pages list a table in, and no more, since each sort adds write units to every write and a copy of every row to storage. Item and event tables keep the default, creation order; give an item table a sort for each other order its screens show (`due_at` for a task list, `position` for a hand-ordered board column) instead of sorting in the page.

**Files** (`simple_db` → `### File columns`): a `file` column on the item tables, declared at `tables/create` or added with `columns/add`; a file has no setting of its own. Whoever may create or update an item may upload into it (`### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start`): a member on a new item and on their own items, an editor and the owner on any item. Whoever reads the item reads its file (`fileUrls: true` on the list, or `useFileUrl`). A file is deleted when its field is cleared or replaced or its item is deleted. Every file counts toward the owner's storage. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### Limiting a simple_db table`): on `simple-db.pilely.app`, keyed `user`: one on `/apps/<pile_id>/tables/*/records/create`, one each on `records/*/update` and `records/*/delete`, one on `records/list`, one on `/apps/<pile_id>/tables/*/files/*/upload/start`, and a tight one on `join_requests` create. The owner is never counted, so the admin screen uses up none of them; size each for members. More: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); every `simple_db` call with an app token for this app (`--as <label>.pilely.app`); `simple_group` and `simple_limiter` with a token for that service itself (no `--as`). `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers. The example is a team task board: `tasks`, `columns` and `join_requests`.

1. **Register the app** as `protected`, with the first members' emails and its README (see Agent surface). Keep `pile_id` and `host`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "protected",
     "app_type": "frontend",
     "allow_list": ["ann@example.com", "ben@example.com"],
     "title_i18n": {"en": "Team board"},
     "description_i18n": {"en": "Our tasks and who is on them"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Read the owner's user id** for the admin screen (`### POST /~/me`, `user_id`):

   ```bash
   pilely_fetch POST https://pilely.app/~/me --json
   ```

3. **Create the groups** on `simple_group` directly, and read the authenticated group's id (`### POST /groups/create`; keep each `group.group_nanoid`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Team board members", "members_can_list": true}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Team board editors", "members_can_list": true}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/authenticated --json
   ```

4. **Add the owner's editors**, each by user id (`### POST /groups/{group_nanoid}/members/add`), to both groups; turn a handle into an id first (`### POST /users/lookup`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/users/lookup '{"handle": "ann"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<members id>/members/add '{"subject_type": "user", "subject_id": "<ann user id>"}'
   pilely_fetch POST https://simple-group.pilely.app/groups/<editors id>/members/add '{"subject_type": "user", "subject_id": "<ann user id>"}'
   ```

5. **Create the app's database** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   ```

6. **Create each table** with its policy set and sorts in the same call (`### POST /apps/{app_id}/tables/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "tasks",
     "columns": [{"name": "title", "type": "text"}, {"name": "column_id", "type": "text"},
                 {"name": "due_at", "type": "integer"}, {"name": "attachment", "type": "file"}],
     "policies": {
       "records/list":       [{"group": "<members id>", "rows": {}}],
       "records/get":        [{"group": "<members id>", "rows": {}}],
       "files/download":     [{"group": "<members id>", "rows": {}}],
       "records/create":     [{"group": "<members id>", "rows": {}}],
       "files/upload/start": [{"group": "<members id>", "rows": {}}, {"group": "<editors id>", "rows": {}}],
       "records/update":     [{"group": "<editors id>", "rows": {}}, {"group": "<members id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "records/delete":     [{"group": "<editors id>", "rows": {}}, {"group": "<members id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}]
     },
     "deny_group": null,
     "sorts": ["_created_at_ms", "due_at"]
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "columns",
     "columns": [{"name": "name", "type": "text"}, {"name": "position", "type": "integer"}],
     "policies": {
       "records/list":   [{"group": "<members id>", "rows": {}}],
       "records/get":    [{"group": "<members id>", "rows": {}}],
       "files/download": [{"group": "<members id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["position"]
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "join_requests",
     "columns": [{"name": "note", "type": "text"}],
     "policies": {"records/create": [{"group": "<authenticated group id>", "rows": {}}]},
     "deny_group": null
   }' --as <label>.pilely.app
   ```

7. **Check the tables** (`### POST /apps/{app_id}/tables/list`): every table's `policies`, `deny_group` and `sorts` against the sets above.

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/list '{"limit": 100}' --as <label>.pilely.app --json
   ```

8. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), one call per policy; the limits are examples, sized for one active member:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "creates per member", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/records/create", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 60, "window_secs": 60}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "join requests per user", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/join_requests/records/create", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 3, "window_secs": 86400}
   }'
   ```

   The same body with `"path"` set to `/apps/<pile_id>/tables/*/records/*/update`, `/apps/<pile_id>/tables/*/records/*/delete`, `/apps/<pile_id>/tables/*/records/list` and `/apps/<pile_id>/tables/*/files/*/upload/start` makes the other four.

9. **Build the pages**, with the owner's user id and the two group ids in the bundle, and install the packages at ranges the registry resolves:

   ```bash
   node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db,simple-group --sign-in --app-id <pile_id> --no-install --json
   npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @pilely/simple-group@^0.7.1 @tanstack/react-query@^5
   VITE_OWNER_ID=<user_id> VITE_MEMBERS_GROUP=<members id> VITE_EDITORS_GROUP=<editors id> npm --prefix app run build
   ```

10. **Upload the bundle** (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

11. **Admit the first members:** each opens the app and requests to join; the owner's agent lists `join_requests` with an app token for this app, adds each `_submitter_user_id` to `members` as in step 4, and deletes the request:

    ```bash
    pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/join_requests/records/list '{}' --as <label>.pilely.app --json
    pilely_fetch POST https://simple-group.pilely.app/groups/<members id>/members/add '{"subject_type": "user", "subject_id": "<_submitter_user_id>"}'
    pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/join_requests/records/<record id>/delete --as <label>.pilely.app
    ```

12. **Try it** with two member accounts: each edits its own task and gets `404` editing the other's; an editor edits both.

**Later changes:** add or drop allow-list emails from the owner's agent with the login token (`### POST /~/apps/{pile_id}/update_config`), sending the whole list every time:

```bash
pilely_fetch POST https://pilely.app/~/apps/<pile_id>/update_config '{"allow_list": ["ann@example.com", "ben@example.com", "cat@example.com"]}'
```

No page can change the list, the owner-only admin screen included: the route refuses app tokens, because an app token is readable by the app's pages and a page must never change who can open the app. Remove a member with `### POST /groups/{group_nanoid}/members/remove` (`{"subject_type": "user", "subject_id": "<user id>"}`) as well as from the list. `### POST /apps/{app_id}/tables/{table}/access/set` replaces the `policies` and the `deny_group` whole on every call: send the table's whole policy set every time. Tables cannot be renamed or dropped.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). The board, the join screen and the roster (`.pilely/reference-code/npm/simple-db/README.md` → `## Hooks`; `.pilely/reference-code/npm/simple-group/README.md` → `## Hooks`, `## Find a person by handle`):

```tsx
import { usePilelyAuth } from "@pilely/core";
import {
  useCreateRecord,
  useDeleteRecord,
  useRecords,
  useUpdateRecord,
  type DbFile,
  type DbRecord,
} from "@pilely/simple-db";
import { useHandleLookup, useMembers } from "@pilely/simple-group";

interface Task extends DbRecord {
  title: string;
  column_id: string;
  due_at: number | null;
  attachment: DbFile | null;
}

interface JoinRequest extends DbRecord {
  note: string | null;
}

const OWNER_ID = import.meta.env.VITE_OWNER_ID as string;
const MEMBERS = import.meta.env.VITE_MEMBERS_GROUP as string;
const EDITORS = import.meta.env.VITE_EDITORS_GROUP as string;

export function Board({ columnId }: { columnId: string }) {
  const { user } = usePilelyAuth();
  const tasks = useRecords<Task>("tasks", { eq: { column_id: columnId }, fileUrls: true });
  // editors has members_can_list on: only an editor (or the owner) can list it.
  const editors = useMembers(EDITORS);
  const isEditor = editors.data?.some((m) => m.subject_id === user?.id) ?? false;
  const add = useCreateRecord<Task>("tasks");
  const update = useUpdateRecord<Task>("tasks");
  const remove = useDeleteRecord("tasks");

  // Every no-access case is the same 404: one neutral screen fits them all.
  if (tasks.error) return <JoinScreen />;

  return (
    <ul>
      {tasks.data?.map((t) => {
        const mayEdit = t._submitter_user_id === user?.id || isEditor || user?.id === OWNER_ID;
        return (
          <li key={t.id}>
            {t.title} <small>@{t._submitter_handle}</small>
            {t.attachment?.url && <a href={t.attachment.url}>attachment</a>}
            {mayEdit && (
              <>
                <button onClick={() => update.mutate({ id: t.id, patch: { column_id: "done" }, ifVersion: t._version })}>Done</button>
                <button onClick={() => remove.mutate({ id: t.id, ifVersion: t._version })}>Delete</button>
              </>
            )}
          </li>
        );
      })}
      <li>
        <button onClick={() => add.mutate({ title: "New task", column_id: columnId })}>Add</button>
      </li>
    </ul>
  );
}

function JoinScreen() {
  const ask = useCreateRecord<JoinRequest>("join_requests", { optimistic: false });
  return ask.isSuccess ? (
    <p>Asked. The owner will let you in.</p>
  ) : (
    <button onClick={() => ask.mutate({ note: "Please add me" })}>Not a member: request to join</button>
  );
}

export function Roster() {
  const members = useMembers(MEMBERS); // works while members_can_list is on
  return (
    <ul>
      {members.data?.map((m) => <li key={m.subject_id}>{m.label ?? "(deleted account)"}</li>)}
      {members.hasNextPage && <button onClick={() => void members.fetchNextPage()}>More</button>}
    </ul>
  );
}

// Admin screen: resolve a handle the owner typed, for the owner's agent to add.
export function LookUp({ handle }: { handle: string }) {
  const person = useHandleLookup(handle || undefined);
  return person.data ? <code>{person.data.user_id}</code> : person.error ? <p>No account holds that handle.</p> : null;
}
```

A non-editor's `useMembers(EDITORS)` is the uniform `404`, which here only means "not an editor": the table policies still decide every write, so a wrong guess shows a button that answers `404`. `useMembership` would need a `resolve` grant (`https://simple-group.pilely.app/README.md` → `### Who may perform a member action`). Write hooks of `@pilely/simple-group` are refused from every app page: membership changes stay with the owner's agent. Run these pages in mock mode while building: `https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`.

## Security pitfalls

- **Every member reads every row of a table.** Put what only some members may see in its own table with its own group.
- **The allow list is not the data boundary.** Put `members` on every table, which guards its files too; removal from the group is what cuts access.
- **Remove a member in both places**: the group and the allow list. Dropping their email refuses their next page load, but an app token they already hold keeps working at the `simple-*` hosts for up to 24 hours, because those services never read the allow list; only the group removal cuts their data. They keep what they already downloaded; the items and files they added stay in the space, and they can no longer read or change them.
- **Any member can append any event about any item.** Enforce who may do what in the fold, by `_submitter_user_id`, never by a name column.
- **An author can rewrite every column of their own item at any time, and an editor every column of any item.** Keep what only the owner decides (approvals, settings) in a curated table.
- **Add only `_submitter_user_id` from a join request** to the group, never an id or handle typed into the request. Add by handle only a handle the owner typed, and only after `users/lookup` resolves it exactly.
- **Every member sees who else is in.** With `members_can_list` on, each member reads every member's handle and user id. Turn it off (`set_members_can_list`) for a group whose membership must stay private; the owner still lists it.
- **Hiding the admin screen protects nothing.** Run the check in setup step 7 after every access change. The admin screen changes rows and files only; every membership change is the owner's agent's, on `simple_group` directly.
- **Render row content as text or sanitized markdown, never as raw HTML.** Any member writes rows, and while the owner has the app open, a script on the page can rewrite every table.
- **Deleting an item deletes its files for good**, and so does clearing or replacing a `file` field: an author can do that to their own items, an editor to any item.
- **Lists longer than 100 rows:** follow the cursor before folding, or fold per item with `eq`.
- **Signing in takes only an email.** People sign in with "Login with Pilely" and a one-time code sent to their email, with no password. An invited person needs only their email to sign in and join.
- **If the owner's balance runs out, the app stops for every member.** Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Every member's use is charged to the owner (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages, never from memory:

- **Each visit:** the page shell and each bundle file of a protected app, through a signed link (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Each table call:** the `@simple_db` row plus its read and write units; each sort adds write units to every write, and a list a policy filter limits pays for every row it read (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Files:** each upload and each download link, at the `@simple_db` files row, whatever the size.
- **Group reads:** each `simple_group` call a page makes (`useMembers`, `useHandleLookup`) at the `@simple_group` row; a lookup is billed to the caller (`https://simple-group.pilely.app/README.md` → `### POST /users/lookup`).
- **Storage:** rows by their billed size, files by their size, and every group member as a row (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter policies, and calls they refuse.

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`. Never put member data in it. It covers:

- What the app is: members read, add and edit their own items; the owner and the editors curate any item.
- The app's id and address, and the group names (never the member list).
- Every table: name, purpose, columns with types and meaning, which group reads and writes it, its sorts, and the `where` and `eq` filters the pages use.
- Who may change which item (authors their own, editors any), and, with event tables, every event `kind`, its `value`, and the fold rules, including which submitters each kind counts from.
- How a member's agent attaches a file: `upload/start` for the item table's `file` column through this app, the PUT, then `{"upload": "<upload_id>"}` in the item's create or update; and how it reads a file's link (`file_urls: true`).
- How a member joins and leaves, and how the owner's agent admits, removes, compacts and removes content: the tables and their files with an app token for this app, the group with a token for `simple-group.pilely.app` itself, the allow list with the login token.

Update `README.md` whenever a table, column, event kind or fold rule changes.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.